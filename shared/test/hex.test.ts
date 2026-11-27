import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  axialToOffset,
  distance,
  hexKey,
  hexToPixel,
  inBounds,
  offsetToAxial,
  pixelToHex,
  reachable,
  rollDice,
  initiativeOrder,
} from '../src/index';

test('offset <-> axial roundtrip', () => {
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) {
      const a = offsetToAxial(col, row);
      assert.deepEqual(axialToOffset(a.q, a.r), { col, row });
    }
});

test('distance', () => {
  assert.equal(distance({ q: 0, r: 0 }, { q: 0, r: 0 }), 0);
  assert.equal(distance({ q: 0, r: 0 }, { q: 1, r: 0 }), 1);
  assert.equal(distance({ q: 0, r: 0 }, { q: 3, r: -3 }), 3);
  assert.equal(distance({ q: 0, r: 0 }, { q: 2, r: 1 }), 3);
});

test('pixel <-> hex roundtrip', () => {
  for (const [q, r] of [[0, 0], [3, 2], [-2, 5], [7, -4]]) {
    const { x, y } = hexToPixel(q, r, 30);
    assert.deepEqual(pixelToHex(x, y, 30), { q, r });
  }
});

test('inBounds', () => {
  assert.ok(inBounds(10, 8, 0, 0));
  assert.ok(!inBounds(10, 8, -1, 0));
  assert.ok(!inBounds(10, 8, 0, 8));
  assert.ok(!inBounds(10, 8, 0.5, 0));
});

test('reachable respects walls and costs', () => {
  const walls = new Set([hexKey(1, 0)]);
  const rough = new Set([hexKey(0, 1)]);
  const reach = reachable({ q: 0, r: 0 }, 2, {
    inBounds: () => true,
    cost: (q, r) => (walls.has(hexKey(q, r)) ? null : rough.has(hexKey(q, r)) ? 2 : 1),
  });
  assert.ok(!reach.has(hexKey(1, 0)));
  assert.equal(reach.get(hexKey(0, 1)), 2);
  assert.equal(reach.get(hexKey(-1, 0)), 1);
  assert.ok(!reach.has(hexKey(0, 2))); // beyond budget through rough terrain
});

test('dice', () => {
  const r = rollDice('2d6+3', () => 0.999);
  assert.equal(r.total, 15);
  assert.equal(rollDice('d20-1', () => 0).total, 0);
  assert.equal(rollDice('2d20kh1', (() => { const v = [0.0, 0.99]; let i = 0; return () => v[i++ % 2]; })()).total, 20);
  assert.throws(() => rollDice('banana'));
  assert.throws(() => rollDice('1000d6'));
});

test('initiative order', () => {
  const order = initiativeOrder([
    { id: 'a', name: 'A', initiative: 10, initBonus: 0 },
    { id: 'b', name: 'B', initiative: 15, initBonus: 0 },
    { id: 'c', name: 'C', initiative: 10, initBonus: 2 },
    { id: 'd', name: 'D', initiative: null, initBonus: 5 },
  ]);
  assert.deepEqual(order.map((t) => t.id), ['b', 'c', 'a']);
});

// ---------- grid <-> picture geometry ----------

import { cellCenterFraction, fitCols, fractionToCell, gridBox, parseTerrainRows, terrainToRows, TERRAIN_CHARS } from '../src/index';

test('cell centre <-> picture fraction roundtrip over the whole grid', () => {
  const cols = 30;
  const rows = 20;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const f = cellCenterFraction(cols, rows, q, r);
      assert.ok(f.x > 0 && f.x < 1 && f.y > 0 && f.y < 1, `inside the picture: ${col},${row}`);
      assert.deepEqual(fractionToCell(cols, rows, f.x, f.y), { q, r });
    }
});

test('fractionToCell clamps points outside the picture into the grid', () => {
  const c = fractionToCell(10, 8, -5, 9);
  assert.deepEqual(axialToOffset(c.q, c.r), { col: 0, row: 7 });
  const d = fractionToCell(10, 8, 7, -3);
  assert.deepEqual(axialToOffset(d.q, d.r), { col: 9, row: 0 });
});

test('fitCols makes the grid box match the picture aspect ratio', () => {
  for (const aspect of [1.56, 1.5198, 0.74, 1, 2.1]) {
    for (const rows of [20, 45, 60]) {
      const cols = fitCols(aspect, rows);
      const b = gridBox(cols, rows);
      assert.ok(Math.abs(b.width / b.height / aspect - 1) < 0.04, `aspect ${aspect} rows ${rows}: got ${b.width / b.height}`);
    }
  }
});

test('terrain rows: parse and print are inverse, unknown characters are floor', () => {
  const rows = ['#...~', '.,..#', '~~~~~'];
  const t = parseTerrainRows(rows, 5, 3);
  assert.deepEqual(terrainToRows(t, 5, 3), rows);
  assert.equal(Object.keys(t).length, 9); // every non-floor cell
  const messy = parseTerrainRows(['#x?', 'toolongrow######'], 3, 2);
  assert.deepEqual(terrainToRows(messy, 3, 2), ['#..', '...']);
  assert.deepEqual(Object.values(TERRAIN_CHARS).sort(), ['#', ',', '.', '~']);
});

// ---------- terrain from a picture ----------

import { detectTerrain } from '../src/index';

/** A synthetic "printed dungeon": flat parchment everywhere, a grey corridor, a grey room, a blue pool and a lamp speck. */
function fakeDungeon(w = 850, h = 560) {
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, rgb: number[]) => data.set([...rgb, 255], (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, [155, 108, 42]); // parchment
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, rgb);
  };
  fill(50, 250, 450, 310, [90, 88, 74]); // horizontal corridor (grey stone)
  fill(400, 120, 560, 420, [90, 88, 74]); // a room
  fill(600, 300, 760, 440, [50, 110, 150]); // a pool
  fill(200, 100, 214, 114, [248, 200, 80]); // a lamp speck on the parchment (bright, not a floor)
  fill(700, 60, 790, 130, [40, 36, 30]); // a lonely dark hole: 90x70 px is under the walkable-cells minimum
  return { data, width: w, height: h };
}

test('detectTerrain: parchment is wall, stone is floor, blue is water, tiny islands are cut off', () => {
  const cols = 34;
  const rows = 22;
  const out = detectTerrain(fakeDungeon(), cols, rows);
  assert.equal(out.length, rows);
  const at = (fx: number, fy: number) => {
    const { q, r } = fractionToCell(cols, rows, fx, fy);
    const { col, row } = axialToOffset(q, r);
    return out[row][col];
  };
  assert.equal(at(0.3, 0.5), '.', 'corridor is floor');
  assert.equal(at(0.57, 0.48), '.', 'room is floor');
  assert.equal(at(0.8, 0.65), '~', 'blue pool is water');
  assert.equal(at(0.05, 0.05), '#', 'parchment is wall');
  assert.equal(at(0.25, 0.2), '#', 'a lamp speck on the rock is still rock');
  assert.equal(at(0.9, 0.17), '#', 'an isolated hole with no way in is wall');
  // corridor and room are one connected walkable area
  const rowOf = (fy: number) => at(0.3, fy);
  assert.ok(rowOf(0.5) === '.');
});

test('detectTerrain: options change what counts as rock', () => {
  const strict = detectTerrain(fakeDungeon(), 34, 22, { rockSaturation: 0.95 }); // nothing is that saturated
  assert.ok(!strict.join('').includes('#'), 'no rock at all');
});
