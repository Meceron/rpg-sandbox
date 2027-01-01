// The other floors of generated buildings: cellars and upper floors on the same map, joined by stairs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDINGS,
  FOREST,
  GEN_LIMITS,
  annexOf,
  areaFurniture,
  areaLayout,
  areaParts,
  axialToOffset,
  fitArea,
  floorFrame,
  fractionToCell,
  furnishAreas,
  generateMap,
  generateTerrain,
  genOptionsOf,
  groundOnly,
  landOf,
  leastSize,
  layOut,
  levelsOf,
  offsetNeighbors,
  onGround,
  packFloors,
  planBuilding,
  planStoreys,
  regrid,
  renderMap,
  sanitizeAreas,
  sanitizeFurniture,
  sanitizeGenSettings,
  shapesOf,
  stairsEnd,
  stampAreas,
  stillThere,
  switchFloor,
  type LaidOut,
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

/** An area with every floor its building can have. */
const storeyed = (a: GenArea): GenArea => levelsOf(a.kind).reduce((x, l) => switchFloor(x, l.level), a);
const at = (p: { col: number; row: number }, on: LaidOut) => p.row * on.cols + p.col;

const LAND = { cols: 60, rows: 45 };
const PLAIN: GenArea = { kind: 'inn', col: 3, row: 4, w: 15, h: 12 };
const INN = layOut([storeyed(PLAIN)], LAND)!;
const TOWN = layOut([storeyed(PLAIN), storeyed({ kind: 'castle', col: 50, row: 30, w: 24, h: 22 })], { cols: 80, rows: 60 })!;

test('every floor of every building is one piece, on even and odd rows, with its stairs in it', () => {
  for (const b of BUILDINGS)
    for (let w = b.minW; w <= b.minW + 13; w++)
      for (let h = b.minH; h <= b.minH + 10; h++)
        for (const flip of [false, true]) {
          const levels = levelsOf(b.id);
          const floors = levels.map((l) => ({ level: l.level, col: 0, row: 0 }));
          const s = planStoreys(b.id, w, h, w * 31 + h, { flip }, floors, 'x:0:0');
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

test('the floors of a building with wings lie over and under its main block, those of one turned aside turn with it', () => {
  for (const b of BUILDINGS)
    for (const shape of [undefined, ...shapesOf(b.id)])
      for (const side of [{}, { flip: true }, { door: 'e' as const }, { door: 'w' as const }]) {
        const levels = levelsOf(b.id);
        if (!levels.length) continue;
        const form = { ...side, shape };
        const least = leastSize(b, form);
        for (const more of [0, 1, 4, 9]) {
          const [w, h] = [least.w + more, least.h + (more % 5)];
          const s = planStoreys(
            b.id,
            w,
            h,
            more,
            form,
            levels.map((l) => ({ level: l.level, col: 0, row: 0 })),
            'x:0:0',
          );
          const what = `${b.id} ${w}x${h} ${JSON.stringify(form)}`;
          assert.equal(s.floors.length, levels.length, what);
          const frame = floorFrame({ kind: b.id, w, h, ...form });
          const plans = [s.ground, ...s.floors.map((f) => f.plan)];
          assert.equal(plans.flatMap((p) => p.props.filter((x) => x.link)).length, levels.length * 2, what);
          for (const [n, p] of plans.entries()) {
            const lines = Array.from({ length: p.h }, (_, r) => p.cells.slice(r * p.w, (r + 1) * p.w).join(''));
            for (const e of p.props) assert.equal(p.cells[e.row * p.w + e.col], '.', what);
            if (!n) continue;
            assert.deepEqual([p.w + 2, p.h + 2], [frame.w, frame.h], what);
            assert.equal(reach(lines, lines.join('').search(/[.+]/)).size, count(lines), what);
          }
        }
      }
});

test('a building without floors is what it always was', () => {
  for (const b of BUILDINGS) assert.deepEqual(planStoreys(b.id, b.w, b.h, 5, {}, [], 'x:0:0').ground, planBuilding(b.id, b.w, b.h, 5));
});

test('the floors lie in a strip beside the landscape, which keeps all of its cells', () => {
  for (const [on, land] of [
    [INN, LAND],
    [TOWN, { cols: 80, rows: 60 }],
  ] as const) {
    assert.deepEqual(landOf(on.areas, on.cols, on.rows), land);
    const annex = annexOf(on.areas, on.cols, on.rows)!;
    const frames = on.areas.flatMap((a) => (a.floors ?? []).map((f) => ({ ...f, ...floorFrame(a) })));
    const taken = new Set<number>();
    for (const f of frames)
      for (let r = f.row; r < f.row + f.h; r++)
        for (let c = f.col; c < f.col + f.w; c++) {
          assert.ok(r >= annex.row && c >= annex.col && r < annex.row + annex.h && c < annex.col + annex.w);
          assert.ok(!taken.has(at({ col: c, row: r }, on)));
          taken.add(at({ col: c, row: r }, on));
        }
    // the landscape is the same as without the floors, but for the stairs in the buildings
    const make = (x: LaidOut) => generateMap({ biome: 'forest', seed: 'táj', ...x });
    const [bare, full] = [make(groundOnly(on.areas, land)), make(on)];
    assert.deepEqual([full.cols, full.rows], [on.cols, on.rows]);
    assert.deepEqual(
      full.terrain.slice(0, land.rows).map((l) => l.slice(0, land.cols)),
      bare.terrain,
    );
  }
  // a wide landscape grows downwards, a high one to the right; without floors nothing is added; too big is told
  const inn = [storeyed(PLAIN)];
  assert.equal(layOut(inn, { cols: 80, rows: 40 })!.cols, 80);
  assert.equal(layOut(inn, { cols: 30, rows: 50 })!.rows, 50);
  assert.deepEqual(layOut([PLAIN], LAND), { ...LAND, areas: [PLAIN] });
  assert.equal(layOut(inn, { cols: 145, rows: 145 }), null);
  assert.equal(packFloors([{ w: 9, h: 3 }], 8), null);
  assert.deepEqual(layOut(INN.areas, LAND), INN); // laid out again it stays the same
});

test('the houses of a settlement taken apart get their floors too, all in the one strip', () => {
  const land = { cols: 70, rows: 50 };
  const houses = areaParts({ kind: 'quarter', col: 5, row: 3, w: 56, h: 44, roads: true }, land.cols, land.rows).map(storeyed);
  const n = houses.reduce((sum, a) => sum + (a.floors?.length ?? 0), 0);
  assert.ok(n > 20, `${n}`);
  const on = layOut(houses, land)!;
  const g = generateMap({ biome: 'plains', seed: '1', ...on });
  const { props, sealed, path } = areaLayout(FOREST, on.areas, on.cols, on.rows);
  const stairs = props.filter((p) => p.link);
  assert.equal(stairs.length, 2 * n);
  assert.ok(path.every((p, i) => !p || !sealed[i])); // the roads end at the edge of the landscape
  const links = new Map(
    stairs.map((p) => [
      at(p, on),
      at(
        stairs.find((x) => x.link === p.link && x !== p)!,
        on,
      ),
    ]),
  );
  assert.equal(reach(g.terrain, at(stairs[0], on), links).size, count(g.terrain));
  // the heroes come in on the road at the bottom of the landscape
  const c = fractionToCell(g.cols, g.rows, g.entrance.x, g.entrance.y);
  assert.equal(axialToOffset(c.q, c.r).row, landOf(on.areas, on.cols, on.rows).rows - 1);
});

test('on a map every floor is reached by the stairs only, and nothing else is cut off', () => {
  for (const biome of ['forest', 'swamp', 'cave', 'mine', 'coast']) {
    const g = generateMap({ biome, seed: 'emelet', ...TOWN });
    const { props, sealed } = areaLayout(FOREST, TOWN.areas, TOWN.cols, TOWN.rows);
    const stairs = props.filter((p) => p.link);
    assert.equal(stairs.length, 10);
    const links = new Map(
      stairs.map((p) => [
        at(p, TOWN),
        at(
          stairs.find((x) => x.link === p.link && x !== p)!,
          TOWN,
        ),
      ]),
    );
    const ground = stairs.find((p) => !sealed[at(p, TOWN)])!;
    const outside = reach(g.terrain, at(ground, TOWN));
    assert.ok(
      [...outside].every((i) => !sealed[i]),
      biome,
    );
    assert.equal(reach(g.terrain, at(ground, TOWN), links).size, count(g.terrain), biome);
  }
});

test('the stairs come as linked furniture that slows nobody; a rebuilt building does not leave the old ones behind', () => {
  const { cols, rows, areas } = INN;
  const g = generateMap({ biome: 'forest', seed: '3', ...INN });
  let n = 0;
  const list = areaFurniture(g.terrain, cols, rows, areas).map((f) => sanitizeFurniture(f, () => `n${n++}`)!);
  const stairs = list.filter((f) => f.link);
  assert.equal(stairs.length, 6);
  for (const f of stairs) {
    assert.equal(f.effect, 'free');
    assert.equal(stairsEnd(list, stairsEnd(list, f)!), f);
    assert.notEqual(stairsEnd(list, f)!.kind, f.kind);
  }
  const again = furnishAreas(g.terrain, cols, rows, areas, list, 'place');
  assert.equal(again.drop.length, list.length);
  assert.equal(again.add.length, list.length);
  assert.deepEqual(furnishAreas(g.terrain, cols, rows, areas, list, 'redraw').add, []);
  // the floors taken off again: the strip goes with everything in it
  assert.equal(furnishAreas(regrid(g.terrain, LAND, 60, 45), 60, 45, [PLAIN], list, 'place').drop.length, list.length);
  // the link is a plain word, and only stairs have one
  assert.equal(sanitizeFurniture({ kind: 'bed', q: 1, r: 1, link: 'a' }, () => 'x')!.link, undefined);
  assert.equal(sanitizeFurniture({ kind: 'stairsup', q: 1, r: 1, link: '<b>' }, () => 'x')!.link, undefined);
  assert.equal(stairsEnd([{ ...stairs[0], id: 'a' }] as Furniture[], stairs[0])?.id, 'a');
});

test('floors are switched on and off, the second goes with the first; bad ones are dropped', () => {
  const one = switchFloor(PLAIN, 1);
  const two = switchFloor(one, 2);
  assert.deepEqual(
    two.floors!.map((f) => f.level),
    [1, 2],
  );
  assert.deepEqual(switchFloor(two, 2), one);
  assert.deepEqual(switchFloor(two, 1), PLAIN);
  assert.deepEqual(switchFloor(PLAIN, 2), PLAIN);
  const floors = (list: unknown) => sanitizeAreas([{ ...PLAIN, floors: list }], 60, 45)[0].floors;
  assert.equal(floors([{ level: 7, col: 30, row: 5 }, null, 'x', { level: 1, col: 'a', row: 0 }]), undefined);
  assert.equal(fitArea({ kind: 'market', col: 0, row: 0, w: 14, h: 11, floors: [{ level: 1, col: 30, row: 5 }] }, 60, 45)!.floors, undefined);
  // a floor outside of the strip, or without one, is not built
  const links = (areas: GenArea[]) => areaLayout(FOREST, areas, INN.cols, INN.rows).props.filter((p) => p.link).length;
  assert.equal(links(INN.areas), 6);
  assert.equal(links(INN.areas.slice(1)), 0);
  assert.equal(links([INN.areas[0], { ...PLAIN, floors: [{ level: 1, col: 30, row: 5 }] }]), 0);
  assert.equal(annexOf([{ kind: 'annex', col: 0, row: 40, w: 60, h: 45 }], 60, 45), null);
});

test('the stored recipe holds the strip on top of the size limit of a landscape, and makes the same map again', () => {
  const big = layOut([storeyed(PLAIN)], { cols: GEN_LIMITS.maxCols, rows: GEN_LIMITS.maxRows })!;
  for (const on of [INN, big]) {
    const s = sanitizeGenSettings({ biome: 'forest', seed: 'a', ...on })!;
    assert.deepEqual([s.cols, s.rows, s.areas], [on.cols, on.rows, on.areas]);
    assert.deepEqual(generateMap(genOptionsOf(s)).terrain, generateMap({ biome: 'forest', seed: 'a', ...on }).terrain);
  }
  // without a strip, or with one that leaves too much land, the old limits hold
  const wide = (areas: GenArea[]) => sanitizeGenSettings({ biome: 'forest', cols: 140, rows: 140, areas })!;
  assert.deepEqual([wide([]).cols, wide([]).rows], [100, 80]);
  const cut = wide([{ kind: 'annex', col: 0, row: 130, w: 140, h: 10 }, PLAIN]);
  assert.deepEqual([cut.cols, cut.rows, cut.areas], [100, 80, [PLAIN]]);
});

test('areas laid over a hand-painted terrain keep the landscape, and the picture is drawn', () => {
  const { cols, rows, areas } = INN;
  const hand = Array.from({ length: 45 }, () => '~'.repeat(60));
  const terrain = stampAreas(regrid(hand, LAND, cols, rows), cols, rows, areas, FOREST);
  assert.deepEqual([terrain.length, terrain[0].length], [rows, cols]);
  assert.equal(terrain[40].slice(0, 60), hand[40]);
  const annex = areas[0];
  for (const style of ['cartoon', 'realistic'] as const) {
    const img = renderMap(terrain, cols, rows, { biome: 'forest', seed: 1, hexPx: 6, style, areas });
    // the far corner of the strip is dark
    const x = Math.floor(((annex.col + annex.w - 1) / cols) * img.width);
    const y = Math.floor(((annex.row + annex.h - 0.6) / rows) * img.height);
    const o = (y * img.width + x) * 4;
    assert.ok(img.data[o] + img.data[o + 1] + img.data[o + 2] < 150, style);
  }
});

test('a terrain painted again keeps the floors it was made with, as long as their strip is there', () => {
  const g = generateMap({ biome: 'forest', seed: '3', ...INN });
  const none = layOut([PLAIN], LAND)!;
  assert.equal(stillThere(INN, g.terrain), INN);
  assert.equal(onGround(INN, INN, g.terrain), INN.areas);
  assert.equal(onGround(none, INN, g.terrain), INN.areas); // switched off since, but still on the ground
  assert.deepEqual(onGround(INN, null, g.terrain), [PLAIN]); // switched on, but not yet built
  // another map of the same size
  const other = generateTerrain({ biome: 'plains', cols: INN.cols, rows: INN.rows, seed: 'x' }).terrain;
  assert.equal(stillThere(INN, other), null);
  assert.deepEqual(onGround(INN, INN, other), [PLAIN]);
});
