import { expect, test } from 'vitest';
import { arrangeBar, BAR_SIZE, clampBarSize, moveSlot, readLayout } from '../src/rules/dnd5e/barLayout';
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

test('slotPicture: an uploaded image comes first, then the chosen icon, then the automatic one', async () => {
  const { slotPicture, iconUrl } = await import('../src/rules/dnd5e/icons');
  const base = { icon: 'spell_fire_fireball02' };
  const iconRef = { pack: 'game-icons', name: 'fire-bolt.png' };
  expect(slotPicture(base, 'k')).toBe(iconUrl('spell_fire_fireball02'));
  expect(slotPicture({ ...base, iconRef }, 'k')).toBe('/icon-packs/game-icons/images/fire-bolt.png');
  expect(slotPicture({ ...base, iconRef: { pack: 'wowhead', name: 'inv_misc_questionmark' } }, 'k')).toBe(iconUrl('inv_misc_questionmark'));
  expect(slotPicture({ ...base, iconRef, image: 'abc.png' }, 'key 1')).toBe('/api/catalog-images/abc.png?k=key%201');
  expect(slotPicture({ ...base, image: 'abc.png' }, 'k')).toContain('/api/catalog-images/abc.png');
});

test('clampBarSize: the bar is 50–75 px high, whole pixels; nonsense is the initial height', () => {
  expect([clampBarSize(10), clampBarSize(50), clampBarSize(62.4), clampBarSize(75), clampBarSize(200)]).toEqual([50, 50, 62, 75, 75]);
  expect(clampBarSize(Number('x'))).toBe(BAR_SIZE.initial);
});
