import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handItems, lacksBase, takeInHand, weaponOf, type EquipmentItem, type ItemDef } from '../src/index';

const item = (id: string, damage?: string, properties: string[] = []) => ({ id, damage, properties }) as unknown as ItemDef;
const ITEMS = [item('sword', '1d8 slashing'), item('dirk', '1d4 piercing'), item('maul', '2d6 bludgeoning', ['Two-Handed']), item('ring')];
const entry = (id: string, kind: EquipmentItem['kind'] = 'item', equipped = false): EquipmentItem => ({
  id,
  name: id,
  qty: 1,
  kind,
  equipped,
  ac: 0,
  dexCap: null,
  itemId: id,
});
const held = (list: EquipmentItem[]) => list.filter((e) => e.equipped).map((e) => e.id);
const start = [entry('sword'), entry('dirk'), entry('maul'), entry('buckler', 'shield'), entry('tower', 'shield'), entry('ring', 'item', true)];
const take = (list: EquipmentItem[], id: string, on = true) => takeInHand(list, id, on, ITEMS);

test('two hands: one two-handed weapon, one-handed and shield, or two one-handed; what no longer fits is put away', () => {
  assert.deepEqual(
    handItems(start, ITEMS).map((h) => [h.id, h.hands]),
    [
      ['sword', 1],
      ['dirk', 1],
      ['maul', 2],
      ['buckler', 1],
      ['tower', 1],
    ],
  );
  let e = take(take(start, 'sword'), 'buckler');
  assert.deepEqual(held(e), ['sword', 'buckler', 'ring']);
  e = take(e, 'tower'); // one arm carries one shield
  assert.deepEqual(held(e), ['sword', 'tower', 'ring']);
  e = take(e, 'dirk'); // the sword goes for it
  assert.deepEqual(held(e), ['dirk', 'tower', 'ring']);
  e = take(e, 'maul');
  assert.deepEqual(held(e), ['maul', 'ring'], 'both hands');
  e = take(take(e, 'sword'), 'dirk');
  assert.deepEqual(held(e), ['sword', 'dirk', 'ring']);
  assert.deepEqual(held(take(e, 'sword', false)), ['dirk', 'ring']);
});

test('a magic weapon of the catalogs has the damage and the hands of the base weapon its name holds', () => {
  const plain = (name: string, damage: string, properties: string[] = []) =>
    ({
      id: name.toLowerCase(),
      name,
      source: 'PHB',
      category: 'weapon',
      kind: 'item',
      rarity: '',
      dexCap: null,
      damage,
      properties,
      mastery: [],
      text: '',
    }) as unknown as ItemDef;
  const magic = (name: string) =>
    ({
      id: `m-${name.toLowerCase()}`,
      name,
      source: 'DMG',
      category: 'weapon',
      kind: 'item',
      rarity: 'rare',
      dexCap: null,
      properties: [],
      mastery: [],
      text: '',
    }) as unknown as ItemDef;
  const items = [
    plain('Sword', '1d6 slashing'),
    plain('Longsword', '1d8 slashing'),
    plain('Greatsword', '2d6 slashing', ['Two-Handed']),
    magic('Flame Tongue'),
    magic('Sun Blade'),
  ];
  const flame = (name: string) => weaponOf({ name, itemId: 'm-flame tongue' }, items);
  assert.equal(flame('Flame Tongue'), undefined, 'any sword: its name has to say which');
  assert.equal(lacksBase({ name: 'Flame Tongue', itemId: 'm-flame tongue' }, items), true);
  assert.deepEqual([flame('Flame Tongue Longsword')?.damage, flame('Flame Tongue Longsword')?.rarity], ['1d8 slashing', 'rare']);
  assert.equal(flame('Greatsword (Flame Tongue)')?.damage, '2d6 slashing');
  assert.equal(weaponOf({ name: 'Napkard', itemId: 'm-sun blade' }, items)?.damage, '1d8 slashing', 'a Sun Blade is a longsword');
  const held = handItems(
    [{ id: 'a', name: 'Flame Tongue Greatsword', qty: 1, kind: 'item', equipped: true, ac: 0, dexCap: null, itemId: 'm-flame tongue' }],
    items,
  );
  assert.equal(held[0].hands, 2);
});
