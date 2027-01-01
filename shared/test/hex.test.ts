import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  axialToOffset,
  GRID_LIMITS,
  cellsToRows,
  fitGrid,
  resampleTerrainRows,
  findPath,
  fogRows,
  hexLine,
  rowsToCells,
  visibleFrom,
  distance,
  hexKey,
  hexToPixel,
  inBounds,
  offsetToAxial,
  pixelToHex,
  reachable,
  rollDice,
  initiativeOrder,
  DIRECTIONS,
  cleanArc,
  cleanFacing,
  facingAngle,
  facingToward,
  inArc,
  turnedFacing,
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
  for (const [q, r] of [
    [0, 0],
    [3, 2],
    [-2, 5],
    [7, -4],
  ]) {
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
  assert.equal(
    rollDice(
      '2d20kh1',
      (() => {
        const v = [0.0, 0.99];
        let i = 0;
        return () => v[i++ % 2];
      })(),
    ).total,
    20,
  );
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
  assert.deepEqual(
    order.map((t) => t.id),
    ['b', 'c', 'a'],
  );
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
  assert.deepEqual(Object.values(TERRAIN_CHARS).sort(), ['#', "'", '+', ',', '.', 'L', '~']);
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

test('detectTerrain: a plain white, black or transparent backdrop around the picture is outside (wall); white inside the picture is not', () => {
  const w = 850;
  const h = 560;
  const data = new Uint8ClampedArray(w * h * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, rgba: number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set(rgba, (y * w + x) * 4);
  };
  fill(0, 0, w, h, [255, 255, 255, 255]); // a white backdrop
  fill(100, 80, 750, 480, [120, 95, 80, 255]); // the building: a wooden floor (orange, but not the parchment hue)
  fill(300, 200, 360, 260, [250, 250, 250, 255]); // a white tablecloth INSIDE: not backdrop, it is not connected to the edge
  fill(0, 0, w, 40, [0, 0, 0, 0]); // a transparent strip along the top
  const cols = 34;
  const rows = 22;
  const out = detectTerrain({ data, width: w, height: h }, cols, rows);
  const at = (fx: number, fy: number) => {
    const { q, r } = fractionToCell(cols, rows, fx, fy);
    const { col, row } = axialToOffset(q, r);
    return out[row][col];
  };
  assert.equal(at(0.03, 0.5), '#', 'the white margin is outside');
  assert.equal(at(0.5, 0.97), '#', 'so is the bottom margin');
  assert.equal(at(0.5, 0.02), '#', 'and the transparent strip');
  assert.equal(at(0.5, 0.5), '.', 'the floor is walkable');
  assert.equal(at(0.4, 0.4), '.', 'a white patch inside the building is still floor');
  // switched off: the backdrop is just floor again
  const off = detectTerrain({ data, width: w, height: h }, cols, rows, { exterior: false });
  assert.ok(!off.join('').includes('#') || off.join('').split('#').length < out.join('').split('#').length);
});

test('detectTerrain: options change what counts as rock', () => {
  const strict = detectTerrain(fakeDungeon(), 34, 22, { rockSaturation: 0.95 }); // nothing is that saturated
  assert.ok(!strict.join('').includes('#'), 'no rock at all');
});

// ---------- line of sight and paths ----------

test('hexLine: both ends included, one hex per step', () => {
  const a = { q: 0, r: 0 };
  const b = { q: 5, r: -2 };
  const line = hexLine(a, b);
  assert.equal(line.length, distance(a, b) + 1);
  assert.deepEqual([line[0], line[line.length - 1]], [a, b]);
  for (let i = 1; i < line.length; i++) assert.equal(distance(line[i - 1], line[i]), 1);
  assert.deepEqual(hexLine(a, a), [a]);
});

test('visibleFrom: an open field is a full disc; a wall hides what is behind it, not itself', () => {
  const open = { inBounds: () => true, opaque: () => false };
  const disc = visibleFrom({ q: 0, r: 0 }, 3, open);
  assert.equal(disc.size, 37, 'radius 3 = 1 + 6 + 12 + 18 hexes');
  const walled = visibleFrom({ q: 0, r: 0 }, 3, { inBounds: () => true, opaque: (q, r) => q === 1 && r === 0 });
  assert.ok(walled.has('1,0'), 'the wall is seen');
  assert.ok(!walled.has('2,0') && !walled.has('3,0'), 'the cells behind it are not');
  assert.ok(walled.has('0,1') && walled.has('-1,0'), 'other directions are open');
  assert.ok(!visibleFrom({ q: 0, r: 0 }, 3, { inBounds: (q) => q <= 1, opaque: () => false }).has('2,0'), 'nothing outside the grid');
});

test('findPath: the cheapest walk around obstacles, with its cost', () => {
  const opts = { inBounds: (q: number, r: number) => q >= -5 && q <= 5 && r >= -5 && r <= 5, cost: (q: number, r: number) => (q === 1 && r === 0 ? null : 1) };
  const found = findPath({ q: 0, r: 0 }, { q: 2, r: 0 }, Infinity, opts)!;
  assert.equal(found.cost, 3, 'one step more than the straight line, around the blocked hex');
  assert.equal(found.path.length, 3);
  assert.deepEqual(found.path[found.path.length - 1], { q: 2, r: 0 });
  assert.ok(found.path.every((h) => !(h.q === 1 && h.r === 0)));
  assert.equal(findPath({ q: 0, r: 0 }, { q: 4, r: 0 }, 2, opts), null, 'beyond the budget');
  assert.deepEqual(findPath({ q: 0, r: 0 }, { q: 0, r: 0 }, 5, opts), { cost: 0, path: [] });
});

test('fog rows: cells <-> rows round trip, and the three fog states', () => {
  const cells = new Set(['0,0', '1,0', '0,1']);
  const rows = cellsToRows(cells, 4, 3);
  assert.equal(rows.length, 3);
  assert.deepEqual(rowsToCells(rows, 4, 3), cells);
  assert.deepEqual(rowsToCells(['11'], 4, 3), new Set(['0,0', '1,0']), 'short or missing rows are fine');
  const fog = fogRows(4, 3, cells, new Set(['0,0']));
  assert.equal(fog[0][0], '2');
  assert.equal(fog[0][1], '1');
  assert.equal(fog[2][3], '0');
});

test('fitGrid: the rows shrink when the picture is too wide for the column limit', () => {
  const normal = fitGrid(1.5, 40);
  assert.deepEqual(normal, { cols: fitCols(1.5, 40), rows: 40 }, 'a normal picture keeps the rows');
  const wide = fitGrid(1.563, 120); // 120 rows would need 162 columns
  assert.ok(wide.cols <= GRID_LIMITS.maxCols && wide.rows < 120, `${wide.cols} x ${wide.rows}`);
  assert.ok(Math.abs(wide.cols - fitCols(1.563, wide.rows)) === 0, 'and the grid still matches the picture');
  const extreme = fitGrid(20, 40);
  assert.ok(extreme.cols <= GRID_LIMITS.maxCols && extreme.rows >= GRID_LIMITS.minRows);
  assert.equal(fitGrid(1.5, 9999).rows <= GRID_LIMITS.maxRows, true);
});

test('resampleTerrainRows: a layout keeps its place when the grid changes size', () => {
  const rows = ['##..', '#..#', '....']; // 4 x 3
  assert.deepEqual(resampleTerrainRows(rows, 4, 3, 4, 3), rows, 'same size = same rows');
  const bigger = resampleTerrainRows(rows, 4, 3, 8, 6);
  assert.equal(bigger.length, 6);
  assert.ok(bigger.every((l) => l.length === 8));
  assert.equal(bigger[0], '####....', 'every cell becomes two');
  assert.equal(bigger[1], bigger[0]);
  const smaller = resampleTerrainRows(bigger, 8, 6, 4, 3);
  assert.deepEqual(smaller, rows, 'and back again');
  assert.deepEqual(resampleTerrainRows([], 0, 0, 3, 2), ['...', '...'], 'no terrain = floor');
});

import { summarizeDiceRoll } from '../src/index';

test('summarizeDiceRoll: adds the 3D dice up, advantage keeps the highest, bad throws are refused', () => {
  assert.equal(summarizeDiceRoll([{ sides: 20, values: [17] }], 5).total, 22);
  assert.equal(summarizeDiceRoll([{ sides: 20, values: [17] }], 5).text, 'd20 [17] +5 → 22');
  assert.equal(
    summarizeDiceRoll(
      [
        { sides: 6, values: [3, 4] },
        { sides: 8, values: [8] },
      ],
      -2,
    ).total,
    13,
  );
  assert.equal(summarizeDiceRoll([{ sides: 20, values: [4, 17] }], 0, 'kh').total, 17, 'advantage');
  assert.equal(summarizeDiceRoll([{ sides: 20, values: [4, 17] }], 0, 'kl').total, 4, 'disadvantage');
  assert.match(summarizeDiceRoll([{ sides: 20, values: [4, 17] }], 0, 'kh').text, /2d20 \[4, 17\] → 17/);
  assert.equal(summarizeDiceRoll([{ sides: 20, values: [10] }], 1000).total, 109, 'the modifier is capped at 99');
  for (const bad of [
    [],
    [{ sides: 7, values: [3] }],
    [{ sides: 6, values: [7] }],
    [{ sides: 6, values: [0] }],
    [{ sides: 6, values: [1.5] }],
    [{ sides: 6, values: [] }],
    [{ sides: 6, values: Array(31).fill(1) }],
    'x',
    null,
  ]) {
    assert.throws(() => summarizeDiceRoll(bad, 0), /Érvénytelen|Ilyen|Üres|Túl/, JSON.stringify(bad).slice(0, 30));
  }
});

// ---------- facing ----------

test('facing: a facing is a hex direction; turning wraps; the arrow angle runs clockwise on the screen', () => {
  const o = { q: 0, r: 0 };
  for (let f = 0; f < 6; f++) assert.equal(facingToward(o, DIRECTIONS[f]), f, `the neighbour in direction ${f} is straight ahead of facing ${f}`);
  assert.equal(facingToward(o, o, 4), 4, 'no direction: the fallback');
  assert.equal(facingToward(o, { q: 5, r: 0 }), 0, 'far away is nearest to a direction too');
  assert.equal(turnedFacing(0, 1), 5, 'clockwise from east on the screen is south-east');
  assert.equal(turnedFacing(0, -1), 1, 'counter-clockwise is north-east');
  assert.equal(turnedFacing(2, 6), 2);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(facingAngle), [0, 300, 240, 180, 120, 60]);
  assert.equal(cleanFacing(8), 2);
  assert.equal(cleanFacing(-1), 5);
  assert.equal(cleanFacing(1.5, 3), 3, 'not a whole number: the fallback');
  assert.equal(cleanFacing('x', 3), 3);
  assert.equal(cleanArc(180), 180);
  assert.equal(cleanArc(120), 120);
  for (const junk of [90, 0, 361, '180', null, undefined, NaN]) assert.equal(cleanArc(junk), 360);
});

test('facing: the cone of a field of view (the edge counts, the origin always does)', () => {
  const o = { q: 0, r: 0 };
  const ahead = { q: 3, r: 0 }; // east
  const behind = { q: -3, r: 0 };
  const down = { q: -3, r: 6 }; // straight down on the screen: 90° from east
  assert.ok(inArc(o, ahead, 0, 120) && inArc(o, ahead, 0, 180) && inArc(o, ahead, 0, 360));
  assert.ok(!inArc(o, behind, 0, 180) && !inArc(o, behind, 0, 120), 'behind is out of both cones');
  assert.ok(inArc(o, behind, 0, 360));
  assert.ok(inArc(o, down, 0, 180), 'the edge of a 180° view is in');
  assert.ok(!inArc(o, down, 0, 120));
  assert.ok(inArc(o, { q: 2, r: -1 }, 0, 120), 'the diagonal neighbours of the facing are the edge of a 120° view');
  assert.ok(inArc(o, o, 3, 120), 'the origin is always in');
  assert.ok(inArc(o, behind, 3, 120), 'turned west, west is ahead');
  assert.ok(!inArc(o, ahead, 3, 120));
});

test('facing: visibleFrom with a cone sees a part of what all around sees', () => {
  const opts = { inBounds: () => true, opaque: () => false };
  const all = visibleFrom({ q: 0, r: 0 }, 6, opts);
  const half = visibleFrom({ q: 0, r: 0 }, 6, opts, { facing: 0, arc: 180 });
  const third = visibleFrom({ q: 0, r: 0 }, 6, opts, { facing: 0, arc: 120 });
  assert.ok(third.size < half.size && half.size < all.size, `${third.size} < ${half.size} < ${all.size}`);
  for (const k of third) assert.ok(half.has(k), 'the narrow cone lies inside the wide one');
  for (const k of half) assert.ok(all.has(k));
  assert.ok(half.has('0,0') && third.has('0,0'), 'the origin is always seen');
  assert.ok(half.has('4,0') && !half.has('-4,0'), 'east is seen, west is not');
  const wide = visibleFrom({ q: 0, r: 0 }, 6, opts, { facing: 0, arc: 360 });
  assert.equal(wide.size, all.size, '360 is all around');
});

// ---------- a hex grid drawn on the picture ----------
import { cleanFrame, detectHexGrid, framePoint, gridOnPicture, moveTerrainRows, offScreen, onScreen, pictureBox, sizeOnScreen } from '../src/index';

/** A busy picture (noise, planks, blotches) with faint grid lines on it: distance to the nearest edge decides what is a line. */
function gridPicture(w: number, h: number, size: number, x0: number, y0: number, kind: 'hex' | 'flat' | 'square' | 'none') {
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = size / Math.sqrt(3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 120 + 30 * Math.sin(x / 41 + y / 67) + 40 * (rnd() - 0.5) + (x % 23 === 0 ? -35 : 0);
      if (kind === 'hex' || kind === 'flat') {
        const [px, py] = kind === 'hex' ? [x - x0, y - y0] : [y - y0, x - x0];
        const c = pixelToHex(px, py, R);
        const m = hexToPixel(c.q, c.r, R);
        const dx = Math.abs(px - m.x);
        const dy = Math.abs(py - m.y);
        if (size / 2 - Math.max(dx, dx / 2 + (dy * Math.sqrt(3)) / 2) < 1) v -= 22;
      } else if (kind === 'square' && ((x - x0 + size * 99) % size < 2 || (y - y0 + size * 99) % size < 2)) v -= 22;
      const i = (y * w + x) * 4;
      data[i] = v;
      data[i + 1] = v * 0.9;
      data[i + 2] = v * 0.6;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
}

test('detectHexGrid finds a faint hex grid, and the game grid lies on it', () => {
  const [w, h, size, x0, y0] = [700, 600, 61.3, 20, 33];
  const found = detectHexGrid(gridPicture(w, h, size, x0, y0, 'hex'))!;
  assert.ok(found && !found.flat);
  assert.ok(Math.abs(found.size - size) < 0.25, `size ${found.size}`);
  const g = gridOnPicture(found, w, h)!;
  // every cell centre of the game falls on a centre of the drawn grid
  const R = size / Math.sqrt(3);
  for (const [col, row] of [
    [0, 0],
    [g.cols - 1, 0],
    [0, g.rows - 1],
    [g.cols - 1, g.rows - 1],
    [4, 5],
  ]) {
    const { q, r } = offsetToAxial(col, row);
    const f = cellCenterFraction(g.cols, g.rows, q, r, g.frame);
    const px = f.x * w - x0;
    const py = f.y * h - y0;
    const c = pixelToHex(px, py, R);
    const m = hexToPixel(c.q, c.r, R);
    assert.ok(Math.hypot(px - m.x, py - m.y) < size * 0.07, `cell ${col},${row} is off by ${Math.hypot(px - m.x, py - m.y)}`);
    if (f.x > 0 && f.x < 1 && f.y > 0 && f.y < 1) assert.deepEqual(fractionToCell(g.cols, g.rows, f.x, f.y, g.frame), { q, r });
  }
});

test('detectHexGrid: a square grid or a plain texture is no hex grid', () => {
  assert.equal(detectHexGrid(gridPicture(500, 460, 50, 11, 8, 'square')), null);
  assert.equal(detectHexGrid(gridPicture(500, 460, 50, 11, 8, 'none')), null);
});

test('flat-top hexes: the picture lies turned under the grid, every cell on a drawn hex', () => {
  const [w, h, size, x0, y0] = [700, 480, 50, 11, 8];
  const found = detectHexGrid(gridPicture(w, h, size, x0, y0, 'flat'))!;
  assert.equal(found.flat, true);
  const g = gridOnPicture(found, w, h)!;
  assert.equal(g.frame.turned, true);
  assert.ok(g.rows > g.cols, 'the rows go across the wide picture');
  const R = size / Math.sqrt(3);
  let on = 0;
  for (let row = 0; row < g.rows; row++)
    for (let col = 0; col < g.cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const f = cellCenterFraction(g.cols, g.rows, q, r, g.frame);
      const [px, py] = [f.y * h - y0, f.x * w - x0]; // (the test draws them as corner-top hexes with x and y changed)
      const c = pixelToHex(px, py, R);
      const m = hexToPixel(c.q, c.r, R);
      assert.ok(Math.hypot(px - m.x, py - m.y) < size * 0.07, `cell ${col},${row} is off by ${Math.hypot(px - m.x, py - m.y)}`);
      if (f.x <= 0 || f.x >= 1 || f.y <= 0 || f.y >= 1) continue;
      on++;
      assert.deepEqual(fractionToCell(g.cols, g.rows, f.x, f.y, g.frame), { q, r });
    }
  assert.ok(on > 0.85 * g.cols * g.rows);
  // the screen shows the map turned back: what is right of it on the picture is right of it on the screen
  const at = (fx: number, fy: number) => onScreen(framePoint(pictureBox(g.cols, g.rows, g.frame), true, fx, fy), true);
  const [a, right, below] = [at(0.2, 0.2), at(0.6, 0.2), at(0.2, 0.6)];
  assert.ok(right.x > a.x && Math.abs(right.y - a.y) < 1e-9);
  assert.ok(below.y > a.y && Math.abs(below.x - a.x) < 1e-9);
  assert.deepEqual(offScreen(onScreen({ x: 3, y: 5 }, true), true), { x: 3, y: 5 });
  assert.equal(sizeOnScreen(g.cols, g.rows, g.frame), `${g.rows} × ${g.cols}`);
});

test('the terrain is read off a turned picture at the right place, and goes with the picture onto another grid', () => {
  // water along the left edge of the picture
  const [w, h] = [600, 420];
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...(i % w < 150 ? [40, 90, 190] : [115, 128, 58]), 255], i * 4);
  const turned = gridOnPicture({ size: 40, flat: true, x: 20, y: 20, clarity: 0 }, w, h)!;
  const upright = gridOnPicture({ size: 40, flat: false, x: 20, y: 20, clarity: 0 }, w, h)!;
  const wrong = (rows: string[], g: typeof turned) => {
    let n = 0;
    for (let row = 0; row < g.rows; row++)
      for (let col = 0; col < g.cols; col++) {
        const { q, r } = offsetToAxial(col, row);
        const { x } = cellCenterFraction(g.cols, g.rows, q, r, g.frame);
        if (Math.abs(x * w - 150) > 45 && x > 0 && (rows[row][col] === '~') !== x * w < 150) n++;
      }
    return n;
  };
  const read = detectTerrain({ data, width: w, height: h }, turned.cols, turned.rows, { frame: turned.frame });
  assert.ok(read.join('').includes('~'));
  assert.equal(wrong(read, turned), 0);
  assert.equal(wrong(moveTerrainRows(read, turned, upright), upright), 0);
});

test('cleanFrame takes only finite, sensible rectangles', () => {
  assert.deepEqual(cleanFrame({ x: -0.5, y: 0, w: 30, h: 20, extra: 1 }), { x: -0.5, y: 0, w: 30, h: 20 });
  assert.deepEqual(cleanFrame({ x: 0, y: 0, w: 30, h: 20, turned: true }), { x: 0, y: 0, w: 30, h: 20, turned: true });
  assert.deepEqual(cleanFrame({ x: 0, y: 0, w: 30, h: 20, turned: 'yes' }), { x: 0, y: 0, w: 30, h: 20 });
  for (const bad of [null, 'x', {}, { x: 0, y: 0, w: 0, h: 20 }, { x: NaN, y: 0, w: 30, h: 20 }, { x: '1', y: 0, w: 30, h: 20 }])
    assert.equal(cleanFrame(bad), undefined);
});

test('detectTerrain: a muddy river bed is water, a dark stone hall around a pool stays floor', () => {
  const paint = (bed: number[], pool: (x: number) => boolean, mud: (x: number) => boolean, ground: number[]) => {
    const [w, h] = [600, 500];
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([...(pool(i % w) ? [3, 23, 43] : mud(i % w) ? bed : ground), 255], i * 4);
    return detectTerrain({ data, width: w, height: h }, 20, 19).join('');
  };
  const river = paint(
    [60, 74, 58],
    (x) => x > 200 && x < 330,
    (x) => x >= 330 && x < 380,
    [115, 128, 58],
  );
  const strict = paint(
    [115, 128, 58],
    (x) => x > 200 && x < 330,
    () => false,
    [115, 128, 58],
  );
  const count = (s: string) => s.split('~').length - 1;
  assert.ok(count(river) > count(strict) + 15, `${count(river)} / ${count(strict)}`);
  const hall = paint(
    [62, 62, 60],
    (x) => x > 200 && x < 330,
    (x) => x > 0,
    [62, 62, 60],
  );
  assert.equal(count(hall), count(strict));
});
