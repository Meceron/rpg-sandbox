import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverBetween, hexKey } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, setAttackRng, type Actor } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };

let seq = 0;
/** An archer (a player's) and a target 2 hexes apart on a 30 x 20 grid; `more` adds other tokens. */
function setup(ruleset = 'dnd5e-wow') {
  setAttackRng(() => 0.5);
  const room = createRoom(`TAC${++seq}`, 'Teszt', ruleset, 'u-dm');
  const p = addPlayer(room, 'Sylvanas', `u-sylv-${seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const add = (name: string, q: number, r: number, extra: object = {}) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'npc', ownerId: null, hp: 30, maxHp: 30, ac: 12, q, r, ...extra } });
    return room.battle.tokens.find((t) => t.name === name)!;
  };
  const log = () => room.log.map((l) => l.text);
  return { room, player, p, add, log, done: () => setAttackRng(Math.random) };
}
const bow = (extra: object = {}) => ({ custom: { name: 'Íj', bonus: 5, damage: '1d8+3', type: 'piercing', rangeFt: 150 }, ...extra });

test('cover on the hex grid: a creature in the way is half cover, a wall on one side of the line three-quarters, on both sides total', () => {
  const open = { solid: () => false, creature: () => false };
  assert.equal(coverBetween({ q: 2, r: 5 }, { q: 8, r: 5 }, open), null);
  assert.equal(coverBetween({ q: 2, r: 5 }, { q: 8, r: 5 }, { ...open, creature: (q, r) => q === 5 && r === 5 }), 'half');
  assert.equal(coverBetween({ q: 2, r: 5 }, { q: 8, r: 5 }, { ...open, solid: (q, r) => q === 5 && r === 5 }), 'total');
  // (5,5) -> (7,4) runs along the edge between (6,4) and (6,5): a wall in one of them covers one side only
  assert.equal(coverBetween({ q: 5, r: 5 }, { q: 7, r: 4 }, { ...open, solid: (q, r) => q === 6 && r === 5 }), 'three');
  assert.equal(coverBetween({ q: 5, r: 5 }, { q: 7, r: 4 }, { ...open, solid: (q) => q === 6 }), 'total');
  assert.equal(coverBetween({ q: 5, r: 5 }, { q: 6, r: 5 }, { solid: () => true, creature: () => true }), null, 'next door: nothing between');
});

test('cover in an attack: +2 AC behind a creature, +5 behind a wall corner, total cover cannot be attacked; the DM marks cover by hand', () => {
  const { room, add, log, done } = setup();
  try {
    const archer = add('Íjász', 2, 5);
    const target = add('Cél', 8, 5);
    const between = add('Útban', 5, 5);
    // 8 + 5 = 13 hits AC 12, not AC 14
    handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [8], dmg: [[4]] });
    assert.equal(target.hp, 30, 'half cover: 13 vs AC 12 + 2 misses');
    assert.ok(log().some((l) => l.includes('Cél: félfedezék (+2) az AC-re')));
    between.dead = true;
    handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [8], dmg: [[4]] });
    assert.equal(target.hp, 23, 'a dead body is no cover');
    // a wall in the line: total cover
    room.battle.terrain[hexKey(5, 5)] = 'wall';
    assert.throws(
      () => handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [8], dmg: [[4]] }),
      /teljes fedezékben/,
    );
    // three-quarters: a wall on one side of a line along a cell edge
    delete room.battle.terrain[hexKey(5, 5)];
    handleMessage(room, dm, { type: 'moveToken', id: archer.id, q: 5, r: 6 });
    handleMessage(room, dm, { type: 'moveToken', id: target.id, q: 7, r: 5 });
    room.battle.terrain[hexKey(6, 6)] = 'wall';
    handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [11], dmg: [[4]] });
    assert.equal(target.hp, 23, '11 + 5 = 16 vs AC 12 + 5 misses');
    handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [12], dmg: [[4]] });
    assert.equal(target.hp, 16, '17 hits');
    // the DM's mark: a low wall the map does not know
    delete room.battle.terrain[hexKey(6, 6)];
    handleMessage(room, dm, { type: 'rule', action: 'cover', payload: { id: target.id, cover: 'half' } });
    assert.equal(target.cover, 'half');
    handleMessage(room, dm, { type: 'attack', attackerId: archer.id, targetId: target.id, ...bow(), d20: [8], dmg: [[4]] });
    assert.equal(target.hp, 16, 'the marked half cover counts where the map gives none');
    handleMessage(room, dm, { type: 'rule', action: 'cover', payload: { id: target.id, cover: null } });
    assert.equal(target.cover, undefined);
  } finally {
    done();
  }
});

test('surprise (2014): no move, action or reaction in the first turn, a reaction again after it', () => {
  const { room, add, log, done } = setup('dnd5e-2014');
  try {
    const a = add('Orc', 5, 5, { initiative: 15 });
    const b = add('Guard', 6, 5, { initiative: 10 });
    handleMessage(room, dm, { type: 'rule', action: 'surprise', payload: { id: b.id, on: true } });
    assert.equal(b.surprised, true);
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(b.reactionUsed, true, 'no reaction before its first turn');
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, b.id);
    assert.ok(b.actionUsed && b.bonusUsed && b.halted, 'the first turn is lost');
    assert.ok(log().some((l) => l.includes('Guard meglepett: ebben a körben nem mozog')));
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: b.id, targetId: a.id, ...bow() }), /akciód már elhasználtad/);
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(b.surprised, undefined, 'over after its turn');
    assert.ok(!b.reactionUsed, 'it may react again');
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'surprise', payload: { id: b.id, on: true } }), /harc elején/);
  } finally {
    done();
  }
});

test('surprise (2024): only the initiative goes with disadvantage', () => {
  const { room, add, log, done } = setup('dnd5e-2024');
  const rnd = Math.random;
  try {
    const t = add('Guard', 6, 5, { initBonus: 2 });
    handleMessage(room, dm, { type: 'rule', action: 'surprise', payload: { id: t.id, on: true } });
    let i = 0;
    Math.random = () => [0.9, 0.2][i++ % 2]; // d20 19 and 5
    handleMessage(room, dm, { type: 'rollInitiative', ids: [t.id] });
    assert.equal(t.initiative, 7, 'the lower d20 (5) + 2');
    assert.ok(log().some((l) => l.includes('hátrány – meglepett')));
    Math.random = rnd;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(t.surprised, undefined, 'nothing more in the fight');
    assert.ok(!t.reactionUsed);
  } finally {
    Math.random = rnd;
    done();
  }
});
