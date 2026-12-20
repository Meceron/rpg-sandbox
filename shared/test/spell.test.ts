import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cantripTier,
  slowsInArea,
  zoneStepCost,
  casterKind,
  spellDamage,
  spellDarts,
  spellMark,
  spellRider,
  dieAtLevel,
  smitePush,
  smiteWaits,
  durationRounds,
  spellTargetCount,
  spellTargetType,
  isCreatureType,
  spellHealDice,
  splitDarts,
  spellOnClassList,
  spellReachFeet,
  spellSlotsFor,
  summonOf,
  type SpellDef,
} from '../src/index';

const spell = (p: Partial<SpellDef>): SpellDef => ({
  id: 's',
  name: 'S',
  source: 'X',
  level: 1,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  ...p,
});

test('spell slots: full, half and pact casters by level', () => {
  assert.deepEqual(spellSlotsFor('full', 1), [2, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(spellSlotsFor('full', 5), [4, 3, 2, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(spellSlotsFor('full', 20), [4, 3, 3, 3, 3, 2, 2, 1, 1]);
  assert.deepEqual(spellSlotsFor('half', 1), Array(9).fill(0), 'a half caster has no slots at level 1');
  assert.deepEqual(spellSlotsFor('half', 5), [4, 2, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(spellSlotsFor('pact', 5), [0, 0, 2, 0, 0, 0, 0, 0, 0], 'two 3rd-level slots');
  assert.deepEqual(spellSlotsFor('none', 10), Array(9).fill(0));
  assert.deepEqual(spellSlotsFor('full', 99), spellSlotsFor('full', 20), 'the level is clamped');
});

test('casterKind: who casts how', () => {
  assert.equal(casterKind('mage', 'int'), 'full');
  assert.equal(casterKind('priest', 'wis'), 'full');
  assert.equal(casterKind('paladin', 'cha'), 'half');
  assert.equal(casterKind('warlock', 'cha'), 'pact');
  assert.equal(casterKind('warrior', undefined), 'none');
});

test('spellDamage: a higher slot adds dice, a cantrip grows with the caster level', () => {
  const fireball = spell({ level: 3, damage: [{ dice: '8d6', flat: 0, type: 'fire' }], higherDice: '1d6' });
  assert.equal(spellDamage(fireball, 3, 5)[0].dice, '8d6');
  assert.equal(spellDamage(fireball, 5, 9)[0].dice, '10d6', 'two slot levels above: +2d6');
  assert.equal(spellDamage(fireball, 2, 9)[0].dice, '8d6', 'a lower slot changes nothing');
  assert.equal(fireball.damage![0].dice, '8d6', 'the catalog entry is not changed');
  const bolt = spell({ level: 0, damage: [{ dice: '1d10', flat: 0, type: 'fire' }] });
  assert.deepEqual(
    [1, 4, 5, 10, 11, 16, 17, 20].map((l) => spellDamage(bolt, 0, l)[0].dice),
    ['1d10', '1d10', '2d10', '2d10', '3d10', '3d10', '4d10', '4d10'],
  );
  const listed = spell({ level: 0, damage: [{ dice: '1d8', flat: 0, type: 'cold' }], cantripDice: { 1: '1d8', 5: '2d8', 11: '3d8', 17: '4d8' } });
  assert.equal(spellDamage(listed, 0, 12)[0].dice, '3d8', 'the table of the spell wins');
  assert.equal(cantripTier(11), 3);
  assert.deepEqual(spellDamage(spell({}), 1, 1), [], 'a spell without damage');
});

test('spellHealDice: healing grows with the slot', () => {
  const cure = spell({ level: 1, heal: { dice: '2d8', addMod: true }, higherDice: '2d8' });
  assert.equal(spellHealDice(cure, 1), '2d8');
  assert.equal(spellHealDice(cure, 3), '6d8');
  assert.equal(spellHealDice(spell({}), 1), null);
});

test('spellOnClassList: a spell is on the list of the classes it names (by class name); no list data narrows nothing', () => {
  assert.equal(spellOnClassList({ classes: ['Sorcerer', 'Wizard'] }, 'Wizard'), true);
  assert.equal(spellOnClassList({ classes: ['Sorcerer', 'Wizard'] }, 'wizard'), true, 'case does not matter');
  assert.equal(spellOnClassList({ classes: ['Paladin [Death Knight]'] }, 'Paladin'), true, 'a bracketed note is not part of the name');
  assert.equal(spellOnClassList({ classes: ['Sorcerer', 'Wizard'] }, 'Cleric'), false);
  assert.equal(spellOnClassList({}, 'Cleric'), true, 'the 5e.tools import has no class lists');
  assert.equal(spellOnClassList({ classes: [] }, 'Cleric'), true);
  assert.equal(spellOnClassList({ classes: ['Wizard'] }, undefined), true, 'a sheet with no class yet');
});

test('spellReachFeet: self is the caster alone, touch is next to it, a distance is a distance, sight and a self area have none', () => {
  assert.equal(spellReachFeet('Önmaga'), 0);
  assert.equal(spellReachFeet('Érintés'), 5);
  assert.equal(spellReachFeet('60 láb'), 60);
  assert.equal(spellReachFeet('Önmaga (15 láb kúp)'), 15);
  assert.equal(spellReachFeet('Látótávolság'), null);
});

test('summoning spells by name: things, creatures, and the conjurations that summon nothing', () => {
  assert.deepEqual(summonOf({ name: 'Mage Hand' }), { name: 'Mage Hand', creature: false });
  assert.deepEqual(summonOf({ name: 'Find Steed' }), { name: 'Find Steed', creature: true });
  assert.deepEqual(summonOf({ name: 'Summon Beast (UA)' }), { name: 'Summon Beast', creature: true });
  assert.equal(summonOf({ name: 'Conjure Barrage' }), null);
  assert.equal(summonOf({ name: 'Fireball' }), null);
});

test('Magic Missile: the darts come from the text, a higher slot adds one each; other spells have none', () => {
  const mm = spell({
    name: 'Magic Missile',
    text: 'You create three glowing darts of magical force. Each dart strikes a creature of your choice. A dart deals 1d4 + 1 Force damage to its target.',
    higher: 'The spell creates one more dart for each spell slot level above 1.',
    damage: [{ dice: '1d4', flat: 1, type: 'force' }],
  });
  assert.equal(spellDarts(mm, 1), 3);
  assert.equal(spellDarts(mm, 3), 5);
  assert.equal(spellDarts({ ...mm, higher: undefined }, 4), 3);
  // a spell attack (Scorching Ray's rays), a save, an area, or no damage: not darts
  assert.equal(spellDarts({ ...mm, attack: 'ranged' }, 1), null);
  assert.equal(spellDarts({ ...mm, save: { ability: 'dex', half: true } }, 1), null);
  assert.equal(spellDarts({ ...mm, damage: undefined }, 1), null);
  assert.equal(spellDarts(spell({ text: 'A beam of crackling energy.', damage: [{ dice: '1d10', flat: 0, type: 'force' }] }), 1), null);
});

test('the darts are split as evenly as possible, every target gets one', () => {
  assert.deepEqual(splitDarts(3, 1), [3]);
  assert.deepEqual(splitDarts(3, 2), [2, 1]);
  assert.deepEqual(splitDarts(5, 3), [2, 2, 1]);
  assert.deepEqual(splitDarts(3, 5), [1, 1, 1]); // more targets than darts: the first three
  assert.deepEqual(splitDarts(3, 0), []);
});

test('a slowing area: the text decides; a step in it costs at least 2, difficult terrain does not double again', () => {
  assert.equal(slowsInArea('The area is Difficult Terrain for your enemies.'), true);
  assert.equal(slowsInArea("An affected creature's Speed is halved in the Emanation."), true);
  assert.equal(slowsInArea('it has half its speed until the start of your next turn'), true);
  assert.equal(slowsInArea('A beam of silvery light shines down.'), false);
  assert.deepEqual([zoneStepCost(1, true), zoneStepCost(2, true), zoneStepCost(1, false)], [2, 2, 1]);
});

test("Hunter's Mark, Hex: the mark's extra dice come from the text; the 2014 Hunter's Mark counts weapon hits only", () => {
  assert.deepEqual(spellMark({ text: 'You deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.' }), {
    dice: '1d6',
    type: 'force',
    weaponOnly: false,
  });
  assert.deepEqual(spellMark({ text: 'you deal an extra 1d6 damage to the target whenever you hit it with a weapon attack, and you have advantage' }), {
    dice: '1d6',
    type: '',
    weaponOnly: true,
  });
  assert.deepEqual(spellMark({ text: 'you deal an extra 1d6 necrotic damage to the target whenever you hit it with an attack.' })?.type, 'necrotic');
  assert.equal(spellMark({ text: 'A bolt of fire deals 1d10 fire damage.' }), null);
});

test('how many creatures a spell is cast on: "up to three" (one more a slot level above), one, or none named', () => {
  const bless = {
    level: 1,
    text: 'You bless up to three creatures within range.',
    higher: 'You can target one additional creature for each spell slot level above 1.',
  };
  assert.equal(spellTargetCount(bless, 1), 3);
  assert.equal(spellTargetCount(bless, 3), 5);
  assert.equal(spellTargetCount({ level: 3, text: 'Up to six creatures of your choice regain hit points.' }, 5), 6);
  assert.equal(spellTargetCount({ level: 1, text: 'A shimmering field surrounds a creature of your choice within range.' }, 1), 1);
  assert.equal(spellTargetCount({ level: 1, text: 'You touch a willing creature you touch.' }, 1), 1);
  assert.equal(spellTargetCount({ level: 1, text: 'Until the spell ends, your attacks with weapons deal an extra 1d4 Radiant damage.' }, 1), null);
});

test("a self buff's dice on the caster's hits: Divine Favor (weapon, 2014 and 2024 wording), Fount of Moonlight (melee); a minute is ten rounds", () => {
  assert.deepEqual(spellRider({ text: 'your attacks with weapons deal an extra 1d4 Radiant damage on a hit.' }), {
    dice: '1d4',
    type: 'radiant',
    weaponOnly: true,
    meleeOnly: false,
    holder: 'self',
  });
  assert.equal(spellRider({ text: 'Until the spell ends, your weapon attacks deal an extra 1d4 radiant damage on a hit.' })?.weaponOnly, true);
  assert.deepEqual(spellRider({ text: 'your melee attacks deal an extra 2d6 Radiant damage on a hit.' })?.meleeOnly, true);
  assert.equal(spellRider({ text: 'You deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.' }), null);
  assert.equal(durationRounds('1 perc'), 10);
  assert.equal(durationRounds('Koncentráció, 10 perc'), 100);
  assert.equal(durationRounds('1 óra'), null);
});

test('weapon and ally buffs: Elemental Weapon (a chosen type, a higher slot), Magic Weapon (to hit and damage), Holy Weapon, Spirit Shroud, Ebon Might', () => {
  const elemental = {
    level: 3,
    text: 'A nonmagical weapon you touch becomes a magic weapon. Choose one of the following damage types: Acid, Cold, Fire, Lightning, or Thunder. For the duration, the weapon has a +1 bonus to attack rolls and deals an extra 1d4 damage of the chosen type when it hits.',
    higher:
      'If you use a level 5–6 spell slot, the bonus to attack rolls increases to +2, and the extra damage increases to 2d4. If you use a level 7+ spell slot, the bonus increases to +3, and the extra damage increases to 3d4.',
  };
  assert.deepEqual(spellRider(elemental), {
    dice: '1d4',
    type: 'acid',
    types: ['acid', 'cold', 'fire', 'lightning', 'thunder'],
    attackBonus: 1,
    weaponOnly: true,
    meleeOnly: false,
    holder: 'target',
  });
  assert.deepEqual([spellRider(elemental, 5)?.attackBonus, spellRider(elemental, 5)?.dice], [2, '2d4']);
  assert.deepEqual([spellRider(elemental, 8)?.attackBonus, spellRider(elemental, 8)?.dice], [3, '3d4']);
  const magic = {
    level: 2,
    text: 'You touch a nonmagical weapon. Until the spell ends, that weapon becomes a magic weapon with a +1 bonus to attack rolls and damage rolls.',
    higher: 'The bonus increases to +2 with a level 3–5 spell slot. The bonus increases to +3 with a level 6+ spell slot.',
  };
  assert.deepEqual([spellRider(magic)?.attackBonus, spellRider(magic)?.flat, spellRider(magic)?.dice], [1, 1, '']);
  assert.deepEqual([spellRider(magic, 4)?.attackBonus, spellRider(magic, 4)?.flat], [2, 2]);
  assert.deepEqual([spellRider(magic, 6)?.attackBonus, spellRider(magic, 6)?.flat], [3, 3]);
  const holy = spellRider({ text: 'In addition, weapon attacks made with it deal an extra 2d8 radiant damage on a hit.' });
  assert.deepEqual([holy?.dice, holy?.type, holy?.holder, holy?.weaponOnly], ['2d8', 'radiant', 'target', true]);
  const shroud = spellRider({
    text: 'Until the spell ends, any attack you make deals 1d8 extra damage when you hit a creature within 10 feet of you. This damage is radiant, necrotic, or cold (your choice when you cast the spell).',
  });
  assert.deepEqual([shroud?.within, shroud?.types, shroud?.holder], [10, ['radiant', 'necrotic', 'cold'], 'self']);
  const ebon = spellRider({
    text: 'Each creature of your choice in a 10-foot Emanation originating from you is empowered until the end of your next turn. While a creature is empowered, when it hits a target with an attack roll, the attack deals an extra 1d4 Force damage.',
  });
  assert.deepEqual([ebon?.dice, ebon?.type, ebon?.holder, ebon?.untilNextTurn], ['1d4', 'force', 'target', true]);
});

test('Enlarge/Reduce and Shillelagh are read as buffs: a form to choose, a weapon die', () => {
  const er = spellRider({
    text: 'Enlarge. The target also has Advantage on Strength checks. The target’s attacks with its enlarged weapons or Unarmed Strikes deal an extra 1d4 damage on a hit.\nReduce. The target’s attacks deal 1d4 less damage on a hit.',
  });
  assert.deepEqual([er?.dice, er?.holder, er?.strike, er?.modes], ['1d4', 'target', true, ['enlarge', 'reduce']]);
  const er14 = spellRider({ text: 'Enlarge. While these weapons are enlarged, the target’s attack with them deal 1d4 extra damage.\nReduce. ...' });
  assert.equal(er14?.dice, '1d4');
  const shillelagh = {
    text: 'For the duration, you can use your spellcasting ability instead of Strength for the attack and damage rolls of melee attacks using that weapon, and the weapon’s damage die becomes a d8.',
    higher: 'The damage die changes when you reach levels 5 (d10), 11 (d12), and 17 (2d6).',
  };
  assert.deepEqual([spellRider(shillelagh)?.weaponDie, spellRider(shillelagh)?.holder], ['d8', 'self']);
  assert.deepEqual(
    [1, 5, 11, 17].map((l) => dieAtLevel(shillelagh, 'd8', l)),
    ['d8', 'd10', 'd12', '2d6'],
  );
  assert.equal(dieAtLevel({ higher: '' }, 'd8', 20), 'd8');
});

test('the 2014 smites wait for the next hit; Thunderous Smite pushes', () => {
  assert.equal(smiteWaits({ text: 'The next time you hit a creature with a melee weapon attack during this spell’s duration' }), true);
  assert.equal(smiteWaits({ text: 'The first time you hit with a melee weapon attack during this spell’s duration' }), true);
  assert.equal(smiteWaits({ text: 'The target takes an extra 1d6 Necrotic damage from the attack' }), false);
  assert.deepEqual(smitePush({ text: 'it must succeed on a Strength saving throw or be pushed 10 feet away from you and knocked prone.' }), {
    ft: 10,
    prone: true,
  });
  assert.deepEqual(smitePush({ text: 'or be pushed 10 feet away from you and have the Prone condition.' }), { ft: 10, prone: true });
  assert.equal(smitePush({ text: 'Wrathful' }), null);
});

test('spellTargetType: the creature type a spell is cast on, as its text names it (Hold Person, Charm Person, Animal Friendship)', () => {
  assert.equal(spellTargetType('Choose a humanoid that you can see within range. The target must succeed on a Wisdom saving throw'), 'humanoid');
  assert.equal(spellTargetType('Choose a Humanoid that you can see within range. The target must succeed on a Wisdom saving throw'), 'humanoid');
  assert.equal(spellTargetType('You attempt to charm a humanoid you can see within range.'), 'humanoid');
  assert.equal(spellTargetType('Target a Beast that you can see within range.'), 'beast');
  assert.equal(spellTargetType('Choose a creature that you can see within range. The target must succeed on a Wisdom saving throw'), null);
  assert.equal(spellTargetType('Choose a pile of bones or a corpse of a Medium or Small humanoid within range.'), null);
  assert.equal(isCreatureType('humanoid (goblinoid)', 'humanoid'), true);
  assert.equal(isCreatureType('celestial or fiend', 'fiend'), true);
  assert.equal(isCreatureType('beast', 'humanoid'), false);
});
