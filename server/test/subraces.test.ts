import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveStats,
  featSpellsOf,
  mergeCatalogs,
  raceLabel,
  raceOf,
  sanitizeCharacter,
  sanitizeRaceDef,
  spellGrants,
  withSubrace,
  type Catalog,
  type RaceDef,
  type SpellDef,
} from '@rpg/shared';
import { convertRaces } from '../src/import/convert';

const RAW = {
  race: [
    {
      name: 'Elf',
      source: 'PHB',
      speed: 30,
      ability: [{ dex: 2 }],
      entries: [
        { type: 'entries', name: 'Darkvision', entries: ['You can see in dim light within 60 feet of you.'] },
        { type: 'entries', name: 'Trance', entries: ['Elves do not sleep.'] },
      ],
    },
    { name: 'Human', source: 'PHB', speed: 30, entries: [{ type: 'entries', name: 'Languages', entries: ['Common and one more.'] }] },
    {
      name: 'Tiefling',
      source: 'XPHB',
      speed: 30,
      entries: [
        {
          type: 'entries',
          name: 'Fiendish Legacy',
          entries: [
            'Choose a legacy from the Fiendish Legacies table.',
            'When you reach character levels 3 and 5, you learn a higher-level spell. You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a {@variantrule Long Rest|XPHB}. Intelligence, Wisdom, or Charisma is your spellcasting ability for the spells you cast with this trait.',
            {
              type: 'table',
              caption: 'Fiendish Legacies',
              colLabels: ['Legacy', 'Level 1', 'Level 3', 'Level 5'],
              rows: [
                [
                  'Infernal',
                  'You have Resistance to Fire damage. You also know the {@spell Fire Bolt|XPHB} cantrip.',
                  '{@spell Hellish Rebuke|XPHB}',
                  '{@spell Darkness|XPHB}',
                ],
              ],
            },
          ],
        },
      ],
      additionalSpells: [
        {
          name: 'Infernal',
          ability: { choose: ['int', 'wis', 'cha'] },
          known: { 1: ['thaumaturgy|xphb#c', 'fire bolt|xphb#c'] },
          innate: { 3: { daily: { 1: ['hellish rebuke|xphb'] } }, 5: { daily: { 1: ['darkness|xphb'] } } },
        },
      ],
    },
  ],
  subrace: [
    { raceName: 'Human', raceSource: 'PHB', source: 'PHB', ability: [{ str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }] },
    {
      name: 'Variant',
      raceName: 'Human',
      raceSource: 'PHB',
      source: 'PHB',
      ability: [{ choose: { from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], count: 2 } }],
      entries: [{ type: 'entries', name: 'Feat', entries: ['You gain one feat of your choice.'] }],
    },
    {
      name: 'Drow',
      raceName: 'Elf',
      raceSource: 'PHB',
      source: 'PHB',
      ability: [{ cha: 1 }],
      additionalSpells: [{ ability: 'cha', known: { 1: ['dancing lights#c'] }, innate: { 3: { daily: { 1: ['faerie fire'] } } } }],
      entries: [
        { type: 'entries', name: 'Superior Darkvision', entries: ['120 feet.'], data: { overwrite: 'Darkvision' } },
        {
          type: 'entries',
          name: 'Drow Magic',
          entries: [
            'You know the dancing lights cantrip. When you reach 3rd level, you can cast the faerie fire spell once with this trait; you regain the ability to cast it when you finish a long rest. Charisma is your spellcasting ability for these spells.',
          ],
        },
      ],
    },
    {
      name: 'High',
      raceName: 'Elf',
      raceSource: 'PHB',
      source: 'PHB',
      ability: [{ int: 1 }],
      additionalSpells: [{ ability: 'int', known: { 1: { _: [{ choose: 'level=0|class=Wizard' }] } } }],
      entries: [{ type: 'entries', name: 'Cantrip', entries: ['You know one cantrip of your choice from the wizard spell list.'] }],
    },
    { name: 'Pallid', raceName: 'Elf', raceSource: 'PHB', source: 'EGW', ability: [{ wis: 1 }], entries: [] },
  ],
};

const races = convertRaces(RAW, { sources: ['PHB', 'XPHB'] }, { warnings: [] });
const elf = races.find((r) => r.name === 'Elf')!;
const human = races.find((r) => r.name === 'Human')!;
const tiefling = races.find((r) => r.name === 'Tiefling')!;

test('the import: 2014 subraces of the books asked for, and the named lineages of a 2024 species', () => {
  assert.deepEqual(
    elf.subraces?.map((s) => s.id),
    ['drow', 'high'],
    'a subrace of another book (Pallid, EGW) is left out',
  );
  const drow = elf.subraces![0];
  assert.deepEqual(drow.abilityBonus, { cha: 1 });
  assert.deepEqual(drow.replaces, ['Darkvision']);
  assert.deepEqual(drow.spells, [
    { level: 1, names: ['dancing lights'] },
    { level: 3, names: ['faerie fire'] },
  ]);
  assert.deepEqual(elf.subraces![1].spellChoices, [{ key: 'pick1', count: 1, level: 0, lists: ['Wizard'] }]);
  const variant = human.subraces!.find((s) => s.id === 'variant')!;
  assert.equal(variant.replacesBonus, true, "the Variant Human does not get the Human's +1 to all");
  assert.match(variant.traits[0].text ?? '', /2 different ability scores of your choice increase by 1/);
  assert.equal(tiefling.spells, undefined, 'the lineage spells are not the species own');
  const infernal = tiefling.subraces![0];
  assert.equal(infernal.id, 'infernal');
  assert.deepEqual(infernal.spells, [
    { level: 1, names: ['thaumaturgy', 'fire bolt'] },
    { level: 3, names: ['hellish rebuke'] },
    { level: 5, names: ['darkness'] },
  ]);
  assert.equal(infernal.traits[0].name, 'Infernal (Fiendish Legacy)');
  assert.match(infernal.traits[0].text ?? '', /Resistance to Fire damage[\s\S]*Level 3: Hellish Rebuke[\s\S]*Level 5: Darkness[\s\S]*Long Rest/);
});

test('the race with its subrace: bonuses added, replaced traits out, spells and choices joined', () => {
  const drow = withSubrace(elf, 'drow');
  assert.deepEqual(drow.abilityBonus, { dex: 2, cha: 1 });
  assert.deepEqual(
    drow.traits.map((t) => t.name),
    ['Trance', 'Superior Darkvision', 'Drow Magic'],
  );
  assert.equal(drow.name, 'Elf', 'the name stays (feat prerequisites go by it)');
  assert.deepEqual(withSubrace(human, 'variant').abilityBonus, {});
  assert.equal(withSubrace(elf, 'nope'), elf);
});

const spell = (id: string, name: string, level: number): SpellDef => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  classes: ['Wizard'],
});
const catalog = mergeCatalogs({
  races: [{ ...elf, source: 'builtin' }, { ...tiefling, source: 'builtin' }, human] as RaceDef[],
  classes: [{ id: 'blade', name: 'Blade', source: 'builtin', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [] }],
  spells: [
    spell('dl', 'Dancing Lights', 0),
    spell('ff', 'Faerie Fire', 1),
    spell('fb', 'Fire Bolt', 0),
    spell('th', 'Thaumaturgy', 0),
    spell('hr', 'Hellish Rebuke', 1),
    spell('dk', 'Darkness', 2),
    spell('mh', 'Mage Hand', 0),
  ],
} as Partial<Catalog>);
const make = (extra: object) =>
  sanitizeCharacter({ name: 'X', classId: 'blade', level: 5, ...extra }, catalog, { id: 'x', ownerId: null, rulesetId: 'x' }, () => 'e');

test('a sheet keeps a subrace its race has; the stats, the label and the spells come with it', () => {
  const c = make({ raceId: elf.id, subraceId: 'drow', abilities: { dex: 10, cha: 10 } });
  assert.equal(c.subraceId, 'drow');
  assert.equal(make({ raceId: elf.id, subraceId: 'infernal' }).subraceId, undefined, "another race's lineage is dropped");
  assert.equal(raceLabel(c, catalog), 'Elf (Drow)');
  const d = deriveStats(c, catalog);
  assert.equal(d.scores.cha, 11);
  assert.ok(d.features.some((f) => f.name === 'Drow Magic') && !d.features.some((f) => f.name === 'Darkvision'));
  assert.ok(c.spells?.includes('dl') && c.spells.includes('ff'), 'the subrace spells are on the sheet');
  const ff = featSpellsOf(c, catalog).get('ff');
  assert.deepEqual([ff?.free, ff?.ability, ff?.feat], ['long', 'cha', 'Elf']);
  // the High Elf picks a Wizard cantrip
  const high = make({ raceId: elf.id, subraceId: 'high', spellPicks: { 'race|pick1': ['mh'] } });
  assert.deepEqual(spellGrants(high, catalog).find((g) => g.key === 'race')?.choices, [{ key: 'pick1', count: 1, level: 0, lists: ['Wizard'] }]);
  assert.deepEqual(high.spellPicks, { 'race|pick1': ['mh'] });
  assert.ok(high.spells?.includes('mh'));
});

test('a 2024 lineage: its spells free once per long rest, with the ability chosen for the race', () => {
  const c = make({ raceId: tiefling.id, subraceId: 'infernal', raceCastWith: 'int' });
  assert.equal(raceOf(c, catalog)?.traits.length, 2);
  const hr = featSpellsOf(c, catalog).get('hr');
  assert.deepEqual([hr?.free, hr?.ability], ['long', 'int']);
  assert.ok(c.spells?.includes('fb') && c.spells.includes('dk'));
});

test('a data pack keeps the subraces of its races, cleaned', () => {
  const r = sanitizeRaceDef(
    {
      name: 'Elf',
      speed: 30,
      subraces: [
        {
          name: 'Drow',
          abilityBonus: { cha: 1, xyz: 4 },
          traits: [{ name: 'Drow Magic', text: 'x' }],
          spells: [{ level: 3, names: ['Faerie Fire'] }],
          replaces: ['Darkvision'],
        },
        { name: 'Drow' },
        { name: '' },
        { name: 'High', spellChoices: [{ count: 9, level: 0, lists: ['Wizard'] }], replacesBonus: true },
      ],
    },
    'elf',
    'pack',
  )!;
  assert.deepEqual(
    r.subraces?.map((s) => s.id),
    ['drow', 'high'],
  );
  assert.deepEqual(r.subraces![0].abilityBonus, { cha: 1 });
  assert.deepEqual(r.subraces![0].spells, [{ level: 3, names: ['faerie fire'] }]);
  assert.deepEqual(r.subraces![1].spellChoices, [{ key: 'pick1', count: 4, level: 0, lists: ['Wizard'] }]);
  assert.equal(r.subraces![1].replacesBonus, true);
});
