import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, fractionToCell, generateTerrain, offsetToAxial, type AtlasMap, type Character } from '@rpg/shared';
import { joinRoom, splitRoom } from '../src/roomparts';
import { type Actor, UserError, addMap, addPlayer, createRoom, engineFor, getCharacterBook, handleMessage, setAtlas } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const cell = (col: number, row: number) => offsetToAxial(col, row);

function room(code = 'ENTR0001') {
  const r = createRoom(code, 'Belépés', 'dnd5e-wow', 'u-dm');
  r.battle.cols = 20;
  r.battle.rows = 14;
  return r;
}

test('the DM marks the entry point; everybody sees it; only the DM sets it; a wall or the outside is refused; null removes it', () => {
  const r = room();
  const player: Actor = { role: 'player', playerId: addPlayer(r, 'Játékos', 'u-p').id };
  assert.throws(() => handleMessage(r, player, { type: 'setEntrance', cell: cell(3, 3) }), UserError);
  handleMessage(r, dm, { type: 'setEntrance', cell: cell(3, 3) });
  assert.deepEqual(r.battle.entrance, cell(3, 3));
  assert.deepEqual(buildView(r, player, new Set()).battle.entrance, cell(3, 3), 'the players see the mark too');

  assert.throws(() => handleMessage(r, dm, { type: 'setEntrance', cell: { q: 99, r: 99 } }), /pályán kívül/);
  handleMessage(r, dm, { type: 'paint', cells: [{ ...cell(5, 5), terrain: 'wall' }] });
  assert.throws(() => handleMessage(r, dm, { type: 'setEntrance', cell: cell(5, 5) }), /Falra/);
  assert.deepEqual(r.battle.entrance, cell(3, 3), 'a refused mark changes nothing');

  handleMessage(r, dm, { type: 'setEntrance', cell: null });
  assert.equal(r.battle.entrance, undefined);
  handleMessage(r, dm, { type: 'setEntrance', cell: { q: 2.4, r: 3.6 } });
  assert.deepEqual(r.battle.entrance, { q: 2, r: 4 }, 'rounded to a cell');
});

test('the party is put next to the entry point; without one there is nothing to gather at', () => {
  const r = room();
  for (const [name, col] of [
    ['Egy', 15],
    ['Kettő', 17],
    ['Három', 18],
  ] as const)
    handleMessage(r, dm, { type: 'addToken', token: { name, kind: 'pc', hp: 10, maxHp: 10, ...cell(col, 10) } });
  assert.throws(() => handleMessage(r, dm, { type: 'gatherAtEntrance' }), /belépési pontot/);
  handleMessage(r, dm, { type: 'setEntrance', cell: cell(2, 2) });
  handleMessage(r, dm, { type: 'gatherAtEntrance' });
  for (const t of r.battle.tokens) assert.ok(distance({ q: t.q, r: t.r }, cell(2, 2)) <= 2, `${t.name} stands next to the entry point`);
  assert.equal(new Set(r.battle.tokens.map((t) => `${t.q},${t.r}`)).size, 3, 'on three different cells');
});

test('a hero brought onto the map appears next to the entry point', () => {
  const r = room();
  const p = addPlayer(r, 'Arthas', 'u-arthas');
  const sheet: Character = engineFor({ rulesetId: 'dnd5e-wow' }).sanitizeCharacter({ name: 'Arthas' }, { id: 'c-entr', ownerId: p.id, rulesetId: 'dnd5e-wow' });
  getCharacterBook().put(sheet);
  r.attached[p.id] = ['c-entr'];
  const player: Actor = { role: 'player', playerId: p.id };
  handleMessage(r, dm, { type: 'setEntrance', cell: cell(16, 9) });
  handleMessage(r, player, { type: 'spawnCharacter', id: 'c-entr' });
  const hero = r.battle.tokens.find((t) => t.characterId === 'c-entr')!;
  assert.ok(distance({ q: hero.q, r: hero.r }, cell(16, 9)) <= 1, 'not at the left edge, where heroes line up without an entry point');
});

test('the saved scene remembers the entry point as the party start, and starting the scene marks it again; resizing drops one that falls off', () => {
  const r = room();
  const map = addMap(r, 'Térkép', 'x.webp');
  handleMessage(r, dm, { type: 'setBattleBackground', mapId: map.id });
  handleMessage(r, dm, { type: 'addToken', token: { name: 'Hős', kind: 'pc', hp: 10, maxHp: 10, ...cell(10, 10) } });
  handleMessage(r, dm, { type: 'setEntrance', cell: cell(4, 4) });
  handleMessage(r, dm, { type: 'saveSceneBattle' });
  const saved = r.adventure.scenes[0].battle!;
  assert.deepEqual(saved.party, cell(4, 4), 'the entry point, not the place the hero happened to stand');

  handleMessage(r, dm, { type: 'setEntrance', cell: null });
  handleMessage(r, dm, { type: 'startSceneBattle', sceneId: r.adventure.scenes[0].id });
  assert.deepEqual(r.battle.entrance, cell(4, 4), 'loading the scene marks the start again');
  const hero = r.battle.tokens[0];
  assert.ok(distance({ q: hero.q, r: hero.r }, cell(4, 4)) <= 1);

  handleMessage(r, dm, { type: 'setEntrance', cell: cell(15, 12) });
  handleMessage(r, dm, { type: 'resizeGrid', cols: 8, rows: 8 });
  assert.equal(r.battle.entrance, undefined, 'it was outside the smaller grid');
});

test('traveling to an atlas battle map marks its entrance; the mark is saved with the battle grid', () => {
  const am: AtlasMap = {
    id: 'at-dungeon',
    name: 'Kazamata',
    parentId: null,
    kind: 'battle',
    description: '',
    file: 'bbbbbbbbbbbbbbbb.png',
    pins: [],
    battle: { cols: 10, rows: 10, feetPerHex: 5, terrain: [], entrance: { x: 0.5, y: 0.5 } },
  };
  try {
    setAtlas(() => [am]);
    const r = createRoom('ENTR0002', 'Atlasz', 'dnd5e-wow', 'u-dm');
    handleMessage(r, dm, { type: 'travel', mapId: 'at-dungeon' });
    assert.ok(r.battle.entrance, 'the entrance of the atlas map is the entry point');
    assert.ok(r.battle.entrance.q >= 0 && r.battle.entrance.r >= 0);
    const back = joinRoom(splitRoom(r));
    assert.deepEqual(back.battle.entrance, r.battle.entrance, 'saved in the grid part of the room');
  } finally {
    setAtlas(() => []);
  }
});

test('a generated battle map set up in an adventure (background, terrain, entry point, as the DM panel sends them) is ready to play', () => {
  const r = room('GENR0001');
  const map = addMap(r, 'Bánya (7)', 'abcd1234abcd1234.jpg');
  const g = generateTerrain({ biome: 'mine', cols: 40, rows: 30, seed: '7' });
  handleMessage(r, dm, { type: 'setBattleBackground', mapId: map.id, cols: g.cols, rows: g.rows, feetPerHex: 5, opacity: 1 });
  handleMessage(r, dm, { type: 'setTerrainRows', rows: g.terrain });
  const e = fractionToCell(g.cols, g.rows, g.entrance.x, g.entrance.y);
  handleMessage(r, dm, { type: 'setEntrance', cell: e });
  assert.equal(r.battle.cols, 40);
  assert.equal(r.battle.rows, 30);
  assert.equal(r.battle.background?.mapId, map.id);
  assert.deepEqual(r.battle.entrance, e);
  assert.deepEqual(buildView(r, dm, new Set()).battle.terrainRows, g.terrain, 'the terrain is exactly the generated one');
});
