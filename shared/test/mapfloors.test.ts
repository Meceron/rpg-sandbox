// The other floors of generated buildings: cellars and upper floors on the same map, joined by stairs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDINGS,
  FOREST,
  areaFurniture,
  areaLayout,
  fitArea,
  floorFrame,
  floorSpot,
  furnishAreas,
  generateMap,
  levelsOf,
  offsetNeighbors,
  planBuilding,
  planStoreys,
  renderMap,
  sanitizeAreas,
  sanitizeFurniture,
  sanitizeGenSettings,
  stairsEnd,
  settleFloors,
  stampAreas,
  withFloor,
  type BuildingPlan,
  type Furniture,
  type GenArea,
} from '../src/index';

const walkable = (ch: string) => ch !== '#' && ch !== '~';

/** The walkable cells reached from a cell; `links` lead from a cell to another one. */
function reach(rows: string[], from: number, links = new Map<number, number>()): Set<number> {
  const [R, C] = [rows.length, rows[0].length];
  const seen = new Set([from]);
  for (const i of seen) {
    const next = offsetNeighbors(i % C, Math.floor(i / C), C, R).map(([c, r]) => r * C + c);
    if (links.has(i)) next.push(links.get(i)!);
    for (const j of next) if (walkable(rows[Math.floor(j / C)][j % C])) seen.add(j);
  }
  return seen;
}
const count = (rows: string[]) => rows.join('').split('').filter(walkable).length;

/** An area with every floor its building can have, each on a free place of the map. */
function storeyed(a: GenArea, cols: number, rows: number, taken: { col: number; row: number; w: number; h: number }[] = []): GenArea {
  const floors: GenArea['floors'] = [];
  for (const { level } of levelsOf(a.kind)) {
    const own = floors.map((f) => ({ ...f, ...floorFrame(a.kind, a) }));
    const spot = floorSpot(a.kind, a, [...taken, ...own], cols, rows);
    assert.ok(spot, `${a.kind} ${level}`);
    floors.push({ level, ...spot });
  }
  return { ...a, floors };
}
const INN = storeyed({ kind: 'inn', col: 3, row: 4, w: 15, h: 12 }, 60, 45);
const CASTLE: GenArea = { kind: 'castle', col: 50, row: 34, w: 24, h: 22 };
const FIRST = storeyed({ kind: 'inn', col: 3, row: 4, w: 15, h: 12 }, 80, 60, [CASTLE as Required<GenArea>]);
const TOWN = [FIRST, storeyed(CASTLE, 80, 60, [FIRST as Required<GenArea>, ...FIRST.floors!.map((f) => ({ ...f, ...floorFrame('inn', FIRST) }))])];

test('every floor of every building is one piece, on even and odd rows, with its stairs in it', () => {
  for (const b of BUILDINGS)
    for (let w = b.minW; w <= b.minW + 13; w++)
      for (let h = b.minH; h <= b.minH + 10; h++)
        for (const flip of [false, true]) {
          const levels = levelsOf(b.id);
          const floors = levels.map((l) => ({ level: l.level, col: 0, row: 0 }));
          const s = planStoreys(b.id, w, h, w * 31 + h, flip, floors, 'x:0:0');
          assert.equal(s.floors.length, levels.length);
          const plans: BuildingPlan[] = [s.ground, ...s.floors.map((f) => f.plan)];
          const ends = plans.flatMap((p) => p.props.filter((x) => x.link));
          assert.equal(ends.length, levels.length * 2);
          for (const e of ends) assert.equal(ends.filter((x) => x.link === e.link && x.kind !== e.kind).length, 1);
          for (const [n, p] of plans.entries()) {
            const lines = Array.from({ length: p.h }, (_, r) => p.cells.slice(r * p.w, (r + 1) * p.w).join(''));
            const what = `${b.id} ${w}x${h}${flip ? ' flipped' : ''}, plan ${n}:\n${lines.join('\n')}`;
            for (const e of p.props) assert.equal(lines[e.row][e.col], '.', what);
            const own = p.props.map((e) => `${e.kind === 'rug' ? 'rug' : ''}${e.row},${e.col}`);
            assert.equal(new Set(own).size, own.length, what);
            for (const shift of n ? [0, 1] : []) {
              const grid = [...Array.from({ length: shift }, () => '#'.repeat(p.w)), ...lines];
              const at = grid.join('').search(/[.+]/);
              assert.equal(reach(grid, at).size, count(grid), what);
            }
            // walled all around: nothing leads out but the stairs
            if (n) assert.ok(lines[0] + lines[p.h - 1] + lines.map((l) => l[0] + l[p.w - 1]).join('') === '#'.repeat(2 * p.w + 2 * p.h));
          }
        }
});

test('a building without floors is what it always was', () => {
  for (const b of BUILDINGS) assert.deepEqual(planStoreys(b.id, b.w, b.h, 5, false, [], 'x:0:0').ground, planBuilding(b.id, b.w, b.h, 5, false));
});

test('on a map every floor is reached by the stairs only, and nothing else is cut off', () => {
  for (const biome of ['forest', 'swamp', 'cave', 'mine']) {
    const g = generateMap({ biome, cols: 80, rows: 60, seed: 'emelet', areas: TOWN });
    const { props, sealed } = areaLayout(FOREST, TOWN, 80, 60);
    const at = (p: { col: number; row: number }) => p.row * 80 + p.col;
    const stairs = props.filter((p) => p.link);
    assert.equal(stairs.length, 10);
    const links = new Map(stairs.map((p) => [at(p), at(stairs.find((x) => x.link === p.link && x !== p)!)]));
    const ground = stairs.find((p) => !sealed[at(p)])!;
    const outside = reach(g.terrain, at(ground));
    assert.ok(
      [...outside].every((i) => !sealed[i]),
      biome,
    );
    assert.equal(reach(g.terrain, at(ground), links).size, count(g.terrain), biome);
  }
});

test('the stairs come as linked furniture that slows nobody; a rebuilt building does not leave the old ones behind', () => {
  const g = generateMap({ biome: 'forest', cols: 60, rows: 45, seed: '3', areas: [INN] });
  let n = 0;
  const list = areaFurniture(g.terrain, 60, 45, [INN]).map((f) => sanitizeFurniture(f, () => `n${n++}`)!);
  const stairs = list.filter((f) => f.link);
  assert.equal(stairs.length, 6);
  for (const f of stairs) {
    assert.equal(f.effect, 'free');
    assert.equal(stairsEnd(list, stairsEnd(list, f)!), f);
    assert.notEqual(stairsEnd(list, f)!.kind, f.kind);
  }
  const again = furnishAreas(g.terrain, 60, 45, [INN], list, 'place');
  assert.equal(again.drop.length, list.length);
  assert.equal(again.add.length, list.length);
  assert.deepEqual(furnishAreas(g.terrain, 60, 45, [INN], list, 'redraw').add, []);
  // the link is a plain word, and only stairs have one
  assert.equal(sanitizeFurniture({ kind: 'bed', q: 1, r: 1, link: 'a' }, () => 'x')!.link, undefined);
  assert.equal(sanitizeFurniture({ kind: 'stairsup', q: 1, r: 1, link: '<b>' }, () => 'x')!.link, undefined);
  assert.equal(stairsEnd([{ ...stairs[0], id: 'a' }] as Furniture[], stairs[0])?.id, 'a');
});

test('floors keep off their building and the map edge, and need the floor below them', () => {
  const inn = { kind: 'inn', col: 0, row: 0, w: 15, h: 12 };
  const floors = (list: unknown) => sanitizeAreas([{ ...inn, floors: list }], 60, 45)[0].floors;
  assert.deepEqual(floors([{ level: 1, col: 99, row: 99 }]), [{ level: 1, col: 43, row: 31 }]);
  assert.equal(floors([{ level: 1, col: 5, row: 5 }]), undefined);
  assert.equal(floors([{ level: 2, col: 30, row: 5 }]), undefined);
  assert.equal(floors([{ level: 7, col: 30, row: 5 }, null, 'x', { level: 1, col: 'a', row: 0 }]), undefined);
  assert.equal(fitArea({ kind: 'market', col: 0, row: 0, w: 14, h: 11, floors: [{ level: 1, col: 30, row: 5 }] }, 60, 45)!.floors, undefined);
  assert.equal(floorSpot('inn', inn, [], 20, 20), null);
  const settings = sanitizeGenSettings({ biome: 'forest', cols: 60, rows: 45, areas: [INN] });
  assert.deepEqual(settings!.areas, [INN]);
});

test('areas laid over a hand-painted terrain leave the free cells around a floor alone, and the picture is drawn', () => {
  const rows = Array.from({ length: 45 }, () => '#'.repeat(60));
  const terrain = stampAreas(rows, 60, 45, [INN], FOREST);
  const f = INN.floors![0];
  const size = floorFrame('inn', INN);
  for (let c = f.col; c < f.col + size.w; c++) assert.equal(terrain[f.row][c], '#');
  if (f.row > 0) assert.equal(terrain[f.row - 1][f.col + 3], '#');
  for (const style of ['cartoon', 'realistic'] as const) {
    const img = renderMap(terrain, 60, 45, { biome: 'forest', seed: 1, hexPx: 6, style, areas: [INN] });
    // the frame is dark
    const x = Math.floor(((f.col + 3) / 60) * img.width);
    const y = Math.floor((f.row / 45) * img.height) + 3;
    const o = (y * img.width + x) * 4;
    assert.ok(img.data[o] + img.data[o + 1] + img.data[o + 2] < 150, style);
  }
});

test('a building put on a floor makes that floor move away; a landscape laid over it does not touch it', () => {
  const [first] = INN.floors!;
  const shop: GenArea = { kind: 'shop', col: first.col + 2, row: first.row + 2, w: 9, h: 9 };
  const [inn] = settleFloors([INN, shop], 60, 45);
  assert.equal(inn.floors!.length, 3);
  assert.notDeepEqual(inn.floors![0], first);
  assert.deepEqual(inn.floors!.slice(1), INN.floors!.slice(1));
  assert.deepEqual(settleFloors([INN], 60, 45), [INN]);
  const swamp: GenArea = { kind: 'swamp', col: 0, row: 0, w: 60, h: 45 };
  assert.equal(areaFurniture([], 60, 45, [INN, swamp]).filter((f) => f.link).length, 4); // (the swamp took the inn itself, with two of the six ends)
  assert.equal(withFloor({ kind: 'inn', col: 0, row: 0, w: 15, h: 12 }, 1, [], 20, 20), null);
});
