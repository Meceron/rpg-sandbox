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

const bestiary = [
  {
    monster: [
      {
        name: 'Abomination', source: 'WoW', size: ['H'], type: 'construct', cr: '12',
        ac: [14], hp: { average: 168, formula: '16d12 + 64' },
        speed: { walk: 40, swim: 40 },
        initiative: { proficiency: 1 },
        str: 21, dex: 13, con: 18, int: 8, wis: 12, cha: 10,
        save: { con: '+8' }, skill: { stealth: '+4' },
        senses: ['Darkvision 60 ft.'], passive: 11, languages: ['Common (WoW)', 'Orcish'],
        immune: ['lightning', { immune: ['poison'], note: 'from nonmagical attacks' }],
        conditionImmune: ['charmed'],
        trait: [{ name: 'Reeking Corpse', entries: ['Aura {@dc 16}, {@damage 4d6} Poison damage.'] }],
        action: [{ name: 'Cleaver', entries: ['{@atkr m} {@hit 9}, reach 10 ft. {@h}21 ({@damage 3d10 + 5}) Slashing damage.'] }],
        legendary: [{ name: 'Slam', entries: ['Moves.'] }],
      },
      {
        name: 'Dark Archangel', source: 'WoW', size: ['M'], type: { type: 'fiend', tags: ['demon'] }, cr: { cr: '1/4', lair: '2' },
        ac: [{ ac: 17, from: ['plate armor'] }], hp: { average: 9, formula: '2d8' },
        speed: { walk: 30, fly: { number: 30, condition: '(hover)' }, canHover: true },
        initiative: 2,
        str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10,
        spellcasting: [{ name: 'Spellcasting', headerEntries: ['Uses {@dc 13}.'], will: ['light'], daily: { '1e': ['fireball'] }, spells: { '1': { slots: 2, spells: ['shield'] } } }],
      },
      { name: 'No Stats', source: 'WoW' },
      { name: 'Other Source', source: 'MM', size: ['M'], type: 'beast', cr: '0', ac: [10], hp: { average: 1 }, speed: { walk: 30 }, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    ],
  },
];

test('monsters: stats, 2024 initiative, speeds, lists, source filter', () => {
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles: [], monsterFiles: bestiary }, { sources: ['WoW'] });
  assert.deepEqual(catalog.monsters.map((m) => m.id), ['abomination', 'dark-archangel']);
  const a = catalog.monsters[0];
  assert.equal(a.ac, 14);
  assert.equal(a.hp, 168);
  assert.equal(a.hpFormula, '16d12 + 64');
  assert.equal(a.crNum, 12);
  assert.equal(a.speed, 40);
  assert.equal(a.speedText, '40 ft., swim 40 ft.');
  assert.equal(a.initBonus, 1 + 4); // dex +1, proficiency x1 at CR 12 (PB 4)
  assert.deepEqual(a.saves, ['Con +8']);
  assert.deepEqual(a.skills, ['Stealth +4']);
  assert.deepEqual(a.immune, ['lightning', 'poison from nonmagical attacks']);
  assert.equal(a.traits[0].text, 'Aura DC 16, 4d6 Poison damage.');
  assert.equal(a.actions[0].text, 'Közelharci támadás: +9, reach 10 ft. Találat: 21 (3d10 + 5) Slashing damage.');
  assert.equal(a.legendary[0].name, 'Slam');

  const d = catalog.monsters[1];
  assert.equal(d.type, 'fiend');
  assert.equal(d.cr, '1/4');
  assert.equal(d.crNum, 0.25);
  assert.equal(d.ac, 17);
  assert.equal(d.acNote, 'plate armor');
  assert.equal(d.initBonus, 2);
  assert.equal(d.speedText, '30 ft., fly 30 ft. (hover)');
  assert.equal(d.traits[0].text, 'Uses DC 13.\nTetszés szerint: light\n1/nap (egyenként): fireball\n1. szint (2 hely): shield');
  assert.ok(report.warnings.some((w) => w.includes('No Stats')));
});
