import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GENERATED_NAME, WORLD_LIMITS, chooseWorld, mergeCatalogs, offsetToAxial, type ClientMsg } from '@rpg/shared';
import { AtlasStore } from '../src/atlas';
import { MemoryBook } from '../src/characters';
import { closeDb } from '../src/db';
import { type Room, addMap, createRoom, getCatalog, handleMessage, setAtlas, setCatalog, setCharacterBook } from '../src/rooms';
import { buildView } from '../src/roomView';
import { SceneTables } from '../src/scenetable';

const DM = { role: 'dm', playerId: null } as const;
const cell = (col: number, row: number) => offsetToAxial(col, row);
const pic = (n: number) => `${String(n).padStart(16, 'a')}.png`;

const BRUTE = {
  id: 'brute',
  name: 'Brute',
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 30,
  hpFormula: '4d10',
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 14, dex: 10, con: 12, int: 8, wis: 8, cha: 8 },
  initBonus: 0,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  bonus: [],
  reactions: [],
  legendary: [],
  actions: [],
};

interface Bench {
  room: Room;
  tables: SceneTables;
  atlas: AtlasStore;
  /** A message on the adventure's own table. */
  say: (m: ClientMsg) => void;
}
function bench(fn: (x: Bench) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rpg-scenetable-'));
  try {
    const atlas = new AtlasStore(dir);
    setAtlas(() => atlas.maps);
    setCharacterBook(new MemoryBook());
    const room = createRoom('KALAND', 'Kaland', chooseWorld('azeroth', '').ruleset, 'dm-1', 'azeroth');
    const tables = new SceneTables(
      (c) => (c === room.code ? room : undefined),
      () => true,
    );
    fn({ room, tables, atlas, say: (m) => void handleMessage(room, DM, m) });
  } finally {
    setAtlas(() => []);
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}
const guard = (name: string, at = cell(3, 3)) => ({ type: 'addToken', token: { name, hp: 9, maxHp: 9, ac: 13, ...at } }) as unknown as ClientMsg;

test('scene table: what is built is in the scene at once, and the adventure’s own table does not notice it', () => {
  bench(({ room, tables }) => {
    const own = JSON.stringify(room.battle);
    const t = tables.open(room, undefined, { title: 'Rajtaütés' });
    const scene = room.adventure.scenes[0];
    assert.equal(scene.title, 'Rajtaütés');
    assert.ok(!scene.battle, 'a scene that was only opened has no map yet');
    tables.handle(t, DM, { type: 'resizeGrid', cols: 18, rows: 12 });
    tables.handle(t, DM, { type: 'paint', cells: [{ ...cell(4, 4), terrain: 'wall' }] });
    tables.handle(t, DM, guard('Őr'));
    const battle = room.adventure.scenes[0].battle!;
    assert.equal(battle.mapId, '', 'a map without a picture');
    assert.deepEqual([battle.cols, battle.rows, battle.terrain[4][4]], [18, 12, '#']);
    assert.deepEqual(
      battle.tokens.map((k) => k.name),
      ['Őr'],
    );
    assert.equal(JSON.stringify(room.battle), own);
    // opened again after it was cleared away
    tables.close(t);
    const again = tables.open(room, scene.id);
    assert.notEqual(again.code, t.code);
    assert.equal(again.battle.tokens[0].name, 'Őr');
  });
});

test('scene table: a trial fight leaves no trace in the scene', () => {
  bench(({ room, tables }) => {
    const t = tables.open(room, undefined, {});
    tables.handle(t, DM, guard('Őr'));
    const before = JSON.stringify(room.adventure.scenes[0].battle);
    tables.handle(t, DM, { type: 'rollInitiative' } as ClientMsg);
    tables.handle(t, DM, { type: 'startCombat' });
    assert.equal(buildView(t, DM, new Set()).scene?.trial, true);
    tables.handle(t, DM, guard('Vendég', cell(6, 6)));
    tables.handle(t, DM, { type: 'endCombat' });
    assert.deepEqual(
      t.battle.tokens.map((k) => k.name),
      ['Őr'],
    );
    assert.equal(JSON.stringify(room.adventure.scenes[0].battle), before);
  });
});

test('scene table: a scene on a map of the world follows that map until something is changed in it', () => {
  bench(({ room, tables, atlas }) => {
    const map = atlas.create({ name: 'Bánya', kind: 'battle' });
    atlas.setImage(map.id, pic(1));
    atlas.update(map.id, { battle: { cols: 16, rows: 10, feetPerHex: 5, opacity: 1, terrain: Array(10).fill('.'.repeat(16)) } } as never);
    const t = tables.open(room, undefined, { atlasMapId: map.id });
    const scene = room.adventure.scenes[0];
    assert.equal(scene.title, 'Bánya');
    assert.equal(t.battle.cols, 16);
    tables.handle(t, DM, { type: 'updateScene', sceneId: scene.id, patch: { story: 'Sötét van.' } });
    assert.equal(scene.story, 'Sötét van.');
    assert.equal(scene.battle, undefined);
    tables.handle(t, DM, guard('Kobold'));
    assert.equal(scene.battle!.tokens.length, 1);
    assert.equal(scene.battle!.atlas, true);
  });
});

test('scene table: starting a built scene puts it before the players', () => {
  bench(({ room, tables, say }) => {
    const t = tables.open(room, undefined, {});
    tables.handle(t, DM, { type: 'resizeGrid', cols: 18, rows: 12 });
    tables.handle(t, DM, guard('Őr'));
    say({ type: 'startSceneBattle', sceneId: room.adventure.scenes[0].id });
    assert.equal(room.battle.cols, 18);
    assert.equal(room.battle.tokens[0].name, 'Őr');
  });
});

test('scenes: the picture generated for one scene is not taken over by the next one', () => {
  bench(({ room, say }) => {
    const draw = (n: number) => {
      const m = addMap(room, GENERATED_NAME, pic(n));
      say({ type: 'setBattleBackground', mapId: m.id, cols: 20, rows: 14, feetPerHex: 5, opacity: 1 });
      return m;
    };
    const first = draw(1);
    say({ type: 'saveSceneBattle' } as ClientMsg);
    assert.equal(first.forScene, room.adventure.scenes[0].id, 'it belongs to the scene, so the generator makes another one');
    // the scenes' pictures do not use up the adventure's own maps
    for (let i = 0; i < WORLD_LIMITS.maps; i++) addMap(room, `Térkép ${i}`, pic(10 + i));
    assert.throws(() => addMap(room, 'Még egy', pic(50)));
  });
});

test('scenes: the window that saves the texts cannot take back a map, a reward or a told clue', () => {
  bench(({ room, tables, say }) => {
    const t = tables.open(room, undefined, { title: 'A' });
    const old = structuredClone(room.adventure);
    tables.handle(t, DM, guard('Őr'));
    old.scenes[0].story = 'új szöveg';
    say({ type: 'saveAdventure', adventure: old });
    assert.equal(room.adventure.scenes[0].story, 'új szöveg');
    assert.equal(room.adventure.scenes[0].battle?.tokens.length, 1);
    say({ type: 'dropSceneBattle', sceneId: old.scenes[0].id });
    assert.equal(room.adventure.scenes[0].battle, undefined);
  });
});

test('bestiary: a creature lands on the cell that was clicked', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [BRUTE] }));
  bench(() => {
    const room = createRoom('BEST01', 'Próba', 'dnd5e-wow', 'dm-1');
    const say = (m: ClientMsg) => void handleMessage(room, DM, m);
    say({ type: 'resizeGrid', cols: 20, rows: 20 });
    const at = cell(9, 9);
    const id = 'brute';
    say({ type: 'spawnMonster', monsterId: id, count: 1, hidden: false, rollHp: false, at });
    assert.deepEqual([room.battle.tokens[0].q, room.battle.tokens[0].r], [at.q, at.r]);
    say({ type: 'spawnMonster', monsterId: id, count: 2, hidden: false, rollHp: false, at });
    assert.equal(new Set(room.battle.tokens.map((k) => `${k.q},${k.r}`)).size, 3, 'the others stand beside it');
  });
  setCatalog(prev);
});
