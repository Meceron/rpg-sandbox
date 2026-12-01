import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { hexKey, modules, offsetToAxial, parseTerrainRows, sanitizeLocks, sanitizeSceneBattle } from '@rpg/shared';
import '../src/modules';
import { AtlasStore } from '../src/atlas';
import { AdventureFileError, exportAdventure, importAdventure, readAdventureFile } from '../src/adventure-io';
import { closeDb } from '../src/db';
import { uploadsDir } from '../src/images';
import { exportPack, installPack, readPack, removePack } from '../src/packs';
import { type Actor, addMap, createRoom, handleMessage, setAtlas } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 4) => offsetToAxial(col, row);
const key = (col: number, row = 4) => hexKey(at(col, row).q, at(col, row).r);

test('sanitizeLocks keeps a lock only on a locked door inside the grid, clamps the difficulty and trims the key', () => {
  const terrain = parseTerrainRows(['....', '.L.#', '....'], 4, 3);
  const lockedKey = (() => {
    const c = offsetToAxial(1, 1);
    return hexKey(c.q, c.r);
  })();
  const wallKey = (() => {
    const c = offsetToAxial(3, 1);
    return hexKey(c.q, c.r);
  })();
  const out = sanitizeLocks(
    { [lockedKey]: { dc: 99, key: '  Vaskulcs  ' }, [wallKey]: { dc: 12 }, '99,99': { dc: 12 }, 'nem-kulcs': { dc: 12 }, '1,1;x': { dc: 10 } },
    terrain,
    4,
    3,
  );
  assert.deepEqual(out, { [lockedKey]: { dc: 30, key: 'Vaskulcs' } });
  assert.equal(sanitizeLocks({ [lockedKey]: { dc: 3 } }, terrain, 4, 3)![lockedKey].dc, 5);
  assert.deepEqual(sanitizeLocks({ [lockedKey]: { dc: 'abc' } }, terrain, 4, 3), { [lockedKey]: { dc: 15 } }, 'a nonsense difficulty falls back to 15');
  for (const bad of [null, undefined, 'x', 7, [], {}, { [wallKey]: { dc: 12 } }]) assert.equal(sanitizeLocks(bad, terrain, 4, 3), undefined);
});

function lockedRoom(dir: string) {
  const room = createRoom('LKP00001', 'Zárak', 'dnd5e-wow', 'u-dm');
  room.battle.cols = 20;
  room.battle.rows = 9;
  const file = 'aaaaaaaaaaaaaaaa.png';
  const png = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(64, 16);
  png.writeUInt32BE(48, 20);
  writeFileSync(path.join(uploadsDir(dir, room.code), file), png);
  const map = addMap(room, 'Pálya', file);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id });
  handleMessage(room, dm, {
    type: 'paint',
    cells: [
      { ...at(5), terrain: 'door' },
      { ...at(9), terrain: 'lockeddoor' },
    ],
  });
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 17, key: 'Vaskulcs' } });
  return room;
}

test('a scene saves the locks of its battle and puts them back (and a scene without locks clears them)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lockp-'));
  try {
    const room = lockedRoom(dir);
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const scene = room.adventure.scenes[0];
    assert.deepEqual(scene.battle!.locks, { [key(5)]: { dc: 17, key: 'Vaskulcs' } }, 'the lock is in the saved battle, the bolt (no lock) is not');
    assert.match(scene.battle!.terrain.join(''), /L/, 'both locked doors are in the terrain');

    // the DM picks the lock, then reloads the scene: the lock is back
    handleMessage(room, dm, { type: 'toggleDoor', ...at(5) }); // unlock
    assert.equal(room.battle.locks, undefined);
    handleMessage(room, dm, { type: 'startSceneBattle', sceneId: scene.id });
    assert.deepEqual(room.battle.locks, { [key(5)]: { dc: 17, key: 'Vaskulcs' } });
    assert.equal(room.battle.terrain[key(5)], 'lockeddoor');

    // a scene saved without any lock clears the locks of the table when it starts
    handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: null });
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 12 } });
    handleMessage(room, dm, { type: 'startSceneBattle', sceneId: room.adventure.scenes[1].id });
    assert.equal(room.battle.locks, undefined);
    assert.equal(room.battle.terrain[key(5)], 'lockeddoor', 'still a bolted door');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the locks of a saved battle are cleaned like the rest of it (a forged scene cannot hold a lock on a floor cell)', () => {
  const battle = sanitizeSceneBattle({
    mapId: 'm1',
    atlas: false,
    opacity: 1,
    cols: 6,
    rows: 6,
    feetPerHex: 5,
    terrain: ['...', '..L'],
    tokens: [],
    party: null,
    locks: { [hexKey(offsetToAxial(2, 1).q, offsetToAxial(2, 1).r)]: { dc: 40, key: 'K' }, '0,0': { dc: 10 } },
  });
  assert.deepEqual(battle!.locks, { [hexKey(offsetToAxial(2, 1).q, offsetToAxial(2, 1).r)]: { dc: 30, key: 'K' } });
  assert.equal(sanitizeSceneBattle({ mapId: 'm1', atlas: false, cols: 6, rows: 6, terrain: [], tokens: [], party: null })!.locks, undefined);
});

test('an adventure file carries the locks of its scenes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lockp-'));
  try {
    const room = lockedRoom(dir);
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const copy = importAdventure(readAdventureFile(exportAdventure(room, dir)), 'LKP00002', 'u-new', dir).room;
    assert.deepEqual(copy.adventure.scenes[0].battle!.locks, { [key(5)]: { dc: 17, key: 'Vaskulcs' } });
    handleMessage(copy, dm, { type: 'startSceneBattle', sceneId: copy.adventure.scenes[0].id });
    assert.deepEqual(copy.battle.locks, { [key(5)]: { dc: 17, key: 'Vaskulcs' } });
    assert.ok(!(copy instanceof AdventureFileError));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an atlas battle map keeps its locks; repainting the door drops its lock; travelling there puts them on the table', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lockp-'));
  try {
    const atlas = new AtlasStore(dir, 'lockworld');
    const map = atlas.create({ name: 'Kazamata', kind: 'battle' });
    const terrain = Array.from({ length: 8 }, () => '........');
    terrain[2] = '..L.....';
    const lockKey = hexKey(offsetToAxial(2, 2).q, offsetToAxial(2, 2).r);
    atlas.update(map.id, {
      battle: {
        cols: 8,
        rows: 8,
        feetPerHex: 5,
        terrain,
        entrance: { x: 0.1, y: 0.1 },
        locks: { [lockKey]: { dc: 14, key: 'Rozsdás kulcs' }, '0,0': { dc: 9 } },
      },
    });
    assert.deepEqual(atlas.get(map.id)!.battle!.locks, { [lockKey]: { dc: 14, key: 'Rozsdás kulcs' } }, 'the lock on a floor cell was dropped');
    atlas.update(map.id, { battle: { feetPerHex: 10 } }); // another change keeps the locks
    assert.ok(atlas.get(map.id)!.battle!.locks);

    // travelling to the map: the room's table gets the locks
    atlas.update(map.id, {});
    const am = { ...atlas.get(map.id)!, file: 'bbbbbbbbbbbbbbbb.png' };
    try {
      setAtlas(() => [am]);
      const room = createRoom('LKP00003', 'Atlasz', 'dnd5e-wow', 'u-dm');
      handleMessage(room, dm, { type: 'travel', mapId: map.id });
      assert.deepEqual(room.battle.locks, { [lockKey]: { dc: 14, key: 'Rozsdás kulcs' } });
    } finally {
      setAtlas(() => []);
    }

    // repaint the locked door as a wall: the lock goes with it
    const walled = [...terrain];
    walled[2] = '..#.....';
    atlas.update(map.id, { battle: { terrain: walled } });
    assert.equal(atlas.get(map.id)!.battle!.locks, undefined);
    atlas.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a world pack carries the locks of its battle maps (installed, and exported again)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lockp-'));
  try {
    const lockKey = hexKey(offsetToAxial(1, 1).q, offsetToAxial(1, 1).r);
    const files = {
      'pack.json': { format: 1, kind: 'world', id: 'lockpack', name: 'Zárfölde' },
      'atlas.json': {
        maps: [
          {
            key: 'dungeon',
            name: 'Kazamata',
            kind: 'battle',
            battle: {
              cols: 6,
              rows: 6,
              feetPerHex: 5,
              terrain: ['...', '.L.'],
              entrance: { x: 0.5, y: 0.5 },
              locks: { [lockKey]: { dc: 18, key: 'Ezüstkulcs' } },
            },
          },
        ],
      },
    };
    const z: Record<string, Uint8Array> = {};
    for (const [n, v] of Object.entries(files)) z[n] = strToU8(JSON.stringify(v));
    installPack(dir, readPack(zipSync(z)));
    const atlas = new AtlasStore(dir, 'lockpack');
    assert.deepEqual(atlas.maps[0].battle!.locks, { [lockKey]: { dc: 18, key: 'Ezüstkulcs' } });
    const again = readPack(exportPack(dir, 'world', 'lockpack', () => atlas));
    assert.deepEqual((again.maps[0].battle as { locks: unknown }).locks, { [lockKey]: { dc: 18, key: 'Ezüstkulcs' } }, 'the exported pack still has the lock');
    removePack(dir, 'world', 'lockpack', () => false);
  } finally {
    modules.remove('world', 'lockpack');
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the world editor puts a lock on a plain door in one save (terrain and lock together), and takes it off again leaving the door bolted', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lockp-'));
  try {
    const atlas = new AtlasStore(dir, 'lockworld2');
    const map = atlas.create({ name: 'Kazamata', kind: 'battle' });
    const open = Array.from({ length: 8 }, () => '........');
    open[3] = "...'....";
    atlas.update(map.id, { battle: { cols: 8, rows: 8, feetPerHex: 5, terrain: open, entrance: { x: 0.1, y: 0.1 } } });
    const cell = offsetToAxial(3, 3);
    const k = hexKey(cell.q, cell.r);
    // what the editor sends: the door becomes a locked one and gets its lock, in one patch
    const locked = [...open];
    locked[3] = '...L....';
    atlas.update(map.id, { battle: { terrain: locked, locks: { [k]: { dc: 18, key: 'Vaskulcs' } } } });
    assert.equal(atlas.get(map.id)!.battle!.terrain[3], '...L....');
    assert.deepEqual(atlas.get(map.id)!.battle!.locks, { [k]: { dc: 18, key: 'Vaskulcs' } });
    // taking the lock off: the empty lock list; the door stays a locked (bolted) one
    atlas.update(map.id, { battle: { locks: {} } });
    assert.equal(atlas.get(map.id)!.battle!.terrain[3], '...L....');
    assert.equal(atlas.get(map.id)!.battle!.locks, undefined);
    atlas.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
