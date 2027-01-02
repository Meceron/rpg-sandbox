// Where the buildings of a generated map stand: what the isometric view raises walls and roofs from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOREST, builtOf, cleanBuilt, furnishAreas, generateMap, measureBuilt, rectangles, type BuiltPart, type GenArea } from '../src/index';

const make = (areas: GenArea[], cols = 44, rows = 32) => generateMap({ biome: FOREST, seed: '7', ...FOREST.gen, cols, rows, areas }).terrain;
const holds = (p: BuiltPart, c: number, r: number) => c >= p.col && r >= p.row && c < p.col + p.w && r < p.row + p.h;
const roofed = (list: BuiltPart[], c: number, r: number) => list.some((p) => !p.open && holds(p, c, r));

test('a set of cells becomes rectangles without an overlap, the biggest first', () => {
  // an L of 4 x 2 and 2 x 2 under it, in a grid of 6
  const cells = [0, 1, 2, 3, 6, 7, 8, 9, 12, 13, 18, 19];
  const list = rectangles(cells, 6);
  assert.deepEqual(list[0], { col: 0, row: 0, w: 4, h: 2 });
  assert.deepEqual(list[1], { col: 0, row: 2, w: 2, h: 2 });
  assert.equal(list.length, 2);
  // cells at the two edges of the grid are not neighbours
  assert.equal(rectangles([5, 6], 6).length, 2);
});

test('a plain house is one roofed part, its walls included; a market has no roof', () => {
  const areas: GenArea[] = [
    { kind: 'house', col: 5, row: 6, w: 9, h: 7 },
    { kind: 'market', col: 20, row: 6, w: 10, h: 10 },
  ];
  const list = builtOf('forest', areas, 44, 32);
  assert.deepEqual(
    list.map(({ n: _, ...p }) => p),
    [
      { kind: 'house', col: 5, row: 6, w: 9, h: 7 },
      { kind: 'market', open: true, col: 20, row: 6, w: 10, h: 10 },
    ],
  );
  assert.notEqual(list[0].n, list[1].n);
});

test('the yard of a castle and the yard between two wings stay open, the rooms around them do not', () => {
  const castle = builtOf('forest', [{ kind: 'castle', col: 5, row: 4, w: 24, h: 22 }], 44, 32);
  assert.ok(roofed(castle, 6, 5)); // a corner tower
  assert.ok(roofed(castle, 16, 8)); // the keep
  assert.ok(!roofed(castle, 16, 22)); // the yard
  assert.ok(castle.some((p) => p.open && holds(p, 16, 22)));
  assert.equal(new Set(castle.map((p) => p.n)).size, 1);
  const wings = builtOf('forest', [{ kind: 'house', col: 20, row: 4, w: 13, h: 12, shape: 'u' }], 44, 32);
  assert.equal(wings.filter((p) => !p.open).length, 3);
  assert.ok(!roofed(wings, 26, 14));
});

test('the floors of a house and the dark strip around them never get a roof', () => {
  const areas: GenArea[] = [{ kind: 'inn', col: 5, row: 5, w: 12, h: 10, floors: [{ level: 1, col: 30, row: 2 }] }, { kind: 'annex', col: 28, row: 0, w: 16, h: 32 }]; // prettier-ignore
  const list = builtOf('forest', areas, 44, 32);
  assert.ok(list.some((p) => p.kind === 'void' && p.open));
  assert.ok(list.filter((p) => p.col >= 28).every((p) => p.open));
});

test('without the note the buildings are found from their furniture; the trees beside them are no walls', () => {
  const areas: GenArea[] = [
    { kind: 'house', col: 5, row: 6, w: 9, h: 7 },
    { kind: 'temple', col: 20, row: 6, w: 8, h: 12 },
  ];
  const terrain = make(areas);
  const { add } = furnishAreas(terrain, 44, 32, areas, [], 'new');
  const places = (list: BuiltPart[]) => list.map(({ kind, col, row, w, h }) => ({ kind, col, row, w, h })).sort((a, b) => a.col - b.col);
  assert.deepEqual(places(measureBuilt(terrain, 44, 32, add)), places(builtOf('forest', areas, 44, 32)));
  // furniture in the open (a wall was taken down) is no building
  const torn = terrain.map((line) => line.replace(/[#+]/g, '.'));
  assert.deepEqual(measureBuilt(torn, 44, 32, add), []);
});

test('only real parts come through from a message or a file', () => {
  const good = { kind: 'house', n: 1, col: 2, row: 3, w: 5, h: 6 };
  assert.deepEqual(cleanBuilt([good, { ...good, open: true, more: 1 }, { ...good, w: 0 }, { ...good, kind: '<b>' }, { ...good, col: -1 }, null, 7]), [
    good,
    { ...good, open: true },
  ]);
  assert.equal(cleanBuilt([]), undefined);
  assert.equal(cleanBuilt('x'), undefined);
});
