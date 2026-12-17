import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  adoptEffects,
  asCast,
  deriveEffects,
  describeEffects,
  dieAtLevel,
  speedBoostOf,
  speedOf,
  statBuffOf,
  acOf,
  effects5e,
  isBlessSpell,
  isSmiteSpell,
  releaseEffects,
  sanitizeSpellDef,
  sanitizeSpellIcon,
  sanitizeSpellEffects,
  smiteAllowsRanged,
  smitePush,
  smiteWaits,
  spellDarts,
  spellHeroism,
  spellMark,
  spellRider,
  spellTargetCount,
  type SpellDef,
} from '../src/index';

const spell = (p: Partial<SpellDef>): SpellDef => ({
  id: 's',
  name: 'S',
  source: 'X',
  level: 1,
  school: 'V',
  castingTime: 'action',
  castingText: '1 action',
  range: '60 feet',
  components: 'V',
  duration: 'Instantaneous',
  concentration: false,
  ritual: false,
  text: '',
  ...p,
});

/** Everything the engine reads from a spell's text, across the slot levels and caster levels. */
function snapshot(raw: SpellDef) {
  const s = asCast(raw);
  const slots = Array.from({ length: 10 }, (_, slot) => ({
    slot,
    darts: spellDarts(s, slot),
    targets: spellTargetCount(s, slot),
    rider: spellRider(s, slot),
  }));
  return {
    save: s.save ?? null,
    mark: spellMark(s),
    heroism: spellHeroism(s),
    bless: isBlessSpell(s),
    smite: isSmiteSpell(s) ? { waits: smiteWaits(s), ranged: smiteAllowsRanged(s), push: smitePush(s) } : null,
    // a die by level only means something for a weapon die (Shillelagh); the other `higher` texts are cantrip scaling the damage reads
    dies: spellRider(s)?.weaponDie ? [1, 5, 11, 17].map((l) => dieAtLevel(s, 'd8', l)) : null,
    slots,
  };
}

const SPELLS: SpellDef[] = [
  spell({
    id: 'hm',
    name: "Hunter's Mark",
    level: 1,
    text: 'You choose a creature you can see within range and mystically mark it. Until the spell ends, you deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.',
  }),
  spell({
    id: 'df',
    name: 'Divine Favor',
    level: 1,
    text: 'Until the spell ends, your attacks with weapons deal an extra 1d4 Radiant damage on a hit.',
  }),
  spell({
    id: 'mm',
    name: 'Magic Missile',
    level: 1,
    damage: [{ dice: '1d4', flat: 1, type: 'force' }],
    text: 'You create three glowing darts of magical force. Each dart hits a creature of your choice that you can see within range.',
    higher: 'The spell creates one more dart for each slot level above 1.',
  }),
  spell({
    id: 'bl',
    name: 'Bless',
    level: 1,
    save: { ability: 'wis', half: false },
    text: 'You bless up to three creatures of your choice within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target adds 1d4 to the attack roll or save.',
    higher: 'You can target one additional creature for each slot level above 1.',
  }),
  spell({
    id: 'he',
    name: 'Heroism',
    level: 1,
    save: { ability: 'wis', half: false },
    text: 'A willing creature you touch is imbued with bravery. Until the spell ends, the creature is immune to the Frightened condition and gains Temporary Hit Points equal to your spellcasting ability modifier at the start of each of its turns.',
    higher: 'You can target one additional creature for each slot level above 1.',
  }),
  spell({
    id: 'mw',
    name: 'Magic Weapon',
    level: 2,
    text: 'You touch a nonmagical weapon. Until the spell ends, that weapon becomes a magic weapon with a +1 bonus to attack rolls and damage rolls.',
    higher: 'If you use a level 4 spell slot, the bonus increases to +2. If you use a level 6 spell slot, the bonus increases to +3.',
  }),
  spell({
    id: 'sh',
    name: 'Shillelagh',
    level: 0,
    text: 'A Club or Quarterstaff you are holding is imbued with nature’s power. For the duration, you can use your spellcasting ability instead of Strength for the attack and damage rolls of melee attacks using that weapon, and the weapon’s damage die becomes a d8.',
    higher: 'The damage die changes when you reach levels 5 (d10), 11 (d12), and 17 (2d6).',
  }),
  spell({
    id: 'ts',
    name: 'Thunderous Smite',
    level: 1,
    damage: [{ dice: '2d6', flat: 0, type: 'thunder' }],
    save: { ability: 'str', half: false },
    text: 'The first time you hit with a melee weapon attack during this spell’s duration, your weapon rings. A creature must succeed on a Strength saving throw or be pushed 10 feet away from you and knocked prone.',
  }),
  spell({
    id: 'fb',
    name: 'Fire Bolt',
    level: 0,
    attack: 'ranged',
    damage: [{ dice: '1d10', flat: 0, type: 'fire' }],
    text: 'You hurl a mote of fire at a creature or an object within range.',
  }),
];

function catalogSpells(): SpellDef[] {
  const dir = path.resolve('data', 'catalog');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => (JSON.parse(readFileSync(path.join(dir, f), 'utf8')).spells ?? []) as SpellDef[]);
}

test('adopting the effects changes nothing the engine reads, for the samples and for every imported spell', () => {
  const all = [...SPELLS, ...catalogSpells()];
  for (const s of all) assert.deepEqual(snapshot(adoptEffects(s)), snapshot(s), `${s.name} (${s.id})`);
});

test('deriveEffects reads the samples as the description says', () => {
  assert.deepEqual(deriveEffects(SPELLS[0]).mark, { dice: '1d6', type: 'force', weaponOnly: false });
  assert.equal(deriveEffects(SPELLS[1]).rider?.dice, '1d4');
  assert.deepEqual(deriveEffects(SPELLS[2]).darts, { base: 3, perSlot: 1 });
  assert.deepEqual(deriveEffects(SPELLS[3]).targets, { base: 3, perSlot: 1 });
  assert.equal(deriveEffects(SPELLS[3]).bless, true);
  assert.deepEqual(deriveEffects(SPELLS[4]).heroism, { drop: false });
  assert.deepEqual(deriveEffects(SPELLS[5]).riderSteps, [
    { from: 4, attackBonus: 2 },
    { from: 6, attackBonus: 3 },
  ]);
  assert.deepEqual(deriveEffects(SPELLS[6]).dieSteps, [
    { level: 5, die: 'd10' },
    { level: 11, die: 'd12' },
    { level: 17, die: '2d6' },
  ]);
  assert.deepEqual(deriveEffects(SPELLS[7]).smite, { waits: true, ranged: false, push: { ft: 10, prone: true } });
  assert.deepEqual(deriveEffects(SPELLS[8]), { targets: { base: 1, perSlot: 0 } }, 'a plain attack spell: one target, nothing else the text adds');
});

test('once the block is there, rewording the description does not change the rule; releasing it reads the text again', () => {
  const mark = adoptEffects(SPELLS[0]);
  const reworded = { ...mark, text: 'You curse a creature. Nothing else happens.' };
  assert.deepEqual(spellMark(reworded), { dice: '1d6', type: 'force', weaponOnly: false });
  assert.equal(spellMark(releaseEffects(reworded)), null, 'without the block the text decides');
  assert.equal(releaseEffects(mark).effects, undefined);

  // an editor changes the rule itself
  const stronger = { ...mark, effects: { '5e': { ...effects5e(mark), mark: { dice: '2d6', type: 'necrotic', weaponOnly: true } } } };
  assert.deepEqual(spellMark(stronger), { dice: '2d6', type: 'necrotic', weaponOnly: true });
  // and a block with no mark says: no mark, whatever the text says
  assert.equal(spellMark({ ...SPELLS[0], effects: { '5e': {} } }), null);
});

test('a buff keeps its higher-slot steps, a smite its flags', () => {
  const w = adoptEffects(SPELLS[5]);
  assert.equal(spellRider(w, 2)?.attackBonus, 1);
  assert.equal(spellRider(w, 4)?.attackBonus, 2);
  assert.equal(spellRider(w, 7)?.attackBonus, 3);
  const edited = { ...w, effects: { '5e': { ...effects5e(w), riderSteps: [{ from: 3, attackBonus: 5 }] } } };
  assert.equal(spellRider(edited, 3)?.attackBonus, 5);
});

test('the effects block is cleaned: bad dice and numbers are dropped, other systems’ blocks are kept', () => {
  const fx = sanitizeSpellEffects({
    '5e': {
      mark: { dice: 'junk', type: 'x' },
      darts: { base: 999, perSlot: -3 },
      targets: { base: 0 },
      rider: { dice: '1d4', type: ' Radiant ', holder: 'nonsense', attackBonus: 99 },
      riderSteps: [{ from: 40, dice: 'zz' }],
      smite: { waits: 1, push: { ft: 10 } },
      note: '  Szó szerint.  ',
    },
    sr6: { a: 1 },
    'Bad Key': { a: 1 },
  })!;
  const e = fx['5e']!;
  assert.equal(e.mark, undefined);
  assert.deepEqual(e.darts, { base: 20, perSlot: 0 });
  assert.equal(e.targets, undefined, 'a count needs a base of at least 1');
  assert.deepEqual(e.rider, { dice: '1d4', type: 'radiant', weaponOnly: false, meleeOnly: false, holder: 'self', attackBonus: 10 });
  assert.deepEqual(e.riderSteps, [{ from: 9 }]);
  assert.deepEqual(e.smite, { waits: true, ranged: false, push: { ft: 10, prone: false } });
  assert.equal(e.note, 'Szó szerint.');
  assert.deepEqual(fx.sr6, { a: 1 });
  assert.equal(fx['Bad Key'], undefined);
  assert.equal(sanitizeSpellEffects('nope'), undefined);

  // through the spell sanitizer, an empty 5e block survives: it means "confirmed: nothing extra"
  const s = sanitizeSpellDef({ name: 'X', effects: { '5e': {} } }, 'x', 'WoW')!;
  assert.deepEqual(s.effects, { '5e': {} });
});

test('describeEffects tells what the game does, from the same readers', () => {
  const text = (s: SpellDef) => describeEffects(s).join(' ');
  assert.match(text(SPELLS[0]), /Jelölés.*\+1d6 force/);
  assert.match(text(SPELLS[2]), /Dartok: 3 \(\+1 dart/);
  assert.match(text(SPELLS[3]), /Célpontok: legfeljebb 3 \(\+1 célpont/);
  assert.match(text(SPELLS[3]), /\+1d4/);
  assert.match(text(SPELLS[8]), /távolsági/);
  assert.match(text(SPELLS[8]), /Sebzés: 2d10 fire.*karakterszinttel/);
  assert.match(describeEffects(spell({ text: 'Rumours spread.' }))[0], /Nincs automatikus hatás/);
  const rays = spell({
    level: 2,
    attack: 'ranged',
    damage: [{ dice: '2d6', flat: 0, type: 'fire' }],
    text: 'You create three rays of fire and hurl them at targets within range. Make a ranged spell attack for each ray.',
    higher: 'You create one additional ray for each slot level above 2nd.',
  });
  assert.match(text(rays), /Sebzés: 2d6 fire sugaranként, mindegyik külön támadás \(3 sugár, minden magasabb szintért \+1\)/);
  // the block decides: the same text, a changed block, a changed sentence
  const changed = { ...adoptEffects(SPELLS[0]), effects: { '5e': { mark: { dice: '3d8', type: 'fire', weaponOnly: false } } } };
  assert.match(text(changed), /\+3d8 fire/);
});

test('a spell icon is a Wowhead name or a file of an icon pack; anything else is dropped', () => {
  assert.deepEqual(sanitizeSpellIcon({ pack: 'wowhead', name: 'spell_fire_fireball02' }), { pack: 'wowhead', name: 'spell_fire_fireball02' });
  assert.deepEqual(sanitizeSpellIcon({ pack: 'game-icons', name: 'fire-bolt.png' }), { pack: 'game-icons', name: 'fire-bolt.png' });
  for (const bad of [
    null,
    'x',
    { pack: 'wowhead', name: 'a.png' },
    { pack: 'wowhead', name: 'Has Space' },
    { pack: 'game-icons', name: 'fire-bolt' },
    { pack: 'game-icons', name: '../x.png' },
    { pack: 'game-icons', name: 'a/b.png' },
    { pack: '../x', name: 'a.png' },
    { pack: 'game-icons', name: 'evil.svg' },
  ])
    assert.equal(sanitizeSpellIcon(bad), undefined, JSON.stringify(bad));
  const s = sanitizeSpellDef({ name: 'X', icon: { pack: 'wowhead', name: 'inv_misc_questionmark' } }, 'x', 'WoW')!;
  assert.deepEqual(s.icon, { pack: 'wowhead', name: 'inv_misc_questionmark' });
  assert.equal(sanitizeSpellDef({ name: 'X', icon: { pack: 'wowhead', name: '!!' } }, 'x', 'WoW')!.icon, undefined);
});

test('speedBoostOf: the feet a lasting spell adds to the Speed of its target (Longstrider), 0 for any other text', () => {
  assert.equal(speedBoostOf('You touch a creature. The target’s speed increases by 10 feet until the spell ends.'), 10);
  assert.equal(speedBoostOf('You touch a creature. The target’s Speed increases by 10 feet until the spell ends.'), 10);
  assert.equal(speedBoostOf('The target’s Speed is doubled.'), 0, 'Haste doubles it: not a flat bonus');
  assert.equal(speedBoostOf('Your speed increases by 500 feet'), 60, 'a sane cap');
  assert.equal(speedBoostOf(''), 0);
});

test('statBuffOf and acOf: the AC and Speed a lasting spell changes, from its text (2014 and 2024 wordings)', () => {
  assert.deepEqual(statBuffOf('A shimmering field surrounds a creature of your choice within range, granting it a +2 bonus to AC for the duration.'), {
    speedTimes: 1,
    acBonus: 2,
    acFloor: 0,
    acBase: 0,
  });
  assert.equal(statBuffOf('A protective field grants it a +2 bonus to Armor Class for the duration.').acBonus, 2);
  assert.equal(statBuffOf('Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack.').acBonus, 5);
  const haste = statBuffOf(
    'Until the spell ends, the target’s Speed is doubled, it gains a +2 bonus to Armor Class, it has Advantage on Dexterity saving throws.',
  );
  assert.equal(haste.speedTimes, 2);
  assert.equal(haste.acBonus, 2);
  assert.equal(statBuffOf('the target’s AC can’t be less than 16, regardless of what kind of armor it is wearing.').acFloor, 16);
  assert.equal(statBuffOf('the target has an Armor Class of 17 if that number is higher than its current AC.').acFloor, 17);
  assert.equal(statBuffOf('Until the spell ends, the target’s base AC becomes 13 plus its Dexterity modifier.').acBase, 13);
  assert.equal(statBuffOf('the target’s base AC becomes 13 + its Dexterity modifier.').acBase, 13);
  assert.deepEqual(statBuffOf('You become invisible.'), { speedTimes: 1, acBonus: 0, acFloor: 0, acBase: 0 });

  const r = (spell: string, extra: object) => ({ spell, by: 'x', dice: '', type: '', ...extra });
  assert.equal(acOf({ ac: 14 }), 14);
  assert.equal(acOf({ ac: undefined }), undefined, 'a hidden AC stays hidden');
  assert.equal(acOf({ ac: 14, riders: [r('Shield of Faith', { acBonus: 2 }), r('Shield', { acBonus: 5 })] }), 21);
  assert.equal(
    acOf({ ac: 14, riders: [r('Shield of Faith', { acBonus: 2 }), { ...r('Shield of Faith', { acBonus: 2 }), by: 'y' }] }),
    16,
    'the same spell twice counts once',
  );
  assert.equal(acOf({ ac: 12, riders: [r('Mage Armor', { acBase: 15 })] }), 15);
  assert.equal(acOf({ ac: 18, riders: [r('Mage Armor', { acBase: 15 })] }), 18, 'the better of the two');
  assert.equal(acOf({ ac: 12, riders: [r('Barkskin', { acFloor: 16 }), r('Shield', { acBonus: 5 })] }), 21);
  assert.equal(
    acOf({ ac: 14, riders: [r('Shield of Faith', { note: 'granting it a +2 bonus to AC for the duration.' })] }),
    16,
    'an old buff: read from its note',
  );
  assert.equal(speedOf({ speed: 30, riders: [r('Haste', { speedTimes: 2 }), r('Longstrider', { speed: 10 })] }), 80);
});

test('speedOf: the own speed plus the spells on the token; a buff cast before the bonus was counted still has it in its note', () => {
  assert.equal(speedOf({ speed: 30 }), 30);
  assert.equal(speedOf({ speed: 30, riders: [{ spell: 'Longstrider', by: 'x', dice: '', type: '', speed: 10 }] }), 40);
  const old = {
    spell: 'Longstrider',
    by: 'x',
    dice: '',
    type: '',
    note: 'You touch a creature. The target’s Speed increases by 10 feet until the spell ends.',
  };
  assert.equal(speedOf({ speed: 30, riders: [old] }), 40, 'a rider saved by an older version');
  assert.equal(speedOf({ speed: 30, riders: [{ ...old, note: 'A shimmering field surrounds a creature.' }] }), 30);
});
