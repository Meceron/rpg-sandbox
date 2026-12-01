import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sanitizeBasicCharacter } from '@rpg/shared';
import { Accounts } from '../src/accounts';
import { SqliteBook } from '../src/characters';
import { DB_FILE, closeDb, openDb } from '../src/db';
import { Store } from '../src/store';

const count = (db: ReturnType<typeof openDb>, sql: string): number => (db.prepare(sql).get() as { n: number }).n;
const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-db-'));
const done = (dir: string) => {
  closeDb(dir);
  rmSync(dir, { recursive: true, force: true });
};

test('the schema is created and versioned; opening again changes nothing and returns the same handle', () => {
  const dir = tmp();
  try {
    const db = openDb(dir);
    assert.ok(existsSync(path.join(dir, DB_FILE)));
    assert.equal(db.pragma('user_version', { simple: true }), 5);
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    assert.deepEqual(
      tables.filter((t) => !t.startsWith('sqlite_')),
      ['atlas_maps', 'catalog_entries', 'catalog_removed', 'characters', 'meta', 'portraits', 'roles', 'room_parts', 'rooms', 'sessions', 'users'],
    );
    assert.equal(openDb(dir), db, 'one connection per data folder');
    closeDb(dir);
    assert.equal(openDb(dir).pragma('user_version', { simple: true }), 5, 'a reopened database is not migrated again');
  } finally {
    done(dir);
  }
});

test('the old JSON files are imported once: accounts and their sessions, characters, rooms (with the defaults of old rooms); the files stay', async () => {
  const dir = tmp();
  try {
    mkdirSync(path.join(dir, 'rooms'));
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify({
        users: [{ id: 'u1', username: 'Arthas', usernameLower: 'arthas', passwordHash: 'scrypt$aa$bb', createdAt: 5 }],
        sessions: { h1: { userId: 'u1', expiresAt: 9_999_999_999_999 }, orphan: { userId: 'nobody', expiresAt: 1 } },
      }),
    );
    const sheet = sanitizeBasicCharacter({ name: 'Hős' }, { id: 'c1', ownerId: 'u1', rulesetId: 'dnd5e-wow' });
    writeFileSync(path.join(dir, 'characters.json'), JSON.stringify({ characters: { c1: sheet } }));
    // a room saved long ago: no journal, atlas or rolls yet
    writeFileSync(
      path.join(dir, 'rooms', 'OLD00001.json'),
      JSON.stringify({
        code: 'OLD00001',
        name: 'Régi',
        rulesetId: 'dnd5e-wow',
        ownerUserId: 'u1',
        players: {},
        battle: { cols: 4, rows: 4, terrain: {}, tokens: [], combat: { active: false, round: 0, turnTokenId: null } },
        log: [],
        createdAt: 7,
      }),
    );
    writeFileSync(path.join(dir, 'rooms', 'broken.json'), '{ not json');

    const acc = new Accounts(dir);
    assert.equal(acc.userCount(), 1);
    assert.equal(acc.getUser('u1')?.username, 'Arthas');
    assert.equal(count(openDb(dir), 'SELECT COUNT(*) AS n FROM sessions'), 1, 'the session of a user that does not exist is dropped');
    assert.equal(new SqliteBook(dir).get('c1')?.name, 'Hős');
    const room = new Store(dir).get('OLD00001')!;
    assert.equal(room.name, 'Régi');
    assert.deepEqual(room.journal, [], 'the defaults of an old room are filled in');
    assert.ok(room.atlas && room.world && Array.isArray(room.rolls));
    // the second opening does not import again, even when the files changed
    writeFileSync(
      path.join(dir, 'accounts.json'),
      JSON.stringify({ users: [{ id: 'u2', username: 'Late', usernameLower: 'late', passwordHash: 'x', createdAt: 1 }], sessions: {} }),
    );
    closeDb(dir);
    assert.equal(new Accounts(dir).userCount(), 1);
    assert.ok(existsSync(path.join(dir, 'accounts.json')), 'the files are left as the backup of that moment');
  } finally {
    done(dir);
  }
});

test('SqliteBook: put, replace, remove and byOwner, and everything is there after a restart', () => {
  const dir = tmp();
  try {
    const book = new SqliteBook(dir);
    const a = sanitizeBasicCharacter({ name: 'Egy', ext: { x: 1 } }, { id: 'a', ownerId: 'u1', rulesetId: 'dnd5e-wow' });
    const b = sanitizeBasicCharacter({ name: 'Kettő' }, { id: 'b', ownerId: 'u2', rulesetId: 'dicepool-demo' });
    book.put(a);
    book.put(b);
    assert.deepEqual(
      book.byOwner('u1').map((c) => c.id),
      ['a'],
    );
    book.put({ ...a, name: 'Egy (új)' });
    assert.equal(book.get('a')?.name, 'Egy (új)');
    closeDb(dir);
    const again = new SqliteBook(dir);
    assert.equal(again.get('a')?.name, 'Egy (új)');
    assert.deepEqual(again.get('a')?.ext, { x: 1 });
    assert.equal(again.get('b')?.rulesetId, 'dicepool-demo');
    again.remove('a');
    assert.equal(again.get('a'), undefined);
    closeDb(dir);
    assert.equal(new SqliteBook(dir).get('a'), undefined, 'the removal is in the database');
    assert.equal(
      (openDb(dir).prepare('SELECT ruleset_id AS r FROM characters WHERE id = ?').get('b') as { r: string }).r,
      'dicepool-demo',
      'the columns of the row',
    );
  } finally {
    done(dir);
  }
});

test('deleting an account takes its sessions along (the foreign key), and a duplicate name is refused by the database too', async () => {
  const dir = tmp();
  try {
    const acc = new Accounts(dir);
    const { user, token } = await acc.register('Jaina', 'frostbolt99');
    const db = openDb(dir);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM sessions'), 1);
    assert.throws(
      () =>
        db.prepare('INSERT INTO users (id, username, username_lower, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run('u9', 'JAINA', 'jaina', 'x', 1),
      /UNIQUE/,
    );
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    assert.equal(count(db, 'SELECT COUNT(*) AS n FROM sessions'), 0);
    assert.equal(new Accounts(dir).authenticate(token), null);
  } finally {
    done(dir);
  }
});
