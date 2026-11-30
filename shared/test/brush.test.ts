import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TERRAIN_CHARS,
  TERRAINS,
  axialToOffset,
  blocksSight,
  detectTerrain,
  distance,
  fillCells,
  fractionToCell,
  hexKey,
  lineCells,
  offsetToAxial,
  parseTerrainRows,
  rectCells,
  terrainToRows,
  toggledDoor,
  type Terrain,
} from '../src/index';

const COLS = 12;
const ROWS = 9;

test('doors: closed blocks the view, open does not; both are walkable; the text form round-trips', () => {
  assert.equal(blocksSight('wall'), true);
  assert.equal(blocksSight('door'), true);
  assert.equal(blocksSight('opendoor'), false);
  assert.equal(blocksSight('floor'), false);
  assert.equal(TERRAINS.door.cost, 1);
  assert.equal(TERRAINS.opendoor.cost, 1);
  assert.equal(toggledDoor('door'), 'opendoor');
  assert.equal(toggledDoor('opendoor'), 'door');
  assert.equal(toggledDoor('wall'), null);
  // every terrain has its own character
  assert.equal(new Set(Object.values(TERRAIN_CHARS)).size, Object.keys(TERRAINS).length);
  const t: Record<string, Terrain> = { [hexKey(1, 0)]: 'door', [hexKey(2, 0)]: 'opendoor', [hexKey(3, 0)]: 'wall' };
  const rows = terrainToRows(t, COLS, ROWS);
  assert.deepEqual(parseTerrainRows(rows, COLS, ROWS), t);
});

test('lineCells: a straight line between two cells, ends included, only inside the grid', () => {
  const a = offsetToAxial(1, 4);
  const b = offsetToAxial(8, 4);
  const line = lineCells(a, b, COLS, ROWS);
  assert.equal(line.length, 8);
  assert.deepEqual(line[0], a);
  assert.deepEqual(line.at(-1), b);
  assert.ok(
    line.every((h, i) => i === 0 || distance(line[i - 1], h) === 1),
    'connected',
  );
  const out = lineCells(offsetToAxial(1, 4), offsetToAxial(30, 4), COLS, ROWS);
  assert.ok(out.length <= COLS, 'cut at the edge of the grid');
});

test('rectCells: every cell of the columns x rows between two corners (as seen on screen)', () => {
  const cells = rectCells(offsetToAxial(2, 1), offsetToAxial(5, 3), COLS, ROWS);
  assert.equal(cells.length, 4 * 3);
  const offs = cells.map((c) => axialToOffset(c.q, c.r));
  assert.ok(offs.every((o) => o.col >= 2 && o.col <= 5 && o.row >= 1 && o.row <= 3));
  // dragged backwards gives the same rectangle
  assert.equal(rectCells(offsetToAxial(5, 3), offsetToAxial(2, 1), COLS, ROWS).length, 12);
  assert.equal(rectCells(offsetToAxial(10, 7), offsetToAxial(20, 20), COLS, ROWS).length, 2 * 2, 'clipped to the grid');
});

test('fillCells: the connected area of the same terrain, stopped by other terrain', () => {
  // a wall column splits the grid in two halves
  const wallCol = 6;
  const terrainOf = (q: number, r: number) => (axialToOffset(q, r).col === wallCol ? 'wall' : 'floor');
  const left = fillCells(offsetToAxial(2, 4), COLS, ROWS, terrainOf);
  assert.equal(left.length, wallCol * ROWS);
  assert.ok(left.every((c) => axialToOffset(c.q, c.r).col < wallCol));
  // filling the wall itself paints only the wall
  const wall = fillCells(offsetToAxial(wallCol, 3), COLS, ROWS, terrainOf);
  assert.equal(wall.length, ROWS);
  // outside the grid: nothing; a limit stops a huge fill
  assert.deepEqual(fillCells({ q: 99, r: 99 }, COLS, ROWS, terrainOf), []);
  assert.equal(fillCells(offsetToAxial(2, 4), COLS, ROWS, terrainOf, 10).length, 10);
});

test('detectTerrain: a small blue patch (a rug, a puddle) is floor, a pond stays water', () => {
  const w = 850;
  const h = 560;
  const data = new Uint8ClampedArray(w * h * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * w + x) * 4);
  };
  fill(0, 0, w, h, [90, 88, 74]); // grey stone floor everywhere
  fill(60, 60, 100, 90, [50, 110, 150]); // a rug: a few cells
  fill(400, 250, 700, 480, [50, 110, 150]); // a pond: many cells
  const cols = 34;
  const rows = 22;
  const out = detectTerrain({ data, width: w, height: h }, cols, rows);
  const at = (fx: number, fy: number) => {
    const { q, r } = fractionToCell(cols, rows, fx, fy);
    const { col, row } = axialToOffset(q, r);
    return out[row][col];
  };
  assert.equal(at(80 / w, 75 / h), '.', 'the rug is floor');
  assert.equal(at(550 / w, 360 / h), '~', 'the pond is water');
  const keepAll = detectTerrain({ data, width: w, height: h }, cols, rows, { minWaterCells: 1 });
  const rugRow = (fy: number, fx: number) => {
    const { q, r } = fractionToCell(cols, rows, fx, fy);
    const { col, row } = axialToOffset(q, r);
    return keepAll[row][col];
  };
  assert.equal(rugRow(75 / h, 80 / w), '~', 'with the limit off the rug is water again');
});
