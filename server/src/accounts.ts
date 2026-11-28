import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { JsonStore } from './jsonstore';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

/** Error whose message is safe to show to the user, with the HTTP status it maps to. */
export class AuthError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export interface User {
  id: string;
  username: string; // as typed at registration
  usernameLower: string; // uniqueness key
  passwordHash: string; // scrypt$<salt hex>$<hash hex>
  createdAt: number;
}

export interface PublicUser {
  id: string;
  username: string;
  /** Account roles (see roles.ts), e.g. 'worldEditor'. */
  roles: string[];
}

interface Session {
  userId: string;
  expiresAt: number;
}

interface AccountData {
  users: User[];
  sessions: Record<string, Session>; // key = sha256(token); the raw token only lives in the client
}

const SESSION_MS = 30 * 24 * 3600 * 1000;
const USERNAME = /^[\p{L}\p{N}_.-]{3,24}$/u;
const MAX_FAILS = 8;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export class Accounts {
  private store: JsonStore<AccountData>;
  private byName = new Map<string, string>(); // usernameLower -> user id
  private byId = new Map<string, User>();
  private fails = new Map<string, number[]>(); // "ip|name" -> failure timestamps
  private dummyHash: Promise<string>;
  /** Where roles come from (set by the server; accounts alone know none). */
  rolesOf: (username: string) => string[] = () => [];

  constructor(
    dataDir: string,
    private now: () => number = Date.now,
  ) {
    this.store = new JsonStore<AccountData>(path.join(dataDir, 'accounts.json'), () => ({ users: [], sessions: {} }));
    for (const u of this.store.data.users) {
      this.byId.set(u.id, u);
      this.byName.set(u.usernameLower, u.id);
    }
    this.dummyHash = hashPassword('dummy-password-for-timing');
  }

  private pub(u: User): PublicUser {
    return { id: u.id, username: u.username, roles: this.rolesOf(u.username) };
  }

  userCount(): number {
    return this.byId.size;
  }

  getUser(id: string): PublicUser | null {
    const u = this.byId.get(id);
    return u ? this.pub(u) : null;
  }

  async register(username: string, password: string): Promise<{ user: PublicUser; token: string }> {
    const name = typeof username === 'string' ? username.trim() : '';
    if (!USERNAME.test(name)) throw new AuthError('A felhasználónév 3–24 karakter lehet: betű, szám, pont, kötőjel vagy alsóvonás.');
    if (typeof password !== 'string' || password.length < 8) throw new AuthError('A jelszó legalább 8 karakter legyen.');
    if (password.length > 128) throw new AuthError('A jelszó legfeljebb 128 karakter lehet.');
    const lower = name.toLowerCase();
    if (this.byName.has(lower)) throw new AuthError('Ez a felhasználónév már foglalt.', 409);
    const user: User = {
      id: randomBytes(5).toString('hex'),
      username: name,
      usernameLower: lower,
      passwordHash: await hashPassword(password),
      createdAt: this.now(),
    };
    // the name might have been taken while hashing
    if (this.byName.has(lower)) throw new AuthError('Ez a felhasználónév már foglalt.', 409);
    this.store.data.users.push(user);
    this.byId.set(user.id, user);
    this.byName.set(lower, user.id);
    const token = this.newSession(user.id);
    return { user: this.pub(user), token };
  }

  async login(username: string, password: string, ip = ''): Promise<{ user: PublicUser; token: string }> {
    const lower = (typeof username === 'string' ? username : '').trim().toLowerCase();
    const key = `${ip}|${lower}`;
    this.checkRate(key);
    const user = this.byId.get(this.byName.get(lower) ?? '');
    // always spend the hashing time, so an unknown name is not distinguishable by response time
    const ok = await verifyPassword(typeof password === 'string' ? password : '', user ? user.passwordHash : await this.dummyHash);
    if (!user || !ok) {
      this.recordFail(key);
      throw new AuthError('Hibás felhasználónév vagy jelszó.', 401);
    }
    this.fails.delete(key);
    return { user: this.pub(user), token: this.newSession(user.id) };
  }

  /**
   * Change a password: the old one must match. Every other session of the account ends (a stolen session does not survive
   * the change); the session that asked stays signed in.
   */
  async changePassword(userId: string, oldPassword: string, newPassword: string, keepToken = ''): Promise<void> {
    const user = this.byId.get(userId);
    if (!user || !(await verifyPassword(typeof oldPassword === 'string' ? oldPassword : '', user.passwordHash))) throw new AuthError('A régi jelszó hibás.', 401);
    if (typeof newPassword !== 'string' || newPassword.length < 8) throw new AuthError('A jelszó legalább 8 karakter legyen.');
    if (newPassword.length > 128) throw new AuthError('A jelszó legfeljebb 128 karakter lehet.');
    user.passwordHash = await hashPassword(newPassword);
    const keep = keepToken ? sha256(keepToken) : '';
    for (const [h, s] of Object.entries(this.store.data.sessions)) if (s.userId === userId && h !== keep) delete this.store.data.sessions[h];
    this.store.save();
  }

  authenticate(token: string): PublicUser | null {
    if (!token) return null;
    const hash = sha256(token);
    const s = this.store.data.sessions[hash];
    if (!s) return null;
    if (s.expiresAt < this.now()) {
      delete this.store.data.sessions[hash];
      this.store.save();
      return null;
    }
    return this.getUser(s.userId);
  }

  logout(token: string): void {
    if (token && this.store.data.sessions[sha256(token)]) {
      delete this.store.data.sessions[sha256(token)];
      this.store.save();
    }
  }

  flush(): void {
    this.store.flush();
  }

  private newSession(userId: string): string {
    const token = randomBytes(32).toString('hex');
    // opportunistic cleanup of expired sessions
    const t = this.now();
    for (const [h, s] of Object.entries(this.store.data.sessions)) if (s.expiresAt < t) delete this.store.data.sessions[h];
    this.store.data.sessions[sha256(token)] = { userId, expiresAt: t + SESSION_MS };
    this.store.save();
    return token;
  }

  private checkRate(key: string): void {
    const recent = (this.fails.get(key) ?? []).filter((t) => t > this.now() - FAIL_WINDOW_MS);
    this.fails.set(key, recent);
    if (recent.length >= MAX_FAILS) throw new AuthError('Túl sok sikertelen próbálkozás, próbáld újra később.', 429);
  }

  private recordFail(key: string): void {
    const list = this.fails.get(key) ?? [];
    list.push(this.now());
    this.fails.set(key, list);
  }
}
