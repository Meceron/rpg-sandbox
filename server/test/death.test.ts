import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offsetToAxial } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, setAttackRng, UserError, type Actor } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

/** A hero (20 HP) next to a monster (30 HP, AC 12) on a 30 x 20 grid; initiative set, combat not started. */
function setup() {
  setAttackRng(() => 0.5);
  const room = createRoom('DTH001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, {
    type: 'addToken',
    token: { name: 'Arthas', kind: 'pc', ownerId: p.id, hp: 20, maxHp: 20, ac: 12, speed: 30, ...offsetToAxial(5, 5) },
  });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 30, maxHp: 30, ac: 12, speed: 30, ...offsetToAxial(6, 5) } });
  const pc = room.battle.tokens.find((t) => t.kind === 'pc')!;
  const gnoll = room.battle.tokens.find((t) => t.kind === 'npc')!;
  return { room, player, pc, gnoll, done: () => setAttackRng(Math.random) };
}

const log = (room: ReturnType<typeof setup>['room']) => room.log.map((l) => l.text);
const hit = (room: ReturnType<typeof setup>['room'], from: string, to: string, damage: number, d20: number | number[] = 15, rangeFt = 5) =>
  handleMessage(room, dm, {
    type: 'attack',
    attackerId: from,
    targetId: to,
    custom: { name: 'Csapás', bonus: 5, damage: String(damage), rangeFt },
    d20: Array.isArray(d20) ? d20 : [d20],
  });

test('dying: a hero at 0 HP is unconscious with death saves, a monster at 0 HP is dead', () => {
  const { room, pc, gnoll, done } = setup();
  try {
    hit(room, gnoll.id, pc.id, 25); // 25 >= 20 HP but the overflow (5) is less than the maximum HP: down, not dead
    assert.deepEqual(
      [pc.hp, pc.dead, pc.stable, pc.deathSaves, pc.conditions.includes('unconscious')],
      [0, undefined, false, { successes: 0, failures: 0 }, true],
    );
    assert.ok(log(room).some((l) => l.includes('Arthas elesett: haldoklik')));
    hit(room, pc.id, gnoll.id, 50);
    assert.deepEqual([gnoll.hp, gnoll.dead], [0, true], 'a monster does not make death saves');
    assert.ok(log(room).some((l) => l.includes('💀 Gnoll elesett')));
    assert.throws(() => hit(room, pc.id, gnoll.id, 5), /már halott/, 'nobody attacks the dead');
  } finally {
    done();
  }
});

test('dying: massive damage kills a hero outright, damage at 0 HP is a failed save (two for a crit), healing wakes the hero up', () => {
  const { room, pc, gnoll, done } = setup();
  try {
    hit(room, gnoll.id, pc.id, 40); // overflow 20 >= max HP 20
    assert.deepEqual([pc.hp, pc.dead], [0, true]);
    assert.ok(log(room).some((l) => l.includes('☠ Arthas meghalt (a sebzés megölte egy csapásra)')));

    // back to life with healing (the DM sets the HP): everything resets
    handleMessage(room, dm, { type: 'updateToken', id: pc.id, patch: { hp: 5 } });
    assert.deepEqual([pc.hp, pc.dead, pc.deathSaves, pc.conditions.includes('unconscious')], [5, false, undefined, false]);

    pc.hp = 3;
    hit(room, gnoll.id, pc.id, 6); // down (overflow 3)
    assert.deepEqual(pc.deathSaves, { successes: 0, failures: 0 });
    handleMessage(room, dm, { type: 'moveToken', id: gnoll.id, ...offsetToAxial(8, 5) }); // 3 hexes (15 ft) away: no longer next to the hero
    hit(room, gnoll.id, pc.id, 4, [15, 15], 30); // an unconscious target: advantage (two d20s)
    assert.deepEqual(pc.deathSaves, { successes: 0, failures: 1 }, 'a hit on a downed hero: one failure');
    hit(room, gnoll.id, pc.id, 4, [20, 3], 30); // a natural 20: a critical hit, two failures
    assert.equal(pc.dead, true, '1 + 2 = three failures');
    assert.throws(() => hit(room, gnoll.id, pc.id, 1), /már halott/);
    // a monster brought back with HP lives again
    hit(room, pc.id, gnoll.id, 99, 15, 30);
    handleMessage(room, dm, { type: 'updateToken', id: gnoll.id, patch: { hp: 4 } });
    assert.deepEqual([gnoll.dead, gnoll.hp], [false, 4]);
  } finally {
    done();
  }
});

test('death saves: only for a downed hero (DM any, player their own on their turn, once a turn); success / failure / stable / dead / natural 20', () => {
  const { room, player, pc, gnoll, done } = setup();
  try {
    const save = (d20?: number, who: Actor = dm) => handleMessage(room, who, { type: 'deathSave', id: pc.id, ...(d20 !== undefined ? { d20 } : {}) });
    assert.throws(() => save(12), /nincs halálmentője/, 'a hero with HP does not save');
    hit(room, gnoll.id, pc.id, 25);
    assert.throws(() => handleMessage(room, player, { type: 'deathSave', id: gnoll.id, d20: 12 }), /nem a te karaktered/);

    save(14, player);
    assert.deepEqual(pc.deathSaves, { successes: 1, failures: 0 });
    assert.match(log(room).at(-1)!, /Arthas halálmentője: d20 \[14\] – siker \(1\/3 siker, 0\/3 kudarc\)/);
    const n = buildView(room, dm, new Set()).rolls.at(-1)!;
    assert.deepEqual([n.purpose, n.playerId !== null], ['Halálmentő: Arthas', true], 'the DM is told');

    save(5);
    save(1);
    assert.deepEqual(pc.deathSaves, { successes: 1, failures: 3 }, 'a natural 1 is two failures');
    assert.deepEqual([pc.dead, pc.conditions.includes('unconscious')], [true, true]);
    assert.throws(() => save(12), /nincs halálmentője/, 'the dead do not save');

    // stable
    handleMessage(room, dm, { type: 'updateToken', id: pc.id, patch: { hp: 4 } });
    hit(room, gnoll.id, pc.id, 10);
    save(10);
    save(11);
    save(19);
    assert.deepEqual([pc.stable, pc.dead, pc.hp], [true, false, 0]);
    assert.ok(log(room).some((l) => l.includes('stabilizálódott')));
    assert.throws(() => save(12), /stabil/);
    hit(room, gnoll.id, pc.id, 3); // a hit on a stable hero starts the saves over; next to an unconscious hero a hit is critical: two failures
    assert.deepEqual([pc.stable, pc.deathSaves], [false, { successes: 0, failures: 2 }]);

    // a natural 20 gets up with 1 HP and the saves reset
    save(20);
    assert.deepEqual([pc.hp, pc.deathSaves, pc.conditions.includes('unconscious'), pc.dead], [1, undefined, false, false]);
    assert.ok(log(room).some((l) => l.includes('Arthas magához tért')));
  } finally {
    done();
  }
});

test("death saves in combat: on the hero's own turn, once a turn; the dead are skipped and the dying reminded", () => {
  const { room, player, pc, gnoll, done } = setup();
  try {
    pc.initiative = 15;
    gnoll.initiative = 18;
    handleMessage(room, dm, { type: 'startCombat' });
    hit(room, gnoll.id, pc.id, 25);
    assert.throws(() => handleMessage(room, player, { type: 'deathSave', id: pc.id, d20: 12 }), /Nem a te köröd/);
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    assert.ok(
      log(room).some((l) => l.includes('Arthas haldoklik: halálmentő! (0/3 siker, 0/3 kudarc)')),
      "the table is reminded at the start of the dying hero's turn",
    );
    handleMessage(room, player, { type: 'deathSave', id: pc.id, d20: 12 });
    assert.throws(() => handleMessage(room, player, { type: 'deathSave', id: pc.id, d20: 12 }), /már dobtál/, 'one a turn');
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, player, { type: 'deathSave', id: pc.id, d20: 12 }); // the next round: allowed again
    assert.equal(pc.deathSaves!.successes, 2);

    // a dead monster does not get a turn
    gnoll.dead = true;
    gnoll.hp = 0;
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id, 'the turn passes the dead gnoll');
    assert.ok(room.battle.combat.round >= 3);
  } finally {
    done();
  }
});

test("conditions count down: a timed condition ends after that many of the token's own turns", () => {
  const { room, pc, gnoll, done } = setup();
  try {
    pc.initiative = 15;
    gnoll.initiative = 18;
    handleMessage(room, dm, {
      type: 'updateToken',
      id: gnoll.id,
      patch: { conditions: ['stunned', 'prone'], conditionTurns: { stunned: 2, poisoned: 5, prone: 0 } },
    });
    assert.deepEqual(gnoll.conditionTurns, { stunned: 2 }, 'only conditions the token has, and 1 or more turns');
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' }); // the gnoll's turn ends: 2 -> 1
    assert.deepEqual([gnoll.conditions, gnoll.conditionTurns], [['stunned', 'prone'], { stunned: 1 }]);
    handleMessage(room, dm, { type: 'nextTurn' }); // the hero's turn ends: nothing to count
    handleMessage(room, dm, { type: 'nextTurn' }); // the gnoll again: 1 -> 0: over
    assert.deepEqual([gnoll.conditions, gnoll.conditionTurns], [['prone'], undefined]);
    assert.ok(log(room).some((l) => l.includes('⏳ Gnoll: Kábult véget ért')));
    // removing the condition by hand drops its timer
    handleMessage(room, dm, { type: 'updateToken', id: gnoll.id, patch: { conditions: ['poisoned'], conditionTurns: { poisoned: 3 } } });
    handleMessage(room, dm, { type: 'updateToken', id: gnoll.id, patch: { conditions: [] } });
    assert.equal(gnoll.conditionTurns, undefined);
  } finally {
    done();
  }
});

test('helpless heroes do not walk: stunned, unconscious, dead', () => {
  const { room, player, pc, done } = setup();
  try {
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(4, 5) });
    pc.conditions = ['stunned'];
    assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(3, 5) }), /nem mozoghat \(Kábult\)/);
    pc.conditions = [];
    pc.dead = true;
    assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(3, 5) }), /halott/);
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(3, 5) }); // the DM may move anyone
    assert.throws(() => handleMessage(room, player, { type: 'deathSave', id: pc.id }), UserError);
  } finally {
    done();
  }
});
