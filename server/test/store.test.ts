import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { closeDb, openDb } from '../src/db';
import { createRoom } from '../src/rooms';
import { Store } from '../src/store';

test('Store: rooms are rows of the database; delete removes the row and a pending save cannot bring it back; a restart finds the rest', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-store-'));
  try {
    const store = new Store(dir);
    const db = openDb(dir);
    const keep = createRoom('KEEP01', 'Marad', 'dnd5e-wow', 'u1');
    const gone = createRoom('GONE01', 'Törlődik', 'dnd5e-wow', 'u1');
    store.put(keep);
    store.put(gone);
    store.flush();
    const row = (c: string) =>
      db.prepare('SELECT code, owner_user_id AS owner, name, ruleset_id AS ruleset, world_id AS world FROM rooms WHERE code = ?').get(c) as
        Record<string, string> | undefined;
    assert.deepEqual(row('GONE01'), { code: 'GONE01', owner: 'u1', name: 'Törlődik', ruleset: 'dnd5e-wow', world: 'azeroth' }, 'the columns that find a room');
    store.touch(gone); // a save is waiting
    assert.equal(store.delete('gone01'), true, 'the code is case-insensitive');
    assert.equal(store.get('GONE01'), undefined);
    assert.equal(row('GONE01'), undefined);
    await new Promise((r) => setTimeout(r, 700)); // longer than the save delay: nothing writes it back
    assert.equal(row('GONE01'), undefined);
    assert.equal(store.delete('GONE01'), false, 'deleting twice is harmless');
    closeDb(dir);
    const again = new Store(dir); // a restart: the rooms are read back from the database
    assert.equal(again.get('GONE01'), undefined);
    assert.equal(again.get('KEEP01')?.name, 'Marad');
    // a change is saved: a renamed room is the same row
    again.get('KEEP01')!.name = 'Átnevezve';
    again.touch(again.get('KEEP01')!);
    again.flush();
    closeDb(dir);
    assert.equal(new Store(dir).get('KEEP01')?.name, 'Átnevezve');
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
