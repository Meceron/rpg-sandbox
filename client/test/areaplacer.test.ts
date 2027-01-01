// The gesture that places an area on the map generator's preview.
import { expect, test } from 'vitest';
import { generateMap, layOut, switchFloor } from '@rpg/shared';
import { areaOf, withEntrance, withShape } from '../src/AreaPlacer';
import { landOnGrid } from '../src/MapGenerator';

test('a click places the usual size around the cell, a drag its own size, both inside the grid', () => {
  expect(areaOf('house', { col: 20, row: 15 }, { col: 20, row: 15 }, 40, 30)).toEqual({ kind: 'house', col: 16, row: 12, w: 9, h: 7 });
  expect(areaOf('house', { col: 0, row: 0 }, { col: 1, row: 0 }, 40, 30)).toEqual({ kind: 'house', col: 0, row: 0, w: 9, h: 7 });
  expect(areaOf('inn', { col: 30, row: 20 }, { col: 11, row: 8 }, 40, 30)).toEqual({ kind: 'inn', col: 11, row: 8, w: 20, h: 13 });
  expect(areaOf('swamp', { col: 5, row: 5 }, { col: 9, row: 6 }, 40, 30)).toEqual({ kind: 'swamp', col: 5, row: 5, w: 5, h: 4 });
  expect(areaOf('nincs', { col: 5, row: 5 }, { col: 5, row: 5 }, 40, 30)).toBeNull();
  expect(areaOf('castle', { col: 5, row: 5 }, { col: 5, row: 5 }, 12, 10)).toBeNull();
});

test('a settlement is placed with its roads, a road as a strip of the drag', () => {
  expect(areaOf('village', { col: 24, row: 17 }, { col: 24, row: 17 }, 48, 34)).toEqual({
    kind: 'village',
    col: 5,
    row: 4,
    w: 38,
    h: 26,
    plan: 2,
    roads: true,
    winding: true,
  });
  expect(areaOf('road', { col: 3, row: 8 }, { col: 20, row: 9 }, 40, 30)).toEqual({ kind: 'road', col: 3, row: 8, w: 18, h: 2 });
  expect(areaOf('street', { col: 7, row: 2 }, { col: 7, row: 20 }, 40, 30)).toEqual({ kind: 'street', col: 7, row: 2, w: 1, h: 19 });
  expect(areaOf('village', { col: 5, row: 5 }, { col: 5, row: 5 }, 20, 15)).toBeNull();
});

test('the grid of an adventure is the landscape without the strip of the last drawing, while that is there', () => {
  const on = layOut([switchFloor({ kind: 'inn', col: 3, row: 4, w: 15, h: 12 }, 1)], { cols: 40, rows: 30 })!;
  const { terrain } = generateMap({ biome: 'forest', seed: '1', ...on });
  expect(on.cols * on.rows).toBeGreaterThan(40 * 30);
  expect(landOnGrid(on, on.cols, on.rows, terrain)).toEqual({ cols: 40, rows: 30 });
  expect(landOnGrid(null, on.cols, on.rows, terrain)).toEqual({ cols: on.cols, rows: on.rows });
  expect(landOnGrid(on, on.cols, on.rows)).toEqual({ cols: on.cols, rows: on.rows });
  const open = terrain.map((l) => '.'.repeat(l.length));
  expect(landOnGrid(on, on.cols, on.rows, open)).toEqual({ cols: on.cols, rows: on.rows });
});

test('another entrance or ground plan keeps the place of a building, and makes it bigger only when it has to be', () => {
  const land = { cols: 40, rows: 30 };
  const house = { kind: 'house', col: 16, row: 12, w: 9, h: 7 };
  expect(withEntrance(house, 'n', land)).toEqual({ ...house, flip: true });
  expect(withEntrance({ ...house, flip: true }, 'e', land)).toEqual({ ...house, door: 'e' });
  expect(withEntrance({ ...house, door: 'e' }, 's', land)).toEqual(house);
  expect(withShape({ ...house, door: 'w' }, 'u', land)).toEqual({ ...house, h: 11, door: 'w', shape: 'u' });
  expect(withShape({ ...house, h: 8, shape: 'l' }, '', land)).toEqual({ ...house, h: 8 });
  expect(withEntrance({ kind: 'castle', col: 0, row: 0, w: 20, h: 16 }, 'e', { cols: 24, rows: 16 })).toBeNull();
});
