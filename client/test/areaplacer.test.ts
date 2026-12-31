// The gesture that places an area on the map generator's preview.
import { expect, test } from 'vitest';
import { areaOf, floorSwitched } from '../src/AreaPlacer';

test('a click places the usual size around the cell, a drag its own size, both inside the grid', () => {
  expect(areaOf('house', { col: 20, row: 15 }, { col: 20, row: 15 }, 40, 30)).toEqual({ kind: 'house', col: 16, row: 12, w: 9, h: 7 });
  expect(areaOf('house', { col: 0, row: 0 }, { col: 1, row: 0 }, 40, 30)).toEqual({ kind: 'house', col: 0, row: 0, w: 9, h: 7 });
  expect(areaOf('inn', { col: 30, row: 20 }, { col: 11, row: 8 }, 40, 30)).toEqual({ kind: 'inn', col: 11, row: 8, w: 20, h: 13 });
  expect(areaOf('swamp', { col: 5, row: 5 }, { col: 9, row: 6 }, 40, 30)).toEqual({ kind: 'swamp', col: 5, row: 5, w: 5, h: 4 });
  expect(areaOf('nincs', { col: 5, row: 5 }, { col: 5, row: 5 }, 40, 30)).toBeNull();
  expect(areaOf('castle', { col: 5, row: 5 }, { col: 5, row: 5 }, 12, 10)).toBeNull();
});

test('a floor is switched on and off, the second storey goes with the first', () => {
  const inn = { kind: 'inn', col: 3, row: 4, w: 15, h: 12 };
  const one = floorSwitched(inn, 1, [], 60, 45)!;
  const two = floorSwitched(one, 2, [], 60, 45)!;
  expect(two.floors!.map((f) => f.level)).toEqual([1, 2]);
  expect(floorSwitched(two, 2, [], 60, 45)).toEqual(one);
  expect(floorSwitched(two, 1, [], 60, 45)).toEqual(inn);
  expect(floorSwitched(inn, 1, [], 24, 18)).toBeNull();
});
