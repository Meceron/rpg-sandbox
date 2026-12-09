import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invocationBoost, invocationCantrips, sanitizeFeatChoices, type Catalog, type FeatDef, type SpellDef } from '@rpg/shared';

const feat = (id: string, name: string, text: string): FeatDef => ({ id, name, category: 'invocation', text }) as FeatDef;
const spell = (id: string, name: string, range: string, dice = '1d10'): SpellDef =>
  ({ id, name, level: 0, range, damage: [{ dice, flat: 0, type: 'force' }] }) as SpellDef;

const AGONY_2014 = feat('agony14', 'Agonizing Blast', 'When you cast eldritch blast, add your Charisma modifier to the damage it deals on a hit.');
const SPEAR_2014 = feat('spear14', 'Eldritch Spear', 'When you cast eldritch blast, its range is 300 feet.');
const AGONY_2024 = feat(
  'agony24',
  'Agonizing Blast',
  'Choose one of your known Warlock cantrips that deals damage. You can add your Charisma modifier to that spell’s damage rolls.',
);
const SPEAR_2024 = feat(
  'spear24',
  'Eldritch Spear',
  'Choose one of your known Warlock cantrips that deals damage and has a range of 10+ feet. When you cast that spell, its range increases by a number of feet equal to 30 times your Warlock level.',
);
const EB = spell('eb', 'Eldritch Blast', '120 láb');
const SHOCK = spell('shock', 'Shocking Grasp', 'Érintés', '1d8');
const FIRE = spell('fire', 'Fire Bolt', '120 láb');

test('Agonizing Blast: the Charisma modifier for every beam of Eldritch Blast', () => {
  assert.equal(invocationBoost({ level: 1 }, [AGONY_2014], EB, 3).flat, 3);
  assert.equal(invocationBoost({ level: 5 }, [AGONY_2014], EB, 3).flat, 6); // two beams
  assert.equal(invocationBoost({ level: 5 }, [AGONY_2014], FIRE, 3).flat, 0);
  assert.deepEqual(invocationBoost({ level: 5 }, [], EB, 3), { flat: 0, reachFt: 120, pushFt: 0, by: [] });
});

test('2024 invocations work on the chosen cantrip, Eldritch Blast until one is chosen', () => {
  assert.equal(invocationBoost({ level: 1 }, [AGONY_2024], EB, 4).flat, 4);
  const chosen = { level: 1, featChoices: { agony24: { spell: 'fire' } } };
  assert.equal(invocationBoost(chosen, [AGONY_2024], FIRE, 4).flat, 4);
  assert.equal(invocationBoost(chosen, [AGONY_2024], EB, 4).flat, 0);
});

test('Eldritch Spear: 300 feet (2014), 30 feet per Warlock level more (2024)', () => {
  assert.equal(invocationBoost({ level: 2 }, [SPEAR_2014], EB, 3).reachFt, 300);
  const b = invocationBoost({ level: 5 }, [SPEAR_2024, AGONY_2024], EB, 3);
  assert.equal(b.reachFt, 120 + 150);
  assert.deepEqual(b.by, ['Eldritch Spear', 'Agonizing Blast']);
});

test('the cantrips an invocation can be put on', () => {
  assert.deepEqual(
    invocationCantrips(AGONY_2024, [EB, SHOCK, FIRE]).map((s) => s.id),
    ['eb', 'shock', 'fire'],
  );
  // Eldritch Spear: only a cantrip reaching 10 feet or more
  assert.deepEqual(
    invocationCantrips(SPEAR_2024, [EB, SHOCK, FIRE]).map((s) => s.id),
    ['eb', 'fire'],
  );
});

test('a repeatable invocation taken twice works on two cantrips, never twice on one (Robi: 2024 Agonizing Blast)', () => {
  const two = { level: 5, feats: ['agony24', 'agony24'], featChoices: { agony24: { spell: 'fire', also: [''] } } };
  assert.equal(invocationBoost(two, [AGONY_2024], FIRE, 4).flat, 4, 'the first copy: Fire Bolt, once');
  assert.equal(invocationBoost(two, [AGONY_2024], EB, 4).flat, 8, 'the second copy: Eldritch Blast (two beams)');
  assert.equal(invocationBoost(two, [AGONY_2024], SHOCK, 4).flat, 0);
  // a second copy with nothing chosen adds nothing yet
  const unpicked = { level: 1, feats: ['agony24', 'agony24'], featChoices: {} };
  assert.equal(invocationBoost(unpicked, [AGONY_2024], EB, 4).flat, 4);
  // one copy: its `also` is ignored
  assert.equal(invocationBoost({ ...two, feats: ['agony24'] }, [AGONY_2024], EB, 4).flat, 0);

  const catalog = { feats: [AGONY_2024] } as unknown as Catalog;
  const save = (feats: string[], choice: object) => sanitizeFeatChoices({ feats }, { agony24: choice }, catalog).agony24;
  assert.deepEqual(save(['agony24', 'agony24'], { spell: 'fire', also: ['fire'] }), { spell: 'fire' }, 'the same cantrip twice is dropped');
  assert.deepEqual(save(['agony24', 'agony24'], { spell: 'fire', also: ['shock', 'eb'] }), { spell: 'fire', also: ['shock'] }, 'no more than the copies');
  assert.deepEqual(save(['agony24'], { spell: 'fire', also: ['shock'] }), { spell: 'fire' });
});
