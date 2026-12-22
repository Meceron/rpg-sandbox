// The rules data the demo adventure needs, as a small catalog of our own (the real one is imported from 5etools, which a test must not download).
// It is written into the test server's data folder as an "imported" catalog file, exactly where the importer would put one.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sanitizeMonsterDef, sanitizeSpellDef, type ClassDef, type ItemDef, type MonsterDef, type RaceDef, type SpellDef } from '@rpg/shared';

const noRand = () => '';
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const race = (id: string, name: string, bonus: RaceDef['abilityBonus']): RaceDef => ({
  id,
  name,
  source: 'WC5E',
  speed: 30,
  abilityBonus: bonus,
  traits: [{ name: 'Fajtulajdonság', text: name }],
});
const cls = (
  id: string,
  name: string,
  hitDie: number,
  spellcasting?: ClassDef['spellcasting'],
  caster?: ClassDef['caster'],
  moves: string[] = [],
): ClassDef => ({
  id,
  name,
  source: 'WC5E',
  hitDie,
  saves: ['str', 'con'],
  skillCount: 2,
  skillOptions: [
    'arcana',
    'investigation',
    'history',
    'persuasion',
    'athletics',
    'insight',
    'religion',
    'medicine',
    'stealth',
    'perception',
    'acrobatics',
    'survival',
    'intimidation',
  ],
  ...(spellcasting ? { spellcasting } : {}),
  ...(caster ? { caster } : {}),
  features: [{ name: `${name} képesség`, level: 1, text: 'Alapképesség.' }, ...moves.map((m) => ({ name: m, level: 1, text: 'Játékszabály-képesség.' }))],
});

const monster = (name: string, cr: string, hp: number, ac: number, attack: string, text: string): MonsterDef => {
  const m = sanitizeMonsterDef(
    {
      name,
      source: 'WoW',
      cr,
      hp,
      ac,
      speed: 30,
      type: 'humanoid',
      size: 'M',
      abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 },
      actions: [{ name: attack, text }],
    },
    null,
    noRand,
  );
  return { ...m, id: `wow-${slug(name)}`, source: 'WoW' };
};

const spell = (input: Record<string, unknown>): SpellDef => {
  const s = sanitizeSpellDef({ components: 'V, S', range: '60 láb', text: '', ...input }, `wow-${slug(String(input.name))}`, 'WoW');
  if (!s) throw new Error(`rossz varázslat a fixtúrában: ${input.name}`);
  return s;
};

const item = (name: string, extra: Partial<ItemDef> = {}): ItemDef => ({
  id: `xphb-${slug(name)}`,
  name,
  source: 'XPHB',
  category: 'gear',
  kind: 'item',
  rarity: '',
  dexCap: null,
  properties: [],
  mastery: [],
  text: '',
  ...extra,
});

export const FIXTURE = {
  races: [
    race('human', 'Ember', {}),
    race('elf', 'Elf', { dex: 2 }),
    race('orc', 'Ork', { str: 2 }),
    race('goblin', 'Goblin', { dex: 2 }),
    race('dwarf', 'Törpe', { con: 2 }),
    // its breath is aimed on the map (browser/subclass.spec.ts)
    {
      ...race('dragonborn', 'Sárkányfajzat', { str: 2 }),
      traits: [
        { name: 'Draconic Ancestry', text: 'Choose one type of dragon.' },
        { name: 'Breath Weapon', text: 'When you take the Attack action, you can replace one of your attacks with an exhalation of magical energy.' },
      ],
    },
  ],
  classes: [
    cls('mage', 'Mágus', 6, 'int', undefined, ['Arcane Recovery']),
    cls('paladin', 'Paladin', 10, 'cha', 'half', ['Lay on Hands']),
    cls('shaman', 'Sámán', 8, 'wis'),
    cls('priest', 'Pap', 8, 'wis'),
    cls('rogue', 'Zsivány', 8, undefined, undefined, ['Sneak Attack', 'Cunning Action']),
    cls('warrior', 'Harcos', 10, undefined, undefined, ['Second Wind', 'Action Surge (one use)']),
    cls('druid', 'Druida', 8, 'wis', undefined, ['Wild Shape']),
    cls('monk', 'Szerzetes', 8, undefined, undefined, ['Shadow Step']),
  ],
  monsters: [
    monster("Foreman Rhahk'Zor", '2', 76, 15, 'Greatclub', 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) bludgeoning damage.'),
    monster('Fel Imp', '1/4', 21, 13, 'Fel Claws', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.'),
    monster('Murloc Forager', '1/8', 9, 11, 'Spear', 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d6) piercing damage.'),
    monster('Murloc Oracle', '1/2', 22, 12, 'Staff', 'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage.'),
    monster("Sneed's Shredder", '3', 60, 16, 'Saw', 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 11 (2d8 + 2) slashing damage.'),
    monster('Captain Greenskin', '3', 65, 15, 'Cutlass', 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage.'),
    monster('Edwin VanCleef', '4', 80, 16, 'Dagger', 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 8 (1d4 + 5) piercing damage.'),
    monster('Voidwalker', '3', 55, 14, 'Void Claws', 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) necrotic damage.'),
    // the one beast: a druid's Wild Shape
    {
      ...monster('Dire Rat', '1/4', 11, 13, 'Bite', 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.'),
      type: 'beast',
    },
  ],
  items: [
    item('Quarterstaff', { category: 'weapon', damage: '1d6 bludgeoning' }),
    item('Dagger', { category: 'weapon', damage: '1d4 piercing' }),
    item('Longsword', { category: 'weapon', damage: '1d8 slashing' }),
    item('Chain Mail', { category: 'armor', kind: 'armor', ac: 16, dexCap: 0 }),
    item('Shield', { category: 'shield', kind: 'shield', ac: 2 }),
    item('Backpack'),
    item('Torch'),
    item('Rope'),
  ],
  spells: [
    spell({
      name: 'Fire Bolt',
      level: 0,
      school: 'V',
      attack: 'ranged',
      damage: [{ dice: '1d10', flat: 0, type: 'fire' }],
      cantripDice: { 5: '2d10', 11: '3d10', 17: '4d10' },
    }),
    spell({
      name: 'Ray of Frost',
      level: 0,
      school: 'V',
      attack: 'ranged',
      damage: [{ dice: '1d8', flat: 0, type: 'cold' }],
      cantripDice: { 5: '2d8', 11: '3d8', 17: '4d8' },
    }),
    spell({ name: 'Magic Missile', level: 1, school: 'V', damage: [{ dice: '3d4', flat: 3, type: 'force' }], higherDice: '1d4' }),
    spell({
      name: 'Burning Hands',
      level: 1,
      school: 'V',
      save: { ability: 'dex', half: true },
      damage: [{ dice: '3d6', flat: 0, type: 'fire' }],
      area: { shape: 'cone', size: 15, origin: 'self' },
      higherDice: '1d6',
    }),
    spell({
      name: 'Moonbeam',
      level: 2,
      school: 'V',
      range: '120 láb',
      concentration: true,
      save: { ability: 'con', half: true },
      damage: [{ dice: '2d10', flat: 0, type: 'radiant' }],
      area: { shape: 'cylinder', size: 5, origin: 'point' },
      persistent: true,
      zoneRounds: 10,
    }),
    spell({ name: 'Cure Wounds', level: 1, school: 'V', range: 'Érintés', heal: { dice: '1d8', addMod: true }, higherDice: '1d8' }),
    spell({ name: 'Shield', level: 1, school: 'V', castingTime: 'reaction', range: 'Önmaga' }),
  ],
  languages: [
    { id: 'language-common-wow', name: 'Common', source: 'WoW', type: 'standard', origin: 'Humans' },
    { id: 'language-darnassian-wow', name: 'Darnassian', source: 'WoW', type: 'standard', origin: 'Night elves' },
    { id: 'language-dwarven-wow', name: 'Dwarven', source: 'WoW', type: 'standard', origin: 'Dwarves' },
    { id: 'language-orcish-wow', name: 'Orcish', source: 'WoW', type: 'standard', origin: 'Orcs' },
    { id: 'language-shath-yar-wow', name: "Shath'Yar", source: 'WoW', type: 'rare', origin: 'Old Gods' },
  ],
};

/** Write the fixture where the importer's catalog files live, before the server starts. */
export function writeCatalog(dataDir: string): void {
  const dir = path.join(dataDir, 'catalog');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'e2e.json'), JSON.stringify(FIXTURE));
}
