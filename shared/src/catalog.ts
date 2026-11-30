import type { Catalog } from './character';

/**
 * Minimal built-in catalog so the character module works out of the box.
 * Only mechanical basics (hit die, saves, speed, ability bonuses, a few feature names).
 * The full 5e / WoW content comes from the importer (DATA_DIR/catalog/*.json) and overrides entries by id.
 */
export const BUILTIN_CATALOG: Catalog = {
  monsters: [],
  items: [],
  spells: [],
  races: [
    { id: 'human', name: 'Ember', source: 'builtin', speed: 30, size: 'M', abilityBonus: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, traits: [] },
    { id: 'elf', name: 'Elf', source: 'builtin', speed: 30, size: 'M', abilityBonus: { dex: 2 }, traits: [{ name: 'Sötétlátás' }, { name: 'Tündeöröklött' }] },
    {
      id: 'dwarf',
      name: 'Törpe',
      source: 'builtin',
      speed: 25,
      size: 'M',
      abilityBonus: { con: 2 },
      traits: [{ name: 'Sötétlátás' }, { name: 'Törpe ellenálló képesség' }],
    },
    {
      id: 'halfling',
      name: 'Félszerzet',
      source: 'builtin',
      speed: 25,
      size: 'S',
      abilityBonus: { dex: 2 },
      traits: [{ name: 'Szerencsés' }, { name: 'Bátor' }],
    },
  ],
  classes: [
    {
      id: 'fighter',
      name: 'Harcos',
      source: 'builtin',
      hitDie: 10,
      saves: ['str', 'con'],
      skillCount: 2,
      skillOptions: ['acrobatics', 'animal-handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'],
      features: [
        { level: 1, name: 'Harci stílus' },
        { level: 1, name: 'Második szél' },
        { level: 2, name: 'Akciólöket' },
      ],
    },
    {
      id: 'wizard',
      name: 'Varázsló',
      source: 'builtin',
      hitDie: 6,
      saves: ['int', 'wis'],
      skillCount: 2,
      spellcasting: 'int',
      skillOptions: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'],
      features: [
        { level: 1, name: 'Varázslás' },
        { level: 1, name: 'Arkánus helyreállítás' },
      ],
    },
    {
      id: 'rogue',
      name: 'Zsivány',
      source: 'builtin',
      hitDie: 8,
      saves: ['dex', 'int'],
      skillCount: 4,
      skillOptions: [
        'acrobatics',
        'athletics',
        'deception',
        'insight',
        'intimidation',
        'investigation',
        'perception',
        'performance',
        'persuasion',
        'sleight-of-hand',
        'stealth',
      ],
      features: [
        { level: 1, name: 'Szakértelem' },
        { level: 1, name: 'Settenkedő támadás' },
        { level: 2, name: 'Ravasz akció' },
      ],
    },
    {
      id: 'cleric',
      name: 'Pap',
      source: 'builtin',
      hitDie: 8,
      saves: ['wis', 'cha'],
      skillCount: 2,
      spellcasting: 'wis',
      skillOptions: ['history', 'insight', 'medicine', 'persuasion', 'religion'],
      features: [
        { level: 1, name: 'Varázslás' },
        { level: 1, name: 'Isteni terület' },
      ],
    },
  ],
};
