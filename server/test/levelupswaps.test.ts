import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyCharacter,
  applyLevelUp,
  droppableInvocations,
  levelUpPickSwaps,
  swapsPickOnLevelUp,
  type Catalog,
  type Character,
  type SpellDef,
} from '@rpg/shared';

const spell = (name: string, level: number, classes: string[]): SpellDef =>
  ({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    level,
    source: 'XPHB',
    classes,
    school: 'V',
    castingText: '',
    components: '',
    text: '',
  }) as unknown as SpellDef;
const MI_TEXT =
  'You learn two cantrips of your choice from the Cleric, Druid, or Wizard spell list. Whenever you gain a new level, you can replace one of the spells you chose for this feat with a different spell of the same level from the chosen spell list.';
const catalog = {
  races: [],
  classes: [{ id: 'warlock', name: 'Warlock', source: 'XPHB', hitDie: 8, saves: [], skillCount: 2, skillOptions: [], features: [] }],
  monsters: [],
  items: [],
  spells: [spell('Guidance', 0, ['Cleric']), spell('Fire Bolt', 0, ['Wizard']), spell('Light', 0, ['Cleric']), spell('Cure Wounds', 1, ['Cleric'])],
  feats: [
    { id: 'mi', name: 'Magic Initiate', source: 'XPHB', category: 'origin', text: MI_TEXT },
    { id: 'blade', name: 'Pact of the Blade', source: 'XPHB', category: 'invocation', text: 'Bond with a weapon.' },
    {
      id: 'thirst',
      name: 'Thirsting Blade',
      source: 'XPHB',
      category: 'invocation',
      prerequisite: 'Level 5+ Warlock, Pact of the Blade Invocation',
      text: 'Attack twice.',
    },
    { id: 'aos', name: 'Armor of Shadows', source: 'XPHB', category: 'invocation', text: 'Mage Armor at will.' },
  ],
} as unknown as Catalog;

const hero = (over: Partial<Character> = {}): Character =>
  ({
    ...emptyCharacter('h', null),
    level: 5,
    classId: 'warlock',
    feats: ['mi', 'blade', 'thirst', 'aos'],
    spells: ['guidance', 'fire-bolt'],
    spellPicks: { 'feat:mi|cantrips': ['guidance', 'fire-bolt'] },
    featChoices: { aos: { spell: 'x' } },
    ...over,
  }) as unknown as Character;

test('2024 Magic Initiate: its text lets one picked spell be swapped on a new level', () => {
  assert.equal(swapsPickOnLevelUp({ text: MI_TEXT }), true);
  assert.equal(swapsPickOnLevelUp({ text: 'You learn the Misty Step spell.' }), false);
  const swaps = levelUpPickSwaps(hero(), catalog);
  assert.deepEqual(
    swaps.map((s) => [s.grant, s.choices.map((c) => [c.key, c.picked])]),
    [['feat:mi', [['feat:mi|cantrips', ['guidance', 'fire-bolt']]]]],
  );
});

test('Magic Initiate: the 2024 text gives its three lists whatever the book is called', () => {
  const book = { ...catalog, feats: catalog.feats!.map((f) => (f.id === 'mi' ? { ...f, source: 'PHB24' } : f)) };
  assert.deepEqual(levelUpPickSwaps(hero(), book)[0].choices[0].choice.lists, ['Cleric', 'Druid', 'Wizard']);
});

test('applyLevelUp: a swapped pick takes the place of the old one in the picks and on the sheet', () => {
  const p = applyLevelUp(hero(), catalog, { hp: 5, pickSwaps: [{ key: 'feat:mi|cantrips', from: 'guidance', to: 'light' }] });
  assert.deepEqual(p.spellPicks, { 'feat:mi|cantrips': ['light', 'fire-bolt'] });
  assert.deepEqual(p.spells, ['fire-bolt', 'light']);
  const none = applyLevelUp(hero(), catalog, { hp: 5, pickSwaps: [{ key: 'feat:mi|cantrips', from: 'light', to: 'guidance' }] });
  assert.equal(none.spellPicks, undefined, 'a spell not picked is not swapped');
});

test('invocations: one needed by another stays; a swap gives up the old one and its choices', () => {
  assert.deepEqual(
    droppableInvocations(hero(), catalog, []).map((f) => f.id),
    ['thirst', 'aos'],
    'Pact of the Blade is a prerequisite of Thirsting Blade',
  );
  const p = applyLevelUp(hero(), catalog, { hp: 5, invocationSwap: { from: 'aos', to: 'x-new' } });
  assert.deepEqual(p.feats, ['mi', 'blade', 'thirst', 'x-new']);
  assert.deepEqual(p.featChoices, {});
});
