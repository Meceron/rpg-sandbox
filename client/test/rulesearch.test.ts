import { expect, test } from 'vitest';
import type { Catalog, ItemDef, MonsterDef, SpellDef } from '@rpg/shared';
import { ruleEntries, searchRules, type RuleSources } from '../src/ruleSearch';

const spell = (name: string, text: string, extra: object = {}) =>
  ({ id: name, name, source: 'PHB', level: 1, school: 'V', text, ...extra }) as unknown as SpellDef;
const sources: RuleSources = {
  rules: {
    conditions: [{ id: 'prone', name: 'Földön fekvő', short: 'Fö', icon: '⬇️', text: 'Csak kúszhat.' }],
    glossary: [{ name: 'Fedezék', alias: 'cover', text: 'Fél fedezék: +2.' }],
  },
  catalog: {
    races: [{ id: 'elf', name: 'Elf', source: 'PHB', speed: 30, abilityBonus: { dex: 2 }, traits: [{ name: 'Trance', text: 'No sleep.' }] }],
    classes: [
      {
        id: 'ftr',
        name: 'Fighter',
        source: 'PHB',
        features: [{ name: 'Second Wind', level: 1, text: 'Heal.' }],
        subclasses: [{ id: 'ch', name: 'Champion', source: 'PHB', features: [{ name: 'Improved Critical', level: 3, text: '19-20' }] }],
      },
    ],
    backgrounds: [{ id: 'sage', name: 'Sage', source: 'PHB', abilities: [], skills: ['arcana'], text: 'Books.' }],
    feats: [{ id: 'lucky', name: 'Lucky', source: 'PHB', text: 'Three points.' }],
    monsters: [],
    items: [],
    spells: [],
  } as unknown as Catalog,
  spells: [
    spell('Grease', 'The creature falls prone.'),
    spell('Fireball', 'Fire.'),
    spell('Delayed Blast Fireball', 'Fire.'),
    spell('Fireball', 'Old.', { id: 'old', shadowed: true }),
  ],
  items: [{ id: 'rope', name: 'Rope', source: 'PHB', category: 'gear', text: '' } as unknown as ItemDef],
  monsters: null,
};
const entries = ruleEntries(sources);
const names = (q: string, kind?: Parameters<typeof searchRules>[2]) => searchRules(entries, q, kind).map((e) => e.name);

test('a condition is found by its Hungarian name without accents and by its English one, before the texts that mention it', () => {
  expect(names('foldon')).toEqual(['⬇️ Földön fekvő']);
  expect(names('prone')).toEqual(['⬇️ Földön fekvő', 'Grease']);
  expect(names('cover')).toEqual(['Fedezék']);
});

test('the exact name comes first, a hidden older version of an entry is not offered', () => {
  expect(names('fireball')).toEqual(['Fireball', 'Delayed Blast Fireball']);
});

test('class and subclass features, races, backgrounds and feats are searched by name and text', () => {
  expect(names('improved critical')).toEqual(['Improved Critical']);
  expect(entries.find((e) => e.name === 'Improved Critical')!.meta).toMatch(/Champion \(Fighter\) 3\. szint/);
  expect(names('trance')).toEqual(['Elf']);
  expect(names('three points')).toEqual(['Lucky']);
  expect(names('sage')).toEqual(['Sage']);
});

test('an empty search lists the conditions and rules, a kind narrows it', () => {
  expect(names('')).toEqual(['⬇️ Földön fekvő', 'Fedezék']);
  expect(names('', 'item')).toEqual(['Rope']);
  expect(names('prone', 'spell')).toEqual(['Grease']);
  expect(names('nincs ilyen')).toEqual([]);
});

test('no monsters without the DM’s list', () => {
  expect(entries.some((e) => e.kind === 'monster')).toBe(false);
  const orc = { id: 'orc', name: 'Orc', source: 'MM', cr: '1/2', type: 'humanoid', traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  const dm = ruleEntries({ ...sources, monsters: [orc as unknown as MonsterDef] });
  expect(searchRules(dm, 'orc').map((e) => e.meta)).toEqual(['CR 1/2 · humanoid · MM']);
});
