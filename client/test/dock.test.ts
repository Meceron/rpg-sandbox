import { expect, test } from 'vitest';
import { arrange, clampWidth, moveBox } from '../src/Dock';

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

test('clampWidth: at least the minimum, and the map keeps its own minimum next to the other column', () => {
  expect(clampWidth(50, 1400, 360)).toBe(180);
  expect(clampWidth(300, 1400, 360)).toBe(300);
  // 1400 - 360 - 320 = 720 is the most the column may take
  expect(clampWidth(2000, 1400, 360)).toBe(720);
  // a window too narrow for everything still gives the minimum, never less
  expect(clampWidth(500, 600, 360)).toBe(180);
});
