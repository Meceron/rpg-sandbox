import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addSpellClasses, convertSpell, convertSpells, spellClasses } from '../src/import/spells';
import type { SpellDef } from '@rpg/shared';

const FIREBALL = {
  name: 'Fireball',
  source: 'XPHB',
  level: 3,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 150 } },
  components: { v: true, s: true, m: 'a ball of bat guano and sulfur' },
  duration: [{ type: 'instant' }],
  entries: [
    'A bright streak flashes. Each creature in a 20-foot-radius Sphere makes a {@filter Dexterity|spells} saving throw, taking {@damage 8d6} Fire damage on a failed save or half as much damage on a successful one.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'Using a Higher-Level Spell Slot',
      entries: ['The damage increases by {@scaledamage 8d6|3-9|1d6} for each spell slot level above 3.'],
    },
  ],
  damageInflict: ['fire'],
  savingThrow: ['dexterity'],
};
const FIRE_BOLT = {
  name: 'Fire Bolt',
  source: 'XPHB',
  level: 0,
  school: 'V',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 120 } },
  components: { v: true, s: true },
  duration: [{ type: 'instant' }],
  entries: ['Make a ranged spell attack. On a hit, the target takes {@damage 1d10} Fire damage.'],
  damageInflict: ['fire'],
  spellAttack: ['R'],
  scalingLevelDice: { label: 'fire damage', scaling: { 1: '1d10', 5: '2d10', 11: '3d10', 17: '4d10' } },
};
const CURE = {
  name: 'Cure Wounds',
  source: 'XPHB',
  level: 1,
  school: 'A',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'touch' } },
  components: { v: true, s: true },
  duration: [{ type: 'instant' }],
  entries: ['A creature you touch regains a number of Hit Points equal to {@dice 2d8} plus your spellcasting ability modifier.'],
  entriesHigherLevel: [{ type: 'entries', entries: ['The healing increases by {@scaledice 2d8|1-9|2d8} for each spell slot level above 1.'] }],
};
const HOLD = {
  name: 'Hold Person',
  source: 'XPHB',
  level: 2,
  school: 'E',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'feet', amount: 60 } },
  components: { v: true, s: true, m: { text: 'a straight piece of iron' } },
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
  entries: ['Choose a Humanoid. The target must succeed on a Wisdom saving throw or have the {@condition Paralyzed|XPHB} condition.'],
  savingThrow: ['wisdom'],
  conditionInflict: ['paralyzed'],
};
const RITUAL = {
  name: 'Detect Magic',
  source: 'WoW',
  level: 1,
  school: 'D',
  time: [{ number: 1, unit: 'action' }],
  range: { type: 'point', distance: { type: 'self' } },
  components: { v: true, s: true },
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
  meta: { ritual: true },
  entries: ['You sense magic.'],
};
const SLOW = {
  name: 'Find Familiar',
  source: 'XPHB',
  level: 1,
  school: 'C',
  time: [{ number: 1, unit: 'hour' }],
  range: { type: 'point', distance: { type: 'feet', amount: 10 } },
  components: { v: true },
  duration: [{ type: 'instant' }],
  entries: ['A spirit appears.'],
};

test('convertSpell: a saving-throw spell with half damage and a higher-slot bonus', () => {
  const s = convertSpell(FIREBALL, ['XPHB'])!;
  assert.deepEqual([s.id, s.level, s.castingTime, s.range, s.duration, s.concentration], ['fireball', 3, 'action', '150 láb', 'Azonnali', false]);
  assert.deepEqual(s.save, { ability: 'dex', half: true });
  assert.deepEqual(s.damage, [{ dice: '8d6', flat: 0, type: 'fire' }]);
  assert.equal(s.higherDice, '1d6');
  assert.match(s.components, /^V, S, M \(a ball of bat guano/);
  assert.ok(!s.text.includes('{@'), 'tags are stripped');
});

test('convertSpell: a cantrip attack scales with the caster level', () => {
  const s = convertSpell(FIRE_BOLT, ['XPHB'])!;
  assert.deepEqual([s.level, s.attack, s.save], [0, 'ranged', undefined]);
  assert.deepEqual(s.cantripDice, { 1: '1d10', 5: '2d10', 11: '3d10', 17: '4d10' });
});

test('convertSpell: healing, conditions with their duration, concentration, ritual, long casting time', () => {
  const cure = convertSpell(CURE, ['XPHB'])!;
  assert.deepEqual([cure.heal, cure.damage, cure.higherDice, cure.range], [{ dice: '2d8', addMod: true }, undefined, '2d8', 'Érintés']);
  const hold = convertSpell(HOLD, ['XPHB'])!;
  assert.deepEqual(
    [hold.concentration, hold.conditions, hold.conditionRounds, hold.save],
    [true, ['paralyzed'], 10, { ability: 'wis', half: false }],
    '1 minute = 10 rounds',
  );
  assert.equal(hold.duration, 'Koncentráció, 1 perc');
  assert.match(hold.components, /M \(a straight piece of iron\)/);
  const ritual = convertSpell(RITUAL, ['XPHB'])!;
  assert.deepEqual([ritual.ritual, ritual.range, ritual.id], [true, 'Önmaga', 'detect-magic-wow']);
  assert.equal(convertSpell(SLOW, ['XPHB'])!.castingTime, 'longer');
  assert.equal(convertSpell({ name: 'Broken' }, ['XPHB']), null, 'no level: not a spell');
});

test('convertSpells: only the wanted sources; the first source has plain ids, the others get a suffix', () => {
  const list = convertSpells([{ spell: [FIREBALL, RITUAL, { ...FIREBALL, source: 'PHB' }] }], ['WoW', 'XPHB']);
  assert.deepEqual(
    list.map((s) => s.id),
    ['fireball-xphb', 'detect-magic'],
  );
});

test('convertSpell: the area of effect from the range (self-origin) and from the text (point-origin)', () => {
  const fireball = convertSpell(
    {
      ...FIREBALL,
      entries: [
        'Each creature in a 20-foot-radius {@variantrule Sphere [Area of Effect]|XPHB|Sphere} centered on that point makes a save, taking {@damage 8d6} Fire damage.',
      ],
    },
    ['XPHB'],
  )!;
  assert.deepEqual(fireball.area, { shape: 'sphere', size: 20, origin: 'point' });
  const cone = convertSpell(
    {
      ...FIREBALL,
      name: 'Burning Hands',
      range: { type: 'cone', distance: { type: 'feet', amount: 15 } },
      entries: ['Each creature in a 15-foot Cone makes a save, taking {@damage 3d6} Fire damage.'],
    },
    ['XPHB'],
  )!;
  assert.deepEqual(cone.area, { shape: 'cone', size: 15, origin: 'self' });
  const bolt = convertSpell(
    {
      ...FIREBALL,
      name: 'Lightning Bolt',
      range: { type: 'line', distance: { type: 'feet', amount: 100 } },
      entries: ['A stroke of lightning forming a 100-foot-long, 5-foot-wide Line blasts out from you, taking {@damage 8d6} Lightning damage.'],
    },
    ['XPHB'],
  )!;
  assert.deepEqual(bolt.area, { shape: 'line', size: 100, width: 5, origin: 'self' });
  const aura = convertSpell(
    {
      ...FIREBALL,
      name: 'Spirit Guardians',
      range: { type: 'emanation', distance: { type: 'feet', amount: 15 } },
      entries: ['Spirits flit around you in a 15-foot Emanation, taking {@damage 3d8} Radiant damage.'],
    },
    ['XPHB'],
  )!;
  assert.deepEqual(aura.area, { shape: 'emanation', size: 15, origin: 'self' });
  const storm = convertSpell(
    {
      ...FIREBALL,
      name: 'Sleet Storm',
      entries: ['Sleet falls in a 40-foot-tall, 20-foot-radius Cylinder centered on a point you choose within range, taking {@damage 2d6} Cold damage.'],
    },
    ['XPHB'],
  )!;
  assert.deepEqual(storm.area, { shape: 'cylinder', size: 20, origin: 'point' });
  const cube = convertSpell(
    { ...FIREBALL, name: 'Hypnotic Pattern', entries: ['Each creature in a 30-foot Cube within range, taking {@damage 1d4} damage.'] },
    ['XPHB'],
  )!;
  assert.deepEqual(cube.area, { shape: 'cube', size: 30, origin: 'point' });
  assert.equal(convertSpell(HOLD, ['XPHB'])!.area, undefined);
});

test('convertSpell: an area that stays (starts its turn there / enters for the first time) is persistent, with its rounds; an instant blast is not', () => {
  const base = {
    name: 'X',
    source: 'XPHB',
    level: 3,
    school: 'C',
    time: [{ number: 1, unit: 'action' }],
    components: { v: true, s: true },
    damageInflict: ['radiant'],
    savingThrow: ['wisdom'],
  };
  const guardians = convertSpell(
    {
      ...base,
      name: 'Spirit Guardians',
      range: { type: 'emanation', distance: { type: 'feet', amount: 15 } },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
      entries: [
        'Spirits flit around you in a 15-foot Emanation. Each creature of your choice that enters the area for the first time on a turn or starts its turn there makes a Wisdom saving throw, taking {@damage 3d8} Radiant damage.',
      ],
    },
    ['XPHB'],
  )!;
  assert.equal(guardians.persistent, true);
  assert.equal(guardians.zoneRounds, 99, 'ten minutes: capped');
  const moonbeam = convertSpell(
    {
      ...base,
      name: 'Moonbeam',
      range: { type: 'point', distance: { type: 'feet', amount: 120 } },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
      entries: [
        'A silvery beam in a 5-foot-radius, 40-foot-high Cylinder. A creature that enters the area for the first time on a turn or starts its turn there makes a Constitution save, taking {@damage 2d10} Radiant damage.',
      ],
    },
    ['XPHB'],
  )!;
  assert.equal(moonbeam.persistent, true);
  assert.equal(moonbeam.zoneRounds, 10, 'a minute: ten rounds');
  const burst = convertSpell(
    {
      ...base,
      name: 'Fireball',
      range: { type: 'point', distance: { type: 'feet', amount: 150 } },
      duration: [{ type: 'instant' }],
      entries: ['Each creature in a 20-foot-radius Sphere makes a Dexterity saving throw, taking {@damage 8d6} Fire damage.'],
    },
    ['XPHB'],
  )!;
  assert.equal(burst.persistent, undefined, 'an instant spell leaves nothing behind');
});

test('spell class lists: from the 5e.tools lookup, every book that lists the spell counts; an unknown spell keeps what it had', () => {
  const lookup = {
    xphb: {
      'eldritch blast': { class: { XPHB: { Warlock: true }, WoW: { Warlock: { definedInSources: ['WoW'] } } } },
      guidance: { class: { XPHB: { Cleric: true, Druid: true }, WoW: { Priest: { definedInSources: ['WoW'] } } } },
    },
  };
  assert.deepEqual(spellClasses(lookup, 'XPHB', 'Eldritch Blast'), ['Warlock']);
  assert.deepEqual(spellClasses(lookup, 'XPHB', 'Guidance'), ['Cleric', 'Druid', 'Priest']);
  assert.equal(spellClasses(lookup, 'WoW', 'Guidance'), undefined);
  const spells = [
    { name: 'Guidance', source: 'XPHB' },
    { name: 'Arcane Pulse', source: 'WoW', classes: ['Mage'] },
  ] as SpellDef[];
  assert.equal(addSpellClasses(spells, lookup), 1);
  assert.deepEqual(
    spells.map((s) => s.classes),
    [['Cleric', 'Druid', 'Priest'], ['Mage']],
  );
});
