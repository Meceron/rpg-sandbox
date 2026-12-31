import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaLights,
  axialToOffset,
  generateMap,
  darkSenses,
  darkvisionIn,
  emptyCharacter,
  hexKey,
  offsetToAxial,
  readUvtt,
  sanitizeAdventure,
  uvttLights,
  uvttWalls,
  SQRT3,
  type Furniture,
} from '@rpg/shared';
import { addMap, addPlayer, createRoom, handleMessage, UserError, type Actor, type Room } from '../src/rooms';
import { getCharacterBook } from '../src/room-core';
import { snapshotBattle, applySceneBattle } from '../src/scenes';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 4) => offsetToAxial(col, row);

/** A hero at column 2 and a gnoll at column 9 of an open map with a picture. */
function table() {
  const room: Room = createRoom('LIGHT1', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 20;
  room.battle.rows = 9;
  const map = addMap(room, 'Rét', 'x.webp');
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...at(2) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 10, ...at(9) } });
  const gnoll = room.battle.tokens[1];
  const view = (who = player) => buildView(room, who, new Set()).battle;
  const sees = () => view().tokens.some((t) => t.id === gnoll.id);
  const put = (item: Partial<Furniture>) => {
    handleMessage(room, dm, { type: 'saveFurniture', item });
    return room.battle.furniture!.at(-1)!;
  };
  return { room, player, map, view, sees, put };
}

test('in the dark the players see the enemy only while a lamp lights it', () => {
  const { room, player, view, sees, put } = table();
  assert.equal(sees(), true);
  assert.equal(view().light, null);
  assert.throws(() => handleMessage(room, player, { type: 'setAmbient', ambient: 'dark' }), UserError);
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dim' });
  assert.equal(sees(), true);
  assert.equal(view(dm).light![0], '2'.repeat(20));
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  assert.equal(sees(), false);
  assert.ok(view().fog!.rows[4].startsWith('1222'), 'the hero still sees the cells around it');

  const torch = put({ kind: 'torch', ...at(9) }); // 40 feet: 8 cells
  assert.equal(sees(), true);
  assert.equal(view(dm).light![4].slice(0, 6), '011234');
  assert.equal(view(dm).light![4][9], '4');
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: torch.id, out: true } });
  assert.equal(sees(), false);
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: torch.id, out: false } });
  assert.equal(sees(), true);
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: torch.id, light: 0 } });
  assert.equal(sees(), false);
});

test('a wall and a closed door stop the light, an open one lets it through', () => {
  const { room, view, sees, put } = table();
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  put({ kind: 'campfire', ...at(6) });
  assert.equal(sees(), true);
  const x = 7.8 * SQRT3;
  handleMessage(room, dm, { type: 'editWalls', add: [{ x1: x, y1: -2, x2: x, y2: 16, kind: 'door' }] });
  assert.equal(view(dm).light![4][9] ?? '0', '0');
  handleMessage(room, dm, { type: 'toggleThinDoor', id: room.battle.walls![0].id });
  assert.equal(sees(), true);
  // the terrain's own walls too (what was worked out before must not be kept)
  handleMessage(room, dm, { type: 'setTerrainRows', rows: Array.from({ length: 9 }, () => '........#') });
  assert.equal(view(dm).light![4][9] ?? '0', '0');
});

test('a player is told neither of the unseen lights nor of light where nobody has been', () => {
  const { room, view, put } = table();
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' });
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  handleMessage(room, dm, { type: 'setTerrainRows', rows: Array.from({ length: 9 }, () => '.....#') });
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' });
  put({ kind: 'glow', ...at(12) });
  assert.equal(view(dm).furniture.length, 1);
  assert.equal(view().furniture.length, 0);
  assert.equal(view(dm).light![4][12], '4');
  assert.ok(view().light!.every((row) => /^0*$/.test(row)));
});

test('the lights of a map picture come with it and go with it; a scene keeps light and dark', () => {
  const { room, map, view, put } = table();
  put({ kind: 'candle', ...at(1) });
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: 20, rows: 9, lights: [{ ...at(3), light: 45 }, { ...at(50) }, {}] });
  assert.deepEqual(
    room.battle.furniture!.map((f) => [f.kind, f.light]),
    [
      ['candle', undefined],
      ['glow', 45],
    ],
  );
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.5 });
  assert.equal(room.battle.furniture!.length, 2);
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: room.battle.furniture![0].id, out: true } });
  const saved = sanitizeAdventure({ scenes: [{ name: 'Este', battle: JSON.parse(JSON.stringify(snapshotBattle(room))) }] }, () => 'x').scenes[0].battle!;
  handleMessage(room, dm, { type: 'setAmbient', ambient: null });
  assert.equal(view().light, null);
  applySceneBattle(room, saved);
  assert.equal(room.battle.ambient, 'dark');
  assert.deepEqual(
    room.battle.furniture!.map((f) => [f.kind, f.light, f.out]),
    [
      ['candle', undefined, true],
      ['glow', 45, undefined],
    ],
  );
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: addMap(room, 'Másik', 'y.webp').id });
  assert.deepEqual(
    room.battle.furniture!.map((f) => f.kind),
    ['candle'],
  );
});

test('a lamp of a VTT file that hangs on a wall shines on its own side', () => {
  const k = SQRT3;
  const map = readUvtt(
    JSON.stringify({
      resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 50 },
      line_of_sight: [
        [
          { x: 4.9, y: 0 },
          { x: 4.9, y: 8 },
        ],
      ],
      lights: [
        { position: { x: 4.8, y: 4 }, range: 9, intensity: 3 },
        { position: { x: 4.8, y: 4 }, range: 5, intensity: 3 },
        { position: { x: 1, y: 1 }, range: 0 },
        { position: { x: 1, y: 1 }, range: 4, intensity: 0 },
        null,
      ],
      image: 'AAAA',
    }),
  );
  const frame = { x: -k / 2, y: 0, w: 10 * k, h: 8 * k };
  const walls = uvttWalls(map, 10, 9, frame);
  const lights = uvttLights(map, 10, 9, frame, walls);
  assert.equal(lights.length, 1);
  assert.equal(lights[0].light, 45);
  const x = k * (lights[0].q + lights[0].r / 2);
  assert.ok(x < walls[0].x1, `${hexKey(lights[0].q, lights[0].r)} is on the lamp's side`);
});

test('a torch goes with its bearer, lights the way along, and betrays who carries it', () => {
  const { room, player, view, sees } = table();
  const [hero, gnoll] = room.battle.tokens;
  const carry = (who: Actor, id: string, carries: 'torch' | 'candle' | null) => handleMessage(room, who, { type: 'updateToken', id, patch: { carries } });
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' });
  assert.equal(sees(), false);
  carry(player, hero.id, 'torch');
  assert.equal(hero.carries, 'torch');
  assert.equal(sees(), true, 'the gnoll is 7 cells away, the torch lights 8');
  carry(player, hero.id, 'candle');
  assert.equal(sees(), false);
  assert.throws(() => carry(player, gnoll.id, 'torch'), UserError);
  handleMessage(room, player, { type: 'updateToken', id: hero.id, patch: { darkvision: 300 } });
  assert.equal(hero.darkvision, undefined, 'only the DM says how far a hero sees');

  handleMessage(room, dm, { type: 'setFog', reveal: 'none' }); // what the torch showed is forgotten
  // the candle lights two cells: what it passed is remembered, what was never in its light is not
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(7) });
  assert.deepEqual([hero.q, hero.r], [at(7).q, at(7).r]);
  const row = view().fog!.rows[4];
  assert.equal(row, '1111122222');
  assert.equal(view().light![4][0], '0', 'a remembered cell tells nothing of the light there now');
  assert.equal(view().light![4][7], '4');

  carry(player, hero.id, null);
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(1) });
  assert.equal(sees(), false);
  carry(dm, gnoll.id, 'candle');
  assert.equal(sees(), true);
  handleMessage(room, dm, { type: 'updateToken', id: gnoll.id, patch: { hidden: true } });
  assert.ok(!view().light![4].slice(8).match(/[1-4]/), 'the light of a hidden creature is not told');
  assert.equal(view(dm).tokens[1].carries, 'candle');
});

test('darkvision: the hero sees the unlit cells it reaches, as dim ones', () => {
  const { room, view, sees } = table();
  const hero = room.battle.tokens[0];
  const see = (darkvision: number | null) => handleMessage(room, dm, { type: 'updateToken', id: hero.id, patch: { darkvision } });
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  see(30);
  assert.equal(sees(), false);
  see(35);
  assert.equal(sees(), true);
  assert.equal(view().tokens[0].darkvisionFt, 35);
  assert.equal(view().light![4], '1111111111');
  assert.equal(view(dm).light![4], '', 'the DM sees the light as it is');
  see(null);
  assert.equal(view().tokens[0].darkvisionFt, 0);
  assert.equal(sees(), false);
});

test('darkvision comes from the sheet', () => {
  const { room, view } = table();
  getCharacterBook().put({ ...emptyCharacter('c-elf', 'u-arthas'), raceId: 'elf', classId: 'fighter' });
  room.battle.tokens[0].characterId = 'c-elf';
  assert.equal(view().tokens[0].darkvisionFt, 60);
});

test('how far the features and senses let somebody see in the dark', () => {
  const trait = (feet: number) => ({ name: 'Darkvision', text: `You have Darkvision with a range of ${feet} feet.` });
  const umbral = {
    name: 'Umbral Sight',
    text: 'You gain Darkvision with a range of 60 feet. If you already have Darkvision when you gain this feature, its range increases by 60 feet.',
  };
  assert.equal(darkvisionIn([]), 0);
  assert.equal(darkvisionIn([{ name: 'Sötétlátás' }]), 60);
  assert.equal(darkvisionIn([{ name: 'Superior Darkvision', text: 'Your darkvision has a radius of 120 feet.' }]), 120);
  assert.equal(darkvisionIn([trait(60), { name: 'Drow Lineage', text: 'The range of your Darkvision increases to 120 feet.' }]), 120);
  assert.equal(darkvisionIn([umbral]), 60);
  assert.equal(darkvisionIn([umbral, trait(60)]), 120);
  assert.equal(
    darkvisionIn([{ name: "Devil's Sight", text: 'You can see normally in darkness, both magical and nonmagical, to a distance of 120 feet.' }]),
    120,
  );
  // what lasts only for a while, or is somebody else's, is not the hero's own
  assert.equal(darkvisionIn([{ name: 'Draught', text: 'As an action you gain Darkvision out to 60 feet for 1 hour.' }]), 0);
  assert.equal(darkvisionIn([{ name: 'Gift', text: 'A creature you touch has darkvision out to 60 feet.' }]), 0);
  assert.equal(darkSenses(['Blindsight 10 ft.', 'Darkvision 120 ft.', 'passive Perception 13']), 120);
  assert.equal(darkSenses(['passive Perception 13']), 0);
  assert.equal(darkSenses(undefined), 0);
});

test('the fires of a generated building shine; drawn again, the DM’s own lights and what they put out stay', () => {
  const { room, map, view } = table();
  const areas = [
    { kind: 'house', col: 1, row: 1, w: 9, h: 7 },
    { kind: 'temple', col: 11, row: 0, w: 7, h: 9 },
  ];
  const { terrain } = generateMap({ biome: 'plains', cols: 20, rows: 9, seed: 'x', areas });
  const lights = areaLights(terrain, 20, 9, areas);
  assert.deepEqual(lights.map((l) => l.light).sort(), [10, 10, 40]);
  const [hearth] = lights.filter((l) => l.light === 40);
  const wall = terrain.map((row, r) => [...row].map((ch, c) => (at(c, r).q === hearth.q && at(c, r).r === hearth.r ? '#' : ch)).join(''));
  assert.equal(areaLights(wall, 20, 9, areas).length, 2, 'no fire where the DM painted a wall');

  const draw = (list: typeof lights, grid = {}) => handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, lights: list, ...grid });
  const glows = () => (room.battle.furniture ?? []).map((f) => [f.kind, f.light ?? 30, !!f.out]);
  draw(lights, { cols: 20, rows: 9 });
  handleMessage(room, dm, { type: 'setTerrainRows', rows: terrain });
  handleMessage(room, dm, { type: 'setAmbient', ambient: 'dark' });
  const fire = room.battle.furniture!.find((f) => f.light === 40)!;
  const place = axialToOffset(fire.q, fire.r);
  assert.equal(view(dm).light![place.row][place.col], '4');
  assert.equal(view(dm).light![8]?.[0] ?? '0', '0', 'the walls of the house keep the light in');

  handleMessage(room, dm, { type: 'saveFurniture', item: { id: fire.id, out: true } });
  handleMessage(room, dm, { type: 'saveFurniture', item: { kind: 'glow', ...at(0, 8) } });
  draw([hearth]); // the temple was taken off
  assert.deepEqual(glows(), [
    ['glow', 40, true],
    ['glow', 30, false],
  ]);
  draw(lights, { cols: 20, rows: 9 });
  assert.deepEqual(
    glows().map((g) => g[2]),
    [false, false, false],
    'a new map: everything unseen is that of the new picture',
  );
});
