import { expect, test } from 'vitest';
import type { SpellDef } from '@rpg/shared';
import { learnableSpells } from '../src/Spells';

const spell = (id: string, level: number, classes: string[]): SpellDef =>
  ({
    id,
    name: id,
    source: 'X',
    level,
    school: 'V',
    castingTime: 'action',
    castingText: '1',
    range: '60',
    components: 'V',
    duration: 'I',
    concentration: false,
    ritual: false,
    text: '',
    classes,
  }) as SpellDef;
const ALL = [spell('bolt', 0, ['Wizard']), spell('missile', 1, ['Wizard']), spell('fireball', 3, ['Wizard']), spell('cure', 1, ['Cleric'])];
const ids = (l: SpellDef[] | null) => l?.map((s) => s.id);

test('learnableSpells: the class list up to the level the slots reach; none for a class with no spellcasting; the DM sees all', () => {
  const wizard = { name: 'Wizard', spellcasting: 'int' };
  expect(ids(learnableSpells(ALL, wizard, 1, false))).toEqual(['bolt', 'missile']);
  expect(ids(learnableSpells(ALL, wizard, 3, false))).toEqual(['bolt', 'missile', 'fireball']);
  expect(ids(learnableSpells(ALL, wizard, undefined, false))).toEqual(['bolt', 'missile', 'fireball']); // no table: the list only
  expect(learnableSpells(ALL, { name: 'Fighter' }, undefined, false)).toEqual([]);
  expect(ids(learnableSpells(ALL, { name: 'Fighter' }, undefined, true))).toEqual(['bolt', 'missile', 'fireball', 'cure']);
  expect(ids(learnableSpells(ALL, wizard, 0, true))).toHaveLength(4);
  // a class that uses another class's list (an Eldritch Knight)
  expect(ids(learnableSpells(ALL, { name: 'Fighter', spellcasting: 'int', spellList: 'Wizard' }, 1, false))).toEqual(['bolt', 'missile']);
  expect(learnableSpells(null, wizard, 1, false)).toBeNull();
  expect(ids(learnableSpells(ALL, undefined, undefined, false))).toHaveLength(4);
});
