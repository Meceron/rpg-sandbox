import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axialToOffset, blocksSight, hexKey, offsetToAxial, terrainToRows } from '@rpg/shared';
import { addMap, addPlayer, createRoom, handleMessage, UserError, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

/** A hero in a corridor on row 4, a closed door three columns east, an enemy behind it; fog of war on. */
function corridor() {
  const room: Room = createRoom('DOOR01', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  const other = addPlayer(room, 'Jaina', 'u-jaina');
  const stranger: Actor = { role: 'player', playerId: other.id };
  room.battle.cols = 20;
  room.battle.rows = 9;
  const at = (col: number) => offsetToAxial(col, 4);
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...at(2) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 10, ...at(8) } });
  const hero = room.battle.tokens[0];
  const gnoll = room.battle.tokens[1];
  const map = addMap(room, 'Ködös', 'x.webp');
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id });
  // walls above and below the corridor, a closed door at column 5
  const cells: { q: number; r: number; terrain: 'wall' | 'door' }[] = [];
  for (let col = 0; col < 20; col++) {
    cells.push({ ...offsetToAxial(col, 3), terrain: 'wall' }, { ...offsetToAxial(col, 5), terrain: 'wall' });
  }
  cells.push({ ...at(5), terrain: 'door' });
  handleMessage(room, dm, { type: 'paint', cells });
  const sees = (t: { q: number; r: number }) => buildView(room, player, new Set()).battle.tokens.some((x) => x.name === 'Gnoll' && x.q === t.q && x.r === t.r);
  return { room, player, stranger, hero, gnoll, at, sees };
}

test('a closed door blocks the view (nobody behind it is seen), an open one does not', () => {
  const { room, gnoll, at, sees } = corridor();
  handleMessage(room, dm, { type: 'updateToken', id: gnoll.id, patch: {} });
  assert.equal(sees(gnoll), false, 'the enemy behind the closed door is hidden by the fog');
  handleMessage(room, dm, { type: 'toggleDoor', ...at(5) });
  assert.equal(room.battle.terrain[hexKey(at(5).q, at(5).r)], 'opendoor');
  assert.equal(sees(gnoll), true, 'open: the corridor is straight, the enemy is in sight');
  handleMessage(room, dm, { type: 'toggleDoor', ...at(5) });
  assert.equal(room.battle.terrain[hexKey(at(5).q, at(5).r)], 'door');
});

test('who may open a door: the DM anywhere, a player only next to it with their own hero', () => {
  const { room, player, stranger, hero, at } = corridor();
  // the hero is 3 columns away
  assert.throws(() => handleMessage(room, player, { type: 'toggleDoor', ...at(5) }), /Túl messze/);
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(4) });
  assert.throws(() => handleMessage(room, stranger, { type: 'toggleDoor', ...at(5) }), /Túl messze/, "somebody else's hero does not count");
  handleMessage(room, player, { type: 'toggleDoor', ...at(5) });
  assert.equal(room.battle.terrain[hexKey(at(5).q, at(5).r)], 'opendoor');
  assert.match(room.log.at(-1)!.text, /Arthas kinyitott egy ajtót/);
  handleMessage(room, player, { type: 'toggleDoor', ...at(5) });
  assert.match(room.log.at(-1)!.text, /becsukott/);
  // not a door / off the map
  assert.throws(() => handleMessage(room, player, { type: 'toggleDoor', ...at(3) }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'toggleDoor', q: 99, r: 99 }), /pályán kívül/);
});

test('a hero walking through a closed door opens it; the door cell costs one step like floor', () => {
  const { room, player, hero, at } = corridor();
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(4) });
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(6) }); // through the door at column 5
  assert.deepEqual([hero.q, hero.r], [at(6).q, at(6).r]);
  assert.equal(room.battle.terrain[hexKey(at(5).q, at(5).r)], 'opendoor', 'the door stayed open behind the hero');
});

test('doors can be painted like any terrain and travel in the text rows', () => {
  const { room, at } = corridor();
  const view = buildView(room, dm, new Set());
  const o = axialToOffset(at(5).q, at(5).r);
  assert.equal(view.battle.terrainRows[o.row][o.col], '+');
});

test('a locked door: nobody walks through it, a player cannot open it, only the DM locks and unlocks', () => {
  const { room, player, hero, gnoll, at, sees } = corridor();
  const cell = hexKey(at(5).q, at(5).r);
  handleMessage(room, dm, { type: 'toggleDoor', ...at(5), lock: true });
  assert.equal(room.battle.terrain[cell], 'lockeddoor');
  assert.match(room.log.at(-1)!.text, /bezárult/);
  assert.equal(room.log.at(-1)!.dmOnly, true, 'the players are not told');
  assert.equal(sees(gnoll), false, 'a locked door blocks the view like a closed one');

  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(4) });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(6) }), UserError, 'no path through it');
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(5) }), /zárva/, 'nor onto it');
  assert.throws(() => handleMessage(room, player, { type: 'toggleDoor', ...at(5) }), /zárva/, 'a player cannot open it');
  assert.throws(() => handleMessage(room, player, { type: 'toggleDoor', ...at(5), lock: true }), /Csak a DM/, 'nor lock or unlock it');
  assert.equal(room.battle.terrain[cell], 'lockeddoor');

  handleMessage(room, dm, { type: 'toggleDoor', ...at(5) }); // a plain click of the DM draws the bolt
  assert.equal(room.battle.terrain[cell], 'door', 'unlocked: an ordinary closed door');
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(6) });
  assert.equal(room.battle.terrain[cell], 'opendoor', 'and now it opens as the hero passes');

  handleMessage(room, dm, { type: 'toggleDoor', ...at(5), lock: true }); // an open door can be locked too
  assert.equal(room.battle.terrain[cell], 'lockeddoor');
  handleMessage(room, dm, { type: 'toggleDoor', ...at(5), lock: true });
  assert.equal(room.battle.terrain[cell], 'door');
  assert.throws(() => handleMessage(room, dm, { type: 'toggleDoor', ...at(3), lock: true }), /nincs ajtó/);
});

test('a locked door is painted and saved like any terrain', () => {
  const { room, at } = corridor();
  handleMessage(room, dm, { type: 'paint', cells: [{ ...at(8), terrain: 'lockeddoor' }] });
  assert.equal(room.battle.terrain[hexKey(at(8).q, at(8).r)], 'lockeddoor');
  assert.ok(terrainToRows(room.battle.terrain, room.battle.cols, room.battle.rows).some((row) => row.includes('L')));
  assert.equal(blocksSight('lockeddoor'), true);
});
