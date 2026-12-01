// The pictures of the characters: rows of the `portraits` table (the image bytes and their type), named by the random file name the
// character carries (see images.ts: hex + extension). A backup of the database holds them.
import { openDb } from './db';
import { MIME_BY_EXT, isSafeImageName } from './images';

/** Store a picture under its name (a name the server made: see isSafeImageName). */
export function savePortrait(dataDir: string, file: string, data: Buffer): void {
  if (!isSafeImageName(file)) throw new Error('bad portrait name');
  const mime = MIME_BY_EXT[file.split('.')[1]];
  openDb(dataDir).prepare('INSERT OR REPLACE INTO portraits (file, mime, data, created_at) VALUES (?, ?, ?, ?)').run(file, mime, data, Date.now());
}

/** The picture, or null (no such name, or an unsafe one). */
export function readPortrait(dataDir: string, file: string): { mime: string; data: Buffer } | null {
  if (!isSafeImageName(file)) return null;
  const row = openDb(dataDir).prepare('SELECT mime, data FROM portraits WHERE file = ?').get(file) as { mime: string; data: Buffer } | undefined;
  return row ?? null;
}

export function deletePortrait(dataDir: string, file: string | undefined): void {
  if (file && isSafeImageName(file)) openDb(dataDir).prepare('DELETE FROM portraits WHERE file = ?').run(file);
}

/** How many pictures are stored (for the log and the tests). */
export function portraitCount(dataDir: string): number {
  return (openDb(dataDir).prepare('SELECT COUNT(*) AS n FROM portraits').get() as { n: number }).n;
}
