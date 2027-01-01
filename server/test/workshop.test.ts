import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BUILTIN_CATALOG, chooseWorld, defaultRulesetId, hexKey, offsetToAxial, type Character, type ClientMsg } from '@rpg/shared';
import { AtlasError, AtlasStore } from '../src/atlas';
import { MemoryBook } from '../src/characters';
import { closeDb } from '../src/db';
import { type Room, createRoom, engineFor, handleMessage, setAtlas, setCharacterBook, setPictureSource, usedMapFiles } from '../src/rooms';
import { buildView } from '../src/roomView';
import { Workshops } from '../src/workshop';

const ED = 'editor-1';
const DM = { role: 'dm', playerId: null } as const;
const PIC = 'aaaaaaaaaaaaaaaa.png';

function bench(fn: (x: { atlas: AtlasStore; shops: Workshops; watched: Set<string>; mapId: string; book: MemoryBook; dir: string }) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rpg-workshop-'));
  try {
    const atlas = new AtlasStore(dir);
    setAtlas(() => atlas.maps);
    const book = new MemoryBook();
    setCharacterBook(book);
    const watched = new Set<string>();
    const shops = new Workshops(
      (w) => (w === 'azeroth' ? atlas : null),
      (c) => watched.has(c),
    );
    const map = atlas.create({ name: 'Bánya', kind: 'battle' });
    atlas.setImage(map.id, PIC);
    fn({ atlas, shops, watched, mapId: map.id, book, dir });
  } finally {
    setAtlas(() => []);
    setPictureSource(() => []);
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

const cell = (col: number, row: number) => offsetToAxial(col, row);
const hero = (): Character => {
  const rulesetId = chooseWorld('azeroth', '').ruleset;
  return engineFor({ rulesetId }).sanitizeCharacter({ name: 'Thrall', level: 3 }, { id: 'h1', ownerId: ED, rulesetId, worldId: 'azeroth' });
};

/** Everything a DM can prepare on a map. */
function prepare(shops: Workshops, room: Room): void {
  const say = (m: ClientMsg) => shops.handle(room, DM, m);
  const door = cell(6, 5);
  say({ type: 'resizeGrid', cols: 24, rows: 18 });
  say({
    type: 'paint',
    cells: [
      { ...cell(5, 5), terrain: 'wall' },
      { ...door, terrain: 'lockeddoor' },
    ],
  });
  say({ type: 'setDoorLock', ...door, lock: { dc: 17, key: 'Vaskulcs' } } as ClientMsg);
  say({ type: 'editWalls', add: [{ x1: 1, y1: 1, x2: 3, y2: 1, kind: 'wall' }] } as ClientMsg);
  say({ type: 'saveFurniture', item: { kind: 'bed', ...cell(8, 8) } } as ClientMsg);
  say({ type: 'setAmbient', ambient: 'dim' });
  say({ type: 'setFog', visionFt: 30, arc: 180 });
  say({ type: 'setEntrance', cell: cell(2, 3) });
  say({ type: 'addToken', token: { name: 'Őr', hp: 9, maxHp: 9, ac: 13, ...cell(10, 10) } } as unknown as ClientMsg);
}

test('workshop: what the editor does on the table is written into the atlas map', () => {
  bench(({ atlas, shops, mapId }) => {
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    const b = atlas.get(mapId)!.battle!;
    assert.deepEqual([b.cols, b.rows], [24, 18]);
    assert.equal(b.terrain[5][5], '#');
    assert.deepEqual(b.locks, { [hexKey(cell(6, 5).q, cell(6, 5).r)]: { dc: 17, key: 'Vaskulcs' } });
    assert.equal(b.walls?.length, 1);
    assert.equal(b.furniture?.[0].kind, 'bed');
    assert.equal(b.ambient, 'dim');
    assert.deepEqual([b.visionFt, b.arc], [30, 180]);
    assert.deepEqual(
      b.tokens?.map((t) => [t.name, t.maxHp, t.ac]),
      [['Őr', 9, 13]],
    );
    // the same table for the same editor, and the same map after it was cleared away
    assert.equal(shops.open('azeroth', mapId, ED), room);
    shops.close(room);
    const again = shops.open('azeroth', mapId, ED);
    assert.notEqual(again.code, room.code);
    assert.deepEqual(again.battle.entrance, cell(2, 3));
    assert.equal(again.battle.tokens[0].name, 'Őr');
    const view = buildView(again, DM, new Set());
    assert.deepEqual(view.workshop, { mapId, trial: false });
  });
});

test('workshop: a thing that is taken away is gone from the map too', () => {
  bench(({ atlas, shops, mapId }) => {
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    const say = (m: ClientMsg) => shops.handle(room, DM, m);
    say({ type: 'clearFurniture' });
    say({ type: 'setAmbient', ambient: null } as unknown as ClientMsg);
    say({ type: 'editWalls', remove: room.battle.walls!.map((w) => w.id) } as ClientMsg);
    say({ type: 'removeToken', id: room.battle.tokens[0].id });
    say({ type: 'setFog', visionFt: 60, arc: 360 });
    const b = atlas.get(mapId)!.battle!;
    for (const k of ['furniture', 'ambient', 'walls', 'tokens', 'visionFt', 'arc'] as const) assert.equal(b[k], undefined, k);
  });
});

test('workshop: a trial fight changes neither the map nor the real sheets', () => {
  bench(({ atlas, shops, mapId, book }) => {
    book.put(hero());
    const before = JSON.stringify(book.get('h1'));
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    const say = (m: ClientMsg) => shops.handle(room, DM, m);
    say({ type: 'attachCharacter', characterId: 'h1' });
    say({ type: 'spawnCharacter', id: 'h1' });
    say({ type: 'rollInitiative', ids: room.battle.tokens.map((t) => t.id) } as ClientMsg);
    const saved = JSON.stringify(atlas.get(mapId)!.battle);
    assert.ok(!saved.includes('Thrall'), 'the heroes are not part of the map');
    say({ type: 'startCombat' });
    assert.equal(buildView(room, DM, new Set()).workshop?.trial, true);
    const guard = room.battle.tokens.find((t) => t.name === 'Őr')!;
    say({ type: 'updateToken', id: guard.id, patch: { hp: 0 } } as ClientMsg);
    say({ type: 'removeToken', id: guard.id });
    say({ type: 'clearTerrain' });
    say({ type: 'saveCharacter', character: { ...shops.within(room, () => hero()), name: 'Más' } } as ClientMsg);
    assert.equal(JSON.stringify(atlas.get(mapId)!.battle), saved, 'nothing is saved while the fight runs');
    say({ type: 'endCombat' });
    assert.ok(
      room.battle.tokens.some((t) => t.name === 'Őr' && t.hp === 9 && t.initiative === null),
      'the enemy stands again',
    );
    assert.equal(JSON.stringify(atlas.get(mapId)!.battle), saved);
    assert.equal(JSON.stringify(book.get('h1')), before);
    assert.equal(shops.within(room, () => buildView(room, DM, new Set())).characters[0].name, 'Thrall');
  });
});

test('workshop: one editor at a time, an empty table can be taken over', () => {
  bench(({ shops, mapId, watched, atlas }) => {
    const room = shops.open('azeroth', mapId, ED);
    watched.add(room.code);
    assert.equal(shops.heldBy('azeroth', mapId, 'other'), ED);
    assert.throws(
      () => shops.open('azeroth', mapId, 'other'),
      (e: unknown) => e instanceof AtlasError && e.status === 409,
    );
    watched.clear();
    const theirs = shops.open('azeroth', mapId, 'other');
    assert.equal(shops.get(room.code), undefined);
    assert.equal(shops.get(theirs.code), theirs);
    assert.throws(() => shops.handle(room, DM, { type: 'clearTerrain' }), /nincs meg/);
    const free = atlas.create({ name: 'Táj' });
    assert.throws(() => shops.open('azeroth', free.id, ED), /nem harci/);
    assert.throws(() => shops.open('nowhere', mapId, ED), /Nincs ilyen/);
  });
});

test('workshop: a change made elsewhere comes onto the table, a deleted map closes it', () => {
  bench(({ atlas, shops, mapId }) => {
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    atlas.update(mapId, { name: 'Tárna', battle: { cols: 30 } });
    assert.deepEqual(shops.changed('azeroth').live, [room]);
    assert.equal(room.battle.cols, 30);
    assert.equal(room.name, 'Tárna');
    assert.equal(room.battle.walls?.length, 1, 'what the change did not name stayed');
    atlas.remove(mapId);
    assert.deepEqual(shops.changed('azeroth').gone, [room]);
    assert.equal(shops.get(room.code), undefined);
  });
});

test('workshop: a creature that a newly generated terrain would bury gets out of the wall, on the map too', () => {
  bench(({ atlas, shops, mapId }) => {
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    const { q, r } = room.battle.tokens[0];
    atlas.update(mapId, { battle: { terrain: Array.from({ length: 18 }, (_, i) => (i > 8 && i < 12 ? '.........###' : '')) } });
    shops.changed('azeroth');
    const now = room.battle.tokens[0];
    assert.notDeepEqual([now.q, now.r], [q, r]);
    assert.notEqual(room.battle.terrain[`${now.q},${now.r}`], 'wall');
    const kept = atlas.get(mapId)!.battle!.tokens![0];
    assert.deepEqual([kept.q, kept.r], [now.q, now.r]);
  });
});

test('workshop: a new picture lies on the grid as a DM would put it there; what needs an adventure is refused', () => {
  bench(({ atlas, shops, mapId }) => {
    const room = shops.open('azeroth', mapId, ED);
    prepare(shops, room);
    const say = (m: ClientMsg) => shops.handle(room, DM, m);
    const frame = { x: 1, y: 1, w: 20, h: 15 };
    say({ type: 'setBattleBackground', mapId, frame, opacity: 0.6 } as ClientMsg);
    assert.deepEqual(atlas.get(mapId)!.battle!.frame, frame);
    assert.equal(atlas.get(mapId)!.battle!.opacity, 0.6);
    say({ type: 'setBattleBackground', mapId, feetPerHex: 10 } as ClientMsg);
    assert.deepEqual(atlas.get(mapId)!.battle!.frame, frame, 'the same picture keeps its place');
    atlas.setImage(mapId, 'bbbbbbbbbbbbbbbb.png');
    shops.changed('azeroth');
    say({ type: 'setBattleBackground', mapId, cols: 30, rows: 20 } as ClientMsg);
    assert.equal(atlas.get(mapId)!.battle!.frame, undefined);
    assert.equal(room.battle.background?.atlas, true);
    assert.throws(() => say({ type: 'setBattleBackground', mapId: null } as ClientMsg), /cserélhető/);
    assert.throws(() => say({ type: 'travel', mapId } as ClientMsg), /csak egy kalandban/);
    assert.throws(() => say({ type: 'saveSceneBattle', sceneId: 'x' } as unknown as ClientMsg), /csak egy kalandban/);
  });
});

test('travel: the party finds the map as it was prepared, once', () => {
  bench(({ atlas, shops, mapId }) => {
    const table = shops.open('azeroth', mapId, ED);
    prepare(shops, table);
    const goblin = BUILTIN_CATALOG.monsters[0];
    if (goblin) shops.handle(table, DM, { type: 'spawnMonster', monsterId: goblin.id, count: 1, hidden: true } as ClientMsg);
    table.furnitureImages = [{ file: 'cccccccccccccccc.png', name: 'Szobor' }];
    shops.handle(table, DM, { type: 'saveFurniture', item: { kind: 'custom', image: 'cccccccccccccccc.png', ...cell(12, 12) } } as ClientMsg);
    assert.ok(atlas.usedFiles().has('cccccccccccccccc.png'));

    const copied: string[] = [];
    setPictureSource((_room, images) => (copied.push(...images.map((i) => i.file)), images));
    const room = createRoom('ABCDEFGH', 'Kaland', defaultRulesetId(), 'dm-1', 'azeroth');
    handleMessage(room, DM, { type: 'travel', mapId } as ClientMsg);
    const b = room.battle;
    assert.equal(b.walls?.length, 1);
    assert.deepEqual(b.furniture?.map((f) => f.kind).sort(), ['bed', 'custom']);
    assert.equal(b.ambient, 'dim');
    assert.equal(b.fog?.visionFt, 30);
    assert.ok(b.tokens.some((t) => t.name === 'Őr' && !t.hidden));
    if (goblin) assert.ok(b.tokens.some((t) => t.monsterId === goblin.id && t.hidden));
    assert.deepEqual(copied, ['cccccccccccccccc.png']);
    assert.ok(usedMapFiles(room).has('cccccccccccccccc.png'));

    // a map that is being played does not change, a fresh start lays it out anew
    b.tokens = [];
    handleMessage(room, DM, { type: 'travel', mapId: null } as ClientMsg);
    handleMessage(room, DM, { type: 'travel', mapId } as ClientMsg);
    assert.equal(room.battle.tokens.length, 0);
    handleMessage(room, DM, { type: 'travel', mapId, fresh: true } as ClientMsg);
    assert.ok(room.battle.tokens.some((t) => t.name === 'Őr'));
    assert.deepEqual(copied, ['cccccccccccccccc.png'], 'the picture is there already');

    // the next place has its own light and sight
    const plain = atlas.create({ name: 'Rét', kind: 'battle' });
    atlas.setImage(plain.id, PIC);
    handleMessage(room, DM, { type: 'travel', mapId: plain.id } as ClientMsg);
    assert.equal(room.battle.ambient, undefined);
    assert.equal(room.battle.walls, undefined);
    assert.equal(room.battle.fog?.visionFt, 60);
    assert.equal(room.battle.tokens.length, 0);
  });
});

test('a world that fits several rule systems: the table plays by the one its adventures use, or else by the one that knows creatures', () => {
  bench(({ atlas, mapId }) => {
    const { rulesets } = chooseWorld('azeroth', '');
    assert.ok(rulesets.includes('dnd5e') && rulesets.includes('dnd5e-wow'));
    const open = (played: string[]) =>
      new Workshops(
        () => atlas,
        () => false,
        undefined,
        () => played,
      ).open('azeroth', mapId, ED).rulesetId;
    assert.equal(open(['dnd5e', 'dnd5e-wow', 'dnd5e']), 'dnd5e');
    assert.equal(open(['dnd5e-wow', 'nincs-ilyen', 'nincs-ilyen']), 'dnd5e-wow');
  });
});
