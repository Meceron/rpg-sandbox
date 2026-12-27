import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { test } from 'node:test';
import { FURNITURE, FURNITURE_LIMITS, groundCost, hexKey, offsetToAxial, type Furniture } from '@rpg/shared';
import { type Actor, addPlayer, createRoom, handleMessage, nearestFree, usedMapFiles } from '../src/rooms';
import { addFurnitureImage } from '../src/furniture';
import { buildView } from '../src/roomView';
import { exportAdventure, importAdventure, mergeAdventure, readAdventureFile } from '../src/adventure-io';
import { uploadsDir } from '../src/images';

const dm: Actor = { role: 'dm', playerId: null };
const FILE = '0123456789abcdef.png';

/** A 1 x 1 transparent PNG. */
function png(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.alloc(5))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function table(code = 'FURN01') {
  const room = createRoom(code, 'Bútor', 'dnd5e-2014', 'u-dm');
  const player: Actor = { role: 'player', playerId: addPlayer(room, 'Anna', 'u-anna').id };
  const put = (item: Partial<Furniture>) => {
    handleMessage(room, dm, { type: 'saveFurniture', item });
    return room.battle.furniture!.at(-1)!;
  };
  return { room, player, put };
}

test('a piece is put down with its defaults, moved, turned and removed; only the DM may', () => {
  const { room, player, put } = table();
  const bed = put({ kind: 'bed', q: 3, r: 3 });
  assert.deepEqual({ ...bed, id: '' }, { id: '', kind: 'bed', q: 3, r: 3, rot: 0, size: 1.5, effect: 'difficult' });
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: bed.id, q: 4, r: 3 } });
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: bed.id, rot: -30, size: 99 } });
  assert.deepEqual(room.battle.furniture, [{ ...bed, q: 4, rot: 330, size: FURNITURE_LIMITS.maxSize }]);
  assert.throws(() => handleMessage(room, player, { type: 'saveFurniture', item: { kind: 'bed', q: 1, r: 1 } }), /DM/);
  assert.throws(() => handleMessage(room, player, { type: 'removeFurniture', id: bed.id }), /DM/);
  assert.throws(() => put({ kind: 'toString', q: 1, r: 1 }), /Ismeretlen/);
  assert.throws(() => put({ kind: 'bed', q: 500, r: 1 }), /kívül/);
  assert.throws(() => put({ kind: 'custom', image: FILE, q: 1, r: 1 }), /saját kép/);
  assert.throws(() => handleMessage(room, dm, { type: 'saveFurniture' } as never), /Ismeretlen/);
  handleMessage(room, dm, { type: 'removeFurniture', id: bed.id });
  assert.deepEqual(room.battle.furniture, []);
});

test('it slows or blocks its cell, and frees it when it is moved away', () => {
  const { room, player, put } = table();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc' } });
  const hero = room.battle.tokens[0];
  hero.ownerId = player.playerId;
  Object.assign(hero, { q: 2, r: 4 });
  const forge = put({ kind: 'forge', q: 3, r: 4 });
  put({ kind: 'bed', q: 1, r: 4 });
  put({ kind: 'chair', q: 1, r: 4 });
  const cost = groundCost(room.battle);
  assert.deepEqual([cost(3, 4), cost(1, 4), cost(2, 4)], [null, 2, 1]);
  assert.ok(!nearestFree(room, 3, 4, 7).some((c) => hexKey(c.q, c.r) === '3,4'));
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: hero.id, q: 3, r: 4 }), /tárgy/);
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: forge.id, q: 6, r: 4 } });
  handleMessage(room, player, { type: 'moveToken', id: hero.id, q: 3, r: 4 });
  assert.deepEqual([hero.q, hero.r], [3, 4]);
  // the DM puts a creature anywhere
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, q: 6, r: 4 });
  assert.equal(hero.q, 6);
});

test('under the fog a player sees only the pieces of the places they have been to', () => {
  const { room, player, put } = table();
  put({ kind: 'bed', q: 2, r: 2 });
  put({ kind: 'anvil', q: 8, r: 2 });
  assert.equal(buildView(room, player, new Set()).battle.furniture.length, 2);
  const spot = offsetToAxial(1, 1);
  room.battle.furniture![0].q = spot.q;
  room.battle.furniture![0].r = spot.r;
  room.battle.fog = { enabled: true, visionFt: 60, explored: ['', '01'] } as never;
  assert.deepEqual(
    buildView(room, player, new Set()).battle.furniture.map((f) => f.kind),
    ['bed'],
  );
  assert.equal(buildView(room, dm, new Set()).battle.furniture.length, 2);
});

test('own pictures: kept from the clean-up, gone with everything drawn with them, limited in number', () => {
  const { room, player, put } = table();
  addFurnitureImage(room, FILE, '  Kályha  ');
  assert.ok(usedMapFiles(room).has(FILE));
  const own = put({ kind: 'custom', image: FILE, q: 1, r: 1 });
  assert.deepEqual([own.image, own.effect, own.size], [FILE, 'difficult', 1]);
  assert.deepEqual(buildView(room, dm, new Set()).furnitureImages, [{ file: FILE, name: 'Kályha' }]);
  assert.deepEqual(buildView(room, player, new Set()).furnitureImages, []);
  put({ kind: 'bed', q: 2, r: 1 });
  handleMessage(room, dm, { type: 'removeFurnitureImage', file: FILE });
  assert.deepEqual(
    room.battle.furniture!.map((f) => f.kind),
    ['bed'],
  );
  assert.ok(!usedMapFiles(room).has(FILE));
  for (let i = 0; i < FURNITURE_LIMITS.images; i++) addFurnitureImage(room, FILE, 'x');
  assert.throws(() => addFurnitureImage(room, FILE, 'x'), /Legfeljebb/);
});

test('a saved scene brings the furniture back, and an adventure file carries the own pictures along', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'furn-'));
  try {
    const { room, put } = table('FURNEXP1');
    writeFileSync(path.join(uploadsDir(dir, room.code), FILE), png());
    addFurnitureImage(room, FILE, 'Kályha');
    const mapId = (() => {
      writeFileSync(path.join(uploadsDir(dir, room.code), 'aaaaaaaaaaaaaaaa.png'), png());
      room.world.maps.push({ id: 'm1', name: 'Műhely', file: 'aaaaaaaaaaaaaaaa.png', shared: false, pins: [] });
      return 'm1';
    })();
    handleMessage(room, dm, { type: 'setBattleBackground', mapId, cols: 12, rows: 10, feetPerHex: 5 });
    put({ kind: 'anvil', q: 2, r: 2, rot: 60 });
    put({ kind: 'custom', image: FILE, q: 4, r: 2, effect: 'block' });
    handleMessage(room, dm, { type: 'saveAdventure', adventure: { ...room.adventure, scenes: [{ id: 's1', title: 'Kovács' }] } as never });
    const sceneId = room.adventure.scenes[0].id;
    handleMessage(room, dm, { type: 'saveSceneBattle', sceneId } as never);
    handleMessage(room, dm, { type: 'saveAdventure', adventure: structuredClone(room.adventure) });
    assert.equal(room.adventure.scenes[0].battle?.furniture?.length, 2);

    const parsed = readAdventureFile(exportAdventure(room, dir));
    const { room: copy } = importAdventure(parsed, 'FURNIMP1', 'u2', dir);
    assert.deepEqual(copy.furnitureImages, [{ file: FILE, name: 'Kályha' }]);
    assert.ok(existsSync(path.join(uploadsDir(dir, copy.code), FILE)));
    assert.equal(copy.adventure.scenes[0].battle?.furniture?.[1].image, FILE);

    const target = createRoom('FURNMRG1', 'Cél', 'dnd5e-2014', 'u3');
    mergeAdventure(target, parsed, dir, 'FURNTMP1');
    assert.equal(target.furnitureImages?.length, 1);
    assert.ok(existsSync(path.join(uploadsDir(dir, target.code), FILE)));
    mergeAdventure(target, parsed, dir, 'FURNTMP2');
    assert.equal(target.furnitureImages?.length, 1, 'the same picture is not doubled');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every built-in piece has its own id and a size within the limits', () => {
  assert.equal(new Set(FURNITURE.map((f) => f.id)).size, FURNITURE.length);
  for (const f of FURNITURE) assert.ok(f.size >= FURNITURE_LIMITS.minSize && f.size <= FURNITURE_LIMITS.maxSize, f.id);
});
