import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveStats, sanitizeCharacter, spellSlotsFor, type Catalog, type ClassDef, type SpellDef } from '@rpg/shared';

const spell = (id: string, name: string, level: number, classes: string[], source = 'PHB'): SpellDef =>
  ({ id, name, level, source, classes, school: 'V', castingText: '1 akció', components: '', text: '' }) as unknown as SpellDef;

const SPELLS = [
  spell('bless', 'Bless', 1, ['Cleric']),
  spell('cure', 'Cure Wounds', 1, ['Cleric']),
  spell('spiritual', 'Spiritual Weapon', 2, ['Cleric']),
  spell('shield', 'Shield', 1, ['Wizard']),
  spell('fireball', 'Fireball', 3, ['Wizard']),
  spell('cure-wounds-2', 'Cure Wounds', 1, ['Cleric'], 'XPHB'),
];

const cls = (id: string, extra: Partial<ClassDef>): ClassDef => ({
  id,
  name: id,
  source: 'PHB',
  hitDie: 8,
  saves: [],
  skillCount: 2,
  skillOptions: [],
  features: [],
  ...extra,
});
const catalog = {
  races: [],
  monsters: [],
  items: [],
  spells: SPELLS,
  classes: [
    cls('cleric', {
      spellcasting: 'wis',
      subclasses: [
        {
          id: 'life',
          name: 'Life',
          source: 'PHB',
          spells: [
            { level: 1, names: ['bless', 'cure wounds'] },
            { level: 3, names: ['spiritual weapon'] },
          ],
          features: [{ level: 1, name: 'Disciple of Life' }],
        },
      ],
    }),
    cls('fighter', {
      subclasses: [
        { id: 'ek', name: 'Eldritch Knight', source: 'PHB', caster: { ability: 'int', list: 'Wizard' }, features: [{ level: 3, name: 'Spellcasting' }] },
      ],
    }),
  ],
} as unknown as Catalog;

const make = (input: object) => sanitizeCharacter({ name: 'H', ...input }, catalog, { id: 'x', ownerId: 'o', rulesetId: 'dnd5e' }, () => 'e1');

test('a subclass always has its spells ready from its level; they cannot be put away and the class list does not apply to them', () => {
  assert.deepEqual(make({ classId: 'cleric', subclassId: 'life', level: 1 }).spells, ['bless', 'cure']);
  const higher = make({ classId: 'cleric', subclassId: 'life', level: 3, spells: ['shield', 'spiritual'] });
  assert.deepEqual(higher.spells, ['bless', 'cure', 'spiritual'], 'level 3 adds Spiritual Weapon; a wizard spell is not on the cleric list');
  assert.deepEqual(make({ classId: 'cleric', level: 5 }).spells, [], 'no subclass, no extra spells');
});

test('an Eldritch Knight casts as a third caster with the wizard list; a plain fighter does not cast', () => {
  const knight = make({ classId: 'fighter', subclassId: 'ek', level: 7, abilities: { int: 16 }, spells: ['shield', 'bless'] });
  assert.deepEqual(knight.spells, ['shield'], 'the wizard list only');
  const d = deriveStats(knight, catalog);
  assert.deepEqual(d.spellSlots.slice(0, 2), [4, 2]);
  assert.equal(d.spellSaveDc, 8 + 3 + 3);
  assert.equal(
    deriveStats(make({ classId: 'fighter', level: 7 }), catalog).spellSlots.some((n) => n > 0),
    false,
  );
  assert.deepEqual(spellSlotsFor('third', 2), Array(9).fill(0));
  assert.deepEqual(spellSlotsFor('third', 19).slice(0, 4), [4, 3, 3, 1]);
});
