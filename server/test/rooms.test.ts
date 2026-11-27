import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, buildView, createRoom, handleMessage, UserError, type Actor } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };

function setup() {
  const room = createRoom('TEST01', 'Teszt', 'dnd5e-wow');
  const p = addPlayer(room, 'Arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  const pc = room.battle.tokens[0];
  return { room, p, player, pc };
}

test('player joining creates an owned PC token', () => {
  const { room, p, pc } = setup();
  assert.equal(room.battle.tokens.length, 1);
  assert.equal(pc.ownerId, p.id);
  assert.equal(pc.kind, 'pc');
});

test('players can only move their own token, DM anything', () => {
  const { room, player, pc } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 20 } });
  const gnoll = room.battle.tokens[1];
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: gnoll.id, q: 5, r: 5 }), UserError);
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r });
  handleMessage(room, dm, { type: 'moveToken', id: gnoll.id, q: 8, r: 5 });
  assert.equal(gnoll.q, 8);
});

test('cannot stack tokens or leave the grid', () => {
  const { room, pc } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'A', kind: 'npc' } });
  const a = room.battle.tokens[1];
  assert.throws(() => handleMessage(room, dm, { type: 'moveToken', id: a.id, q: pc.q, r: pc.r }), /foglalt/);
  assert.throws(() => handleMessage(room, dm, { type: 'moveToken', id: a.id, q: -50, r: 0 }), /pályán kívül/);
});

test('combat: movement budget is enforced on the active turn only', () => {
  const { room, player, pc } = setup();
  pc.speed = 15; // 3 hexes
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 10, initBonus: 0 } });
  pc.initiative = 15;
  room.battle.tokens[1].initiative = 5;
  handleMessage(room, dm, { type: 'startCombat' });
  assert.equal(room.battle.combat.turnTokenId, pc.id);
  // 3 hexes ok
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 3, r: pc.r });
  assert.equal(pc.movementUsed, 3);
  // budget spent
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r }), /mozgás/);
  // next turn resets movement, then it is the gnoll's turn so the player is blocked
  handleMessage(room, dm, { type: 'nextTurn' });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q - 1, r: pc.r }), /köröd/);
  handleMessage(room, dm, { type: 'nextTurn' });
  assert.equal(room.battle.combat.round, 2);
  assert.equal(pc.movementUsed, 0);
});

test('walls block players, difficult terrain costs double', () => {
  const { room, player, pc } = setup();
  pc.speed = 10; // 2 hexes
  handleMessage(room, dm, { type: 'paint', cells: [{ q: pc.q + 1, r: pc.r, terrain: 'wall' }] });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r }), /Falba/);
  handleMessage(room, dm, { type: 'paint', cells: [{ q: pc.q, r: pc.r + 1, terrain: 'difficult' }] });
  pc.initiative = 10;
  handleMessage(room, dm, { type: 'startCombat' });
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q, r: pc.r + 1 });
  assert.equal(pc.movementUsed, 2);
});

test('players only see non-hidden tokens and no NPC stats', () => {
  const { room, p } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Orc', kind: 'npc', hp: 30, ac: 13 } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Ambusher', kind: 'npc', hidden: true } });
  const view = buildView(room, { role: 'player', playerId: p.id }, new Set());
  assert.deepEqual(view.battle.tokens.map((t) => t.name), ['Arthas', 'Orc']);
  const orc = view.battle.tokens[1];
  assert.equal(orc.hp, undefined);
  assert.equal(orc.ac, undefined);
  const dmView = buildView(room, dm, new Set());
  assert.equal(dmView.battle.tokens.length, 3);
  assert.equal(dmView.battle.tokens[1].hp, 30);
  assert.equal(JSON.stringify(view).includes('Ambusher'), false);
});

test('players can edit own hp but not conditions or others', () => {
  const { room, player, pc } = setup();
  handleMessage(room, player, { type: 'updateToken', id: pc.id, patch: { hp: 3, conditions: ['prone'], name: 'Hacked' } });
  assert.equal(pc.hp, 3);
  assert.deepEqual(pc.conditions, []);
  assert.equal(pc.name, 'Arthas');
  handleMessage(room, dm, { type: 'updateToken', id: pc.id, patch: { conditions: ['prone', 'bogus'] } });
  assert.deepEqual(pc.conditions, ['prone']);
});

test('DM-only actions are rejected for players', () => {
  const { room, player } = setup();
  for (const msg of [{ type: 'startCombat' }, { type: 'clearTerrain' }, { type: 'resizeGrid', cols: 10, rows: 10 }] as const)
    assert.throws(() => handleMessage(room, player, msg), UserError);
});
