import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCharacter, spellsInText, type Catalog, type SpellDef } from '@rpg/shared';

const spell = (name: string, level: number, classes: string[], school = 'V'): SpellDef =>
  ({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    level,
    source: 'PHB',
    classes,
    school,
    castingText: '1 akció',
    components: '',
    text: '',
  }) as unknown as SpellDef;

const SPELLS = [
  spell('Thaumaturgy', 0, ['Cleric']),
  spell('Hellish Rebuke', 1, ['Warlock']),
  spell('Darkness', 2, ['Warlock', 'Sorcerer']),
  spell('Mage Armor', 1, ['Wizard', 'Sorcerer']),
  spell('Guidance', 0, ['Cleric', 'Druid']),
  spell('Fire Bolt', 0, ['Wizard', 'Sorcerer']),
  spell('Vicious Mockery', 0, ['Bard']),
  spell('Cure Wounds', 1, ['Cleric', 'Druid']),
  spell('Misty Step', 2, ['Wizard']),
  spell('Charm Person', 1, ['Wizard'], 'E'),
  spell('Burning Hands', 1, ['Wizard'], 'V'),
];
const feat = (id: string, name: string, text: string, source = 'XPHB') => ({ id, name, source, text, category: 'origin' });
const catalog = {
  races: [
    {
      id: 'tiefling',
      name: 'Tiefling',
      source: 'PHB',
      speed: 30,
      abilityBonus: {},
      traits: [],
      spells: [
        { level: 1, names: ['thaumaturgy'] },
        { level: 3, names: ['hellish rebuke'] },
        { level: 5, names: ['darkness'] },
      ],
    },
    { id: 'human', name: 'Human', source: 'PHB', speed: 30, abilityBonus: {}, traits: [] },
  ],
  classes: [{ id: 'fighter', name: 'Fighter', source: 'PHB', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [] }],
  monsters: [],
  items: [],
  backgrounds: [{ id: 'acolyte', name: 'Acolyte', source: 'XPHB', abilities: ['int', 'wis', 'cha'], skills: [], feat: 'Magic Initiate (Cleric)' }],
  spells: SPELLS,
  feats: [
    feat('mi', 'Magic Initiate', 'You learn two cantrips of your choice from the Cleric, Druid, or Wizard spell list.'),
    feat('ft', 'Fey Touched', 'You learn the Misty Step spell and one level 1 spell of your choice.'),
    feat(
      'ft24',
      'Fey Touched',
      'Choose one level 1 spell from the Divination or Enchantment school of magic. You always have that spell and the Misty Step spell prepared. You can cast each of these spells without expending a spell slot. Once you cast either spell in this way, you can’t cast that spell in this way again until you finish a Long Rest.',
    ),
    { ...feat('aos', 'Armor of Shadows', 'You can cast Mage Armor on yourself at will, without expending a spell slot.'), category: 'invocation' },
  ],
} as unknown as Catalog;

const make = (input: object) =>
  sanitizeCharacter({ name: 'H', classId: 'fighter', ...input }, catalog, { id: 'x', ownerId: 'o', rulesetId: 'dnd5e', dm: true }, () => 'e');

test('race spells come by level and stay, whatever the class list', () => {
  assert.deepEqual(make({ raceId: 'tiefling', level: 1 }).spells, ['thaumaturgy']);
  assert.deepEqual(make({ raceId: 'tiefling', level: 5 }).spells, ['thaumaturgy', 'hellish-rebuke', 'darkness']);
  assert.deepEqual(make({ raceId: 'human', level: 5 }).spells, []);
});

test('feats and invocations: the spells their text names, and the picks of the ones that let the hero choose', () => {
  assert.deepEqual(spellsInText('You can cast Mage Armor on yourself at will.', SPELLS), ['mage armor']);
  assert.deepEqual(spellsInText('You learn the Misty Step spell and one level 1 spell.', SPELLS), ['misty step']);
  // the 2024 feats: "always have ... prepared" (Fey Touched, Shadow Touched, Telepathic)
  assert.deepEqual(
    spellsInText(
      'Choose one level 1 spell from the Divination or Enchantment school of magic. You always have that spell and the Misty Step spell prepared.',
      SPELLS,
    ),
    ['misty step'],
  );
  assert.deepEqual(spellsInText('Detect Thoughts. You always have the Mage Armor spell prepared. You can cast it without a spell slot.', SPELLS), [
    'mage armor',
  ]);
  assert.deepEqual(spellsInText('You always have that spell prepared.', SPELLS), []);
  assert.deepEqual(make({ raceId: 'human', feats: ['aos'] }).spells, ['mage-armor']);
  // Magic Initiate (2024): two cantrips and a level 1 spell of the Cleric, Druid or Wizard list
  const mi = make({
    raceId: 'human',
    feats: ['mi'],
    spellPicks: { 'feat:mi|cantrips': ['guidance', 'fire-bolt', 'vicious-mockery'], 'feat:mi|spell': ['cure-wounds'], 'feat:nope|x': ['darkness'] },
  });
  assert.deepEqual(
    mi.spellPicks,
    { 'feat:mi|cantrips': ['guidance'], 'feat:mi|spell': ['cure-wounds'] },
    'a bard cantrip does not fit; with no class picked, all the spells come from one list (the one most picks are on): Fire Bolt goes',
  );
  assert.deepEqual(mi.spells, ['guidance', 'cure-wounds']);
  // Magic Initiate: the class picked for it (#17): only that list's spells
  const wiz = make({
    raceId: 'human',
    feats: ['mi'],
    featChoices: { mi: { list: 'Wizard' } },
    spellPicks: { 'feat:mi|cantrips': ['guidance', 'fire-bolt'], 'feat:mi|spell': ['cure-wounds', 'charm-person'] },
  });
  assert.deepEqual(wiz.featChoices, { mi: { list: 'Wizard' } });
  assert.deepEqual(wiz.spellPicks, { 'feat:mi|cantrips': ['fire-bolt'], 'feat:mi|spell': ['charm-person'] });
  assert.equal(make({ raceId: 'human', feats: ['mi'], featChoices: { mi: { list: 'Bard' } } }).featChoices, undefined, 'the 2024 feat has no Bard list');
  // a background that names the class ("Magic Initiate (Cleric)") fixes it: no pick is kept, the Cleric list it is
  const acolyte = make({
    raceId: 'human',
    backgroundId: 'acolyte',
    featChoices: { mi: { list: 'Wizard' } },
    spellPicks: { 'feat:mi|cantrips': ['fire-bolt', 'guidance'], 'feat:mi|spell': ['cure-wounds'] },
  });
  assert.equal(acolyte.featChoices, undefined);
  assert.deepEqual(acolyte.spellPicks, { 'feat:mi|cantrips': ['guidance'], 'feat:mi|spell': ['cure-wounds'] });
  // Fey Touched: Misty Step, and an enchantment or divination spell of level 1
  const ft = make({ raceId: 'human', feats: ['ft'], spellPicks: { 'feat:ft|spell': ['burning-hands'] } });
  assert.deepEqual(ft.spells, ['misty-step']);
  assert.deepEqual(make({ raceId: 'human', feats: ['ft'], spellPicks: { 'feat:ft|spell': ['charm-person'] } }).spells, ['misty-step', 'charm-person']);
  // the 2024 Fey Touched: Misty Step too, and the pick
  assert.deepEqual(make({ raceId: 'human', feats: ['ft24'], spellPicks: { 'feat:ft24|spell': ['charm-person'] } }).spells, ['misty-step', 'charm-person']);
  // dropping the feat drops its picks
  assert.equal(make({ raceId: 'human', spellPicks: { 'feat:mi|cantrips': ['guidance'] } }).spellPicks, undefined);
});
