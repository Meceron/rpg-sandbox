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
    {
      name: 'Dwarf',
      source: 'XPHB',
      speed: 30,
      size: ['M'],
      entries: [
        { type: 'entries', name: 'Darkvision', entries: ['60 feet'] },
        { type: 'entries', name: 'Dwarven Resilience', entries: ['Poison resistance'] },
      ],
    },
    {
      name: 'Dwarf',
      source: 'WoW',
      _copy: {
        name: 'Dwarf',
        source: 'XPHB',
        _mod: { entries: { mode: 'replaceArr', replace: 'Darkvision', items: { type: 'entries', name: 'Azeroth Darkvision', entries: ['120 feet'] } } },
      },
    },
    { name: 'Orc', source: 'WoW', speed: { walk: 35 }, size: ['M'], ability: [{ str: 2, con: 1 }], entries: [] },
    { name: 'Elf', source: 'XPHB', speed: 30, entries: [] }, // other source -> not exported
  ],
};

const classFiles = [
  {
    class: [
      {
        name: 'Paladin',
        source: 'XPHB',
        hd: { faces: 10 },
        proficiency: ['wis', 'cha'],
        spellcastingAbility: 'cha',
        casterProgression: '1/2',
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
        name: 'Death Knight',
        source: 'WoW',
        _copy: { name: 'Paladin', source: 'XPHB' },
        classFeatures: ['Death Coil|Death Knight|WoW|1', 'Spellcasting|Paladin|XPHB|1', 'Missing One|Death Knight|WoW|2'],
      },
      { name: 'Hunter', source: 'WoW', _copy: { name: 'Paladin', source: 'XPHB' } },
    ],
    classFeature: [{ name: 'Death Coil', source: 'WoW', className: 'Death Knight', classSource: 'WoW', level: 1, entries: ['Necrotic bolt'] }],
  },
];

test('races: copy + _mod, speed objects, old-style ability bonuses, source filter', () => {
  const { catalog, report } = convertCatalog({ races, classFiles: [] }, { sources: ['WoW'] });
  assert.deepEqual(
    catalog.races.map((r) => r.id),
    ['dwarf', 'orc'],
  );
  const dwarf = catalog.races[0];
  assert.equal(dwarf.speed, 30);
  assert.deepEqual(
    dwarf.traits.map((t) => t.name),
    ['Azeroth Darkvision', 'Dwarven Resilience'],
  );
  assert.equal(dwarf.traits[0].text, '120 feet');
  assert.equal(catalog.races[1].speed, 35);
  assert.deepEqual(catalog.races[1].abilityBonus, { str: 2, con: 1 });
  assert.deepEqual(report.warnings, []);
});

test('classes: inherit from the copied base, own features override, tags stripped, missing features reported', () => {
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles }, { sources: ['WoW'] });
  assert.deepEqual(
    catalog.classes.map((c) => c.id),
    ['death-knight', 'hunter'],
  );
  const dk = catalog.classes[0];
  assert.equal(dk.hitDie, 10);
  assert.deepEqual(dk.saves, ['wis', 'cha']);
  assert.equal(dk.spellcasting, 'cha');
  assert.equal(dk.caster, 'half', "the book's caster progression comes along (#22)");
  assert.deepEqual(dk.skillOptions, ['athletics', 'animal-handling']);
  assert.deepEqual(
    dk.features.map((f) => f.name),
    ['Death Coil', 'Spellcasting', 'Missing One'],
  );
  assert.equal(dk.features[1].text, 'Cast Bless'); // resolved through the Paladin|XPHB feature
  const hunter = catalog.classes[1];
  assert.deepEqual(
    hunter.features.map((f) => f.name),
    ['Spellcasting', 'Lay on Hands'],
  ); // no own list -> inherits
  assert.ok(report.warnings.some((w) => w.includes('Missing One')));
});

test('subclasses: a copy by the class book is resolved (features too, with _mod); a reprint for a newer class is not', () => {
  const cls = (name: string, source: string) => ({ name, source, hd: { faces: 8 }, classFeatures: [] });
  const files = [
    {
      class: [cls('Cleric', 'XPHB'), cls('Priest', 'WoW'), cls('Sorcerer', 'XPHB'), cls('Evoker', 'WoW')],
      subclass: [
        {
          name: 'Life Domain',
          shortName: 'Life',
          source: 'XPHB',
          className: 'Cleric',
          classSource: 'XPHB',
          subclassFeatures: ['Life Domain|Cleric|XPHB|Life|XPHB|3'],
        },
        // a 2014 subclass reprinted for the 2024 class: stays out
        {
          name: 'Light Domain',
          shortName: 'Light',
          source: 'PHB',
          className: 'Cleric',
          classSource: 'XPHB',
          _copy: { name: 'Light Domain', source: 'PHB', className: 'Cleric', classSource: 'PHB' },
        },
        {
          name: 'Life Domain',
          shortName: 'Life',
          source: 'WoW',
          className: 'Priest',
          classSource: 'WoW',
          _copy: { name: 'Life Domain', source: 'XPHB', className: 'Cleric', classSource: 'XPHB' },
        },
        {
          name: 'Draconic',
          shortName: 'Draconic',
          source: 'XPHB',
          className: 'Sorcerer',
          classSource: 'XPHB',
          subclassFeatures: ['Draconic|Sorcerer|XPHB|Draconic|XPHB|3'],
        },
        {
          name: 'Draconic',
          shortName: 'Draconic',
          source: 'WoW',
          className: 'Evoker',
          classSource: 'WoW',
          _copy: { name: 'Draconic', source: 'XPHB', className: 'Sorcerer', classSource: 'XPHB' },
          subclassFeatures: ['Draconic|Evoker|WoW|Draconic|WoW|3'],
        },
      ],
      subclassFeature: [
        {
          name: 'Life Domain',
          source: 'XPHB',
          className: 'Cleric',
          classSource: 'XPHB',
          subclassShortName: 'Life',
          subclassSource: 'XPHB',
          level: 3,
          entries: ['Heal more.'],
        },
        {
          name: 'Draconic',
          source: 'XPHB',
          className: 'Sorcerer',
          classSource: 'XPHB',
          subclassShortName: 'Draconic',
          subclassSource: 'XPHB',
          level: 3,
          entries: ['Scales.', 'Sorcerer spells.'],
        },
        {
          name: 'Draconic',
          source: 'WoW',
          className: 'Evoker',
          classSource: 'WoW',
          subclassShortName: 'Draconic',
          subclassSource: 'WoW',
          level: 3,
          _copy: {
            name: 'Draconic',
            source: 'XPHB',
            className: 'Sorcerer',
            classSource: 'XPHB',
            subclassShortName: 'Draconic',
            subclassSource: 'XPHB',
            level: 3,
            _mod: { entries: { mode: 'replaceArr', replace: { index: 1 }, items: ['Evoker spells.'] } },
          },
        },
      ],
    },
  ];
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles: files }, { sources: ['WoW'] });
  const subs = Object.fromEntries(catalog.classes.map((c) => [c.name, c.subclasses?.map((s) => `${s.name}: ${s.features.map((f) => f.text).join(' ')}`)]));
  assert.deepEqual(subs.Priest, ['Life Domain: Heal more.']);
  assert.deepEqual(subs.Evoker, ['Draconic: Scales.\nEvoker spells.']);
  assert.deepEqual(report.warnings, []);

  const xphb = convertCatalog({ races: { race: [] }, classFiles: files }, { sources: ['XPHB'], subclassSources: ['XPHB', 'PHB'] }).catalog;
  assert.deepEqual(
    xphb.classes.find((c) => c.name === 'Cleric')?.subclasses?.map((s) => s.name),
    ['Life Domain'],
  );
});

test('multiple sources: the first gets plain ids, others a suffix', () => {
  const { catalog } = convertCatalog({ races, classFiles: [] }, { sources: ['WoW', 'XPHB'] });
  assert.deepEqual(catalog.races.map((r) => r.id).sort(), ['dwarf', 'dwarf-xphb', 'elf-xphb', 'orc']);
});

const bestiary = [
  {
    monster: [
      {
        name: 'Abomination',
        source: 'WoW',
        size: ['H'],
        type: 'construct',
        cr: '12',
        ac: [14],
        hp: { average: 168, formula: '16d12 + 64' },
        speed: { walk: 40, swim: 40 },
        initiative: { proficiency: 1 },
        str: 21,
        dex: 13,
        con: 18,
        int: 8,
        wis: 12,
        cha: 10,
        save: { con: '+8' },
        skill: { stealth: '+4' },
        senses: ['Darkvision 60 ft.'],
        passive: 11,
        languages: ['Common (WoW)', 'Orcish'],
        immune: ['lightning', { immune: ['poison'], note: 'from nonmagical attacks' }],
        conditionImmune: ['charmed'],
        trait: [{ name: 'Reeking Corpse', entries: ['Aura {@dc 16}, {@damage 4d6} Poison damage.'] }],
        action: [{ name: 'Cleaver', entries: ['{@atkr m} {@hit 9}, reach 10 ft. {@h}21 ({@damage 3d10 + 5}) Slashing damage.'] }],
        legendary: [{ name: 'Slam', entries: ['Moves.'] }],
      },
      {
        name: 'Dark Archangel',
        source: 'WoW',
        size: ['M'],
        type: { type: 'fiend', tags: ['demon'] },
        cr: { cr: '1/4', lair: '2' },
        ac: [{ ac: 17, from: ['plate armor'] }],
        hp: { average: 9, formula: '2d8' },
        speed: { walk: 30, fly: { number: 30, condition: '(hover)' }, canHover: true },
        initiative: 2,
        str: 10,
        dex: 14,
        con: 10,
        int: 10,
        wis: 10,
        cha: 10,
        spellcasting: [
          {
            name: 'Spellcasting',
            headerEntries: ['Uses {@dc 13}.'],
            will: ['light'],
            daily: { '1e': ['fireball'] },
            spells: { '1': { slots: 2, spells: ['shield'] } },
          },
        ],
      },
      { name: 'No Stats', source: 'WoW' },
      {
        name: 'Other Source',
        source: 'MM',
        size: ['M'],
        type: 'beast',
        cr: '0',
        ac: [10],
        hp: { average: 1 },
        speed: { walk: 30 },
        str: 10,
        dex: 10,
        con: 10,
        int: 10,
        wis: 10,
        cha: 10,
      },
    ],
  },
];

test('monsters: a recharge keeps its word (the limit reader needs it), the legendary count when it is not 3', () => {
  const raw = structuredClone(bestiary[0].monster[0]) as Record<string, unknown>;
  raw.action = [
    {
      name: 'Gloom Breath {@recharge 5}',
      entries: ['{@actSave dex} {@dc 15}, each creature in a 30-foot Cone. {@actSaveFail} 22 ({@damage 4d10}) Necrotic damage.'],
    },
    { name: 'Howl {@recharge}', entries: ['Loud.'] },
  ];
  raw.legendaryActions = 2;
  raw.environment = ['swamp'];
  const { catalog } = convertCatalog({ races: { race: [] }, classFiles: [], monsterFiles: [{ monster: [raw] }] }, { sources: ['WoW'] });
  const m = catalog.monsters[0];
  assert.deepEqual(
    m.actions.map((a) => a.name),
    ['Gloom Breath (Recharge 5–6)', 'Howl (Recharge 6)'],
  );
  assert.equal(m.legendaryUses, 2);
  assert.deepEqual(m.environment, ['swamp'], 'where it lives');
});

test('monsters: stats, 2024 initiative, speeds, lists, source filter', () => {
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles: [], monsterFiles: bestiary }, { sources: ['WoW'] });
  assert.deepEqual(
    catalog.monsters.map((m) => m.id),
    ['abomination', 'dark-archangel'],
  );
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
  // the 2014 attack tags come out in the wording the attack parser reads
  assert.equal(
    stripTags('{@atk mw} {@hit 5} to hit, reach 5 ft. {@h}6 ({@damage 1d6 + 3}) bludgeoning damage.'),
    'Melee Weapon Attack: +5 to hit, reach 5 ft. Találat: 6 (1d6 + 3) bludgeoning damage.',
  );
  assert.equal(stripTags('{@atk mw,rw} {@hit 4} to hit'), 'Melee or Ranged Weapon Attack: +4 to hit');
  assert.equal(stripTags('{@atk rs} {@hit 7} to hit'), 'Ranged Spell Attack: +7 to hit');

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

// ---------- items ----------

const itemRaw = {
  base: {
    baseitem: [
      { name: 'Plate Armor', source: 'XPHB', type: 'HA|XPHB', weight: 65, value: 150000, ac: 18, strength: '15', armor: true },
      { name: 'Chain Shirt', source: 'XPHB', type: 'MA|XPHB', weight: 20, value: 5000, ac: 13 },
      { name: 'Leather Armor', source: 'XPHB', type: 'LA|XPHB', weight: 10, value: 1000, ac: 11 },
      { name: 'Shield', source: 'XPHB', type: 'S|XPHB', weight: 6, value: 1000, ac: 2 },
      {
        name: 'Longsword',
        source: 'XPHB',
        type: 'M|XPHB',
        weight: 3,
        value: 1500,
        weaponCategory: 'martial',
        property: ['V|XPHB'],
        dmg1: '1d8',
        dmg2: '1d10',
        dmgType: 'S',
        mastery: ['Sap|XPHB'],
      },
      { name: 'Rope', source: 'XPHB', type: 'G|XPHB', weight: 5, value: 100 },
      { name: 'Torch', source: 'XPHB', type: 'G|XPHB', value: 1 },
    ],
  },
  items: {
    item: [
      { name: 'Plate Armor +1', source: 'WoW', baseItem: 'plate armor|xphb', rarity: 'rare', bonusAc: '+1', entries: ['Aura {@dc 15}.'] },
      {
        name: 'Ashbringer',
        source: 'WoW',
        baseItem: 'longsword|xphb',
        type: 'M|XPHB',
        rarity: 'artifact',
        reqAttune: 'by a Paladin',
        bonusWeapon: '+3',
        dmg1: '2d6',
        entries: ['Holy {@damage 1d10} fire.'],
      },
      {
        name: 'Ashbringer (True State)',
        source: 'WoW',
        _copy: { name: 'Ashbringer', source: 'WoW', _mod: { entries: { mode: 'appendArr', items: ['True state.'] } } },
      },
      { name: 'Ring of Warmth', source: 'WoW', type: 'RG|XDMG', rarity: 'uncommon', reqAttune: true, entries: ['Warm.'] },
      { name: 'Strange Idol', source: 'WoW', wondrous: true, rarity: 'rare', entries: ['Hum.'] },
      { name: 'Ghost Gear', source: 'WoW', baseItem: 'missing thing|xphb', type: 'G|XPHB' },
      { name: 'Excluded', source: 'MM', type: 'G', rarity: 'none' },
    ],
  },
};

test('items: base inheritance, armor/shield kinds, dex caps, magic bonuses, attunement', () => {
  const { catalog, report } = convertCatalog({ races: { race: [] }, classFiles: [], itemFiles: itemRaw }, { sources: ['WoW'], itemSources: ['WoW', 'XPHB'] });
  const byName = (n: string) => catalog.items.find((i) => i.name === n)!;
  assert.ok(!catalog.items.some((i) => i.name === 'Excluded'), 'other sources are not exported');

  const plate = byName('Plate Armor +1');
  assert.deepEqual(
    [plate.category, plate.kind, plate.ac, plate.dexCap, plate.strength, plate.rarity, plate.weight, plate.valueCp],
    ['armor', 'armor', 19, 0, 15, 'rare', 65, 150000],
  );
  assert.equal(plate.text, 'Aura DC 15.');
  assert.equal(plate.bonus, '+1 AC');
  assert.equal(byName('Chain Shirt').dexCap, 2);
  assert.equal(byName('Leather Armor').dexCap, null);
  const shield = byName('Shield');
  assert.deepEqual([shield.category, shield.kind, shield.ac], ['shield', 'shield', 2]);

  const sword = byName('Longsword');
  assert.equal(sword.damage, '1d8 slashing');
  assert.deepEqual(sword.properties, ['Versatile (1d10)']);
  assert.deepEqual(sword.mastery, ['Sap']);
  assert.equal(sword.rarity, '');

  const ash = byName('Ashbringer');
  assert.equal(ash.damage, '2d6 slashing'); // own dmg1 wins, damage type inherited
  assert.equal(ash.attune, 'by a Paladin');
  assert.equal(ash.bonus, '+3 fegyver');
  assert.equal(byName('Ashbringer (True State)').text, 'Holy 1d10 fire.\nTrue state.');
  assert.equal(byName('Ring of Warmth').attune, '');
  assert.equal(byName('Ring of Warmth').category, 'ring');
  assert.equal(byName('Strange Idol').category, 'wondrous');
  assert.equal(byName('Rope').category, 'gear');
  assert.equal(byName('Torch').valueCp, 1);
  assert.ok(report.warnings.some((w) => w.includes('missing thing')));
});

test('items: ids use plain names for the first source and a suffix for the others', () => {
  const { catalog } = convertCatalog({ races: { race: [] }, classFiles: [], itemFiles: itemRaw }, { sources: ['WoW'], itemSources: ['WoW', 'XPHB'] });
  assert.ok(catalog.items.some((i) => i.id === 'ashbringer'));
  assert.ok(catalog.items.some((i) => i.id === 'shield-xphb'));
});

test('races: the 2014 Human has its +1 to everything in the unnamed subrace of the race', () => {
  const races = {
    race: [{ name: 'Human', source: 'PHB', speed: 30, size: ['M'] }],
    subrace: [
      { name: 'Variant', raceName: 'Human', raceSource: 'PHB', ability: [{ choose: { from: ['str', 'dex'], count: 2 } }] },
      { raceName: 'Human', raceSource: 'PHB', ability: [{ str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }] },
    ],
  };
  const { catalog } = convertCatalog({ races, classFiles: [] }, { sources: ['PHB'] });
  assert.deepEqual(catalog.races[0].abilityBonus, { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 });
});
