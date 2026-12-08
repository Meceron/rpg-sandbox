import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  baseLanguageOf,
  catalogFor,
  factionOf,
  languageFits,
  languageOpen,
  mergeByName,
  isShadowed,
  mergeCatalogs,
  sanitizeCharacter,
  sanitizeLanguages,
  type Catalog,
} from '@rpg/shared';
import { convertLanguages } from '../src/import/convert';
import { buildLexiconPackFrom } from '../src/pack-build';
import { readPack } from '../src/packs';

const RAW = {
  language: [
    { name: 'Common', source: 'WoW', type: 'standard', origin: 'Humans' },
    { name: 'Darnassian', source: 'WoW', type: 'standard', origin: 'Night elves' },
    { name: 'Orcish', source: 'WoW', type: 'standard', origin: 'Orcs' },
    { name: "Shath'Yar", source: 'WoW', type: 'rare', origin: 'Old Gods' },
    { name: 'Elvish', source: 'XPHB', type: 'standard', origin: 'Elves' },
    { name: 'Orcish', source: 'XPHB', type: 'standard', origin: 'Orcs' },
    { name: 'Druidic', source: 'XPHB', type: 'secret' },
  ],
};

test('the languages of the chosen books, each under its own book, so a world with one book still has all of them', () => {
  const wow = convertLanguages(RAW, ['WoW']);
  assert.deepEqual(
    wow.map((l) => [l.id, l.type]),
    [
      ['language-common-wow', 'standard'],
      ['language-darnassian-wow', 'standard'],
      ['language-orcish-wow', 'standard'],
      ['language-shath-yar-wow', 'rare'],
    ],
  );
  const both = convertLanguages(RAW, ['WoW', 'XPHB']);
  assert.deepEqual(
    both.filter((l) => l.name === 'Orcish').map((l) => l.source),
    ['WoW', 'XPHB'],
  );
  assert.deepEqual(
    mergeByName(mergeCatalogs({ languages: both }), ['XPHB', 'WoW'])
      .languages!.filter((l) => l.name === 'Orcish' && !isShadowed(l))
      .map((l) => l.source),
    ['WoW'],
    'the world keeps one Orcish, from its later book',
  );
  assert.equal(both.find((l) => l.name === 'Druidic')!.source, 'XPHB');
});

test("a language fits the hero's people by its origin; the sheet keeps only the catalog's, without Common", () => {
  const langs = convertLanguages(RAW, ['WoW', 'XPHB']);
  const by = (n: string) => langs.find((l) => l.name === n)!; // the first: WoW's Orcish
  assert.equal(languageFits(by('Darnassian'), 'Elf'), true, 'Night elves -> elf');
  assert.equal(languageFits(by('Orcish'), 'Orc'), true);
  assert.equal(languageFits(by('Orcish'), 'Human'), false);
  assert.equal(languageFits(by('Common'), 'Human'), true);
  assert.equal(languageFits(by('Druidic'), 'Elf'), false);
  assert.deepEqual(sanitizeLanguages([by('Common').id, by('Orcish').id, 'junk', by('Orcish').id, 7], langs, 12), [by('Orcish').id]);

  const catalog = mergeCatalogs({ languages: langs });
  const c = sanitizeCharacter({ name: 'X', languages: [by('Darnassian').id, 'nope'] }, catalog, { id: 'c1', ownerId: null, rulesetId: 'x' }, () => 'e');
  assert.deepEqual(c.languages, [by('Darnassian').id]);
  // a world sees the languages of its own books only
  assert.deepEqual(
    catalogFor(catalog, ['XPHB']).languages!.map((l) => l.name),
    ['Druidic', 'Elvish', 'Orcish'],
  );
});

test('a lexicon pack carries its languages', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-lang-'));
  try {
    const languages = convertLanguages(RAW, ['WoW']);
    const built = buildLexiconPackFrom(dir, { races: [], classes: [], monsters: [], items: [], spells: [], languages } as Catalog, {
      id: 'test-langs',
      name: 'Nyelvek',
      description: 'teszt',
      source: 'TL',
      rules: ['dnd5e'],
    });
    assert.equal(built.counts.languages, 4);
    const pack = readPack(built.zip);
    assert.deepEqual(pack.manifest.kind === 'lexicon' && pack.manifest.provides, ['languages']);
    assert.deepEqual(
      pack.catalog.languages!.map((l) => [l.name, l.type, l.origin, l.source]),
      [
        ['Common', 'standard', 'Humans', 'TL'],
        ['Darnassian', 'standard', 'Night elves', 'TL'],
        ['Orcish', 'standard', 'Orcs', 'TL'],
        ["Shath'Yar", 'rare', 'Old Gods', 'TL'],
      ],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WoW: the side gives the base language (Common / Orcish, a choice for a people of no side), the general languages are the side’s', () => {
  const langs = convertLanguages(RAW, ['WoW']);
  const races = [
    { id: 'human', name: 'Human', source: 'WoW', speed: 30, abilityBonus: {}, traits: [] },
    { id: 'orc', name: 'Orc', source: 'WoW', speed: 30, abilityBonus: {}, traits: [] },
    { id: 'pandaren', name: 'Pandaren', source: 'WoW', speed: 30, abilityBonus: {}, traits: [] },
    {
      id: 'elf',
      name: 'Elf',
      source: 'WoW',
      speed: 30,
      abilityBonus: {},
      traits: [],
      subraces: [
        { id: 'blood-elf', name: 'Blood Elf', source: 'WoW', abilityBonus: {}, traits: [] },
        { id: 'night-elf', name: 'Night Elf', source: 'WoW', abilityBonus: {}, traits: [] },
      ],
    },
  ];
  const cat = { races, languages: langs };
  assert.equal(baseLanguageOf({ raceId: 'human' }, cat), 'Common');
  assert.equal(baseLanguageOf({ raceId: 'orc' }, cat), 'Orcish');
  assert.equal(baseLanguageOf({ raceId: 'pandaren' }, cat), 'Common', 'no side, none chosen: Common');
  assert.equal(baseLanguageOf({ raceId: 'pandaren', baseLanguage: 'orcish' }, cat), 'Orcish');
  assert.equal(baseLanguageOf({ raceId: 'elf', subraceId: 'blood-elf' }, cat), 'Orcish', 'the lineage decides');
  assert.equal(baseLanguageOf({ raceId: 'elf', subraceId: 'night-elf', baseLanguage: 'orcish' }, cat), 'Common', 'a side does not choose');
  assert.equal(baseLanguageOf({ raceId: 'orc' }, { races, languages: langs.filter((l) => l.name !== 'Orcish') }), 'Common', 'a world without Orcish');
  assert.equal(factionOf('Elf'), 'neutral');

  const lang = (name: string) => langs.find((l) => l.name === name)!;
  assert.ok(!languageOpen(lang('Darnassian'), 'horde', 'Orcish'), "the Alliance's general language is not the Horde's");
  assert.ok(languageOpen(lang('Darnassian'), 'horde', 'Orcish', true), "a people's own language is open (a Void Elf's Thalassian)");
  assert.ok(languageOpen(lang("Shath'Yar"), 'horde', 'Orcish'), 'the rare ones are everybody’s');
  assert.ok(!languageOpen(lang('Darnassian'), 'neutral', 'Orcish'), 'a Pandaren of Orcish learns the Horde’s general languages');
  assert.ok(languageOpen(lang('Darnassian'), 'neutral', 'Common'), '... and of Common the Alliance’s');
  assert.ok(!languageOpen(lang('Orcish'), 'horde', 'Orcish'), 'the base language is not picked');

  // the sheet: the base language is not among the picked ones, Common is when it is not the base
  const full = mergeCatalogs({ races, languages: langs } as Partial<Catalog>);
  const id = (name: string) => lang(name).id;
  const orc = sanitizeCharacter(
    { name: 'O', raceId: 'orc', languages: [id('Orcish'), id('Common')] },
    full,
    { id: 'o', ownerId: null, rulesetId: 'x' },
    () => 'e',
  );
  assert.deepEqual(orc.languages, [id('Common')]);
  const panda = sanitizeCharacter(
    { name: 'P', raceId: 'pandaren', baseLanguage: 'orcish', languages: [id('Orcish'), id('Common')] }, // the sheet keeps Common (no side check on the server)
    full,
    { id: 'p', ownerId: null, rulesetId: 'x' },
    () => 'e',
  );
  assert.equal(panda.baseLanguage, 'orcish');
  assert.deepEqual(panda.languages, [id('Common')]);
});
