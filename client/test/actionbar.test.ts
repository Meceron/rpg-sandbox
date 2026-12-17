import { expect, test } from 'vitest';
import { arrangeBar, moveSlot, readLayout } from '../src/rules/dnd5e/barLayout';
import { attackIcon, featureIcon, spellIcon, UNKNOWN_ICON } from '../src/rules/dnd5e/icons';

const slots = [{ key: 'a:Club' }, { key: 's:bolt' }, { key: 't:dash' }];
const keys = (l: { key: string }[]) => l.map((s) => s.key);

test('arrangeBar: the saved order, new actions at the end, the hidden ones apart', () => {
  expect(keys(arrangeBar(slots, { order: [], hidden: [] }).shown)).toEqual(['a:Club', 's:bolt', 't:dash']);
  const { shown, hidden } = arrangeBar(slots, { order: ['t:dash', 'gone', 'a:Club'], hidden: ['a:Club'] });
  expect(keys(shown)).toEqual(['t:dash', 's:bolt']);
  expect(keys(hidden)).toEqual(['a:Club']);
});

test('moveSlot: before another action, or to the end', () => {
  expect(moveSlot(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  expect(moveSlot(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
  expect(moveSlot(['a', 'b'], 'x', 'b')).toEqual(['a', 'x', 'b']);
});

test('readLayout: nothing saved or a broken value is an empty layout', () => {
  const store = new Map([
    ['rpg:bar:bad', '{'],
    ['rpg:bar:odd', '{"order":5}'],
  ]);
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null } as Storage;
  for (const who of ['none', 'bad', 'odd']) expect(readLayout(who)).toEqual({ order: [], hidden: [] });
});

test('icons: by name, and a spell not listed by what it does', () => {
  expect(attackIcon('Longbow')).toBe('inv_weapon_bow_07');
  expect(attackIcon('Light Crossbow')).toBe('inv_weapon_crossbow_01');
  expect(attackIcon('Unarmed Strike')).toBe('inv_gauntlets_05');
  expect(spellIcon({ name: 'Fire Bolt', school: 'V' })).toBe('spell_fire_flamebolt');
  expect(spellIcon({ name: 'Unknown Ray', school: 'V', damage: [{ dice: '1d6', flat: 0, type: 'Cold' }] })).toBe('spell_frost_frostbolt02');
  expect(spellIcon({ name: 'Unknown Word', school: 'E' })).toBe('spell_shadow_charm');
  expect(spellIcon({ name: 'Unknown', school: 'X' as 'V' })).toBe(UNKNOWN_ICON);
  expect(featureIcon('wild-shape-2014')).toBe('ability_druid_catform');
});

test('iconRefUrl: a Wowhead icon is hotlinked, an icon pack file comes from this server', async () => {
  const { iconRefUrl } = await import('../src/iconRef');
  expect(iconRefUrl({ pack: 'wowhead', name: 'spell_fire_fireball02' })).toBe('https://wow.zamimg.com/images/wow/icons/large/spell_fire_fireball02.jpg');
  expect(iconRefUrl({ pack: 'game-icons', name: 'sword.png' })).toBe('/icon-packs/game-icons/images/sword.png');
});
