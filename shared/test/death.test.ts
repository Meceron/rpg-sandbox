import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanConditionTurns, damageAtZero, massiveDamage, noDeathSaves, rollDeathSave, tickConditions } from '../src/index';

test('rollDeathSave: 10+ succeeds, less fails, a natural 1 is two failures, a natural 20 gets the hero up', () => {
  let r = rollDeathSave(noDeathSaves(), 14);
  assert.deepEqual([r.kind, r.saves, r.stable, r.dead, r.revived], ['success', { successes: 1, failures: 0 }, false, false, false]);
  r = rollDeathSave(noDeathSaves(), 9);
  assert.deepEqual([r.kind, r.saves], ['failure', { successes: 0, failures: 1 }]);
  assert.equal(rollDeathSave(noDeathSaves(), 10).kind, 'success', '10 is a success');
  r = rollDeathSave({ successes: 1, failures: 0 }, 1);
  assert.deepEqual([r.kind, r.saves], ['nat1', { successes: 1, failures: 2 }]);
  r = rollDeathSave({ successes: 2, failures: 2 }, 20);
  assert.deepEqual([r.kind, r.saves, r.revived], ['nat20', { successes: 0, failures: 0 }, true], 'the saves reset');
});

test('rollDeathSave: three successes make the hero stable, three failures kill', () => {
  let s = noDeathSaves();
  for (const d of [12, 15]) s = rollDeathSave(s, d).saves;
  const stable = rollDeathSave(s, 18);
  assert.deepEqual([stable.stable, stable.dead, stable.saves.successes], [true, false, 3]);
  let f = noDeathSaves();
  for (const d of [3, 4]) f = rollDeathSave(f, d).saves;
  const dead = rollDeathSave(f, 5);
  assert.deepEqual([dead.dead, dead.stable, dead.saves.failures], [true, false, 3]);
  assert.equal(rollDeathSave({ successes: 0, failures: 2 }, 1).dead, true, 'a natural 1 on the second failure: dead, and the count stops at 3');
  assert.equal(rollDeathSave({ successes: 0, failures: 2 }, 1).saves.failures, 3);
});

test('damageAtZero: a failure per hit (two for a crit), massive damage kills at once; a stable hero starts over', () => {
  assert.deepEqual(damageAtZero(noDeathSaves(), 3, 20, false), { saves: { successes: 0, failures: 1 }, dead: false });
  assert.deepEqual(
    damageAtZero({ successes: 2, failures: 1 }, 3, 20, true),
    { saves: { successes: 0, failures: 3 }, dead: true },
    'a crit is two failures; the successes are lost',
  );
  assert.deepEqual(damageAtZero(noDeathSaves(), 20, 20, false).dead, true, 'damage of at least the maximum HP');
  assert.equal(massiveDamage(19, 20), false);
  assert.equal(massiveDamage(20, 20), true);
});

test("tickConditions: timed conditions count down on the token's turn and end at 0; the others stay", () => {
  let t = tickConditions({ stunned: 2, poisoned: 1 }, ['stunned', 'poisoned', 'prone']);
  assert.deepEqual(t, { turns: { stunned: 1 }, conditions: ['stunned', 'prone'], expired: ['poisoned'] });
  t = tickConditions(t.turns, t.conditions);
  assert.deepEqual(t, { turns: {}, conditions: ['prone'], expired: ['stunned'] });
  assert.deepEqual(tickConditions(undefined, ['prone']), { turns: {}, conditions: ['prone'], expired: [] });
  assert.deepEqual(tickConditions({ stunned: 3 }, []), { turns: {}, conditions: [], expired: [] }, 'a timer without its condition is dropped');
});

test('cleanConditionTurns: only for conditions the token has, whole turns 1..99', () => {
  assert.deepEqual(
    cleanConditionTurns({ stunned: 3, poisoned: 2.4, prone: 0, blinded: 5, charmed: 'x', paralyzed: 500 }, [
      'stunned',
      'poisoned',
      'prone',
      'paralyzed',
      'charmed',
    ]),
    { stunned: 3, poisoned: 2, paralyzed: 99 },
  );
  assert.deepEqual(cleanConditionTurns(null, ['stunned']), {});
});
