import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { offsetToAxial } from '@rpg/shared';
import { closeDb, openDb } from '../src/db';
import { ROOM_PARTS, joinRoom, splitRoom } from '../src/roomparts';
import { type Actor, createRoom, handleMessage } from '../src/rooms';
import { Store } from '../src/store';

const dm: Actor = { role: 'dm', playerId: null };
const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-parts-'));
const done = (dir: string) => {
  closeDb(dir);
  rmSync(dir, { recursive: true, force: true });
};

/** A room with something in every part. */
function rich() {
  const room = createRoom('PARTS001', 'Sok minden', 'dnd5e-wow', 'u-dm');
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Ork', kind: 'npc', hp: 15, maxHp: 15, ac: 13, speed: 30, ...offsetToAxial(5, 5) } });
  handleMessage(room, dm, {
    type: 'paint',
    cells: [
      { ...offsetToAxial(3, 3), terrain: 'wall' },
      { ...offsetToAxial(4, 3), terrain: 'lockeddoor' },
    ],
  });
  handleMessage(room, dm, { type: 'setFog', enabled: true, visionFt: 40 });
  handleMessage(room, dm, { type: 'shareJournal', title: 'Cím', text: 'Szöveg' });
  handleMessage(room, dm, {
    type: 'saveAdventure',
    adventure: {
      title: 'T',
      backstory: 'B',
      currentSceneId: null,
      scenes: [{ id: 's1', title: 'J', story: '', readAloud: '', hints: [], encounters: [], loot: [], done: false }],
    } as never,
  });
  handleMessage(room, dm, { type: 'roll', expr: '1d20' });
  room.players['u-p'] = { id: 'u-p', userId: 'u-p', name: 'Játékos' };
  room.banned = [{ id: 'u-x', name: 'X' }];
  (room as unknown as Record<string, unknown>).someFutureField = { keep: 'me' }; // a field no part knows about
  return room;
}

test('a room cut into parts and put together again is the same room, unknown fields included', () => {
  const room = rich();
  const parts = splitRoom(room);
  assert.deepEqual(Object.keys(parts), [...ROOM_PARTS]);
  const back = joinRoom(parts);
  assert.deepEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(room)));
  assert.deepEqual((back as unknown as Record<string, unknown>).someFutureField, { keep: 'me' }, 'the core part carries what no other part takes');
  // the parts are what they say
  assert.match(parts.terrain, /lockeddoor/);
  assert.ok(!parts.core.includes('lockeddoor') && !parts.core.includes('Ork'), 'the terrain and the tokens are not in the core');
  assert.match(parts.tokens, /Ork/);
  assert.match(parts.adventure, /Szöveg/);
});

test('the store writes only the parts that changed', () => {
  const dir = tmp();
  try {
    const store = new Store(dir);
    const room = rich();
    store.put(room);
    assert.deepEqual(store.dirtyParts(room.code), [...ROOM_PARTS], 'a new room: everything');
    store.flush();
    assert.deepEqual(store.dirtyParts(room.code), []);

    const db = openDb(dir);
    const rowOf = (part: string) => (db.prepare('SELECT data FROM room_parts WHERE code = ? AND part = ?').get(room.code, part) as { data: string }).data;
    const terrainBefore = rowOf('terrain');

    // a token moves: the tokens (and, with fog on, the fog and the log) change, the terrain, the adventure and the world do not
    const ork = room.battle.tokens[0];
    handleMessage(room, dm, { type: 'moveToken', id: ork.id, ...offsetToAxial(6, 5) });
    const dirty = store.dirtyParts(room.code);
    assert.ok(dirty.includes('tokens'));
    for (const stable of ['terrain', 'adventure', 'world', 'grid']) assert.ok(!dirty.includes(stable as never), `${stable} was not touched`);
    store.touch(room);
    store.flush();
    assert.equal(rowOf('terrain'), terrainBefore);
    assert.match(rowOf('tokens'), new RegExp(`"q":${ork.q}`));

    // a scene is edited: only the adventure part
    room.adventure.title = 'Új cím';
    assert.deepEqual(store.dirtyParts(room.code), ['adventure']);
    store.touch(room);
    store.flush();

    // a restart finds the same room, and does not rewrite anything it just read
    closeDb(dir);
    const again = new Store(dir);
    const back = again.get(room.code)!;
    assert.deepEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(room)));
    assert.deepEqual(again.dirtyParts(room.code), []);
    assert.equal(
      (openDb(dir).prepare('SELECT data FROM rooms WHERE code = ?').get(room.code) as { data: string }).data,
      '',
      'the old whole-document column is empty',
    );

    // deleting the room takes its parts along
    assert.equal(again.delete(room.code), true);
    assert.equal((openDb(dir).prepare('SELECT COUNT(*) AS n FROM room_parts WHERE code = ?').get(room.code) as { n: number }).n, 0);
  } finally {
    done(dir);
  }
});

test('the migration cuts the old whole-document rooms into parts, and a whole-document row is still read', () => {
  const dir = tmp();
  try {
    const room = rich();
    const db = openDb(dir);
    // go back to how it was before: version 2, the whole room in rooms.data, no parts table
    db.exec('DROP TABLE room_parts');
    db.exec('ALTER TABLE users DROP COLUMN email'); // (the column of step 4 did not exist then either)
    db.pragma('user_version = 2');
    db.prepare('INSERT INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      room.code,
      'u-dm',
      room.name,
      room.rulesetId,
      room.worldId ?? null,
      1,
      1,
      JSON.stringify(room),
    );
    closeDb(dir);

    const migrated = openDb(dir); // runs step 3
    assert.equal(migrated.pragma('user_version', { simple: true }), 5);
    assert.equal((migrated.prepare('SELECT COUNT(*) AS n FROM room_parts WHERE code = ?').get(room.code) as { n: number }).n, ROOM_PARTS.length);
    assert.equal((migrated.prepare('SELECT data FROM rooms WHERE code = ?').get(room.code) as { data: string }).data, '');
    closeDb(dir);
    const store = new Store(dir);
    assert.deepEqual(JSON.parse(JSON.stringify(store.get(room.code))), JSON.parse(JSON.stringify(room)), 'nothing was lost in the cutting');
    assert.deepEqual(store.dirtyParts(room.code), [], 'and the parts on disk are exactly what a save would write');

    // a whole-document row without parts (an import of an old JSON file) is read, and the next save moves it into parts
    const db2 = openDb(dir);
    const old = createRoom('OLDJSON1', 'Régi', 'dnd5e-wow', 'u-dm');
    db2
      .prepare('INSERT INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(old.code, 'u-dm', old.name, old.rulesetId, null, 1, 1, JSON.stringify(old));
    closeDb(dir);
    const again = new Store(dir);
    assert.equal(again.get('OLDJSON1')?.name, 'Régi');
    again.touch(again.get('OLDJSON1')!);
    again.flush();
    assert.equal((openDb(dir).prepare('SELECT COUNT(*) AS n FROM room_parts WHERE code = ?').get('OLDJSON1') as { n: number }).n, ROOM_PARTS.length);
  } finally {
    done(dir);
  }
});
