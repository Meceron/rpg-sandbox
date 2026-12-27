import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, offsetToAxial, readUvtt, sanitizeAdventure, uvttLights, uvttWalls, SQRT3, type Furniture } from '@rpg/shared';
import { addMap, addPlayer, createRoom, handleMessage, UserError, type Actor, type Room } from '../src/rooms';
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
