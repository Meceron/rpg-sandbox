import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areaBounds,
  areaCells,
  cellsAlong,
  cleanWalls,
  coverBetween,
  findPath,
  groundCost,
  hexKey,
  inBounds,
  offsetToAxial,
  reachable,
  onScreen,
  readUvtt,
  sightBlocked,
  stepBlocked,
  uvttWalls,
  visibleFrom,
  type SpellArea,
  type ThinWall,
} from '../src/index';

const [cols, rows] = [12, 10];
const cell = (col: number, row: number) => offsetToAxial(col, row);
/** A closed room of thin walls: the cells of columns 3-6 and rows 3-6 (unit geometry: a column is sqrt 3 wide, a row 1.5 high). */
const [L, R, T, B] = [2.8 * Math.sqrt(3), 7.0 * Math.sqrt(3) - 0.35, 3.75, 9.75];
const room = (door: ThinWall['kind'] = 'wall'): ThinWall[] =>
  cleanWalls([
    { x1: L, y1: T, x2: R, y2: T, kind: 'wall' },
    { x1: R, y1: T, x2: R, y2: B, kind: 'wall' },
    { x1: L, y1: B, x2: R, y2: B, kind: 'wall' },
    { x1: L, y1: T, x2: L, y2: 5.25, kind: 'wall' },
    { x1: L, y1: 5.25, x2: L, y2: 6.75, kind: door },
    { x1: L, y1: 6.75, x2: L, y2: B, kind: 'wall' },
  ]);
const walk = (walls: ThinWall[]) => ({ inBounds: (q: number, r: number) => inBounds(cols, rows, q, r), cost: groundCost({ terrain: {}, walls }) });
const [inside, outside] = [cell(5, 4), cell(1, 4)];

test('thin walls close a room without taking a cell; the door is the only way in', () => {
  const shut = reachable(inside, Infinity, walk(room()));
  assert.ok(shut.size >= 14 && shut.size <= 18, `${shut.size} cells inside`);
  assert.equal(findPath(outside, inside, Infinity, walk(room())), null);
  assert.equal(findPath(outside, inside, Infinity, walk(room('lockeddoor'))), null);
  assert.equal(findPath(outside, inside, Infinity, walk(room('window'))), null);
  for (const kind of ['door', 'opendoor'] as const) {
    const way = findPath(outside, inside, Infinity, walk(room(kind)))!;
    assert.ok(way, kind);
    // it goes through the door, whose middle lies in row 4
    assert.ok(way.path.some((h) => h.r === 4));
  }
});

test('a step is blocked both ways', () => {
  const walls = room();
  const [a, b] = [cell(2, 4), cell(3, 4)];
  assert.ok(stepBlocked(walls, a, b) && stepBlocked(walls, b, a));
  assert.ok(!stepBlocked(walls, cell(4, 4), cell(5, 4)));
});

test('sight: walls and closed doors hide, windows and open doors do not', () => {
  const see = (walls: ThinWall[]) => visibleFrom(inside, 8, { inBounds: (q, r) => inBounds(cols, rows, q, r), opaque: () => false, walls });
  const shut = see(room());
  assert.equal(shut.size, reachable(inside, Infinity, walk(room())).size, 'the whole room and nothing else');
  assert.ok(!see(room('door')).has(hexKey(outside.q, outside.r)));
  assert.ok(see(room('opendoor')).has(hexKey(outside.q, outside.r)));
  assert.ok(see(room('window')).has(hexKey(outside.q, outside.r)));
  assert.equal(coverBetween(outside, inside, { solid: () => false, creature: () => false, walls: room() }), 'total');
  assert.equal(coverBetween(outside, inside, { solid: () => false, creature: () => false, walls: room('opendoor') }), null);
});

test('a fireball stays in the room', () => {
  const ball = { shape: 'sphere', size: 20, origin: 'point' } as SpellArea;
  const hit = areaCells(ball, outside, inside, 5, areaBounds({}, cols, rows, room()));
  assert.ok(hit.length > 10 && hit.every((h) => !sightBlocked(room(), inside, h)));
  assert.ok(hit.length < areaCells(ball, outside, inside, 5, areaBounds({}, cols, rows)).length);
});

test('cleanWalls: bad pieces are dropped, ids are unique', () => {
  const ok = { x1: 0, y1: 0, x2: 1, y2: 0, kind: 'wall' };
  const out = cleanWalls([ok, { ...ok, id: 'w1' }, { ...ok, x1: NaN }, { ...ok, kind: 'lava' }, { ...ok, x2: 0 }, { ...ok, x1: 1e9 }, null, 'x']);
  assert.equal(out.length, 2);
  assert.notEqual(out[0].id, out[1].id);
  assert.deepEqual(cleanWalls('x'), []);
});

test('readUvtt: walls and doors land where the picture shows them, the rim of the map is left out', () => {
  const text = `\uFEFF${JSON.stringify({
    format: 0.2,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 100 },
    line_of_sight: [
      [
        { x: 5, y: -0.05 },
        { x: 5, y: 3 },
        { x: 10.05, y: 3 },
      ],
      [
        { x: -0.08, y: 0 },
        { x: -0.08, y: 8 },
      ],
    ],
    portals: [
      {
        position: { x: 5, y: 4 },
        bounds: [
          { x: 5, y: 3 },
          { x: 5, y: 5 },
        ],
        closed: true,
      },
    ],
    image: 'AAAA',
  })}`;
  const map = readUvtt(text);
  assert.deepEqual([map.width, map.height, map.pixels, map.walls.length], [10, 8, 100, 4]);
  // one square is one hex wide: sqrt 3 units
  const k = Math.sqrt(3);
  const walls = uvttWalls(map, 10, 9, { x: -k / 2, y: 0, w: 10 * k, h: 8 * k });
  assert.deepEqual(
    walls.map((w) => w.kind),
    ['wall', 'wall', 'door'],
  );
  assert.ok(Math.abs(walls[2].x1 - 4.5 * k) < 1e-3 && Math.abs(walls[2].y2 - 5 * k) < 1e-3);
  assert.ok(cellsAlong(walls[2], 10, 9).length >= 2);
  // on a picture with flat-top hexes the same walls lie turned with it: 10 squares across are 10 * k of the frame's height
  const turned = uvttWalls(map, 9, 12, { x: 0, y: -k / 2, w: 8 * k, h: 10 * k, turned: true });
  const shown = (w: ThinWall) => [onScreen({ x: w.x1, y: w.y1 }, true), onScreen({ x: w.x2, y: w.y2 }, true)];
  const [p] = shown(turned.find((w) => w.kind === 'door')!);
  const [far] = shown(turned.find((w) => w.kind === 'wall')!);
  assert.ok(Math.abs(p.x - far.x) < 1e-3 || Math.abs(p.y - far.y) < 1e-3, 'the door is in line with the wall, as in the file');
  const corner = onScreen({ x: 0, y: -k / 2 + 10 * k }, true); // the upper left corner of the picture
  assert.ok(Math.abs(p.x - corner.x - 5 * k) < 1e-3, 'five squares from the left');
  for (const bad of ['', '{}', '[1]', 'null', '{"resolution":{"map_size":{"x":3,"y":3},"pixels_per_grid":50}}']) assert.throws(() => readUvtt(bad), /VTT|kép/);
});
