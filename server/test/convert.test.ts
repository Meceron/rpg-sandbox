import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertCatalog, flattenEntries, stripTags } from '../src/import/convert';

test('stripTags keeps the visible text of 5etools tags', () => {
  assert.equal(stripTags('regain {@variantrule Hit Points|XPHB} equal to {@dice 1d10} plus level'), 'regain Hit Points equal to 1d10 plus level');
  assert.equal(stripTags('{@filter Origin feat|feats|category=O}'), 'Origin feat');
  assert.equal(stripTags('plain'), 'plain');
});

test('flattenEntries handles nested entries and lists', () => {
  const text = flattenEntries([
    'Intro {@b bold}.',
    { type: 'entries', name: 'Sub', entries: ['Text'] },
    { type: 'list', items: ['one', 'two'] },
    { type: 'table', caption: 'Levels', rows: [] },
  ]);
  assert.equal(text, 'Intro bold.\nSub. Text\n• one\n• two\n[táblázat: Levels]');
});

const races = {
  race: [
    { name: 'Dwarf', source: 'XPHB', speed: 30, size: ['M'], entries: [{ type: 'entries', name: 'Darkvision', entries: ['60 feet'] }, { type: 'entries', name: 'Dwarven Resilience', entries: ['Poison resistance'] }] },
    { name: 'Dwarf', source: 'WoW', _copy: { name: 'Dwarf', source: 'XPHB', _mod: { entries: { mode: 'replaceArr', replace: 'Darkvision', items: { type: 'entries', name: 'Azeroth Darkvision', entries: ['120 feet'] } } } } },
    { name: 'Orc', source: 'WoW', speed: { walk: 35 }, size: ['M'], ability: [{ str: 2, con: 1 }], entries: [] },
    { name: 'Elf', source: 'XPHB', speed: 30, entries: [] }, // other source -> not exported
  ],
};

const classFiles = [
  {
    class: [
      {
        name: 'Paladin', source: 'XPHB', hd: { faces: 10 }, proficiency: ['wis', 'cha'], spellcastingAbility: 'cha',
        startingProficiencies: { skills: [{ choose: { from: ['athletics', 'animal handling'], count: 2 } }] },
        classFeatures: ['Spellcasting|Paladin|XPHB|1', 'Lay on Hands|Paladin|XPHB|1'],
      },
    ],
    classFeature: [
      { name: 'Spellcasting', source: 'XPHB', className: 'Paladin', classSource: 'XPHB', level: 1, entries: ['Cast {@spell Bless|XPHB}'] },
      { name: 'Lay on Hands', source: 'XPHB', className: 'Paladin', classSource: 'XPHB', level: 1, entries: ['Heal'] },
    ],
  },
  {
    class: [
      {
        name: 'Death Knight', source: 'WoW', _copy: { name: 'Paladin', source: 'XPHB' },
        classFeatures: ['Death Coil|Death Knight|WoW|1', 'Spellcasting|Paladin|XPHB|1', 'Missing One|Death Knight|WoW|2'],
      },
      { name: 'Hunter', source: 'WoW', _copy: { name: 'Paladin', source: 'XPHB' } },
    ],
    classFeature: [{ name: 'Death Coil', source: 'WoW', className: 'Death Knight', classSource: 'WoW', level: 1, entries: ['Necrotic bolt'] }],
  },
];

test('races: copy + _mod, speed objects, old-style ability bonuses, source filter', () => {
  const { catalog, report } = convertCatalog({ races, classFiles: [] }, { sources: ['WoW'] });
  assert.deepEqual(catalog.races.map((r) => r.id), ['dwarf', 'orc']);
  const dwarf = catalog.races[0];
  assert.equal(dwarf.speed, 30);
  assert.deepEqual(dwarf.traits.map((t) => t.name), ['Azeroth Darkvision', 'Dwarven Resilience']);
  assert.equal(dwarf.traits[0].text, '120 feet');
  assert.equal(catalog.races[1].speed, 35);
  assert.deepEqual(catalog.races[1].abilityBonus, { str: 2, con: 1 });
  assert.deepEqual(report.warnings, []);
});

test('classes: inherit from the copied base, own features override, tags stripped, missing features reported', () => {
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles }, { sources: ['WoW'] });
  assert.deepEqual(catalog.classes.map((c) => c.id), ['death-knight', 'hunter']);
  const dk = catalog.classes[0];
  assert.equal(dk.hitDie, 10);
  assert.deepEqual(dk.saves, ['wis', 'cha']);
  assert.equal(dk.spellcasting, 'cha');
  assert.deepEqual(dk.skillOptions, ['athletics', 'animal-handling']);
  assert.deepEqual(dk.features.map((f) => f.name), ['Death Coil', 'Spellcasting', 'Missing One']);
  assert.equal(dk.features[1].text, 'Cast Bless'); // resolved through the Paladin|XPHB feature
  const hunter = catalog.classes[1];
  assert.deepEqual(hunter.features.map((f) => f.name), ['Spellcasting', 'Lay on Hands']); // no own list -> inherits
  assert.ok(report.warnings.some((w) => w.includes('Missing One')));
});

test('multiple sources: the first gets plain ids, others a suffix', () => {
  const { catalog } = convertCatalog({ races, classFiles: [] }, { sources: ['WoW', 'XPHB'] });
  assert.deepEqual(catalog.races.map((r) => r.id).sort(), ['dwarf', 'dwarf-xphb', 'elf-xphb', 'orc']);
});
