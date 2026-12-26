import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellsAlong, offsetToAxial, sanitizeAdventure, type ThinWall } from '@rpg/shared';
import { addMap, addPlayer, createRoom, handleMessage, UserError, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const S3 = Math.sqrt(3);

/** A hero at column 2, a gnoll at column 8, and between them a wall across the whole map with a door in the hero's row. */
function table(door: ThinWall['kind'] = 'door') {
  const room: Room = createRoom('THIN01', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 16;
  room.battle.rows = 9;
  const at = (col: number, row = 4) => offsetToAxial(col, row);
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...at(2) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 10, ...at(8) } });
  const map = addMap(room, 'Fogadó', 'x.webp');
  const x = 5.3 * S3;
  const piece = (y1: number, y2: number, kind: ThinWall['kind']) => ({ id: `p${y1 + 1}`.replace('.', '_'), x1: x, y1, x2: x, y2, kind });
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, walls: [piece(-1, 5.2, 'wall'), piece(5.2, 6.8, door), piece(6.8, 14, 'wall')] });
  const [hero, gnoll] = room.battle.tokens;
  const doorNow = () => room.battle.walls!.find((w) => w.y1 === 5.2)!;
  const sees = () => buildView(room, player, new Set()).battle.tokens.some((t) => t.id === gnoll.id);
  return { room, player, hero, gnoll, at, map, doorNow, sees };
}

test('a thin wall hides the enemy; the hero opens the door only beside it', () => {
  const t = table();
  assert.equal(t.sees(), false);
  const open = () => handleMessage(t.room, t.player, { type: 'toggleThinDoor', id: t.doorNow().id });
  assert.throws(open, /messze/);
  handleMessage(t.room, t.player, { type: 'moveToken', id: t.hero.id, ...t.at(5) });
  open();
  assert.equal(t.doorNow().kind, 'opendoor');
  assert.equal(t.sees(), true);
  open();
  assert.equal(t.doorNow().kind, 'door');
  // walking through opens it
  handleMessage(t.room, t.player, { type: 'moveToken', id: t.hero.id, ...t.at(7) });
  assert.equal(t.doorNow().kind, 'opendoor');
});

test('only the DM bolts and edits; a bolted door and a wall stop the walk', () => {
  const t = table();
  handleMessage(t.room, t.player, { type: 'moveToken', id: t.hero.id, ...t.at(5) });
  const id = t.doorNow().id;
  assert.throws(() => handleMessage(t.room, t.player, { type: 'toggleThinDoor', id, lock: true }), UserError);
  assert.throws(() => handleMessage(t.room, t.player, { type: 'editWalls', remove: [id] }), UserError);
  handleMessage(t.room, dm, { type: 'toggleThinDoor', id, lock: true });
  assert.equal(t.doorNow().kind, 'lockeddoor');
  assert.throws(() => handleMessage(t.room, t.player, { type: 'toggleThinDoor', id }), /zárva/);
  assert.throws(() => handleMessage(t.room, t.player, { type: 'moveToken', id: t.hero.id, ...t.at(7) }), /nem vezet út/);
  // the DM takes the door away: the way is free
  handleMessage(t.room, dm, { type: 'editWalls', remove: [id], add: [{ x1: 1, y1: 1, x2: 1, y2: 2, kind: 'window' }] });
  assert.deepEqual(t.room.battle.walls!.map((w) => w.kind).sort(), ['wall', 'wall', 'window']);
  handleMessage(t.room, t.player, { type: 'moveToken', id: t.hero.id, ...t.at(7) });
});

test('a player is told only of the walls beside what their hero has seen', () => {
  const t = table();
  handleMessage(t.room, dm, { type: 'editWalls', add: [{ x1: 11 * S3, y1: 3, x2: 11 * S3, y2: 5, kind: 'wall' }] });
  const known = buildView(t.room, t.player, new Set()).battle.walls!;
  assert.equal(known.length, 3);
  assert.equal(buildView(t.room, dm, new Set()).battle.walls!.length, 4);
  assert.ok(cellsAlong(known[0], 16, 9).length > 0);
});

test('the walls belong to the picture, and are saved with the scene', () => {
  const t = table();
  handleMessage(t.room, dm, { type: 'setBattleBackground', mapId: t.map.id, opacity: 0.5 });
  assert.equal(t.room.battle.walls!.length, 3, 'only the look changed');
  handleMessage(t.room, dm, { type: 'saveSceneBattle' });
  t.room.adventure = sanitizeAdventure(JSON.parse(JSON.stringify(t.room.adventure)), () => 'x1');
  const other = addMap(t.room, 'Erdő', 'y.webp');
  handleMessage(t.room, dm, { type: 'setBattleBackground', mapId: other.id });
  assert.equal(t.room.battle.walls, undefined);
  const scene = t.room.adventure.scenes.find((s) => s.battle)!;
  handleMessage(t.room, dm, { type: 'startSceneBattle', sceneId: scene.id });
  assert.equal(t.room.battle.walls!.length, 3);
});
