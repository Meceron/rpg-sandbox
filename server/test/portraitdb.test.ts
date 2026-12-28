import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sanitizeCharacter } from '@rpg/shared';
import { backupData } from '../src/backup';
import { SqliteBook } from '../src/characters';
import { closeDb, openDb } from '../src/db';
import { deletePortrait, portraitCount, readPortrait, savePortrait } from '../src/portraits';
import { catalogOf } from '../src/rooms';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'rpg-portrait-'));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('a picture is stored under its name with its type, read back byte for byte, replaced, and deleted; unsafe names are never used', () => {
  const dir = tmp();
  try {
    savePortrait(dir, '0123456789abcdef.png', PNG);
    savePortrait(dir, 'fedcba9876543210.webp', Buffer.from('RIFFxxxxWEBP'));
    const png = readPortrait(dir, '0123456789abcdef.png');
    assert.equal(png?.mime, 'image/png');
    assert.ok(png?.data.equals(PNG));
    assert.equal(readPortrait(dir, 'fedcba9876543210.webp')?.mime, 'image/webp');
    assert.equal(readPortrait(dir, 'aaaaaaaaaaaaaaaa.png'), null, 'no such picture');
    for (const bad of ['../x.png', 'x.png', '0123456789abcdef.svg', '0123456789ABCDEF.png', '']) {
      assert.equal(readPortrait(dir, bad), null, bad);
      assert.throws(() => savePortrait(dir, bad, PNG), /bad portrait name/);
    }
    assert.equal(portraitCount(dir), 2);
    // the same name again replaces
    savePortrait(dir, '0123456789abcdef.png', Buffer.from('other'));
    assert.equal(portraitCount(dir), 2);
    assert.equal(readPortrait(dir, '0123456789abcdef.png')?.data.toString(), 'other');
    deletePortrait(dir, '0123456789abcdef.png');
    deletePortrait(dir, 'nincs.png'); // an unsafe name: nothing
    deletePortrait(dir, undefined);
    assert.equal(readPortrait(dir, '0123456789abcdef.png'), null);
    assert.equal(portraitCount(dir), 1);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('removing a character takes its pictures with it, and only its own', () => {
  const dir = tmp();
  try {
    const book = new SqliteBook(dir);
    const make = (id: string, portrait?: string) =>
      sanitizeCharacter({ name: id }, catalogOf('dnd5e-wow'), { id, ownerId: 'u1', rulesetId: 'dnd5e-wow', portrait }, () => 'e');
    savePortrait(dir, '1111111111111111.png', PNG);
    savePortrait(dir, '2222222222222222.png', PNG);
    savePortrait(dir, '3333333333333333.png', PNG);
    book.put({ ...make('a', '1111111111111111.png'), figure: '3333333333333333.png' });
    book.put(make('b', '2222222222222222.png'));
    book.put(make('c'));
    book.remove('c'); // no picture: nothing else goes
    assert.equal(portraitCount(dir), 3);
    book.remove('a');
    assert.equal(readPortrait(dir, '1111111111111111.png'), null);
    assert.equal(readPortrait(dir, '3333333333333333.png'), null);
    assert.ok(readPortrait(dir, '2222222222222222.png'));
    book.remove('nincs-ilyen');
    assert.equal(portraitCount(dir), 1);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the first opening of a database next to an old portraits folder copies the pictures characters still use, once; the files stay', () => {
  const dir = tmp();
  try {
    // an old data folder: a database with characters, and the files
    const db = openDb(dir);
    db.prepare("DELETE FROM meta WHERE key = 'portraits_imported'").run();
    const put = (id: string, portrait?: string) =>
      db
        .prepare('INSERT INTO characters (id, owner_id, ruleset_id, name, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, 'u1', 'dnd5e-wow', id, JSON.stringify({ id, portrait }), 1);
    put('a', '1111111111111111.png');
    put('b', '2222222222222222.webp');
    put('c'); // no picture
    mkdirSync(path.join(dir, 'portraits'));
    const file = (name: string, bytes: Buffer) => writeFileSync(path.join(dir, 'portraits', name), bytes);
    file('1111111111111111.png', PNG);
    file('2222222222222222.webp', Buffer.from('RIFFxxxxWEBP'));
    file('3333333333333333.png', PNG); // belongs to no character any more: an orphan
    file('notes.txt', Buffer.from('not a picture'));
    closeDb(dir);

    const again = openDb(dir);
    assert.equal(portraitCount(dir), 2, 'only the pictures that are in use');
    assert.ok(readPortrait(dir, '1111111111111111.png')?.data.equals(PNG));
    assert.equal(readPortrait(dir, '2222222222222222.webp')?.mime, 'image/webp');
    assert.equal(readPortrait(dir, '3333333333333333.png'), null, 'an orphan is not copied');
    assert.ok(existsSync(path.join(dir, 'portraits', '3333333333333333.png')), 'the files stay');
    assert.ok(again.prepare("SELECT value FROM meta WHERE key = 'portraits_imported'").get(), 'a flag says it happened');

    // not again: a picture deleted since is not brought back by the next opening
    deletePortrait(dir, '1111111111111111.png');
    closeDb(dir);
    openDb(dir);
    assert.equal(readPortrait(dir, '1111111111111111.png'), null);
    assert.equal(portraitCount(dir), 1);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the pictures are in the database backup, and no portraits folder is made any more', () => {
  const dir = tmp();
  try {
    savePortrait(dir, '4444444444444444.png', PNG);
    const r = backupData(dir, { now: new Date('2026-12-01T10:00:00Z') });
    assert.ok(!existsSync(path.join(dir, 'portraits')), 'no folder is made');
    closeDb(dir);
    const snapshot = openDb(r.dir); // the backup folder holds hexa.db: a copy of the whole database
    assert.deepEqual(snapshot.prepare('SELECT file, mime FROM portraits').all(), [{ file: '4444444444444444.png', mime: 'image/png' }]);
    closeDb(r.dir);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
