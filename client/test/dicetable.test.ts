import { expect, test } from 'vitest';
import { BAR_HEIGHT, TABLE_SIZE, clampPlace, defaultPlace } from '../src/diceTable';

const view = { width: 1400, height: 900 };
const folded = BAR_HEIGHT + TABLE_SIZE.height;

test('the dice window opens in the bottom left corner, above the dice button', () => {
  expect(defaultPlace(view)).toEqual({ left: 14, bottom: 66 });
});

test('on a low screen it opens beside the button instead of over it', () => {
  expect(defaultPlace({ width: 1400, height: 440 })).toEqual({ left: 66, bottom: 14 });
});

test('a moved or grown window stays on the screen', () => {
  expect(clampPlace({ left: -100, bottom: -50 }, view)).toEqual({ left: 8, bottom: 8 });
  expect(clampPlace({ left: 5000, bottom: 5000 }, view)).toEqual({ left: 1400 - TABLE_SIZE.width - 8, bottom: 900 - 60 - folded });
  // the controls opened: it slides down to stay under the header
  expect(clampPlace({ left: 14, bottom: 400 }, view, 600)).toEqual({ left: 14, bottom: 240 });
});
