import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { openDb, type Db } from './db';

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
  /** The address the person gave ("" = none). Not checked by a mail: it is information until the Google sign-in brings a verified one. */
  email: string;
}

/** A short, sane e-mail address (name@domain.tld): no proof that the address exists or is theirs, only that it is not junk. */
export const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[^\s@<>()[\]\\,;:"]{1,189}\.[A-Za-z]{2,24}$/;

export interface PublicUser {
  id: string;
  username: string;
  /** Account roles (see roles.ts), e.g. 'worldEditor'. */
  roles: string[];
}

// sessions are rows of the `sessions` table, keyed by sha256(token): the raw token only lives in the client

const SESSION_MS = 30 * 24 * 3600 * 1000;
const USERNAME = /^[\p{L}\p{N}_.-]{3,24}$/u;
const MAX_FAILS = 8;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

/** Image keys are valid for one to two hours: a key is issued for the current hour and expires at the end of the next one. */
const HOUR_MS = 3600 * 1000;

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
  private db: Db;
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
    this.db = openDb(dataDir);
    const rows = this.db
      .prepare('SELECT id, username, username_lower AS usernameLower, password_hash AS passwordHash, created_at AS createdAt, email FROM users')
      .all() as User[];
    for (const u of rows) {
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

  /** Is there an account with this name (the case does not count)? */
  hasUser(username: string): boolean {
    return this.byName.has(username.trim().toLowerCase());
  }

  /** Every account, by name (for the admin's list): no password data. */
  listUsers(): { id: string; username: string; createdAt: number; email: string }[] {
    return [...this.byId.values()]
      .map((u) => ({ id: u.id, username: u.username, createdAt: u.createdAt, email: u.email }))
      .sort((a, b) => a.username.localeCompare(b.username));
  }

  /** The e-mail address of an account ("" = none). Only the person and an admin may be shown it: it is not part of PublicUser on purpose. */
  emailOf(userId: string): string {
    return this.byId.get(userId)?.email ?? '';
  }

  /** Set (or, with an empty string, remove) the address of an account. Returns what was stored. */
  setEmail(userId: string, email: unknown): string {
    const user = this.byId.get(userId);
    if (!user) throw new AuthError('Nincs ilyen fiók.', 404);
    if (email !== undefined && email !== null && typeof email !== 'string') throw new AuthError('Az e-mail cím szöveg legyen.');
    const value = typeof email === 'string' ? email.trim() : '';
    if (value && (value.length > 254 || !EMAIL.test(value))) throw new AuthError('Ez nem tűnik érvényes e-mail címnek (név@domain.hu).');
    user.email = value;
    this.db.prepare('UPDATE users SET email = ? WHERE id = ?').run(value, userId);
    return value;
  }

  getUser(id: string): PublicUser | null {
    const u = this.byId.get(id);
    return u ? this.pub(u) : null;
  }

  /** Make an account (the registration form and an admin's "new user" both end here); no session is started. The e-mail address is optional and checked first. */
  async createUser(username: string, password: string, opts: { email?: unknown } = {}): Promise<PublicUser> {
    const name = typeof username === 'string' ? username.trim() : '';
    if (!USERNAME.test(name)) throw new AuthError('A felhasználónév 3–24 karakter lehet: betű, szám, pont, kötőjel vagy alsóvonás.');
    if (typeof password !== 'string' || password.length < 8) throw new AuthError('A jelszó legalább 8 karakter legyen.');
    if (password.length > 128) throw new AuthError('A jelszó legfeljebb 128 karakter lehet.');
    if (opts.email !== undefined && opts.email !== null && typeof opts.email !== 'string') throw new AuthError('Az e-mail cím szöveg legyen.');
    const email = typeof opts.email === 'string' ? opts.email.trim() : '';
    if (email && (email.length > 254 || !EMAIL.test(email))) throw new AuthError('Ez nem tűnik érvényes e-mail címnek (név@domain.hu).');
    const lower = name.toLowerCase();
    if (this.byName.has(lower)) throw new AuthError('Ez a felhasználónév már foglalt.', 409);
    const user: User = {
      id: randomBytes(5).toString('hex'),
      username: name,
      usernameLower: lower,
      passwordHash: await hashPassword(password),
      createdAt: this.now(),
      email,
    };
    // the name might have been taken while hashing
    if (this.byName.has(lower)) throw new AuthError('Ez a felhasználónév már foglalt.', 409);
    this.db
      .prepare('INSERT INTO users (id, username, username_lower, password_hash, created_at, email) VALUES (?, ?, ?, ?, ?, ?)')
      .run(user.id, user.username, user.usernameLower, user.passwordHash, user.createdAt, user.email);
    this.byId.set(user.id, user);
    this.byName.set(lower, user.id);
    return this.pub(user);
  }

  async register(username: string, password: string): Promise<{ user: PublicUser; token: string }> {
    const user = await this.createUser(username, password);
    return { user, token: this.newSession(user.id) };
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
    if (!user || !(await verifyPassword(typeof oldPassword === 'string' ? oldPassword : '', user.passwordHash)))
      throw new AuthError('A régi jelszó hibás.', 401);
    if (typeof newPassword !== 'string' || newPassword.length < 8) throw new AuthError('A jelszó legalább 8 karakter legyen.');
    if (newPassword.length > 128) throw new AuthError('A jelszó legfeljebb 128 karakter lehet.');
    user.passwordHash = await hashPassword(newPassword);
    const keep = keepToken ? sha256(keepToken) : '';
    this.db.transaction(() => {
      this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(user.passwordHash, userId);
      this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND hash != ?').run(userId, keep);
    })();
  }

  /** The id of the account with this name (the case does not count), or null. */
  userIdOf(username: string): string | null {
    return this.byName.get(username.trim().toLowerCase()) ?? null;
  }

  /** Is this the account's password? (For the actions that ask for it again: deleting the account.) */
  async verifyUserPassword(userId: string, password: unknown): Promise<boolean> {
    const user = this.byId.get(userId);
    return !!user && (await verifyPassword(typeof password === 'string' ? password : '', user.passwordHash));
  }

  /** An admin sets a new password without the old one; every session of the account ends. */
  async adminSetPassword(userId: string, newPassword: string): Promise<void> {
    const user = this.byId.get(userId);
    if (!user) throw new AuthError('Nincs ilyen fiók.', 404);
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) throw new AuthError('A jelszó 8–128 karakter legyen.');
    user.passwordHash = await hashPassword(newPassword);
    this.db.transaction(() => {
      this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(user.passwordHash, userId);
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    })();
  }

  /** Remove the account and its sessions. What belongs to it elsewhere (characters, adventures, roles) is the caller's to clean up first. */
  deleteUser(userId: string): void {
    const user = this.byId.get(userId);
    if (!user) return;
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    })();
    this.byId.delete(userId);
    this.byName.delete(user.usernameLower);
  }

  /** The server's secret for signing image keys (made once, kept in the database). */
  private imageSecret(): string {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'image_secret'").get() as { value: string } | undefined;
    if (row) return row.value;
    const secret = randomBytes(32).toString('hex');
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('image_secret', ?)").run(secret);
    return (this.db.prepare("SELECT value FROM meta WHERE key = 'image_secret'").get() as { value: string }).value;
  }

  private signImageKey(sid: string, exp: number): string {
    return createHmac('sha256', this.imageSecret()).update(`${sid}.${exp}`).digest('hex').slice(0, 32);
  }

  /**
   * A signed, expiring key for the pictures (an <img> cannot send a header, so the key goes in the address). It is not the session
   * token: it opens nothing but pictures, it ends with the session (logout, expiry) and it lapses by itself within two hours. The
   * same key is returned during one hour, so the addresses (and the browser's cache) stay the same for that long.
   */
  imageKey(token: string): { key: string; expiresAt: number } | null {
    if (!this.authenticate(token)) return null;
    const sid = sha256(token).slice(0, 16);
    const expiresAt = (Math.floor(this.now() / HOUR_MS) + 2) * HOUR_MS;
    return { key: `${sid}.${expiresAt}.${this.signImageKey(sid, expiresAt)}`, expiresAt };
  }

  /** The user an image key belongs to; null when it is forged, expired or its session is gone. */
  authenticateImageKey(key: unknown): PublicUser | null {
    if (typeof key !== 'string') return null;
    const m = /^([a-f0-9]{16})\.(\d{10,15})\.([a-f0-9]{32})$/.exec(key);
    if (!m) return null;
    const exp = Number(m[2]);
    if (exp <= this.now()) return null;
    const want = Buffer.from(this.signImageKey(m[1], exp));
    const got = Buffer.from(m[3]);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const s = this.db.prepare("SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE hash LIKE ? || '%'").get(m[1]) as
      { userId: string; expiresAt: number } | undefined;
    return s && s.expiresAt >= this.now() ? this.getUser(s.userId) : null;
  }

  authenticate(token: string): PublicUser | null {
    if (!token) return null;
    const hash = sha256(token);
    const s = this.db.prepare('SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE hash = ?').get(hash) as
      { userId: string; expiresAt: number } | undefined;
    if (!s) return null;
    if (s.expiresAt < this.now()) {
      this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(hash);
      return null;
    }
    return this.getUser(s.userId);
  }

  logout(token: string): void {
    if (token) this.db.prepare('DELETE FROM sessions WHERE hash = ?').run(sha256(token));
  }

  /** Nothing is pending: every change is written when it is made. (Kept so shutdown can treat all stores alike.) */
  flush(): void {}

  private newSession(userId: string): string {
    const token = randomBytes(32).toString('hex');
    // opportunistic cleanup of expired sessions
    const t = this.now();
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
    this.db.prepare('INSERT INTO sessions (hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, t + SESSION_MS);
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
