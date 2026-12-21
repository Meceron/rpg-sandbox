import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenOptions, featureRulesFor, optionFeaturesOf, optionsFor, sanitizeOptions } from '../src';

const keys = (o: { key: string }[]) => o.map((x) => x.key);

test("feature options: the 2024 text names its options, the 2014 rulebook's text gets the 2014 list", () => {
  const prey24 = { name: "Hunter's Prey", text: 'Colossus Slayer. Your tenacity ... Horde Breaker. Once on each of your turns ...' };
  const prey14 = { name: 'Hunter’s Prey', text: 'At 3rd level, you gain one of the following features of your choice.' };
  assert.deepEqual(keys(optionsFor(prey24)), ['colossus-slayer', 'horde-breaker']);
  assert.deepEqual(keys(optionsFor(prey14)), ['colossus-slayer', 'giant-killer', 'horde-breaker']);
  assert.deepEqual(keys(optionsFor({ name: 'Defensive Tactics', text: 'Escape the Horde. ... Multiattack Defense. ...' })), [
    'escape-the-horde',
    'multiattack-defense',
  ]);
  // the 2024 Superior Hunter's Defense is no choice
  assert.deepEqual(optionsFor({ name: "Superior Hunter's Defense", text: 'you can take a Reaction to give yourself Resistance to that damage' }), []);
  assert.equal(optionsFor({ name: 'Rage', text: '' }).length, 0);
});

test('feature options: a chosen option fits the hero, is cleaned on save, and its rule is found', () => {
  const features = [
    { name: "Hunter's Prey", text: 'At 3rd level, you gain one of the following features of your choice.' },
    { name: 'Defensive Tactics', text: 'At 7th level ...' },
  ];
  assert.deepEqual(
    optionFeaturesOf(features).map((f) => f.feature),
    ["hunter's prey", 'defensive tactics'],
  );
  const chosen = chosenOptions(features, { "hunter's prey": 'giant-killer', 'defensive tactics': 'colossus-slayer' });
  assert.deepEqual(keys(chosen), ['giant-killer']); // an option of another feature is left out
  assert.deepEqual(sanitizeOptions({ "hunter's prey": 'horde-breaker', x: 'y', 'defensive tactics': 'giant-killer', z: 3 }), {
    "hunter's prey": 'horde-breaker',
  });
  const rules = featureRulesFor(
    [...features, ...chosen.map((o) => ({ source: 'Ranger', name: o.name, text: o.text }))].map((f) => ({ source: 'Ranger', ...f })),
  );
  assert.ok(rules.some((r) => r.key === 'giant-killer'));
});
