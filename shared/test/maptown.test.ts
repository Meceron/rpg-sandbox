// The settlements and the roads of the map generator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  FOREST,
  FURNITURE_LIMITS,
  TOWNS,
  TOWN_EXTRAS,
  areaFurniture,
  areaLayout,
  areaParts,
  axialToOffset,
  bridges,
  buildingById,
  fractionToCell,
  furnishAreas,
  generateMap,
  leastSize,
  nextVariant,
  offsetNeighbors,
  planTown,
  renderMap,
  sanitizeGenSettings,
  stampAreas,
  switchExtra,
  townLeast,
  type GenArea,
  type TownExtras,
} from '../src/index';

const walkable = (ch: string) => ch !== '#' && ch !== '~';
const field = (cols: number, rows: number, ch = '.') => Array.from({ length: rows }, () => ch.repeat(cols));

/** The cells that can be reached from one, on foot. */
function reach(t: string[], col: number, row: number): Set<string> {
  const seen = new Set([`${col},${row}`]);
  const todo: [number, number][] = [[col, row]];
  for (const [c, r] of todo)
    for (const [c2, r2] of offsetNeighbors(c, r, t[0].length, t.length)) {
      const id = `${c2},${r2}`;
      if (seen.has(id) || !walkable(t[r2][c2])) continue;
      seen.add(id);
      todo.push([c2, r2]);
    }
  return seen;
}

test('a settlement of any size has a square, an inn, a shop, a temple and houses, none over another or over a street', () => {
  for (const t of TOWNS)
    for (let w = t.minW; w <= 100; w += w < t.minW + 12 ? 1 : 5)
      for (let h = t.minH; h <= 80; h += h < t.minH + 14 ? 1 : 5)
        for (let n = 0; n < 8; n++) {
          const now = n >= 4;
          const seed = n % 4;
          const what = `${t.id} ${w}x${h} #${seed}${now ? ' now' : ''}`;
          const { parts } = planTown(t.id, w, h, seed * 7919 + 1, now);
          if (now && w >= t.w && h >= t.h) assert.equal(parts.filter((p) => p.kind === 'smithy').length, 1, `${what}: smithy`);
          const count = (kind: string) => parts.filter((p) => p.kind === kind).length;
          for (const kind of ['market', 'inn', 'temple']) assert.equal(count(kind), 1, `${what}: ${kind}`);
          assert.ok(count('shop') >= 1, `${what}: shop`);
          assert.ok(count('house') >= 2, `${what}: houses`);
          const taken = new Map<number, string>();
          for (const p of parts) {
            if (p.kind === 'clearing') continue;
            assert.ok(p.col >= 0 && p.row >= 0 && p.col + p.w <= w && p.row + p.h <= h, `${what}: ${p.kind} inside`);
            const def = buildingById(p.kind);
            const least = def && leastSize(def, p);
            if (least) assert.ok(p.w >= least.w && p.h >= least.h, `${what}: ${p.kind} is big enough`);
            for (let r = p.row; r < p.row + p.h; r++)
              for (let c = p.col; c < p.col + p.w; c++) {
                const was = taken.get(r * w + c);
                if (was) assert.ok(!def && !buildingById(was), `${what}: ${p.kind} on ${was}`);
                taken.set(r * w + c, p.kind);
              }
          }
        }
});

test('from the entrance every door of the settlement can be reached, in every landscape', () => {
  for (const biome of ['forest', 'swamp', 'cave'])
    for (const t of TOWNS)
      for (const variant of [0, 1, 2]) {
        const cols = 64;
        const rows = 50;
        const a: GenArea = { kind: t.id, col: 5, row: 3, w: t.w, h: t.h, variant, roads: true, ...(variant ? { plan: 2 } : {}) };
        const g = generateMap({ biome, cols, rows, seed: 3, areas: [a] });
        const o = axialToOffset(...(Object.values(fractionToCell(cols, rows, g.entrance.x, g.entrance.y)) as [number, number]));
        assert.equal(o.row, rows - 1, 'the heroes come on the road from the south');
        const seen = reach(g.terrain, o.col, o.row);
        const { cells } = areaLayout(FOREST, [a], cols, rows);
        cells.forEach((ch, i) => {
          const [c, r] = [i % cols, Math.floor(i / cols)];
          if (ch === '+') assert.ok(seen.has(`${c},${r}`), `${biome} ${t.id} #${variant}: the door at ${c},${r}`);
        });
      }
});

test('taken apart, a settlement is the same map; another variant is another one', () => {
  const [cols, rows] = [60, 44];
  const a: GenArea = { kind: 'village', col: 9, row: 6, w: 40, h: 30, roads: true, plan: 2 };
  const parts = areaParts(a, cols, rows);
  assert.ok(parts.length > 8 && parts.every((p) => p.kind !== 'village'));
  assert.deepEqual(areaLayout(FOREST, parts, cols, rows), areaLayout(FOREST, [a], cols, rows));
  const s = sanitizeGenSettings({ biome: 'forest', cols, rows, areas: parts })!;
  assert.deepEqual(areaLayout(FOREST, s.areas!, cols, rows).cells, areaLayout(FOREST, [a], cols, rows).cells, 'also when stored');
  assert.notDeepEqual(areaParts(nextVariant(a), cols, rows), parts);
  assert.equal(parts.filter((p) => p.kind === 'road' && (p.col === 0 || p.col + p.w === cols || p.row + p.h === rows)).length, 3, 'roads to the edges');
});

test('an old recipe keeps its settlement; a new one has a smithy, houses with wings and doors to the lanes', () => {
  // the first plan, number by number: what is stored must give the same map for ever
  const digest = (now: boolean) =>
    TOWNS.map((t) =>
      createHash('sha1')
        .update(JSON.stringify([1, 2, 3].map((seed) => planTown(t.id, t.w, t.h, seed, now))))
        .digest('hex')
        .slice(0, 10),
    );
  assert.deepEqual(digest(false), ['fba9c5c3a7', 'fecf007451']);
  assert.deepEqual(digest(true), ['723d74f1b7', '39b74a1a25'], 'nor does the second one change, without any extras');
  const parts = TOWNS.flatMap((t) => [1, 2, 3, 4, 5].flatMap((seed) => planTown(t.id, t.w, t.h, seed, true).parts));
  for (const door of ['e', 'w']) assert.ok(parts.some((p) => p.door === door));
  for (const shape of ['l', 'j', 'cross'])
    assert.ok(
      parts.some((p) => p.shape === shape),
      shape,
    );
  const old: GenArea = { kind: 'village', col: 2, row: 2, w: 40, h: 30 };
  assert.equal(sanitizeGenSettings({ biome: 'forest', cols: 60, rows: 40, areas: [{ ...old, plan: 7 }] })!.areas![0].plan, undefined);
  assert.equal(sanitizeGenSettings({ biome: 'forest', cols: 60, rows: 40, areas: [nextVariant(old)] })!.areas![0].plan, 2);
});

test('the fields of a settlement are cleaned and stay off everything else', () => {
  const clean = (x: object) => sanitizeGenSettings({ biome: 'forest', cols: 60, rows: 40, areas: [{ col: 2, row: 2, w: 40, h: 30, ...x }] })!.areas![0];
  assert.deepEqual(clean({ kind: 'village', variant: 3.4, roads: true, flip: true }), {
    kind: 'village',
    col: 2,
    row: 2,
    w: 40,
    h: 30,
    variant: 3,
    roads: true,
  });
  assert.deepEqual(clean({ kind: 'village', variant: 'x', roads: 1 }), { kind: 'village', col: 2, row: 2, w: 40, h: 30 });
  assert.equal(clean({ kind: 'village', variant: 1e12 }).variant, 9999);
  assert.deepEqual(clean({ kind: 'inn', variant: 3, roads: true }), { kind: 'inn', col: 2, row: 2, w: 40, h: 30 });
});

test('a road is open ground up to a building and never through it; over a river it is a bridge', () => {
  const [cols, rows] = [40, 24];
  const inn: GenArea = { kind: 'inn', col: 12, row: 5, w: 15, h: 12 };
  const road: GenArea = { kind: 'road', col: 0, row: 10, w: 40, h: 2 };
  const river = field(cols, rows).map((l) => l.slice(0, 5) + '~~~' + l.slice(8));
  const alone = areaLayout(FOREST, [inn], cols, rows).cells;
  const both = areaLayout(FOREST, [inn, road], cols, rows);
  alone.forEach((ch, i) => ch && assert.equal(both.cells[i], ch));
  const t = stampAreas(river, cols, rows, [inn, road], FOREST);
  assert.equal(t[10].slice(0, 12), '.'.repeat(12));
  const over = bridges(both, t, cols, rows);
  assert.deepEqual([...over.subarray(10 * cols, 10 * cols + 12)], [0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0]);
  assert.equal(
    over.reduce((n, b) => n + b, 0),
    6,
  );

  // on the picture: brown earth on the green field, planks over the river, grass beside the road
  for (const style of ['cartoon', 'realistic'] as const) {
    const img = renderMap(t, cols, rows, { biome: 'forest', seed: 1, hexPx: 10, decor: 0, style, areas: [road] });
    const at = (col: number, row: number) => {
      const x = Math.round(((col + 0.75) / (cols + 0.5)) * img.width);
      const y = Math.round(((1.5 * row + 1) / (1.5 * rows + 0.5)) * img.height);
      const sum = [0, 0, 0];
      for (let j = y - 3; j <= y + 3; j++) for (let i = x - 3; i <= x + 3; i++) for (const k of [0, 1, 2]) sum[k] += img.data[(j * img.width + i) * 4 + k];
      return sum;
    };
    for (const col of [2, 6, 30]) assert.ok(at(col, 10)[0] > at(col, 10)[1], `${style}: brown at ${col}`);
    assert.ok(at(30, 14)[1] > at(30, 14)[0], `${style}: the field stays green`);
    assert.ok(at(6, 14)[2] > at(6, 14)[0], `${style}: the river stays blue`);
  }
});

test('the furniture of the houses in a settlement are objects of their own; built again, only the fresh ones stand there', () => {
  const [cols, rows] = [64, 50];
  for (const t of TOWNS) {
    const a: GenArea = { kind: t.id, col: 4, row: 3, w: t.w, h: t.h, roads: true, plan: 2 };
    const g = generateMap({ biome: 'forest', cols, rows, seed: 2, areas: [a] });
    const pieces = areaFurniture(g.terrain, cols, rows, [a]);
    for (const kind of ['bed', 'hearth', 'table', 'counter', 'altar', 'stall'])
      assert.ok(
        pieces.some((p) => p.kind.startsWith(kind)),
        `${t.id}: ${kind}`,
      );
    assert.ok(pieces.length < FURNITURE_LIMITS.items, `${t.id}: ${pieces.length} pieces fit on the map`);
    const own = { id: 'mine', kind: 'bed', q: 0, r: 0, rot: 0, size: 1, effect: 'free' as const };
    // one was dragged out of the settlement
    const standing = [own, ...pieces.map((p, i) => ({ ...p, id: `f${i}`, ...(i ? {} : { q: 1, r: 0 }) }))];
    const again = furnishAreas(g.terrain, cols, rows, [a], standing, 'place');
    assert.equal(again.drop.length, pieces.length);
    assert.ok(!again.drop.includes('mine'));
    assert.deepEqual(furnishAreas(g.terrain, cols, rows, [a], standing, 'redraw').add, [], 'a redraw brings nothing back');
    assert.deepEqual(furnishAreas(g.terrain, cols, rows, areaParts(a, cols, rows), standing, 'place').drop, again.drop, 'also when taken apart');
  }
});

/** Every choice of the extras: none, each alone, ... all together. */
const CHOICES: TownExtras[] = Array.from({ length: 16 }, (_, m) => Object.fromEntries(TOWN_EXTRAS.filter((_, k) => (m >> k) & 1).map((x) => [x, true])));

test('with winding streets, a river, a wall and fields a settlement still has everything, and nothing stands in the way of another', () => {
  for (const t of TOWNS)
    for (const x of CHOICES.slice(1)) {
      const least = townLeast(t, x);
      for (const [dw, dh, seed] of [0, 1, 2, 3, 5, 8, 13, 21, 34].flatMap((d, k) => [
        [d, d, k],
        [d, 0, k + 1],
        [0, d, k + 2],
      ])) {
        const [w, h] = [least.w + dw, least.h + dh];
        const what = `${t.id} ${Object.keys(x)} ${w}x${h} #${seed}`;
        const { parts } = planTown(t.id, w, h, seed * 7919 + 1, true, x, { above: 0, below: 0 });
        const count = (kind: string) => parts.filter((p) => p.kind === kind).length;
        for (const kind of ['market', 'inn', 'temple']) assert.equal(count(kind), 1, `${what}: ${kind}`);
        assert.ok(count('shop') >= 1 && count('house') >= 2, `${what}: a shop and houses`);
        assert.equal(count('river'), x.river ? 1 : 0, what);
        assert.equal(count('palisade') + count('townwall'), x.wall ? 1 : 0, what);
        assert.equal(count('field') > 5, !!x.fields, `${what}: fields`);
        const ground = areaLayout(
          FOREST,
          parts.filter((p) => !buildingById(p.kind) && p.kind !== 'field'),
          w,
          h,
        );
        const taken = new Set<number>();
        for (const p of parts) {
          const def = buildingById(p.kind);
          if (!def && p.kind !== 'field') continue;
          assert.ok(p.col >= 0 && p.row >= 0 && p.col + p.w <= w && p.row + p.h <= h, `${what}: ${p.kind} inside`);
          if (def) assert.ok(p.w >= leastSize(def, p).w && p.h >= leastSize(def, p).h, `${what}: ${p.kind} is big enough`);
          for (let r = p.row; r < p.row + p.h; r++)
            for (let c = p.col; c < p.col + p.w; c++) {
              const i = r * w + c;
              assert.ok(!taken.has(i) && !ground.path[i] && !ground.ring[i] && ground.cells[i] !== '~', `${what}: ${p.kind} at ${c},${r}`);
              taken.add(i);
            }
        }
      }
    }
});

test('through gates and over bridges every door can be reached; the wall has no other hole, the river reaches both edges', () => {
  const [cols, rows] = [84, 70];
  for (const t of TOWNS)
    for (const [n, x] of CHOICES.entries()) {
      const { w, h } = townLeast(t, x);
      const a: GenArea = { kind: t.id, col: 5, row: 4, w: w + 9, h: h + 6, variant: n, roads: true, plan: 2, ...x };
      const what = `${t.id} ${Object.keys(x)}`;
      const g = generateMap({ biome: 'meadow', cols, rows, seed: 3, areas: [a] });
      const o = axialToOffset(...(Object.values(fractionToCell(cols, rows, g.entrance.x, g.entrance.y)) as [number, number]));
      const seen = reach(g.terrain, o.col, o.row);
      const lay = areaLayout(FOREST, [a], cols, rows);
      let gates = 0;
      lay.cells.forEach((ch, i) => {
        const [c, r] = [i % cols, Math.floor(i / cols)];
        if (ch === '+') assert.ok(seen.has(`${c},${r}`), `${what}: the door at ${c},${r}`);
        if (lay.ring[i]) assert.equal(g.terrain[r][c], ch, `${what}: the wall at ${c},${r}`);
        if (lay.ring[i] && ch === '+') gates++;
      });
      const south = lay.cells.some((_, i) => lay.ring[i] && i >= (a.row + a.h - 8) * cols && lay.cells[i] === '+'); // a small village has no lane
      assert.equal(gates, !x.wall ? 0 : (t.id === 'village' ? 4 : 6) + (south ? 2 : 0), `${what}: gates in the west, east and south`);
      if (x.river) {
        for (const line of [g.terrain[0], g.terrain[rows - 1]]) assert.ok(line.includes('~~~'), `${what}: the river at the edge`);
        assert.ok(bridges(lay, g.terrain, cols, rows).includes(1), `${what}: a bridge`);
        // the water is in one piece but for the bridges
        for (let r = 0; r < rows; r++)
          assert.ok(
            [...g.terrain[r]].some((ch, c) => (ch === '~' && lay.cells[r * cols + c] === '~') || lay.path[r * cols + c]),
            `${what}: water in row ${r}`,
          );
      }
    }
});

test('taken apart and stored, a settlement with everything is the same map', () => {
  const [cols, rows] = [84, 70];
  for (const t of TOWNS) {
    const a = switchExtra({ kind: t.id, col: 8, row: 8, w: t.w, h: t.h, roads: true, plan: 2, winding: true, river: true, wall: true }, 'fields', cols, rows)!;
    const parts = areaParts(a, cols, rows);
    const s = sanitizeGenSettings(JSON.parse(JSON.stringify({ biome: 'forest', cols, rows, areas: parts })))!;
    assert.deepEqual(areaLayout(FOREST, s.areas!, cols, rows), areaLayout(FOREST, [a], cols, rows));
    assert.deepEqual(sanitizeGenSettings({ biome: 'forest', cols, rows, areas: [a] })!.areas, [a]);
  }
});

test('a wall and fields go around the houses and leave them where they are; without space nothing is switched', () => {
  const a: GenArea = { kind: 'village', col: 20, row: 16, w: 38, h: 26, roads: true, plan: 2, winding: true };
  const houses = (x: GenArea) => areaParts(x, 80, 60).filter((p) => buildingById(p.kind));
  const walled = switchExtra(a, 'wall', 80, 60)!;
  assert.deepEqual([walled.col, walled.row, walled.w, walled.h], [18, 14, 42, 30]);
  const both = switchExtra(walled, 'fields', 80, 60)!;
  assert.deepEqual([both.col, both.row, both.w, both.h], [11, 7, 56, 44]);
  assert.deepEqual(switchExtra(switchExtra(both, 'wall', 80, 60)!, 'fields', 80, 60), a);
  for (const x of [walled, both]) assert.equal(houses(x).length, houses(a).length);
  assert.deepEqual(
    houses(both).map((p) => [p.kind, p.w, p.h]),
    houses(a).map((p) => [p.kind, p.w, p.h]),
  );
  assert.ok(switchExtra({ ...a, col: 0, row: 0 }, 'fields', 40, 30), 'on the usual map the village makes room for them');
  assert.equal(switchExtra({ kind: 'quarter', col: 0, row: 0, w: 34, h: 31, plan: 2 }, 'fields', 40, 34), null);
});

test('a town wall leaves a gate to the roads, also to one laid later, and one in the south without any', () => {
  const [cols, rows] = [40, 30];
  const wall: GenArea = { kind: 'townwall', col: 8, row: 6, w: 20, h: 16 };
  const road: GenArea = { kind: 'road', col: 0, row: 12, w: 40, h: 2 };
  const gates = (areas: GenArea[]) =>
    areaLayout(FOREST, areas, cols, rows).cells.flatMap((ch, i) => (ch === '+' ? [`${i % cols},${Math.floor(i / cols)}`] : []));
  assert.deepEqual(gates([road, wall]), ['8,12', '27,12', '8,13', '27,13']);
  assert.deepEqual(gates([wall, road]), [...gates([road, wall]), '17,21', '18,21'], 'a road laid later breaks its own gates');
  assert.deepEqual(gates([wall]), ['17,21', '18,21']);
});

test('the bends of a road are cleaned', () => {
  const clean = (x: object) =>
    sanitizeGenSettings({ biome: 'forest', cols: 60, rows: 40, areas: [{ kind: 'road', col: 2, row: 2, w: 9, h: 4, ...x }] })!.areas![0].bend;
  assert.deepEqual(clean({ bend: [0, 1.4, 99, -5, 2] }), [0, 1, 3]);
  for (const bend of ['x', [0, 0], [1, null], {}, []]) assert.equal(clean({ bend }), undefined);
  assert.equal(clean({ kind: 'field', bend: [0, 2] }), undefined);
});
