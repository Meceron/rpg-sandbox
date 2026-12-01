import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BACKUPS_DIR, backupData, backupDue, listBackups } from '../src/backup';

function dataDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-backup-'));
  const put = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  };
  put('rooms/AAAA1111.json', '{"code":"AAAA1111"}');
  put('accounts.json', '{"users":[]}');
  put('characters.json', '[]');
  put('worlds/sandbox/atlas.json', '{"maps":[]}');
  put('uploads/AAAA1111/pic.webp', 'IMAGE');
  put('portraits/p.png', 'OLD PORTRAIT FILE'); // an old file: not copied any more (the pictures of characters are in the database)
  put('import-cache/big.json', 'NOT BACKED UP'); // downloaded books: can be fetched again
  return { dir, put };
}

test("backupData: a dated copy of the documents (rooms, accounts, characters, other worlds' atlases), not the pictures or the cache", () => {
  const { dir } = dataDir();
  const r = backupData(dir, { now: new Date('2026-11-29T18:30:00Z') });
  assert.equal(path.basename(r.dir), '2026-11-29-1830');
  assert.equal(readFileSync(path.join(r.dir, 'rooms/AAAA1111.json'), 'utf8'), '{"code":"AAAA1111"}');
  assert.ok(existsSync(path.join(r.dir, 'accounts.json')) && existsSync(path.join(r.dir, 'characters.json')));
  assert.ok(existsSync(path.join(r.dir, 'worlds/sandbox/atlas.json')));
  assert.ok(!existsSync(path.join(r.dir, 'uploads')), 'pictures only on request');
  assert.ok(!existsSync(path.join(r.dir, 'import-cache')));
  assert.ok(!existsSync(path.join(r.dir, 'roles.json')), 'a document that does not exist is skipped, not an error');
  assert.deepEqual(listBackups(dir), ['2026-11-29-1830']);
});

test('backupData: with images; a backup never copies the backups; two in a minute leave one; the oldest are pruned', () => {
  const { dir } = dataDir();
  const first = backupData(dir, { images: true, now: new Date('2026-11-27T10:00:00Z'), keep: 2 });
  assert.equal(readFileSync(path.join(first.dir, 'uploads/AAAA1111/pic.webp'), 'utf8'), 'IMAGE');
  assert.ok(!existsSync(path.join(first.dir, 'portraits')), 'the pictures of characters are in the database snapshot, not copied as files');
  backupData(dir, { now: new Date('2026-11-28T10:00:00Z'), keep: 2 });
  backupData(dir, { now: new Date('2026-11-28T10:00:30Z'), keep: 2 }); // the same minute: replaces
  assert.deepEqual(listBackups(dir), ['2026-11-27-1000', '2026-11-28-1000']);
  const third = backupData(dir, { now: new Date('2026-11-29T10:00:00Z'), keep: 2 });
  assert.deepEqual(third.removed, ['2026-11-27-1000']);
  assert.deepEqual(listBackups(dir), ['2026-11-28-1000', '2026-11-29-1000']);
  assert.ok(!existsSync(path.join(third.dir, BACKUPS_DIR)), 'no backup inside a backup');
  assert.ok(!existsSync(path.join(dir, BACKUPS_DIR, '2026-11-29-1000.tmp')), 'no half-written leftovers');
});

test('backupDue: no backup yet, or the newest is older than the age', () => {
  const { dir } = dataDir();
  assert.equal(backupDue(dir, 24, new Date('2026-11-29T12:00:00Z')), true);
  backupData(dir, { now: new Date('2026-11-29T10:00:00Z') });
  assert.equal(backupDue(dir, 24, new Date('2026-11-29T12:00:00Z')), false, 'two hours old');
  assert.equal(backupDue(dir, 24, new Date('2026-11-30T10:00:00Z')), true, 'a day old');
});

test('backupData with a database: a consistent snapshot of hexa.db (not the stale JSON files), restorable as it is', async () => {
  const { dir } = dataDir(); // it has the old JSON files, as a data folder from before the database
  const { openDb: open, closeDb: close } = await import('../src/db');
  const db = open(dir); // imports them
  db.prepare("INSERT INTO meta (key, value) VALUES ('probe', ?)").run('written after the import');
  try {
    const r = backupData(dir, { now: new Date('2026-11-29T20:00:00Z') });
    assert.ok(r.copied.includes('hexa.db'));
    assert.ok(
      !existsSync(path.join(r.dir, 'rooms')) && !existsSync(path.join(r.dir, 'accounts.json')),
      'the old JSON files are not in the backup of a database',
    );
    close(dir);
    const copy = new (await import('better-sqlite3')).default(path.join(r.dir, 'hexa.db'), { readonly: true });
    assert.equal((copy.prepare("SELECT value FROM meta WHERE key = 'probe'").get() as { value: string }).value, 'written after the import');
    assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM rooms').get() as { n: number }).n, 1, 'the room that was imported from rooms/AAAA1111.json');
    copy.close();
  } finally {
    close(dir);
  }
});
