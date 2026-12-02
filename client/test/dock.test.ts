import { expect, test } from 'vitest';
import { arrange, moveBox } from '../src/Dock';

test('arrange: the saved order, new boxes at the end of their side, unknown saved names kept', () => {
  const items = [
    { id: 'a', side: 'left' as const },
    { id: 'b', side: 'right' as const },
    { id: 'c', side: 'right' as const },
  ];
  expect(arrange(items, {})).toEqual({ left: ['a'], right: ['b', 'c'] });
  expect(arrange(items, { left: ['c'], right: ['dm'] })).toEqual({ left: ['c', 'a'], right: ['dm', 'b'] });
});

test('moveBox: across the sides and within one, before another box or to the end', () => {
  const layout = { left: ['a'], right: ['b', 'c'] };
  expect(moveBox(layout, 'a', 'right', 'c')).toEqual({ left: [], right: ['b', 'a', 'c'] });
  expect(moveBox(layout, 'c', 'right', 'b')).toEqual({ left: ['a'], right: ['c', 'b'] });
  expect(moveBox(layout, 'b', 'left', null)).toEqual({ left: ['a', 'b'], right: ['c'] });
});
