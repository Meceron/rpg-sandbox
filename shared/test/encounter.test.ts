import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIOMES, TOWN, crToNumber, crXp, encounterMultiplier, encounterRuleOf, environmentsOf, livesIn, rateEncounter, suggestEncounters } from '../src/index';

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

const BEASTS = ['0', '1/8', '1/4', '1/2', '1', '2', '3', '4', '5', '8', '20'].flatMap((cr) =>
  ['beast', 'undead'].map((type) => ({ id: `${type}-${cr}`, name: `${type} ${cr}`, type, cr, crNum: crToNumber(cr) })),
);

test('suggestions: they have the wanted difficulty by both editions, at every level of a party', () => {
  for (const rule of ['2014', '2024'] as const)
    for (const difficulty of ['low', 'moderate', 'high'] as const)
      for (const levels of [[1, 1, 1, 1], [5, 5, 4], [3]]) {
        const ideas = suggestEncounters(BEASTS, { rule, levels, difficulty });
        assert.ok(ideas.length > 0, `${rule} ${difficulty} ${levels}`);
        for (const i of ideas) {
          assert.equal(i.rating.difficulty, difficulty);
          const foes = i.foes.map((f) => ({ cr: BEASTS.find((m) => m.id === f.monsterId)!.cr, count: f.count }));
          assert.equal(rateEncounter(rule, levels, foes).difficulty, difficulty, 'the list itself says the same');
        }
      }
});

test('suggestions: different creatures in each, of the wanted type, and who stands there already counts', () => {
  const wish = { rule: '2014' as const, levels: [3, 3, 3, 3], difficulty: 'high' as const, type: 'undead' };
  const ideas = suggestEncounters(BEASTS, wish);
  const ids = ideas.flatMap((i) => i.foes.map((f) => f.monsterId));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.startsWith('undead')));
  const already = [{ cr: '3', count: 1 }];
  for (const i of suggestEncounters(BEASTS, { ...wish, already })) assert.ok(i.rating.xp > 700 && i.rating.difficulty === 'high');
  assert.deepEqual(suggestEncounters(BEASTS, { ...wish, already: [{ cr: '20', count: 1 }] }), [], 'it is above that already');
  assert.deepEqual(suggestEncounters(BEASTS, { ...wish, levels: [] }), []);
  assert.deepEqual(suggestEncounters([], wish), []);
});

test('a creature lives where its book says, else where its name, type or movement tells', () => {
  const at = (name: string, type: string, more = {}) => [...BIOMES.map((b) => b.id), 'snow', 'coast', TOWN].filter((l) => livesIn({ name, type, ...more }, l));
  assert.deepEqual(at('Wolf', 'beast', { environment: ['desert', 'mountain'] }), ['desert'], 'the book is right, whatever the name says');
  assert.deepEqual(at('Reed Lurker', 'monstrosity', { environment: ['swamp', 'underdark'] }), ['swamp', 'cave', 'mine']);
  assert.ok(at('Wolf', 'beast').includes('forest') && !at('Wolf', 'beast').includes('desert'));
  assert.deepEqual(at('Yeti', 'monstrosity'), ['snow']);
  assert.deepEqual(at('Giant Crab', 'beast'), ['coast']);
  assert.deepEqual(at('Balor', 'fiend'), [], 'of another plane');
  assert.deepEqual(at('Balor', 'fiend', { environment: ['any'] }).length, new Set([...BIOMES.map((b) => b.id), 'snow', 'coast', TOWN]).size);
  assert.deepEqual(environmentsOf({ name: 'Lurking Eel', type: 'beast', speed: 5, speedText: '5 ft., swim 30 ft.' }), ['underwater']);
  assert.ok(livesIn({ name: 'Balor', type: 'fiend' }, 'moon'), 'a landscape nobody is listed for suits all');
  for (const b of BIOMES) assert.ok(!livesIn({ name: 'Balor', type: 'fiend' }, b.id), `${b.id} is not in LANDS (habitat.ts)`);
});

test('suggestions for a landscape: only creatures that live there, none when nobody does', () => {
  const bog = BEASTS.map((m) => ({ ...m, environment: m.type === 'beast' ? ['swamp'] : ['desert'] }));
  const wish = { rule: '2014' as const, levels: [3, 3, 3, 3], difficulty: 'moderate' as const };
  const ideas = suggestEncounters(bog, { ...wish, land: 'swamp' });
  assert.ok(ideas.length > 0);
  assert.ok(ideas.every((i) => i.foes.every((f) => f.monsterId.startsWith('beast'))));
  assert.deepEqual(suggestEncounters(bog, { ...wish, land: 'cave' }), []);
  assert.deepEqual(suggestEncounters(bog, { ...wish, land: 'swamp', type: 'undead' }), []);
});
