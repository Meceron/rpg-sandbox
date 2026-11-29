import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRoom } from '../src/rooms';
import { Store } from '../src/store';

test('Store.delete: the room is gone from memory and disk, a pending save cannot bring it back, and a reload does not find it', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-store-'));
  const store = new Store(dir);
  const keep = createRoom('KEEP01', 'Marad', 'dnd5e-wow', 'u1');
  const gone = createRoom('GONE01', 'Törlődik', 'dnd5e-wow', 'u1');
  store.put(keep);
  store.put(gone);
  store.flush();
  const file = (c: string) => path.join(dir, 'rooms', `${c}.json`);
  assert.ok(existsSync(file('GONE01')));
  store.touch(gone); // a save is waiting
  assert.equal(store.delete('gone01'), true, 'the code is case-insensitive');
  assert.equal(store.get('GONE01'), undefined);
  assert.equal(existsSync(file('GONE01')), false);
  await new Promise((r) => setTimeout(r, 700)); // longer than the save delay: nothing writes it back
  assert.equal(existsSync(file('GONE01')), false);
  assert.equal(store.delete('GONE01'), false, 'deleting twice is harmless');
  assert.equal(new Store(dir).get('GONE01'), undefined, 'a restart does not find it');
  assert.ok(new Store(dir).get('KEEP01'), 'the other room is untouched');
});
