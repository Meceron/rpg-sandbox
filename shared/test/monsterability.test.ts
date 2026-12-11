import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abilityBaseName,
  abilityLimit,
  abilitySpent,
  legendaryOf,
  monsterAbilitySpell,
  monsterAbilitySpells,
  monsterSaveEffect,
  monsterSpellRef,
  spellDamage,
  type MonsterDef,
} from '../src/index';

// Made-up creatures in the wordings of the books (not copied from them).

test('limits: recharge, after a rest, per day; the old import kept only the number', () => {
  assert.deepEqual(abilityLimit('Ash Breath (Recharge 5–6)'), { kind: 'recharge', min: 5 });
  assert.deepEqual(abilityLimit('Ash Breath (Recharge 5- 6)'), { kind: 'recharge', min: 5 });
  assert.deepEqual(abilityLimit('Howl (Recharge 6)'), { kind: 'recharge', min: 6 });
  assert.deepEqual(abilityLimit('Ash Breath 4'), { kind: 'recharge', min: 4 });
  assert.deepEqual(abilityLimit('Rally (Recharges after a Short or Long Rest)'), { kind: 'rest' });
  assert.deepEqual(abilityLimit('Blink (3/Day)'), { kind: 'day', per: 3 });
  assert.deepEqual(abilityLimit('Hex Bolt (1/Day Each)'), { kind: 'day', per: 1 });
  assert.equal(abilityLimit('Bite'), null);
  assert.equal(abilityLimit('Claw 1'), null, 'a 1 is no recharge');
  assert.equal(abilityBaseName('Ash Breath (Recharge 5–6)'), 'Ash Breath');
  assert.equal(abilityBaseName('Ash Breath 5'), 'Ash Breath');
  assert.equal(abilityBaseName('Gust (Costs 2 Actions)'), 'Gust');
  assert.equal(abilitySpent({ kind: 'day', per: 3 }, 2), false);
  assert.equal(abilitySpent({ kind: 'day', per: 3 }, 3), true);
  assert.equal(abilitySpent({ kind: 'recharge', min: 5 }, 1), true);
  assert.equal(abilitySpent(null, 5), false);
});

test('save effects: the 2014, 2024 and Hungarian-import wordings', () => {
  const cone14 = monsterSaveEffect(
    'The wyrm exhales ash in a 30-foot cone. Each creature in that area must make a DC 15 Dexterity saving throw, taking 22 (4d10) fire damage on a failed save, or half as much damage on a successful one.',
  );
  assert.deepEqual(cone14, {
    dc: 15,
    ability: 'dex',
    half: true,
    damage: [{ dice: '4d10', flat: 0, type: 'fire' }],
    conditions: [],
    area: { shape: 'cone', size: 30, origin: 'self' },
  });
  const line24 = monsterSaveEffect(
    'Dexterity Saving Throw: DC 17, each creature in a 60-foot-long, 5-foot-wide Line. Failure: 33 (6d10) Lightning damage. Success: Half damage.',
  );
  assert.equal(line24?.dc, 17);
  assert.deepEqual(line24?.area, { shape: 'line', size: 60, width: 5, origin: 'self' });
  assert.equal(line24?.half, true);
  assert.deepEqual(line24?.damage, [{ dice: '6d10', flat: 0, type: 'lightning' }]);
  const hu = monsterSaveEffect('DEX mentő DC 21, each creature in a 60-foot Cone [Area of Effect]. Sikertelen: 59 (17d6) Fire damage. Sikeres: Half damage.');
  assert.equal(hu?.ability, 'dex');
  assert.equal(hu?.dc, 21);
  assert.deepEqual(hu?.area, { shape: 'cone', size: 60, origin: 'self' });
  // around the creature, no half, a condition
  const wings = monsterSaveEffect(
    'The wyrm beats its wings. Each creature within 10 feet of the wyrm must succeed on a DC 16 Dexterity saving throw or take 11 (2d6 + 4) bludgeoning damage and be knocked prone.',
  );
  assert.deepEqual(wings?.area, { shape: 'emanation', size: 10, origin: 'self' });
  assert.equal(wings?.half, false);
  assert.deepEqual(wings?.damage, [{ dice: '2d6', flat: 4, type: 'bludgeoning' }]);
  assert.deepEqual(wings?.conditions, ['prone']);
  // a condition only, for a minute
  const fear = monsterSaveEffect(
    "Each creature of the wyrm's choice that is within 60 feet of the wyrm and aware of it must succeed on a DC 14 Wisdom saving throw or become frightened for 1 minute.",
  );
  assert.deepEqual(fear?.conditions, ['frightened']);
  assert.equal(fear?.conditionRounds, 10);
  assert.deepEqual(fear?.damage, []);
  // a sphere at a point within range
  const orb = monsterSaveEffect(
    'The mage hurls a mote that bursts in a 20-foot-radius sphere centered on a point within 120 feet. Each creature in it must make a DC 14 Dexterity saving throw, taking 14 (4d6) fire damage on a failed save, or half as much on a successful one.',
  );
  assert.deepEqual(orb?.area, { shape: 'sphere', size: 20, origin: 'point' });
  assert.equal(orb?.rangeFt, 120);
  assert.equal(monsterSaveEffect('The wyrm makes a Wisdom (Perception) check.'), null);
});

const WYRM: MonsterDef = {
  id: 'ash-wyrm',
  name: 'Ash Wyrm',
  source: 'HB',
  size: 'H',
  type: 'dragon',
  cr: '14',
  crNum: 14,
  ac: 18,
  hp: 200,
  speed: 40,
  speedText: '40 ft., fly 80 ft.',
  abilities: { str: 24, dex: 10, con: 22, int: 14, wis: 12, cha: 16 },
  initBonus: 0,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  actions: [
    {
      name: 'Bite',
      text: 'Melee Weapon Attack: +12 to hit, reach 10 ft., one target. Hit: 18 (2d10 + 7) piercing damage, and the target must succeed on a DC 18 Constitution saving throw or be poisoned.',
    },
    { name: 'Tail', text: 'Melee Weapon Attack: +12 to hit, reach 15 ft., one target. Hit: 16 (2d8 + 7) bludgeoning damage.' },
    {
      name: 'Ash Breath (Recharge 5–6)',
      text: 'The wyrm exhales ash in a 60-foot cone. Each creature in that area must make a DC 19 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much damage on a successful one.',
    },
  ],
  bonus: [],
  reactions: [],
  legendary: [
    { name: 'Legendary Actions', text: 'The wyrm can take 2 legendary actions, choosing from the options below.' },
    { name: 'Detect', text: 'The wyrm makes a Wisdom (Perception) check.' },
    { name: 'Tail Attack', text: 'The wyrm makes a tail attack.' },
    {
      name: 'Wing Attack (Costs 2 Actions)',
      text: 'Each creature within 10 feet of the wyrm must succeed on a DC 20 Dexterity saving throw or take 14 (2d6 + 7) bludgeoning damage and be knocked prone.',
    },
  ],
};

test('a save ability as a spell: its dice stay (no cantrip growth), its DC and area come along; an attack with a save is no spell', () => {
  const breath = monsterAbilitySpell(WYRM, 'actions', 2)!;
  assert.equal(breath.id, 'monster:actions:2');
  assert.equal(breath.saveDc, 19);
  assert.equal(breath.castingTime, 'action');
  assert.deepEqual(breath.area, { shape: 'cone', size: 60, origin: 'self' });
  assert.deepEqual(
    spellDamage(breath, 0, 14).map((p) => p.dice),
    ['18d6'],
    'a CR 14 "caster" does not quadruple the dice',
  );
  assert.equal(monsterAbilitySpell(WYRM, 'actions', 0), null, 'the poisoned bite is an attack');
  assert.equal(monsterAbilitySpell(WYRM, 'actions', 1), null);
  assert.deepEqual(
    monsterAbilitySpells(WYRM).map((s) => s.id),
    ['monster:actions:2', 'monster:legendary:3'],
  );
  assert.deepEqual(monsterSpellRef('monster:legendary:3'), { section: 'legendary', index: 3 });
  assert.equal(monsterSpellRef('fireball'), null);
  assert.equal(monsterSpellRef('monster:traits:1'), null);
});

test('legendary actions: the count from the intro, the costs, the attack an option makes', () => {
  const l = legendaryOf(WYRM)!;
  assert.equal(l.uses, 2);
  assert.deepEqual(l.options, [
    { index: 1, name: 'Detect', cost: 1, save: false },
    { index: 2, name: 'Tail Attack', cost: 1, attack: 'Tail', save: false },
    { index: 3, name: 'Wing Attack', cost: 2, save: true },
  ]);
  // no intro (the 5e.tools import): three, or what the book says
  assert.equal(legendaryOf({ ...WYRM, legendary: WYRM.legendary.slice(1) })!.uses, 3);
  assert.equal(legendaryOf({ ...WYRM, legendary: WYRM.legendary.slice(1), legendaryUses: 4 })!.uses, 4);
  assert.equal(legendaryOf({ ...WYRM, legendary: [] }), null);
});
