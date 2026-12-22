import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attackModifiers,
  characterAttacks,
  checkAttackDice,
  combineMode,
  deriveStats,
  describeDamage,
  describeToHit,
  emptyCharacter,
  monsterAttacks,
  parseDamageExpr,
  parseMonsterAttack,
  resolveAttack,
  weaponCategory,
  withRiders,
  BUILTIN_CATALOG,
  type ItemDef,
  type TokenRider,
} from '../src/index';

const act = (name: string, text: string) => ({ name, text });

test('parseDamageExpr: dice, a modifier, a flat amount', () => {
  assert.deepEqual(parseDamageExpr('1d8 + 3', 'slashing'), { dice: '1d8', flat: 3, type: 'slashing' });
  assert.deepEqual(parseDamageExpr('2d6-1'), { dice: '2d6', flat: -1, type: '' });
  assert.deepEqual(parseDamageExpr('4d8'), { dice: '4d8', flat: 0, type: '' });
  assert.deepEqual(parseDamageExpr('5'), { dice: '', flat: 5, type: '' });
  for (const bad of ['', 'd', '-3', '1d1000', '0d6', '99d6', 'abc', '1d8+']) assert.equal(parseDamageExpr(bad), null, bad);
});

test('parseMonsterAttack: real statblock actions (melee, ranged, both, extra damage, flat damage)', () => {
  const melee = parseMonsterAttack(
    act('Greataxe', 'Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 6) slashing damage plus 5 (1d8) cold damage.'),
  )!;
  assert.deepEqual([melee.bonus, melee.reach, melee.range, melee.source], [10, 5, null, 'monster']);
  assert.deepEqual(melee.damage, [
    { dice: '2d6', flat: 6, type: 'slashing' },
    { dice: '1d8', flat: 0, type: 'cold' },
  ]);

  const ranged = parseMonsterAttack(act('Boulder', 'Ranged Weapon Attack: +6 to hit, range 60/180 ft., one target. Hit: 25 (5d8 + 3) bludgeoning damage.'))!;
  assert.deepEqual([ranged.reach, ranged.range, ranged.damage[0]], [null, [60, 180], { dice: '5d8', flat: 3, type: 'bludgeoning' }]);

  const both = parseMonsterAttack(
    act(
      'Spear',
      'Melee or Ranged Weapon Attack: +4 to hit, reach 10 ft. or range 20/60 ft., one creature. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.',
    ),
  )!;
  assert.deepEqual([both.reach, both.range], [10, [20, 60]]);
  assert.equal(both.damage.length, 1, 'the "or ... if used with two hands" variant is not added on top');

  const flat = parseMonsterAttack(act('Bite', 'Melee Weapon Attack: +0 to hit, reach 5 ft., one target. Hit: 1 piercing damage.'))!;
  assert.deepEqual(flat.damage, [{ dice: '', flat: 1, type: 'piercing' }]);

  const minus = parseMonsterAttack(act('Peck', 'Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 1 (1d4 - 1) bludgeoning damage.'))!;
  assert.deepEqual([minus.bonus, minus.damage[0]], [1, { dice: '1d4', flat: -1, type: 'bludgeoning' }]);

  // the 2024 wording, and the 5e.tools importer's Hungarian one
  const roll = parseMonsterAttack(act('Rend', 'Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.'))!;
  assert.deepEqual([roll.bonus, roll.reach, roll.range, roll.damage.length], [14, 10, null, 2]);
  const either = parseMonsterAttack(act('Spear', 'Melee or Ranged Attack Roll: +4, reach 5 ft. or range 20/60 ft. Hit: 5 (1d6 + 2) Piercing damage.'))!;
  assert.deepEqual([either.bonus, either.reach, either.range], [4, 5, [20, 60]]);
  const hu = parseMonsterAttack(act('Cleaver', 'Közelharci támadás: +9, reach 10 ft. Találat: 21 (3d10 + 5) Slashing damage plus 7 (2d6) Necrotic damage.'))!;
  assert.deepEqual([hu.bonus, hu.reach, hu.range, hu.damage[1]], [9, 10, null, { dice: '2d6', flat: 0, type: 'Necrotic' }]);
  const huBoth = parseMonsterAttack(
    act('Dagger', 'Közel- vagy távolsági támadás: +13, reach 5 ft. or range 20/60 ft. Találat: 11 (2d4 + 6) Piercing damage.'),
  )!;
  assert.deepEqual([huBoth.bonus, huBoth.reach, huBoth.range], [13, 5, [20, 60]]);
  const huRanged = parseMonsterAttack(act('Bow', 'Távolsági támadás: +9, range 120 ft. Találat: 13 (2d8 + 5) Bludgeoning damage.'))!;
  assert.deepEqual([huRanged.reach, huRanged.range], [null, [120, 120]]);

  assert.equal(parseMonsterAttack(act('Multiattack', 'The dragon makes three attacks.')), null);
  assert.equal(parseMonsterAttack(act('Breath', 'The dragon exhales fire. Each creature must make a DC 15 Dexterity saving throw.')), null);
  assert.equal(
    monsterAttacks([
      act('Multiattack', 'two attacks'),
      act('Bite', 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) piercing damage.'),
    ])
      .map((a) => a.id)
      .join(),
    'm1',
    'the id is the action index',
  );
});

test('characterAttacks: weapons from the equipment, finesse uses the better of Str / Dex, bows use Dex, fists always work', () => {
  const sword: ItemDef = {
    id: 'sword',
    name: 'Longsword',
    source: 'x',
    category: 'weapon',
    kind: 'item',
    rarity: '',
    dexCap: null,
    damage: '1d8 slashing',
    properties: ['Versatile (1d10)'],
    mastery: [],
    text: '',
  };
  const rapier: ItemDef = { ...sword, id: 'rapier', name: 'Rapier', damage: '1d8 piercing', properties: ['Finesse'] };
  const bow: ItemDef = { ...sword, id: 'bow', name: 'Longbow', damage: '1d8 piercing', properties: ['Ammunition', 'Heavy', 'Two-Handed'] };
  const dagger: ItemDef = { ...sword, id: 'dagger', name: 'Dagger', damage: '1d4 piercing', properties: ['Finesse', 'Light', 'Thrown'] };
  const magic: ItemDef = { ...sword, id: 'magic', name: 'Flame Tongue', bonus: '+1 attack/damage' };
  const c = { ...emptyCharacter('c1', 'u1', 'dnd5e'), level: 1, abilities: { str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } };
  const eq = (item: ItemDef) => ({ id: item.id, name: item.name, qty: 1, kind: 'item' as const, equipped: false, ac: 0, dexCap: null, itemId: item.id });
  c.equipment = [eq(sword), eq(rapier), eq(bow), eq(dagger), eq(magic), { id: 'x', name: 'Rope', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null }];
  const d = deriveStats(c, BUILTIN_CATALOG);
  const by = Object.fromEntries(characterAttacks(c, d, [sword, rapier, bow, dagger, magic]).map((a) => [a.name, a]));
  const prof = d.proficiency;
  assert.deepEqual([by.Longsword.bonus, by.Longsword.damage[0].flat, by.Longsword.reach], [3 + prof, 3, 5], 'Str 16 -> +3');
  assert.equal(by.Rapier.bonus, 3 + prof, 'finesse: Str 3 beats Dex 2');
  assert.deepEqual([by.Longbow.bonus, by.Longbow.reach, by.Longbow.range], [2 + prof, null, [150, 600]], 'Dex 14 -> +2, a longbow shoots 150/600');
  assert.ok(by['Dagger'].reach === 5 && by['Dagger (hajítva)'].range?.join() === '20,60', 'a dagger can be thrown, too');
  assert.deepEqual([by['Flame Tongue'].bonus, by['Flame Tongue'].damage[0].flat], [3 + prof + 1, 4], '+1 weapon');
  assert.equal(by['Rope'], undefined, 'items without damage are not attacks');
  assert.deepEqual(by['Ütés (fegyvertelen)'].damage[0], { dice: '', flat: 4, type: 'bludgeoning' }, 'a fist: 1 + Str');
});

test('characterAttacks: the fighting styles (Archery, Dueling, Thrown Weapon Fighting, Great Weapon Fighting, Unarmed Fighting)', () => {
  const base: ItemDef = {
    id: 'sword',
    name: 'Longsword',
    source: 'x',
    category: 'weapon',
    kind: 'item',
    rarity: '',
    dexCap: null,
    damage: '1d8 slashing',
    properties: ['Versatile (1d10)'],
    mastery: [],
    text: '',
  };
  const maul: ItemDef = { ...base, id: 'maul', name: 'Maul', damage: '2d6 bludgeoning', properties: ['Heavy', 'Two-Handed'] };
  const bow: ItemDef = { ...base, id: 'bow', name: 'Longbow', damage: '1d8 piercing', properties: ['Ammunition', 'Heavy', 'Two-Handed'] };
  const axe: ItemDef = { ...base, id: 'axe', name: 'Handaxe', damage: '1d6 slashing', properties: ['Light', 'Thrown'] };
  const c = { ...emptyCharacter('c1', 'u1', 'dnd5e'), level: 1, abilities: { str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } };
  const eq = (item: ItemDef, equipped: boolean) => ({
    id: item.id,
    name: item.name,
    qty: 1,
    kind: 'item' as const,
    equipped,
    ac: 0,
    dexCap: null,
    itemId: item.id,
  });
  const styled = (styles: [string, string][], equipment: ReturnType<typeof eq>[]) => {
    const sheet = { ...c, equipment };
    const d = deriveStats(sheet, BUILTIN_CATALOG);
    d.features.push(...styles.map(([name, text]) => ({ source: 'Feat', name, text })));
    return Object.fromEntries(characterAttacks(sheet, d, [base, maul, bow, axe]).map((a) => [a.name, a]));
  };
  const prof = 2;
  const all: [string, string][] = [
    ['Archery', 'You gain a +2 bonus to attack rolls you make with Ranged weapons.'],
    ['Dueling', 'you gain a +2 bonus to damage rolls with that weapon.'],
    ['Thrown Weapon Fighting', 'you gain a +2 bonus to the damage roll.'],
    ['Great Weapon Fighting', 'you can treat any 1 or 2 on a damage die as a 3.'],
  ];
  // only the longsword in hand: Dueling counts; the bow shoots better; the axe throws harder
  let by = styled(all, [eq(base, true), eq(maul, false), eq(bow, false), eq(axe, false)]);
  assert.deepEqual([by.Longsword.damage[0].flat, by.Longsword.style], [3 + 2, 'Dueling']);
  assert.deepEqual([by.Longbow.bonus, by.Longbow.style], [2 + prof + 2, 'Archery']);
  assert.deepEqual([by['Handaxe (hajítva)'].damage[0].flat, by.Handaxe.damage[0].flat], [3 + 2, 3 + 2], 'Dueling for the axe in hand, Thrown for the throw');
  assert.deepEqual([by.Maul.gwf, by.Maul.damage[0].flat], ['min3', 3], 'a two-handed maul: Great Weapon Fighting, no Dueling');
  assert.equal(by.Longbow.gwf, undefined, 'not on a ranged weapon');
  // two weapons in hand: no Dueling
  by = styled(all, [eq(base, true), eq(axe, true)]);
  assert.equal(by.Longsword.damage[0].flat, 3);
  // the 2014 wording rerolls
  by = styled([['Great Weapon Fighting', 'you can reroll the die and must use the new roll']], [eq(maul, true)]);
  assert.equal(by.Maul.gwf, 'reroll');
  // Unarmed Fighting: a d8 with empty hands, a d6 with a weapon in hand
  by = styled([['Unarmed Fighting', 'deal Bludgeoning damage equal to 1d6 plus your Strength modifier']], []);
  assert.deepEqual(by['Ütés (fegyvertelen)'].damage[0], { dice: '1d8', flat: 3, type: 'bludgeoning' });
  by = styled([['Unarmed Fighting', '1d6']], [eq(base, true)]);
  assert.equal(by['Ütés (fegyvertelen)'].damage[0].dice, '1d6');
});

test('attackModifiers: conditions give advantage / disadvantage, and cancel each other', () => {
  assert.deepEqual(attackModifiers([], [], 5, true), { adv: [], dis: [], autoCrit: false });
  assert.deepEqual(attackModifiers(['poisoned'], [], 5, true).dis, ['poisoned']);
  assert.deepEqual(attackModifiers(['invisible'], [], 5, true).adv, ['invisible']);
  assert.deepEqual(attackModifiers([], ['stunned'], 5, true).adv, ['stunned']);
  assert.deepEqual(attackModifiers([], ['prone'], 5, true).adv, ['prone'], 'a prone target is easy to hit up close');
  assert.deepEqual(attackModifiers([], ['prone'], 30, false).dis, ['prone'], 'and hard to hit from afar');
  assert.equal(attackModifiers([], ['paralyzed'], 5, true).autoCrit, true, 'a hit on a paralyzed target within 5 ft is a crit');
  assert.equal(attackModifiers([], ['paralyzed'], 30, false).autoCrit, false, 'not from a distance');
  assert.equal(attackModifiers([], ['stunned'], 5, true).autoCrit, false);
  assert.equal(combineMode(attackModifiers([], ['stunned'], 5, true)), 'adv');
  assert.equal(combineMode(attackModifiers(['poisoned'], ['stunned'], 5, true)), 'normal', 'they cancel');
  assert.equal(combineMode(attackModifiers([], [], 5, true), 'dis'), 'dis', 'a manual choice counts');
  assert.equal(combineMode(attackModifiers([], ['stunned'], 5, true), 'dis'), 'normal');
});

test('resolveAttack: hit and miss against AC, natural 20 and 1, advantage, damage dice, a critical hit rolls the dice again', () => {
  const sword = [{ dice: '1d8', flat: 3, type: 'slashing' }];
  const base = { bonus: 5, ac: 15, mode: 'normal' as const, damage: sword };
  let r = resolveAttack({ ...base, d20: [10], dmg: [[4]] });
  assert.deepEqual([r.toHit, r.hit, r.crit, r.total], [15, true, false, 7], '10 + 5 = 15 meets AC 15; 4 + 3 = 7');
  r = resolveAttack({ ...base, d20: [9], dmg: [[4]] });
  assert.deepEqual([r.hit, r.total, r.damage.length], [false, 0, 0], '14 < 15: a miss, no damage');
  r = resolveAttack({ ...base, ac: 30, d20: [20], dmg: [[4]], rng: () => 0.5 });
  assert.deepEqual([r.hit, r.crit], [true, true], 'a natural 20 hits whatever the AC is');
  assert.deepEqual([r.damage[0].values, r.damage[0].extra, r.total], [[4], [5], 4 + 5 + 3], 'the crit rolls the dice once more (rng 0.5 -> 5 on a d8)');
  r = resolveAttack({ ...base, bonus: 30, d20: [1], dmg: [[4]] });
  assert.deepEqual([r.hit, r.fumble], [false, true], 'a natural 1 always misses');
  r = resolveAttack({ ...base, mode: 'adv', d20: [3, 17], dmg: [[4]] });
  assert.deepEqual([r.kept, r.toHit, r.hit], [17, 22, true], 'advantage keeps the higher');
  r = resolveAttack({ ...base, mode: 'dis', d20: [3, 17], dmg: [[4]] });
  assert.deepEqual([r.kept, r.hit], [3, false], 'disadvantage keeps the lower');
  r = resolveAttack({ ...base, d20: [12], dmg: [[4]], autoCrit: true, rng: () => 0 });
  assert.equal(r.crit, true, 'a paralyzed target: any hit is a crit');
  // two damage parts (a flaming sword), a flat part, and a negative total never heals
  r = resolveAttack({
    ...base,
    d20: [15],
    damage: [
      { dice: '1d8', flat: 0, type: 'slashing' },
      { dice: '1d6', flat: 0, type: 'fire' },
      { dice: '', flat: 2, type: '' },
    ],
    dmg: [[5], [2], []],
  });
  assert.equal(r.total, 9);
  r = resolveAttack({ ...base, d20: [15], damage: [{ dice: '1d4', flat: -5, type: '' }], dmg: [[1]] });
  assert.equal(r.total, 0);
  // rolled with the rng when no dice are given
  r = resolveAttack({ ...base, d20: undefined, mode: 'adv', rng: () => 0.99 });
  assert.deepEqual([r.d20, r.kept, r.crit], [[20, 20], 20, true]);
  assert.match(describeToHit(resolveAttack({ ...base, mode: 'adv', d20: [3, 17] })), /2d20 \[3, 17\] → 17 \+5 = 22/);
  assert.match(describeDamage(resolveAttack({ ...base, d20: [12], dmg: [[4]] })), /^7 sebzés: 1d8 \[4\] \+3 slashing$/);
  assert.match(describeDamage(resolveAttack({ ...base, d20: [20], dmg: [[4]], rng: () => 0.5 })), /kritikus/);
});

test('checkAttackDice: the dice a roller reports must fit the attack', () => {
  const damage = [
    { dice: '2d6', flat: 1, type: '' },
    { dice: '', flat: 2, type: '' },
  ];
  assert.deepEqual(checkAttackDice({ mode: 'normal', damage, d20: [12], dmg: [[3, 4], []] }), { d20: [12], dmg: [[3, 4], []] });
  assert.deepEqual(checkAttackDice({ mode: 'adv', damage, d20: [1, 20] }), { d20: [1, 20] });
  assert.deepEqual(checkAttackDice({ mode: 'normal', damage }), {}, 'no dice: the server rolls');
  for (const bad of [
    { mode: 'normal' as const, damage, d20: [12, 13] },
    { mode: 'adv' as const, damage, d20: [12] },
    { mode: 'normal' as const, damage, d20: [21] },
    { mode: 'normal' as const, damage, d20: [0] },
    { mode: 'normal' as const, damage, dmg: [[3], []] },
    { mode: 'normal' as const, damage, dmg: [[3, 7], []] },
    { mode: 'normal' as const, damage, dmg: [[3, 4], [1]] },
    { mode: 'normal' as const, damage, dmg: [[3, 4]] },
  ])
    assert.throws(() => checkAttackDice(bad), /Érvénytelen/, JSON.stringify(bad));
});

import { heroAttacksPerAction, multiattackCount, TURN_STATES, warMagicCost, warMagicUpTo } from '../src/index';

test('multiattackCount: how many attacks one Attack action of a monster gives', () => {
  const m = (text: string) => [{ name: 'Multiattack', text }];
  assert.equal(multiattackCount([]), 1, 'no Multiattack: one attack');
  assert.equal(multiattackCount(m('The brute makes two attacks.')), 2);
  assert.equal(multiattackCount(m('The dragon can make three melee attacks: one with its bite and two with its claws.')), 3);
  assert.equal(multiattackCount(m('The captain makes the following attacks: scimitar, scimitar, dagger.')), 2, 'not counted in words: the safe default is two');
  assert.equal(multiattackCount(m('The ogre makes two greatclub attacks.')), 2);
  assert.equal(multiattackCount(m('The beast makes 4 attacks.')), 4);
  assert.equal(multiattackCount(m('The beast makes nine attacks.')), 2, 'a number it does not know: two');
  assert.equal(multiattackCount([{ name: 'Multiattack', text: undefined }]), 2);
});

test('heroAttacksPerAction: read from the Extra Attack features of the sheet, both editions; they do not add up', () => {
  const of = (...names: string[]) => heroAttacksPerAction(names.map((name) => ({ name })));
  assert.equal(of('Rage', 'Unarmored Defense'), 1);
  assert.equal(of('Extra Attack'), 2);
  assert.equal(of('Extra Attack', 'Extra Attack'), 2);
  assert.equal(of('Extra Attack', 'Extra Attack (2)'), 3);
  assert.equal(of('Extra Attack', 'Two Extra Attacks', 'Three Extra Attacks'), 4);
  // a 2024 or WoW class id is not on the old list: its features count
  assert.equal(heroAttacksPerAction([{ name: 'Extra Attack' }], 'paladin-xphb', 5), 2);
  // the built-in catalog names no features: the plain martial classes still get theirs
  assert.deepEqual(
    [4, 5, 11, 20].map((l) => heroAttacksPerAction([], 'fighter', l)),
    [1, 2, 3, 4],
  );
  assert.equal(heroAttacksPerAction([], 'mage', 20), 1);
});

test('War Magic: the 2024 text lets a cantrip take one attack, the improved one a level 1-2 spell two', () => {
  const war = {
    name: 'War Magic',
    text: 'you can replace one of the attacks with a casting of one of your Wizard cantrips that has a casting time of an action.',
  };
  const improved = { name: 'Improved War Magic', text: 'you can replace two of the attacks with a casting of one of your level 1 or level 2 Wizard spells.' };
  assert.equal(
    warMagicUpTo([{ name: 'War Magic', text: 'when you use your action to cast a cantrip, you can make one weapon attack as a bonus action.' }]),
    null,
  );
  assert.equal(warMagicUpTo([war]), 0);
  assert.equal(warMagicUpTo([war, improved]), 2);
  assert.deepEqual(
    [0, 1, 3].map((l) => warMagicCost(0, l)),
    [1, 0, 0],
  );
  assert.deepEqual(
    [0, 2, 3].map((l) => warMagicCost(2, l)),
    [1, 2, 0],
  );
  assert.equal(warMagicCost(null, 0), 0);
});

test('attackModifiers: the Dodge action gives the attacker disadvantage, Help gives advantage; they are named', () => {
  assert.deepEqual(attackModifiers([], ['dodging'], 5, true).dis, ['dodging']);
  assert.deepEqual(attackModifiers(['helped'], [], 5, true).adv, ['helped']);
  assert.equal(combineMode(attackModifiers(['helped'], ['dodging'], 5, true)), 'normal');
  assert.ok(TURN_STATES.dodging && TURN_STATES.helped);
});

import { multiattackPlan, type AttackOption } from '../src/index';

const opt = (id: string, name: string): AttackOption => ({
  id,
  name,
  bonus: 5,
  damage: [{ dice: '1d6', flat: 2, type: 'slashing' }],
  reach: 5,
  range: null,
  source: 'monster',
});
const multi = (text: string) => [{ name: 'Multiattack', text }];
const names = (plan: string[], options: AttackOption[]) => plan.map((id) => options.find((o) => o.id === id)!.name);

test('multiattackPlan: the attacks of a Multiattack in order, from the statblock text', () => {
  const bearOpts = [opt('m1', 'Bite'), opt('m2', 'Claws')];
  assert.deepEqual(names(multiattackPlan(multi('The bear makes two attacks: one with its bite and one with its claws.'), bearOpts), bearOpts), [
    'Bite',
    'Claws',
  ]);
  const banshee = [opt('m1', 'Withering Touch'), opt('m2', "Banshee's Curse")];
  assert.deepEqual(
    names(multiattackPlan(multi("The banshee makes three attacks: one with its Banshee's Curse and two with its withering touch."), banshee), banshee),
    ["Banshee's Curse", 'Withering Touch', 'Withering Touch'],
  );
  const yeti = [opt('m1', 'Claw'), opt('m2', 'Horn')];
  assert.deepEqual(names(multiattackPlan(multi('The yeti makes two claw attacks.'), yeti), yeti), ['Claw', 'Claw'], 'N x the named attack');
  const dragon = [opt('m1', 'Rend')];
  assert.deepEqual(
    names(
      multiattackPlan(multi('The dragon makes three Rend attacks. It can replace one attack with a use of Spellcasting to cast Heat Metal.'), dragon),
      dragon,
    ),
    ['Rend', 'Rend', 'Rend'],
  );
  const hound = [opt('m1', 'Bite'), opt('m2', 'Grappling Tentacles')];
  assert.deepEqual(names(multiattackPlan(multi('The felhound makes one Bite attack and one Grappling Tentacles attack.'), hound), hound), [
    'Bite',
    'Grappling Tentacles',
  ]);
  const thrall = [opt('m1', "Dra'gora"), opt('m2', 'Lava Burst')];
  assert.deepEqual(
    names(multiattackPlan(multi("Thrall makes three attacks, using Dra'gora or Lava Burst in any combination."), thrall), thrall),
    ["Dra'gora", "Dra'gora", "Dra'gora"],
    'any combination: the first, the DM can pick singles',
  );
  const sword = [opt('m1', 'Shortsword'), opt('m2', 'Hand Crossbow')];
  assert.deepEqual(
    names(multiattackPlan(multi('The ghost makes two melee attacks.'), sword), sword),
    ['Shortsword', 'Shortsword'],
    'no named attack: the first one',
  );
});

test('multiattackPlan: what the text does not name is filled in; alternatives are ignored; no Multiattack, no plan', () => {
  const wyrm = [opt('m1', 'Bite'), opt('m2', 'Constrict')];
  assert.deepEqual(
    names(multiattackPlan(multi('The wyrm makes two attacks: one with its bite and one to constrict.'), wyrm), wyrm),
    ['Bite', 'Constrict'],
    'the unnamed second attack is the next unused one',
  );
  const centaur = [opt('m1', 'Greataxe'), opt('m2', 'Hooves'), opt('m3', 'Longbow')];
  assert.deepEqual(
    names(
      multiattackPlan(multi('The centaur makes two attacks: one with its hooves and one with another melee weapon, or two with its longbow.'), centaur),
      centaur,
    ),
    ['Hooves', 'Greataxe'],
    'the "or two with its longbow" alternative is not in the plan',
  );
  const bloodpetal = [opt('m1', 'Thorn Slash'), opt('m2', 'Whirlwind Strike')];
  assert.deepEqual(names(multiattackPlan(multi('The lasher makes two thorn slash attacks or uses its whirlwind strike.'), bloodpetal), bloodpetal), [
    'Thorn Slash',
    'Thorn Slash',
  ]);
  assert.deepEqual(multiattackPlan([{ name: 'Claw', text: 'x' }], [opt('m1', 'Claw')]), []);
  assert.deepEqual(multiattackPlan(multi('The ooze makes one attack.'), [opt('m1', 'Slam')]), [], 'one attack is no sequence');
  assert.deepEqual(multiattackPlan(multi('The yeti makes two claw attacks.'), []), []);
});

import { creatureTypeText, describeDamage as describeHit } from '../src/index';

test('the damage of a hit is told part by part: a part with no dice after another is a plain number (Rage: "+ 2 slashing")', () => {
  const part = (dice: string, flat: number, type: string, values: number[], total: number) => ({ part: { dice, flat, type }, values, extra: [], total });
  const told = describeHit({
    hit: true,
    crit: false,
    fumble: false,
    d20: 15,
    total: 9,
    damage: [part('1d12', 3, 'slashing', [4], 7), part('', 2, 'slashing', [], 2)],
  } as never);
  assert.equal(told, '9 sebzés: 1d12 [4] +3 slashing + 2 slashing');
});

test('a creature type is text: "beast", { type: "fiend" }, and one of several ({ choose }) as "celestial or fiend"', () => {
  assert.equal(creatureTypeText('beast'), 'beast');
  assert.equal(creatureTypeText({ type: 'fiend', tags: ['devil'] }), 'fiend');
  assert.equal(creatureTypeText({ type: { choose: ['celestial', 'fiend'] } }), 'celestial or fiend');
  assert.equal(creatureTypeText(undefined), 'special');
});

test('withRiders: the attack list shows Magic Weapon on its own weapon only, and the buffs that count wherever the target stands', () => {
  const sword: AttackOption = {
    id: 'w1',
    name: 'Longsword',
    bonus: 5,
    damage: [{ dice: '1d8', flat: 3, type: 'slashing' }],
    reach: 5,
    range: null,
    source: 'weapon',
    equipmentId: 'e1',
    itemId: 'longsword',
  };
  const bow: AttackOption = {
    id: 'w2',
    name: 'Longbow',
    bonus: 6,
    damage: [{ dice: '1d8', flat: 2, type: 'piercing' }],
    reach: null,
    range: [150, 600],
    source: 'weapon',
    equipmentId: 'e2',
    itemId: 'longbow',
  };
  const magic: TokenRider = {
    spell: 'Magic Weapon',
    by: 'c',
    dice: '',
    type: '',
    attackBonus: 1,
    flat: 1,
    weaponOnly: true,
    weaponId: 'e1',
    weaponItemId: 'longsword',
  };
  assert.deepEqual(withRiders(sword, [magic]), {
    bonus: 6,
    damage: [
      { dice: '1d8', flat: 3, type: 'slashing' },
      { dice: '', flat: 1, type: 'slashing' },
    ],
    spells: ['Magic Weapon'],
  });
  assert.deepEqual(withRiders(bow, [magic]), { bonus: 6, damage: bow.damage, spells: [] }, 'not on the other weapon');
  // an Extra Attack with the same sword gets it; a Multiattack of different attacks does not
  assert.equal(withRiders({ ...sword, id: 'w1*', steps: ['w1', 'w1'] }, [magic]).bonus, 6);
  assert.equal(withRiders({ ...sword, id: 'multi', steps: ['w1', 'w2'] }, [magic]).bonus, 5);
  // Divine Favor counts for every weapon; Spirit Shroud hangs on the distance; a melee-only buff not for a bow
  const favor: TokenRider = { spell: 'Divine Favor', by: 'c', dice: '1d4', type: 'radiant', weaponOnly: true };
  const shroud: TokenRider = { spell: 'Spirit Shroud', by: 'c', dice: '1d8', type: 'necrotic', within: 10 };
  const melee: TokenRider = { spell: 'Melee', by: 'c', dice: '1d6', type: '', meleeOnly: true };
  assert.deepEqual(withRiders(bow, [favor, shroud, melee]).damage, [...bow.damage, { dice: '1d4', flat: 0, type: 'radiant' }]);
  assert.deepEqual(withRiders(sword, undefined), { bonus: 5, damage: sword.damage, spells: [] });
});

test('the ranges, the hand crossbow and the needle of a blowgun come from the catalog (2014 and 2024 spelling)', () => {
  const arm = (id: string, name: string, damage: string, properties: string[]) =>
    ({ id, name, source: 'PHB', category: 'weapon', kind: 'item', rarity: '', dexCap: null, damage, properties, mastery: [], text: '' }) as unknown as ItemDef;
  const items = [
    arm('h14', 'Crossbow, hand', '1d6 piercing', ['Ammunition', 'Range (30/120)', 'Light', 'Loading']),
    arm('l24', 'Light Crossbow', '1d8 piercing', ['Ammunition (Range 80/320; Bolt)', 'Loading', 'Two-Handed']),
    arm('jav', 'Javelin', '1d6 piercing', ['Thrown (Range 30/120)']),
    arm('pipe', 'Blowgun', '1 piercing', ['Ammunition (Range 25/100; Needle)', 'Loading']),
  ];
  const c = { ...emptyCharacter('c1', 'u1', 'dnd5e'), level: 1, abilities: { str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } };
  c.equipment = items.map((i) => ({ id: i.id, name: i.name, qty: 1, kind: 'item' as const, equipped: false, ac: 0, dexCap: null, itemId: i.id }));
  const by = Object.fromEntries(characterAttacks(c, deriveStats(c, BUILTIN_CATALOG), items).map((a) => [a.name, a]));
  assert.deepEqual([by['Crossbow, hand'].range, by['Crossbow, hand'].crossbow], [[30, 120], 'hand']);
  assert.deepEqual(by['Light Crossbow'].range, [80, 320]);
  assert.deepEqual(by['Javelin (hajítva)'].range, [30, 120]);
  assert.deepEqual([by.Blowgun.damage[0], by.Blowgun.range], [{ dice: '', flat: 3, type: 'piercing' }, [25, 100]]);
  assert.equal(weaponCategory('Crossbow, hand'), 'martial');
});
