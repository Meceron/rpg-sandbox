import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AtlasMap } from '@rpg/shared';
import { uploadsDir } from '../src/images';
import { AdventureFileError, exportAdventure, mergeAdventure, readAdventureFile } from '../src/adventure-io';
import { type Actor, addMap, addPlayer, createRoom, handleMessage, isBanned, kickPlayer, setAtlas, unbanPlayer } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-kick-'));

function png(): Uint8Array {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(64, 16);
  b.writeUInt32BE(48, 20);
  return new Uint8Array(b);
}

/** A source adventure: two scenes (one with a saved battle on the map), a map with a picture and a pin to the second scene, a journal entry. */
function source(dir: string) {
  const room = createRoom('SOURCE01', 'Forrás', 'dnd5e-wow', 'u-src');
  const file = 'aaaaaaaaaaaaaaaa.png';
  writeFileSync(path.join(uploadsDir(dir, room.code), file), png());
  const map = addMap(room, 'Az erdő', file);
  handleMessage(room, dm, {
    type: 'saveAdventure',
    adventure: {
      title: 'Hollófa',
      backstory: 'Egy sötét erdő.',
      currentSceneId: null,
      scenes: [
        {
          id: 's1',
          title: 'A tisztás',
          story: '',
          readAloud: '',
          hints: [{ id: 'h1', text: 'Nyom', revealed: false }],
          encounters: [],
          loot: [],
          done: false,
          battle: { mapId: map.id, atlas: false, opacity: 1, cols: 8, rows: 6, feetPerHex: 5, terrain: [], tokens: [], party: null },
        },
        { id: 's2', title: 'A barlang', story: '', readAloud: '', hints: [], encounters: [], loot: [], done: false },
      ],
    } as never,
  });
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.5, y: 0.5 });
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: map.pins[0].id, patch: { title: 'Barlang', sceneId: 's2' } });
  handleMessage(room, dm, { type: 'shareJournal', title: 'Üdvözlet', text: 'Jó utat!' });
  return room;
}

test('the DM removes a player: characters and tokens go, the invite key does not admit them, the DM can let them back', () => {
  const room = createRoom('KICK0001', 'Kirúgás', 'dnd5e-wow', 'u-dm');
  addPlayer(room, 'Zavaros', 'u-bad');
  addPlayer(room, 'Jó', 'u-good');
  room.attached['u-bad'] = ['c-bad'];
  handleMessage(room, dm, {
    type: 'addToken',
    token: { name: 'Hős', kind: 'pc', ownerId: 'u-bad', characterId: 'c-bad', hp: 10, maxHp: 10, ac: 10, speed: 30, q: 1, r: 1 },
  });

  assert.throws(() => kickPlayer(room, 'u-idegen'), /nincs a kalandban/);
  assert.equal(kickPlayer(room, 'u-bad'), 'Zavaros');
  assert.deepEqual(Object.keys(room.players), ['u-good']);
  assert.equal(room.battle.tokens.length, 0);
  assert.deepEqual(room.banned, [{ id: 'u-bad', name: 'Zavaros' }]);
  assert.equal(isBanned(room, 'u-bad'), true);
  assert.equal(isBanned(room, 'u-good'), false);
  assert.match(room.log.at(-1)!.text, /eltávolította a DM/);

  assert.deepEqual(buildView(room, dm, new Set()).banned, [{ id: 'u-bad', name: 'Zavaros' }]);
  assert.deepEqual(buildView(room, { role: 'player', playerId: 'u-good' }, new Set()).banned, [], 'players are not shown the list');

  assert.throws(() => unbanPlayer(room, 'u-good'), /nincs a kitiltottak/);
  unbanPlayer(room, 'u-bad');
  assert.equal(isBanned(room, 'u-bad'), false);
  addPlayer(room, 'Zavaros', 'u-bad'); // the invite key admits again
  assert.ok(room.players['u-bad']);
});

test('merging a file into an adventure: everything is added, nothing that exists changes, ids are new', () => {
  const dir = tmp();
  try {
    const src = source(dir);
    const parsed = readAdventureFile(exportAdventure(src, dir));

    const target = createRoom('MERGE001', 'Futó kaland', 'dnd5e-wow', 'u-dm');
    const own = 'cccccccccccccccc.png';
    writeFileSync(path.join(uploadsDir(dir, target.code), own), png());
    const ownMap = addMap(target, 'Saját térkép', own);
    handleMessage(target, dm, {
      type: 'saveAdventure',
      adventure: {
        title: 'Saját cím',
        backstory: '',
        currentSceneId: 's1',
        scenes: [
          {
            id: 's1',
            title: 'Saját jelenet',
            story: '',
            readAloud: '',
            hints: [{ id: 'h1', text: 'Saját nyom', revealed: false }],
            encounters: [],
            loot: [],
            done: false,
          },
        ],
      } as never,
    });
    handleMessage(target, dm, { type: 'shareJournal', title: 'Régi', text: 'Régi bejegyzés' });

    const r = mergeAdventure(target, parsed, dir, 'TEMP0001');
    assert.deepEqual(r.added, { scenes: 2, maps: 1, journal: 1 });
    // what was there is untouched; the title was set, so it stays; the backstory was empty, so it is filled in
    assert.equal(target.adventure.title, 'Saját cím');
    assert.equal(target.adventure.backstory, 'Egy sötét erdő.');
    assert.equal(target.adventure.currentSceneId, 's1');
    assert.equal(target.world.maps[0].id, ownMap.id);
    assert.equal(target.adventure.scenes[0].title, 'Saját jelenet');
    assert.equal(target.adventure.scenes[0].hints[0].id, 'h1');
    // the new scenes carry new ids (the file's "s1" would have clashed with the adventure's own)
    assert.equal(target.adventure.scenes.length, 3);
    assert.equal(new Set(target.adventure.scenes.map((s) => s.id)).size, 3);
    const [, merged1, merged2] = target.adventure.scenes;
    assert.deepEqual([merged1.title, merged2.title], ['A tisztás', 'A barlang']);
    assert.notEqual(merged1.id, 's1');
    assert.notEqual(merged1.hints[0].id, 'h1');
    // maps: two in all, the picture moved into this adventure's folder, the saved battle and the pin follow the new ids
    assert.equal(target.world.maps.length, 2);
    const forest = target.world.maps.find((m) => m.name === 'Az erdő')!;
    assert.ok(forest.id !== ownMap.id && existsSync(path.join(uploadsDir(dir, target.code), forest.file!)));
    assert.equal(merged1.battle?.mapId, forest.id);
    assert.equal(forest.pins[0].sceneId, merged2.id, 'the pin links to the new id of its scene');
    assert.deepEqual(
      target.journal.map((e) => e.title),
      ['Régi', 'Üdvözlet'],
    );
    assert.ok(!existsSync(path.join(dir, 'uploads', 'TEMP0001')), 'the throw-away adventure is gone');
    assert.equal(src.adventure.scenes.length, 2, 'the source is untouched');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a merge that does not fit, or is for another rule system, adds nothing and leaves nothing behind', () => {
  const dir = tmp();
  try {
    const parsed = readAdventureFile(exportAdventure(source(dir), dir));
    const full = createRoom('MERGE002', 'Tele', 'dnd5e-wow', 'u-dm');
    for (let i = 0; i < 12; i++) addMap(full, `T${i}`, null); // 12 of 12: the file's map does not fit
    const before = JSON.stringify(full);
    assert.throws(
      () => mergeAdventure(full, parsed, dir, 'TEMP0002'),
      (e: unknown) => e instanceof AdventureFileError && e.status === 409 && /legfeljebb 12 térkép lehet saját képpel/.test(e.message),
    );
    assert.equal(JSON.stringify(full), before);
    assert.ok(!existsSync(path.join(dir, 'uploads', 'TEMP0002')));

    const other = createRoom('MERGE003', 'Más', 'dicepool-demo', 'u-dm');
    assert.throws(
      () => mergeAdventure(other, parsed, dir, 'TEMP0003'),
      (e: unknown) => e instanceof AdventureFileError && e.status === 409 && /másik szabálykönyv/.test(e.message),
    );
    assert.ok(!existsSync(path.join(dir, 'uploads', 'TEMP0003')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('merging does not double an atlas map the adventure already has', () => {
  const dir = tmp();
  try {
    const am: AtlasMap = {
      id: 'at1',
      name: 'Atlasz-térkép',
      parentId: null,
      kind: 'free',
      description: '',
      file: 'bbbbbbbbbbbbbbbb.png',
      pins: [],
      battle: null,
    };
    setAtlas(() => [am]);
    const src = createRoom('ATSRC001', 'Forrás', 'dnd5e-wow', 'u-dm');
    handleMessage(src, dm, { type: 'importAtlasMaps', atlasIds: ['at1'] });
    const parsed = readAdventureFile(exportAdventure(src, dir));
    const target = createRoom('ATTGT001', 'Cél', 'dnd5e-wow', 'u-dm');
    handleMessage(target, dm, { type: 'importAtlasMaps', atlasIds: ['at1'] });
    const r = mergeAdventure(target, parsed, dir, 'TEMP0004');
    assert.equal(r.added.maps, 0);
    assert.equal(target.world.maps.filter((m) => m.atlasId === 'at1').length, 1);
  } finally {
    setAtlas(() => []);
    rmSync(dir, { recursive: true, force: true });
  }
});
