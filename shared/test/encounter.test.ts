import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crXp, encounterMultiplier, encounterRuleOf, rateEncounter } from '../src/index';

test('XP by challenge rating, fractions included', () => {
  assert.deepEqual(['0', '1/8', '1/4', '1/2', '1', '5', '17', '30'].map(crXp), [10, 25, 50, 100, 200, 1800, 18000, 155000]);
  assert.equal(crXp(0.25), 50);
  assert.equal(crXp('99'), 155000, 'above the table: its last row');
});

test('2014: the number of monsters multiplies, a small party counts one step up, a big one a step down', () => {
  assert.deepEqual(
    [1, 2, 3, 6, 7, 10, 11, 14, 15, 40].map((n) => encounterMultiplier(n, 4)),
    [1, 1.5, 2, 2, 2.5, 2.5, 3, 3, 4, 4],
  );
  assert.deepEqual([encounterMultiplier(1, 2), encounterMultiplier(15, 2)], [1.5, 5]);
  assert.deepEqual([encounterMultiplier(1, 6), encounterMultiplier(15, 6)], [0.5, 3]);
});

test('2014: the example of the rules (three 3rd-level heroes and a 2nd-level one, a bugbear and three hobgoblins) is hard', () => {
  const r = rateEncounter(
    '2014',
    [3, 3, 3, 2],
    [
      { cr: '1', count: 1 },
      { cr: '1/2', count: 3 },
    ],
  );
  assert.deepEqual(r.limits, [275, 550, 825, 1400]);
  assert.deepEqual([r.xp, r.multiplier, r.adjusted, r.difficulty], [500, 2, 1000, 'high']);
});

test('2014: below the easy threshold it is trivial, from the last one on deadly', () => {
  assert.equal(rateEncounter('2014', [5, 5, 5, 5], [{ cr: '1', count: 1 }]).difficulty, 'trivial');
  assert.equal(rateEncounter('2014', [1, 1, 1, 1], [{ cr: '2', count: 1 }]).difficulty, 'deadly');
});

test('2024: no multiplier; a budget is what a difficulty may spend at most', () => {
  const party = [1, 1, 1, 1]; // 200 / 300 / 400
  const at = (count: number) => rateEncounter('2024', party, [{ cr: '1/4', count }]);
  assert.deepEqual(at(4).limits, [200, 300, 400]);
  assert.deepEqual([at(4).difficulty, at(5).difficulty, at(8).difficulty, at(9).difficulty], ['low', 'moderate', 'high', 'over']);
  assert.equal(at(8).adjusted, 400);
});

test('nobody to fight, or nobody to fight them: no verdict', () => {
  assert.equal(rateEncounter('2024', [3], []).difficulty, null);
  assert.equal(rateEncounter('2014', [], [{ cr: '1', count: 2 }]).difficulty, null);
});

test('the edition comes from the rulebook, else from the books', () => {
  assert.equal(encounterRuleOf({ id: 'dnd5e-2014', lexicons: ['dnd5e-2024-phb'] }), '2014');
  assert.equal(encounterRuleOf({ id: 'dnd5e', lexicons: ['phb', 'xge'] }), '2014');
  assert.equal(encounterRuleOf({ id: 'dnd5e', lexicons: ['phb', 'xphb'] }), '2024');
  assert.equal(encounterRuleOf({ id: 'dnd5e-wow', lexicons: ['wow', 'xphb'] }), '2024');
  assert.equal(encounterRuleOf({ id: 'dnd5e-open', lexicons: ['dnd5e-2014-core'] }), '2014');
});
