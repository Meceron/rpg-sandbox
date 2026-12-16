import { expect, test } from 'vitest';
import { TABLE_SIZE, clampPlace, defaultPlace } from '../src/diceTable';

const view = { width: 1400, height: 900 };

test('the table opens in the bottom left corner, above the dice controls', () => {
  // only the button: right above it
  expect(defaultPlace({ top: 842, right: 58 }, view)).toEqual({ left: 14, top: 842 - 16 - TABLE_SIZE.height });
  // the open panel is taller: still above
  expect(defaultPlace({ top: 520, right: 334 }, view)).toEqual({ left: 14, top: 520 - 16 - TABLE_SIZE.height });
});

test('on a low screen it opens beside the controls instead of over them', () => {
  expect(defaultPlace({ top: 290, right: 334 }, { width: 1400, height: 620 })).toEqual({ left: 350, top: 620 - TABLE_SIZE.height - 14 });
});

test('a moved table stays on the screen', () => {
  expect(clampPlace({ left: -100, top: 0 }, view)).toEqual({ left: 8, top: 60 });
  expect(clampPlace({ left: 5000, top: 5000 }, view)).toEqual({ left: 1400 - TABLE_SIZE.width - 8, top: 900 - TABLE_SIZE.height - 8 });
});
