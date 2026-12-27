import { describe, expect, test } from 'vitest';
import type { EquipmentItem, ItemDef } from '@rpg/shared';
import { fillSlot, fitsSlot, gearOf, itemLook } from '../src/rules/dnd5e/gearSlots';

const weapon = (id: string, name: string, properties: string[] = []): ItemDef => ({
  id,
  name,
  source: 'T',
  category: 'weapon',
  kind: 'item',
  rarity: '',
  dexCap: null,
  damage: '1d8 slashing',
  properties,
  mastery: [],
  text: '',
});
const items: ItemDef[] = [
  weapon('ls', 'Longsword'),
  weapon('dg', 'Dagger', ['Light']),
  weapon('gs', 'Greatsword', ['Two-Handed']),
  { ...weapon('orb', 'Orb of Naming'), category: 'wondrous', damage: undefined, attune: '', rarity: 'very rare' },
];
const e = (id: string, name: string, more: Partial<EquipmentItem> = {}): EquipmentItem => ({
  id,
  name,
  qty: 1,
  kind: 'item',
  equipped: false,
  ac: 0,
  dexCap: null,
  ...more,
});
const gear = [
  e('dagger', 'Dagger', { itemId: 'dg' }),
  e('sword', 'Longsword', { itemId: 'ls', equipped: true }),
  e('great', 'Greatsword', { itemId: 'gs' }),
  e('shield', 'Shield', { kind: 'shield', ac: 2, equipped: true }),
  e('mail', 'Chain Mail', { kind: 'armor', ac: 16, equipped: true }),
  e('plate', 'Plate', { kind: 'armor', ac: 18 }),
  e('ring', 'Ring of Protection'),
  e('orb', 'Orb of Naming', { itemId: 'orb' }),
];
const names = (l: EquipmentItem[]) => l.map((x) => x.id);
const worn = (l: EquipmentItem[]) => names(l.filter((x) => x.equipped)).sort();

describe('the gear around the figure', () => {
  test('is read from the marks of the list', () => {
    const g = gearOf(gear, items);
    expect([g.armor?.id, g.main?.id, g.off?.id, g.twoHanded, g.attuned]).toEqual(['mail', 'sword', 'shield', false, []]);
  });

  test('a two-handed weapon fills both hands and puts the rest away', () => {
    const next = fillSlot('main', gear, items, 'sword', 'great');
    expect(worn(next)).toEqual(['great', 'mail']);
    const g = gearOf(next, items);
    expect([g.main?.id, g.off?.id, g.twoHanded]).toEqual(['great', 'great', true]);
    // and a shield taken after it puts the great weapon away
    expect(worn(fillSlot('off', next, items, 'great', 'shield'))).toEqual(['mail', 'shield']);
  });

  test('a second weapon goes to the hand that was asked for, whatever its place in the list', () => {
    const off = fillSlot('off', gear, items, 'shield', 'dagger');
    expect([gearOf(off, items).main?.id, gearOf(off, items).off?.id]).toEqual(['sword', 'dagger']);
    const swapped = fillSlot('main', off, items, 'sword', 'dagger');
    expect([gearOf(swapped, items).main?.id, gearOf(swapped, items).off]).toEqual(['dagger', undefined]);
    expect(names(off).sort()).toEqual(names(gear).sort()); // nothing lost
  });

  test('one armor at a time; a slot can be emptied', () => {
    expect(worn(fillSlot('armor', gear, items, 'mail', 'plate'))).toEqual(['plate', 'shield', 'sword']);
    expect(worn(fillSlot('armor', gear, items, 'mail', null))).toEqual(['shield', 'sword']);
    expect(worn(fillSlot('main', gear, items, 'sword', null))).toEqual(['mail', 'shield']);
  });

  test('attuning puts a ring on, ending it takes it off; what is worn elsewhere stays', () => {
    const on = fillSlot('attuned', gear, items, undefined, 'ring');
    expect(on.find((x) => x.id === 'ring')).toMatchObject({ attuned: true, equipped: true });
    expect(fillSlot('attuned', on, items, 'ring', null).find((x) => x.id === 'ring')).toMatchObject({ attuned: false, equipped: false });
    const mail = gear.map((x) => (x.id === 'mail' ? { ...x, attuned: true } : x));
    expect(fillSlot('attuned', mail, items, 'mail', 'ring').find((x) => x.id === 'mail')).toMatchObject({ attuned: false, equipped: true });
  });

  test('offers only what fits', () => {
    expect(names(fitsSlot('main', gear, items))).toEqual(['dagger', 'great']);
    expect(names(fitsSlot('off', gear, items))).toEqual(['dagger']);
    expect(names(fitsSlot('armor', gear, items))).toEqual(['plate']);
    expect(names(fitsSlot('attuned', gear, items))).toEqual(['ring', 'orb']); // by its name, and by its book
  });

  test('the drawing says what it is, the frame how rare', () => {
    expect(itemLook(e('a', 'Potion of Healing'), items)).toMatchObject({ icon: 'flask', rarity: '' });
    expect(itemLook(e('a', 'Longsword +1'), items)).toMatchObject({ icon: 'sword', rarity: 'uncommon' });
    expect(itemLook(gear[7], items)).toMatchObject({ icon: 'star', rarity: 'very-rare' });
    expect(itemLook(e('a', 'Bármi'), items)).toMatchObject({ icon: 'sack', rarity: '' });
  });
});
