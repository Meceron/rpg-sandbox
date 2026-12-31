import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREA_KINDS,
  BUILDINGS,
  FOREST,
  MAX_AREAS,
  areaFrame,
  areaFurniture,
  areaLayout,
  axialToOffset,
  fitArea,
  fractionToCell,
  furnitureById,
  sanitizeFurniture,
  generateMap,
  generateTerrain,
  genOptionsOf,
  offsetNeighbors,
  pictureCell,
  planBuilding,
  renderMap,
  renderOptionsOf,
  sanitizeGenSettings,
  stampAreas,
  wallPainter,
  type GenArea,
} from '../src/index';

const walkable = (ch: string) => ch !== '#' && ch !== '~';

/** The connected walkable pieces of a terrain (as cell counts). */
function pieces(rows: string[]): number[] {
  const R = rows.length;
  const C = rows[0].length;
  const seen = new Set<number>();
  const out: number[] = [];
  for (let s = 0; s < R * C; s++) {
    if (seen.has(s) || !walkable(rows[Math.floor(s / C)][s % C])) continue;
    const stack = [s];
    seen.add(s);
    let n = 0;
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      for (const [c, r] of offsetNeighbors(i % C, Math.floor(i / C), C, R)) {
        const j = r * C + c;
        if (!seen.has(j) && walkable(rows[r][c])) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
    out.push(n);
  }
  return out;
}

const town: GenArea[] = [
  { kind: 'swamp', col: 34, row: 20, w: 22, h: 18 },
  { kind: 'castle', col: 2, row: 2, w: 24, h: 22 },
  { kind: 'inn', col: 30, row: 2, w: 15, h: 12 },
  { kind: 'market', col: 29, row: 16, w: 12, h: 9 },
  { kind: 'temple', col: 48, row: 2, w: 11, h: 15 },
  { kind: 'shop', col: 45, row: 26, w: 9, h: 9, flip: true },
];

test('every building is whole in every size: its rooms are joined through its own doors, on even and odd rows, both ways round', () => {
  for (const b of BUILDINGS)
    for (let w = b.minW; w <= b.minW + 14; w++)
      for (let h = b.minH; h <= b.minH + 10; h++)
        for (const flip of [false, true]) {
          const p = planBuilding(b.id, w, h, w * 31 + h, flip);
          const rows = Array.from({ length: h }, (_, r) => p.cells.slice(r * w, (r + 1) * w).join(''));
          const what = `${b.id} ${w}x${h}${flip ? ' flipped' : ''}`;
          for (const shift of [0, 1]) {
            const grid = [...Array.from({ length: shift }, () => '#'.repeat(w)), ...rows];
            assert.equal(pieces(grid).length, 1, `${what}, shifted ${shift}:\n${rows.join('\n')}`);
          }
          const edge = rows[flip ? 0 : h - 1];
          if (b.id === 'market') assert.ok(!rows.join('').includes('#'), 'a market has no walls');
          else {
            assert.ok(edge.includes('+'), `${what}: a door on the right side`);
            assert.ok(![...edge, ...rows[flip ? h - 1 : 0]].some((ch) => ch !== '#' && ch !== '+'), `${what}: closed walls`);
            assert.ok(
              rows.every((l) => l[0] === '#' && l[w - 1] === '#'),
              `${what}: closed sides`,
            );
          }
          assert.ok(p.props.length >= 2, `${what}: furnished`);
          for (const q of p.props) assert.ok(['.', ','].includes(rows[q.row][q.col]), `${what}: ${q.kind} stands on the floor`);
        }
});

test('a map with areas is one walkable piece with the entrance outside, whatever is placed where', () => {
  for (const kind of AREA_KINDS)
    for (const biome of ['forest', 'swamp', 'mine'])
      for (const [col, row] of [
        [0, 0],
        [9, 7],
        [99, 99],
      ]) {
        const t = generateMap({ biome, cols: 40, rows: 30, seed: 3, areas: [{ kind: kind.id, col, row, w: kind.w, h: kind.h }] });
        const what = `${kind.id} on ${biome} at ${col},${row}`;
        assert.equal(pieces(t.terrain).length, 1, what);
        const cell = fractionToCell(t.cols, t.rows, t.entrance.x, t.entrance.y);
        const o = axialToOffset(cell.q, cell.r);
        assert.equal(t.terrain[o.row][o.col], '.', `${what}: the entrance is on open ground`);
      }
  const all = generateMap({ biome: 'forest', cols: 60, rows: 40, seed: 5, areas: town });
  assert.equal(pieces(all.terrain).length, 1);
  assert.deepEqual(generateMap({ biome: 'forest', cols: 60, rows: 40, seed: 5, areas: town }), all, 'deterministic');
  // overlapping buildings: still one piece
  const heap = [0, 3, 6, 9].map((k) => ({ kind: 'house', col: 5 + k, row: 5 + k, w: 9, h: 7 }));
  assert.equal(pieces(generateMap({ biome: 'forest', cols: 40, rows: 30, seed: 1, areas: heap }).terrain).length, 1);
});

test('a building keeps its walls on the map: no way in but the doors of its plan', () => {
  const a: GenArea = { kind: 'inn', col: 12, row: 9, w: 15, h: 12 };
  const t = generateMap({ biome: 'forest', cols: 40, rows: 30, seed: 8, areas: [a] });
  const { cells } = areaLayout(FOREST, [a], 40, 30);
  for (let r = a.row; r < a.row + a.h; r++) for (let c = a.col; c < a.col + a.w; c++) assert.equal(t.terrain[r][c], cells[r * 40 + c]);
});

test('without areas nothing changes', () => {
  const o = { biome: 'forest', cols: 30, rows: 20, seed: 4 };
  assert.deepEqual(generateMap(o), generateTerrain(o));
  assert.deepEqual(generateMap({ ...o, areas: [] }), generateTerrain(o));
});

test('areas on a hand-painted terrain: what is not under or beside them stays, a pocket of the DM too', () => {
  const rows = Array.from({ length: 24 }, (_, r) =>
    r === 20 ? '.'.repeat(24) + '#####.' : r === 21 ? '.'.repeat(24) + '#...#.' : r === 22 ? '.'.repeat(24) + '#####.' : '.'.repeat(30),
  );
  const a: GenArea = { kind: 'house', col: 4, row: 4, w: 9, h: 7 };
  const out = stampAreas(rows, 30, 24, [a], FOREST);
  assert.equal(pieces(out).length, 2, 'the closed cell of the DM stays closed');
  for (let r = 0; r < 24; r++)
    for (let c = 0; c < 30; c++) {
      const inside = c >= a.col && c < a.col + a.w && r >= a.row && r < a.row + a.h;
      if (!inside) assert.equal(out[r][c], rows[r][c]);
    }
  assert.deepEqual(stampAreas(out, 30, 24, [a], FOREST), out, 'placing it twice is the same');
  // a house in the middle of a lake gets a strip of ground and a ford to the shore
  const lake = Array.from({ length: 24 }, (_, r) => (r < 2 ? '.'.repeat(30) : '~'.repeat(30)));
  assert.equal(pieces(stampAreas(lake, 30, 24, [{ ...a, row: 10 }], FOREST)).length, 1);
});

test('areas are fitted into the grid and cleaned from anything', () => {
  assert.equal(fitArea({ kind: 'castle', col: 0, row: 0, w: 5, h: 5 }, 12, 10), null, 'no room for a castle');
  assert.deepEqual(fitArea({ kind: 'house', col: 38, row: -4, w: 2, h: 2 }, 40, 30), { kind: 'house', col: 35, row: 0, w: 5, h: 5 });
  const s = sanitizeGenSettings({
    biome: 'forest',
    seed: 'x',
    cols: 40,
    rows: 30,
    areas: [
      { kind: 'inn', col: 2, row: 2, w: 15, h: 12, flip: 'yes', extra: 1 },
      { kind: 'nincs', col: 1, row: 1, w: 9, h: 9 },
      { kind: 'house', col: '1', row: 1, w: 9, h: 9 },
      null,
      { kind: 'swamp', col: 5, row: 5, w: 1e9, h: 8, flip: true },
    ],
  })!;
  assert.deepEqual(s.areas, [
    { kind: 'inn', col: 2, row: 2, w: 15, h: 12 },
    { kind: 'swamp', col: 0, row: 5, w: 40, h: 8 },
  ]);
  assert.deepEqual(sanitizeGenSettings(s), s, 'cleaning is idempotent');
  assert.deepEqual(genOptionsOf(s).areas, s.areas);
  assert.deepEqual(renderOptionsOf(s, 9).areas, s.areas);
  const many = Array.from({ length: 200 }, () => ({ kind: 'house', col: 1, row: 1, w: 9, h: 7 }));
  assert.equal(sanitizeGenSettings({ biome: 'forest', areas: many })!.areas!.length, MAX_AREAS);
  assert.equal(sanitizeGenSettings({ biome: 'forest', areas: 'x' })!.areas, undefined);
});

test('the frame of an area on the picture and the cell under a click agree', () => {
  const a = { col: 7, row: 5, w: 9, h: 7 };
  const f = areaFrame(a, 40, 30);
  assert.deepEqual(pictureCell(40, 30, f.x + 0.001, f.y + 0.001), { col: 7, row: 5 });
  assert.deepEqual(pictureCell(40, 30, f.x + f.w - 0.001, f.y + f.h - 0.001), { col: 15, row: 11 });
});

test('the picture shows the areas in their own look: planks in a house, sand in a desert patch; the rest of the forest stays', () => {
  const cols = 30;
  const rows = 20;
  const open = Array.from({ length: rows }, () => '.'.repeat(cols));
  const house: GenArea = { kind: 'house', col: 2, row: 3, w: 9, h: 7 };
  const sand: GenArea = { kind: 'desert', col: 14, row: 4, w: 14, h: 12 };
  for (const style of ['cartoon', 'realistic'] as const) {
    const draw = (areas?: GenArea[]) => renderMap(open, cols, rows, { biome: 'forest', seed: 1, hexPx: 10, decor: 0, style, areas });
    const plain = draw();
    const img = draw([house, sand]);
    assert.deepEqual(draw([house, sand]).data, img.data, 'deterministic');
    const at = (m: typeof img, a: GenArea, fx: number, fy: number) => {
      const f = areaFrame(a, cols, rows);
      const sum = [0, 0, 0];
      const x0 = Math.round((f.x + f.w * fx) * m.width);
      const y0 = Math.round((f.y + f.h * fy) * m.height);
      for (let y = y0 - 4; y <= y0 + 4; y++) for (let x = x0 - 4; x <= x0 + 4; x++) for (const k of [0, 1, 2]) sum[k] += m.data[(y * m.width + x) * 4 + k];
      return sum;
    };
    for (const a of [house, sand]) {
      const [r, g] = at(plain, a, 0.4, 0.75);
      const [r2, g2] = at(img, a, 0.4, 0.75);
      assert.ok(g > r && r2 > g2, `${style} ${a.kind}: green ground turns brown / yellow`);
    }
    // the bottom rows are far from both areas
    const tail = Math.round(img.width * 4 * img.height * 0.93);
    assert.deepEqual(img.data.slice(tail), plain.data.slice(tail));
  }
});

test('the walls of a building are painted thinner than their cells, unbroken from corner to door; the terrain keeps whole wall cells', () => {
  const cols = 30;
  const rows = 20;
  const a: GenArea = { kind: 'temple', col: 5, row: 2, w: 11, h: 15 };
  const terrain = stampAreas(
    Array.from({ length: rows }, () => '.'.repeat(cols)),
    cols,
    rows,
    [a],
    FOREST,
  );
  assert.equal(terrain[2].slice(5, 16), '###########');
  const layout = areaLayout(FOREST, [a], cols, rows);
  const spot = wallPainter(layout, terrain, cols, rows);
  /** The point of a cell; dx, dy = -0.5..0.5 from its middle. */
  const at = (col: number, row: number, dx = 0, dy = 0) => spot(Math.sqrt(3) * (col + 0.25 + dx), 1.5 * (row + dy));
  for (let c = 5; c < 16; c++)
    for (const dx of [-0.45, 0, 0.45]) assert.equal(at(c, 2, dx), (c === 5 && dx < 0) || (c === 15 && dx > 0) ? 2 * cols + c + Math.sign(dx) : 'wall');
  assert.equal(at(8, 2, 0, 0.4), 3 * cols + 8, 'the floor inside');
  assert.equal(at(8, 2, 0, -0.4), 1 * cols + 8, 'the ground outside');
  assert.equal(at(5, 2, 0.4, 0.4), 3 * cols + 6, 'the floor in the corner');
  assert.equal(at(10, 16), 'own', 'the door is open');
  assert.equal(at(9, 16, 0.49), 'wall', 'the wall runs up to the door');
  assert.equal(at(10, 16, 0, 0.4), 17 * cols + 10, 'the floor of the door does not stick out');
  assert.equal(at(7, 6), 'wall', 'a column');
  assert.equal(at(7, 6, 0.45), 6 * cols + 8, 'with the floor around it');
  assert.equal(at(9, 9), 'own');

  // a wall the DM painted thicker stays whole; a building at the rim of the map; one built over another joins its walls
  const thick = terrain.map((l, r) => (r === 3 ? l.slice(0, 6) + '###' + l.slice(9) : l));
  assert.equal(wallPainter(layout, thick, cols, rows)(Math.sqrt(3) * 7.75, 1.5 * 2.5), 'wall');
  const pair: GenArea[] = [
    { kind: 'house', col: 0, row: 0, w: 9, h: 7 },
    { kind: 'house', col: 4, row: 3, w: 9, h: 7 },
  ];
  const two = areaLayout(FOREST, pair, cols, rows);
  const join = wallPainter(
    two,
    stampAreas(
      terrain.map(() => '.'.repeat(cols)),
      cols,
      rows,
      pair,
      FOREST,
    ),
    cols,
    rows,
  );
  assert.equal(join(Math.sqrt(3) * 3.25, -0.6), 'outside');
  assert.equal(join(Math.sqrt(3) * 8.25, 1.5 * 2.49), 'wall');
  assert.equal(two.group[0], two.group[9 * cols + 12]);
});

test('the furniture of the buildings: known pieces on free floor, off the playing picture, their backs to the wall', () => {
  const t = generateMap({ biome: 'forest', cols: 60, rows: 40, seed: 5, areas: town });
  const list = areaFurniture(t.terrain, 60, 40, town);
  assert.ok(list.length > 60 && list.length < 300, `${list.length} pieces in a town`);
  assert.equal(new Set(list.map((f) => `${f.q},${f.r}`)).size, list.length, 'one on a cell');
  for (const f of list) {
    const { col, row } = axialToOffset(f.q, f.r);
    assert.equal(t.terrain[row][col], '.', `${f.kind} at ${col},${row}`);
    assert.ok(furnitureById(f.kind), f.kind);
    assert.notEqual(f.effect, 'block');
    assert.deepEqual(
      sanitizeFurniture({ ...f, id: 'a' }, () => 'b'),
      { ...f, id: 'a' },
      'the server takes it as it is',
    );
  }
  const house: GenArea = { kind: 'house', col: 2, row: 3, w: 9, h: 7 };
  const beds = (flip: boolean) => areaFurniture([], 30, 20, [{ ...house, flip }]).filter((f) => f.kind === 'bed');
  assert.equal(beds(false)[0].rot, 0);
  assert.equal(beds(true)[0].rot, 180);

  const open = Array.from({ length: 20 }, () => '.'.repeat(30));
  const draw = (bare: boolean, terrain = open) => renderMap(terrain, 30, 20, { biome: 'forest', seed: 1, hexPx: 10, decor: 0, areas: [house], bare }).data;
  assert.notDeepEqual(draw(true), draw(false));
  assert.equal(
    areaFurniture(
      open.map((l) => l.replace(/./g, '#')),
      30,
      20,
      [house],
    ).length,
    0,
    'nothing in a wall',
  );
});

test('a placed coast looks at the nearest side of the map, and its sea reaches the rim there', () => {
  const [cols, rows] = [40, 30];
  const open = Array.from({ length: rows }, () => '.'.repeat(cols));
  const put = (a: Omit<GenArea, 'kind'>) => stampAreas(open, cols, rows, [{ kind: 'coast', ...a }], FOREST);
  const wet = (s: string) => s.split('~').length - 1;
  assert.equal(wet(put({ col: 0, row: 0, w: cols, h: 10 })[0]), cols, 'the whole north side');
  assert.equal(wet(put({ col: 0, row: 20, w: cols, h: 10 })[rows - 1]), cols, 'the whole south side');
  const column = (t: string[], c: number) => wet(t.map((l) => l[c]).join(''));
  assert.equal(column(put({ col: 0, row: 0, w: 12, h: rows }), 0), rows, 'the west side');
  assert.equal(column(put({ col: 28, row: 0, w: 12, h: rows }), cols - 1), rows, 'the east side');
  const bay = put({ col: 4, row: 10, w: 14, h: 11 });
  assert.ok(wet(bay.join('')) > 5, 'away from the rim it is a bay of its own');
});
