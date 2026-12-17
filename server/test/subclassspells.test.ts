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

test('subclass numbers: Draconic Resilience (HP and natural armor), the Dance bard, the Champion critical range', async () => {
  const { resolveAttack } = await import('@rpg/shared');
  const sub = (id: string, level: number, name: string, text: string) => ({ id, name: id, source: 'PHB', features: [{ level, name, text }] });
  const cat = {
    ...catalog,
    classes: [
      cls('sorcerer', {
        subclasses: [sub('draconic', 1, 'Draconic Resilience', 'When you aren’t wearing armor, your AC equals 13 + your Dexterity modifier.')],
      }),
      cls('bard', { subclasses: [sub('dance', 3, 'Unarmored Defense', 'Your base Armor Class equals 10 plus your Dexterity and Charisma modifiers.')] }),
      cls('fighter', {
        subclasses: [
          {
            id: 'champ',
            name: 'Champion',
            source: 'PHB',
            features: [
              { level: 3, name: 'Improved Critical' },
              { level: 15, name: 'Superior Critical' },
            ],
          },
        ],
      }),
    ],
  } as unknown as Catalog;
  const hero = (classId: string, subclassId: string | undefined, level: number, abilities: object) =>
    deriveStats(
      sanitizeCharacter(
        { name: 'H', classId, subclassId, level, abilities: { dex: 14, cha: 16, con: 10, ...abilities } },
        cat,
        { id: 'x', ownerId: 'o', rulesetId: 'dnd5e' },
        () => 'e',
      ),
      cat,
    );
  const plain = hero('sorcerer', undefined, 5, {});
  const dragon = hero('sorcerer', 'draconic', 5, {});
  assert.equal(dragon.maxHp - plain.maxHp, 5, '+1 per level');
  assert.equal(dragon.ac, 13 + 2, '13 + Dex');
  assert.equal(plain.ac, 12);
  assert.equal(hero('bard', 'dance', 2, {}).ac, 12, 'not yet: level 3');
  assert.equal(hero('bard', 'dance', 3, {}).ac, 10 + 2 + 3, '10 + Dex + Cha');
  assert.deepEqual(
    [hero('fighter', 'champ', 2, {}).critFrom, hero('fighter', 'champ', 3, {}).critFrom, hero('fighter', 'champ', 15, {}).critFrom],
    [20, 19, 18],
  );
  // a 19 is a critical hit only if it hits
  const roll = (d20: number, ac: number) =>
    resolveAttack({ bonus: 0, ac, mode: 'normal', damage: [{ dice: '1d8', flat: 0, type: 'slashing' }], d20: [d20], dmg: [[4]], critFrom: 19 });
  assert.equal(roll(19, 15).crit, true);
  assert.equal(roll(19, 25).hit, false);
  assert.equal(roll(19, 25).crit, false, 'a miss is no critical hit');
  assert.equal(roll(18, 10).crit, false);
});

test('class numbers: the Barbarian’s and the Monk’s Unarmored Defense (2014 and 2024 text), with and without armor and shield', () => {
  const uad = (text: string) => ({ level: 1, name: 'Unarmored Defense', text });
  const cat = {
    ...catalog,
    classes: [
      cls('barbarian', {
        features: [uad('While you are not wearing any armor, your Armor Class equals 10 + your Dexterity modifier + your Constitution modifier.')],
      }),
      cls('monk', {
        features: [uad('While you aren’t wearing armor or wielding a Shield, your base Armor Class equals 10 plus your Dexterity and Wisdom modifiers.')],
      }),
    ],
  } as unknown as Catalog;
  const shield = { id: 's', name: 'Shield', kind: 'shield', ac: 2, equipped: true };
  const mail = { id: 'm', name: 'Chain Mail', kind: 'armor', ac: 16, dexCap: 0, equipped: true };
  const hero = (classId: string, equipment: object[]) =>
    deriveStats(
      sanitizeCharacter(
        { name: 'H', classId, level: 1, abilities: { dex: 14, con: 16, wis: 18 }, equipment },
        cat,
        { id: 'x', ownerId: 'o', rulesetId: 'dnd5e' },
        () => 'e',
      ),
      cat,
    ).ac;
  assert.equal(hero('barbarian', []), 10 + 2 + 3, '10 + Dex + Con');
  assert.equal(hero('barbarian', [shield]), 10 + 2 + 3 + 2, 'a shield still counts');
  assert.equal(hero('barbarian', [mail]), 16, 'armor on: the armor');
  assert.equal(hero('monk', []), 10 + 2 + 4, '10 + Dex + Wis');
  assert.equal(hero('monk', [shield]), 10 + 2 + 2, 'a shield ends it');
});
