import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookSize, prepLimits, sanitizeClassDef, sanitizeSpellPrep, withSubclass } from '@rpg/shared';
import { convertSpellPrep } from '../src/import/convert';

const T = (f: (lvl: number) => number) => Array.from({ length: 20 }, (_, i) => f(i + 1));

test('the class tables tell how the class readies its spells: whole list, learned spells or a spellbook', () => {
  const cleric2014 = convertSpellPrep({
    name: 'Cleric',
    preparedSpells: '<$level$> + <$wis_mod$>',
    preparedSpellsChange: 'restLong',
    cantripProgression: T(() => 3),
  })!;
  assert.equal(cleric2014.mode, 'list');
  assert.deepEqual(prepLimits(cleric2014, 5, { wis: 3 }), { cantrips: 3, spells: 8 });

  const paladin2014 = convertSpellPrep({ name: 'Paladin', preparedSpells: '<$level$> / 2 + <$cha_mod$>' })!;
  assert.deepEqual(prepLimits(paladin2014, 5, { cha: 3 }), { spells: 5 }, 'half the level, rounded down');
  assert.deepEqual(prepLimits(paladin2014, 1, { cha: -1 }), { spells: 1 }, 'at least one');
  const artificer = convertSpellPrep({ name: 'Artificer', preparedSpells: '<$level$> / 2 + <$int_mod$>' })!;
  assert.deepEqual(prepLimits(artificer, 5, { int: 3 }), { spells: 6 }, 'the artificer rounds up');

  const sorc2024 = convertSpellPrep({
    name: 'Sorcerer',
    preparedSpellsProgression: T((l) => l + 1),
    preparedSpellsChange: 'level',
    cantripProgression: T(() => 4),
  })!;
  assert.equal(sorc2024.mode, 'known', 'swaps on a level up: learned spells');
  assert.deepEqual(prepLimits(sorc2024, 3, {}), { cantrips: 4, spells: 4 });
  assert.equal(convertSpellPrep({ name: 'Bard', spellsKnownProgression: T((l) => l + 3) })!.mode, 'known');
  assert.equal(convertSpellPrep({ name: 'Cleric', preparedSpellsProgression: T((l) => l + 3), preparedSpellsChange: 'restLong' })!.mode, 'list');

  const wizard = convertSpellPrep({ name: 'Wizard', spellsKnownProgressionFixed: T((l) => (l === 1 ? 6 : 2)), preparedSpellsProgression: T((l) => l + 3) })!;
  assert.equal(wizard.mode, 'book');
  assert.equal(bookSize(wizard, 5), 14);
  assert.deepEqual(prepLimits(wizard, 5, {}), { spells: 8 });

  assert.equal(convertSpellPrep({ name: 'Fighter' }), undefined, 'no spells, no table');
  assert.equal(sanitizeSpellPrep({ mode: 'list', count: [1, 2] }), undefined, 'a table is twenty levels long');
});

test('a pack keeps the spell table of a class and of its third-caster subclass; the subclass brings its own', () => {
  const cls = sanitizeClassDef(
    {
      name: 'Fighter',
      hitDie: 10,
      features: [{ name: 'Fighting Style', level: 1 }],
      subclasses: [
        {
          name: 'Eldritch Knight',
          caster: { ability: 'int', list: 'Wizard' },
          spellPrep: { mode: 'known', count: T((l) => (l < 3 ? 0 : 3)) },
          features: [{ name: 'Spellcasting', level: 3 }],
        },
      ],
      spellPrep: { mode: 'nonsense' },
    },
    'fighter',
    'TEST',
  )!;
  assert.equal(cls.spellPrep, undefined);
  const ek = withSubclass(cls, cls.subclasses![0].id);
  assert.equal(ek.spellPrep?.mode, 'known');
  assert.deepEqual(prepLimits(ek.spellPrep, 3, {}), { spells: 3 });
});
