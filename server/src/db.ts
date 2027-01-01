// The database: one SQLite file (DATA_DIR/hexa.db) for the accounts, the characters, the adventures (in parts, see roomparts.ts), the atlases of the worlds,
// what world editors changed in the catalog, and the account roles. Only the pictures stay files (next to the database).
//
// SQLite runs inside the server (no second service to run), writes are transactional (a crash never leaves half a save) and the
// file is one thing to back up. WAL mode lets a backup read while the server writes.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ROOM_PARTS, type RoomPart } from './roomparts';

export type Db = Database.Database;

export const DB_FILE = 'hexa.db';

/** Schema versions, applied in order; the number reached is kept in PRAGMA user_version. Never edit a released step: add one. */
/** A step is SQL, or a function when the data has to be reshaped in code (it runs in the same transaction). */
const MIGRATIONS: (string | ((db: Db) => void))[] = [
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
  // 2: the atlases (one row per map, so a change rewrites a map, not the whole world), the editors' catalog changes, the roles
  `
  CREATE TABLE atlas_maps (
    world_id TEXT NOT NULL,
    id TEXT NOT NULL,
    position INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (world_id, id)
  );
  CREATE TABLE catalog_entries (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  );
  CREATE TABLE catalog_removed (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  );
  CREATE TABLE roles (
    role TEXT NOT NULL,
    username_lower TEXT NOT NULL,
    PRIMARY KEY (role, username_lower)
  );
  `,
  // 3: an adventure is a handful of parts (room_parts), not one document; the old rooms.data is cut up and emptied
  (db) => {
    db.exec(`
    CREATE TABLE room_parts (
      code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      part TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (code, part)
    );
    `);
    const put = db.prepare('INSERT OR REPLACE INTO room_parts (code, part, data) VALUES (?, ?, ?)');
    for (const row of db.prepare("SELECT code, data FROM rooms WHERE data != ''").all() as { code: string; data: string }[]) {
      try {
        const parts = splitJson(JSON.parse(row.data));
        for (const p of ROOM_PARTS) put.run(row.code, p, parts[p]);
        db.prepare("UPDATE rooms SET data = '' WHERE code = ?").run(row.code);
      } catch (e) {
        // a row that cannot be cut up stays as it is: the store still reads such a row whole
        console.warn(`[db] a(z) ${row.code} szoba nem bontható részekre, egyben marad:`, (e as Error).message);
      }
    }
  },
  // 4: the e-mail address of an account (the person may give one; nothing is checked by sending a mail yet: see accounts.ts)
  `ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';`,
  // 5: the pictures of the characters live in the database (a backup of the database holds them; no orphan files)
  `CREATE TABLE IF NOT EXISTS portraits (
    file TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    created_at INTEGER NOT NULL
  );`,
];

/** Cut a room document (as loaded from JSON) into the text of its parts. Old rooms may lack some fields: those become empty parts. */
function splitJson(room: any): Record<RoomPart, string> {
  if (!room?.code) throw new Error('nincs kódja');
  const { adventure, journal, world, battle = {}, log, rolls, places, ...core } = room;
  const { terrain, fog, tokens, combat, zones, ...grid } = battle;
  return {
    core: JSON.stringify(core),
    adventure: JSON.stringify({ adventure, journal }),
    world: JSON.stringify(world),
    grid: JSON.stringify(grid),
    terrain: JSON.stringify(terrain ?? {}),
    fog: JSON.stringify(fog ?? null),
    tokens: JSON.stringify({ tokens: tokens ?? [], combat, zones: zones ?? null }),
    log: JSON.stringify({ log: log ?? [], rolls }),
    places: JSON.stringify(places ?? null),
  };
}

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
      const step = MIGRATIONS[v];
      if (typeof step === 'string') db.exec(step);
      else step(db);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  handles.set(file, db);
  importLegacyJson(db, dataDir);
  importLegacyDocuments(db, dataDir);
  importPortraitFiles(db, dataDir);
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
      db.prepare('INSERT OR IGNORE INTO users (id, username, username_lower, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
        u.id,
        u.username,
        u.usernameLower ?? String(u.username).toLowerCase(),
        u.passwordHash,
        u.createdAt ?? Date.now(),
      );
      counts.users++;
    }
    for (const [hash, s] of Object.entries<any>(accounts?.sessions ?? {})) {
      const ok = db
        .prepare('INSERT OR IGNORE INTO sessions (hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE id = ?')
        .run(hash, s.expiresAt, s.userId);
      counts.sessions += ok.changes;
    }
    const chars = read('characters.json');
    for (const c of Object.values<any>(chars?.characters ?? {})) {
      db.prepare('INSERT OR IGNORE INTO characters (id, owner_id, ruleset_id, name, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        c.id,
        c.ownerId ?? null,
        c.rulesetId,
        c.name,
        JSON.stringify(c),
        Date.now(),
      );
      counts.characters++;
    }
    const dir = path.join(dataDir, 'rooms');
    if (existsSync(dir))
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
        const r = read(path.join('rooms', f));
        if (!r?.code) continue;
        db.prepare(
          'INSERT OR IGNORE INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          r.code,
          r.ownerUserId ?? null,
          r.name ?? '',
          r.rulesetId ?? 'dnd5e-wow',
          r.worldId ?? null,
          r.createdAt ?? Date.now(),
          Date.now(),
          JSON.stringify(r),
        );
        counts.rooms++;
      }
    db.prepare("INSERT INTO meta (key, value) VALUES ('json_imported', ?)").run(new Date().toISOString());
  })();
  if (counts.users || counts.characters || counts.rooms)
    console.log(`[db] a JSON-fájlok átvéve: ${counts.users} fiók, ${counts.sessions} munkamenet, ${counts.characters} karakter, ${counts.rooms} szoba`);
}

const PORTRAIT_FILE = /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/;
const PORTRAIT_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/**
 * The pictures of the characters used to be files in DATA_DIR/portraits. The first time the database is opened next to them, the ones a
 * character still uses are copied into the `portraits` table, once (a flag in `meta`). The files stay where they are (a backup of that
 * moment, never read again): the folder can be deleted by hand. Files no character points to (left over from deleted characters) are not copied.
 */
function importPortraitFiles(db: Db, dataDir: string): void {
  if (meta(db, 'portraits_imported')) return;
  const dir = path.join(dataDir, 'portraits');
  let copied = 0;
  let skipped = 0;
  db.transaction(() => {
    if (existsSync(dir)) {
      const used = new Set<string>();
      for (const row of db.prepare('SELECT data FROM characters').all() as { data: string }[]) {
        try {
          const file = (JSON.parse(row.data) as { portrait?: unknown }).portrait;
          if (typeof file === 'string') used.add(file);
        } catch {
          /* a character that cannot be read has no picture to keep */
        }
      }
      for (const file of readdirSync(dir)) {
        if (!PORTRAIT_FILE.test(file)) continue;
        if (!used.has(file)) {
          skipped++;
          continue;
        }
        db.prepare('INSERT OR IGNORE INTO portraits (file, mime, data, created_at) VALUES (?, ?, ?, ?)').run(
          file,
          PORTRAIT_MIME[file.split('.')[1]],
          readFileSync(path.join(dir, file)),
          Date.now(),
        );
        copied++;
      }
    }
    db.prepare("INSERT INTO meta (key, value) VALUES ('portraits_imported', ?)").run(new Date().toISOString());
  })();
  if (copied || skipped)
    console.log(`[db] a karakterképek átvéve az adatbázisba: ${copied} kép${skipped ? `, ${skipped} árva fájl kihagyva` : ''} (a portraits mappa törölhető)`);
}

/**
 * The atlases (atlas.json = the default world, worlds/<id>/atlas.json), the editors' catalog changes (world-catalog.json) and the
 * roles (roles.json) used to be JSON files. Copied in once, like the first import; the files stay as the backup of that moment.
 */
function importLegacyDocuments(db: Db, dataDir: string): void {
  if (meta(db, 'documents_imported')) return;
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
  const counts = { maps: 0, entries: 0, roles: 0 };
  db.transaction(() => {
    const atlas = (world: string, doc: any) => {
      (doc?.maps ?? []).forEach((m: any, i: number) => {
        if (!m?.id) return;
        db.prepare('INSERT OR IGNORE INTO atlas_maps (world_id, id, position, data) VALUES (?, ?, ?, ?)').run(world, String(m.id), i, JSON.stringify(m));
        counts.maps++;
      });
    };
    atlas('azeroth', read('atlas.json'));
    const worlds = path.join(dataDir, 'worlds');
    if (existsSync(worlds)) for (const w of readdirSync(worlds)) atlas(w, read(path.join('worlds', w, 'atlas.json')));

    const wc = read('world-catalog.json');
    for (const kind of ['items', 'monsters'] as const) {
      for (const e of wc?.[kind] ?? []) {
        if (!e?.id) continue;
        db.prepare('INSERT OR IGNORE INTO catalog_entries (kind, id, data) VALUES (?, ?, ?)').run(kind, String(e.id), JSON.stringify(e));
        counts.entries++;
      }
      for (const id of wc?.removed?.[kind] ?? []) db.prepare('INSERT OR IGNORE INTO catalog_removed (kind, id) VALUES (?, ?)').run(kind, String(id));
    }

    for (const [role, names] of Object.entries<any>(read('roles.json') ?? {})) {
      for (const n of Array.isArray(names) ? names : []) {
        db.prepare('INSERT OR IGNORE INTO roles (role, username_lower) VALUES (?, ?)').run(role, String(n).toLowerCase());
        counts.roles++;
      }
    }
    db.prepare("INSERT INTO meta (key, value) VALUES ('documents_imported', ?)").run(new Date().toISOString());
  })();
  if (counts.maps || counts.entries || counts.roles)
    console.log(`[db] az atlasz, a katalógus-módosítások és a szerepek átvéve: ${counts.maps} térkép, ${counts.entries} bejegyzés, ${counts.roles} szerep`);
}
