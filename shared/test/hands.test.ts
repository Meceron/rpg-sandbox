import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handItems, takeInHand, type EquipmentItem, type ItemDef } from '../src/index';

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
