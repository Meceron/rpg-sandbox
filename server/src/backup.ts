// Backups of the data folder: a dated copy of the JSON documents (rooms, accounts, characters, atlases ...) and, when asked,
// of the pictures too. The server makes one when it starts (if the newest is older than a day) and then checks every few hours;
// `npm run backup -w server` makes one by hand. Restoring is copying a dated folder's content back into DATA_DIR (see the README).
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { DB_FILE, openDb } from './db';

/** The documents that are still JSON files (small, vital); the pictures are listed apart. */
const DOCUMENTS = ['roles.json', 'world-catalog.json', 'atlas.json'];
/** The data of the time before the database: only copied when there is no database (otherwise they are an old, stale copy). */
const LEGACY = ['rooms', 'accounts.json', 'characters.json'];
const PICTURES = ['uploads', 'portraits', 'atlas', 'catalog-images'];

export interface BackupOptions {
  /** How many dated backups to keep (the newest). */
  keep?: number;
  /** Also copy the pictures (uploads, portraits, atlas and catalog images). */
  images?: boolean;
  now?: Date;
}

export const BACKUPS_DIR = 'backups';

const stamp = (d: Date): string => d.toISOString().slice(0, 16).replace('T', '-').replace(':', '');

/** The dated folders under DATA_DIR/backups, oldest first. */
export function listBackups(dataDir: string): string[] {
  const dir = path.join(dataDir, BACKUPS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}-\d{4}$/.test(n)).sort();
}

/** Copy the data into a new dated folder (written aside and renamed, so a half backup never looks finished) and prune the old ones. */
export function backupData(dataDir: string, opts: BackupOptions = {}): { dir: string; copied: string[]; removed: string[] } {
  const keep = Math.max(1, opts.keep ?? 7);
  const name = stamp(opts.now ?? new Date());
  const root = path.join(dataDir, BACKUPS_DIR);
  const final = path.join(root, name);
  const tmp = path.join(root, `${name}.tmp`);
  mkdirSync(root, { recursive: true });
  rmSync(tmp, { recursive: true, force: true });
  rmSync(final, { recursive: true, force: true }); // two backups in one minute: the newer wins
  mkdirSync(tmp, { recursive: true });
  const copied: string[] = [];
  const copy = (rel: string) => {
    const from = path.join(dataDir, rel);
    if (!existsSync(from)) return;
    cpSync(from, path.join(tmp, rel), { recursive: true });
    copied.push(rel);
  };
  // the database: a consistent snapshot made by SQLite itself (safe while the server writes), not a copy of the file
  if (existsSync(path.join(dataDir, DB_FILE))) {
    const target = path.join(tmp, DB_FILE);
    openDb(dataDir).exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    copied.push(DB_FILE);
  } else {
    for (const rel of LEGACY) copy(rel);
  }
  for (const rel of DOCUMENTS) copy(rel);
  // the atlases of the other worlds: their documents always, their pictures with the rest
  const worlds = path.join(dataDir, 'worlds');
  if (existsSync(worlds))
    for (const w of readdirSync(worlds)) {
      if (statSync(path.join(worlds, w)).isDirectory()) copy(path.join('worlds', w, 'atlas.json'));
    }
  if (opts.images) {
    for (const rel of PICTURES) copy(rel);
    if (existsSync(worlds)) for (const w of readdirSync(worlds)) copy(path.join('worlds', w, 'atlas'));
  }
  renameSync(tmp, final);
  const all = listBackups(dataDir);
  const removed = all.slice(0, Math.max(0, all.length - keep));
  for (const old of removed) rmSync(path.join(root, old), { recursive: true, force: true });
  rmSync(path.join(root, `${name}.tmp`), { recursive: true, force: true });
  return { dir: final, copied, removed };
}

/** True when there is no backup yet, or the newest is older than `maxAgeHours`. */
export function backupDue(dataDir: string, maxAgeHours = 24, now = new Date()): boolean {
  const last = listBackups(dataDir).at(-1);
  if (!last) return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})$/.exec(last)!;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return now.getTime() - at >= maxAgeHours * 3600_000;
}
