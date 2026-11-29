// The database: one SQLite file (DATA_DIR/hexa.db) for the accounts, the characters and the adventures. The rest of the data
// (the world catalog, the atlases, the roles) are documents that editors change rarely and stay JSON files for now.
//
// SQLite runs inside the server (no second service to run), writes are transactional (a crash never leaves half a save) and the
// file is one thing to back up. WAL mode lets a backup read while the server writes.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

export const DB_FILE = 'hexa.db';

/** Schema versions, applied in order; the number reached is kept in PRAGMA user_version. Never edit a released step: add one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE characters (
    id TEXT PRIMARY KEY,
    owner_id TEXT,
    ruleset_id TEXT NOT NULL,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX characters_owner ON characters(owner_id);
  CREATE TABLE rooms (
    code TEXT PRIMARY KEY,
    owner_user_id TEXT,
    name TEXT NOT NULL,
    ruleset_id TEXT NOT NULL,
    world_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX rooms_owner ON rooms(owner_user_id);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
];

const handles = new Map<string, Db>();

/** Open (or return the already open) database of a data folder and bring its schema up to date. */
export function openDb(dataDir: string): Db {
  const file = path.resolve(dataDir, DB_FILE);
  const known = handles.get(file);
  if (known?.open) return known;
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true }) as number;
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  handles.set(file, db);
  importLegacyJson(db, dataDir);
  return db;
}

/** Close the database of a data folder (shutdown, tests). */
export function closeDb(dataDir: string): void {
  const file = path.resolve(dataDir, DB_FILE);
  handles.get(file)?.close();
  handles.delete(file);
}

const meta = (db: Db, key: string): string | undefined => (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value;

/**
 * The data used to live in JSON files (accounts.json, characters.json, rooms/*.json). The first time the database is opened next
 * to them they are copied in, once (a flag in `meta`). The files stay where they are: they are the backup of that moment and are
 * never read again.
 */
function importLegacyJson(db: Db, dataDir: string): void {
  if (meta(db, 'json_imported')) return;
  const read = (rel: string): any => {
    const f = path.join(dataDir, rel);
    if (!existsSync(f)) return null;
    try {
      return JSON.parse(readFileSync(f, 'utf8'));
    } catch (e) {
      console.warn(`[db] ${rel} nem olvasható, kihagyva:`, (e as Error).message);
      return null;
    }
  };
  const counts = { users: 0, sessions: 0, characters: 0, rooms: 0 };
  db.transaction(() => {
    const accounts = read('accounts.json');
    for (const u of accounts?.users ?? []) {
      db.prepare('INSERT OR IGNORE INTO users (id, username, username_lower, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(u.id, u.username, u.usernameLower ?? String(u.username).toLowerCase(), u.passwordHash, u.createdAt ?? Date.now());
      counts.users++;
    }
    for (const [hash, s] of Object.entries<any>(accounts?.sessions ?? {})) {
      const ok = db.prepare('INSERT OR IGNORE INTO sessions (hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE id = ?').run(hash, s.expiresAt, s.userId);
      counts.sessions += ok.changes;
    }
    const chars = read('characters.json');
    for (const c of Object.values<any>(chars?.characters ?? {})) {
      db.prepare('INSERT OR IGNORE INTO characters (id, owner_id, ruleset_id, name, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(c.id, c.ownerId ?? null, c.rulesetId, c.name, JSON.stringify(c), Date.now());
      counts.characters++;
    }
    const dir = path.join(dataDir, 'rooms');
    if (existsSync(dir))
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
        const r = read(path.join('rooms', f));
        if (!r?.code) continue;
        db.prepare('INSERT OR IGNORE INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(r.code, r.ownerUserId ?? null, r.name ?? '', r.rulesetId ?? 'dnd5e-wow', r.worldId ?? null, r.createdAt ?? Date.now(), Date.now(), JSON.stringify(r));
        counts.rooms++;
      }
    db.prepare("INSERT INTO meta (key, value) VALUES ('json_imported', ?)").run(new Date().toISOString());
  })();
  if (counts.users || counts.characters || counts.rooms) console.log(`[db] a JSON-fájlok átvéve: ${counts.users} fiók, ${counts.sessions} munkamenet, ${counts.characters} karakter, ${counts.rooms} szoba`);
}
