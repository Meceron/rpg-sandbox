// The terrain layout of a generated map: '.' floor, '#' wall, '~' water, ',' difficult (the same text rows as every
// other battle map, see TERRAIN_CHARS). Layers are laid down in a fixed order (river, ponds, walls, difficult ground),
// then every pocket the party could not reach is filled in, so a generated map is always one walkable piece.
import { lineCells } from '../brush';
import { axialToOffset, cellCenterFraction, offsetToAxial } from '../hex';
import { BIOMES, FOREST, type BiomeDef } from './biomes';
import { fbm, mulberry32, seedOf } from './noise';
import { lakeWater, riverWater, type WaterForm, type WaterGrid } from './water';

export interface GenOptions {
  /** A biome of BIOMES, or its id. */
  biome: BiomeDef | string;
  cols: number;
  rows: number;
  /** Any number or text; the same seed gives the same map. */
  seed: number | string;
  /** Shares of the cells (0..1); absent = the biome's default. */
  wall?: number;
  difficult?: number;
  water?: number;
  /** How the water lies: rivers or lakes; absent = the biome's own mix. */
  waterForm?: WaterForm;
  /** Which side the sea of a coast lies on; absent = the seed picks one. */
  seaSide?: Side;
}

export type Side = 'n' | 'e' | 's' | 'w';

export interface GeneratedTerrain {
  cols: number;
  rows: number;
  terrain: string[];
  /** Where the party arrives: fractions of the picture, like AtlasBattle.entrance. */
  entrance: { x: number; y: number };
}

export const GEN_LIMITS = { minCols: 12, minRows: 10, maxCols: 100, maxRows: 80 } as const;

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** The six neighbours of an offset (odd-r) cell, inside the grid. */
export function offsetNeighbors(col: number, row: number, cols: number, rows: number): [number, number][] {
  const d =
    row & 1
      ? [
          [1, 0],
          [-1, 0],
          [0, -1],
          [1, -1],
          [0, 1],
          [1, 1],
        ]
      : [
          [1, 0],
          [-1, 0],
          [-1, -1],
          [0, -1],
          [-1, 1],
          [0, 1],
        ];
  const out: [number, number][] = [];
  for (const [dc, dr] of d) {
    const c = col + dc;
    const r = row + dr;
    if (c >= 0 && c < cols && r >= 0 && r < rows) out.push([c, r]);
  }
  return out;
}

export function generateTerrain(opts: GenOptions): GeneratedTerrain {
  const biome = typeof opts.biome === 'string' ? (BIOMES.find((b) => b.id === opts.biome) ?? FOREST) : opts.biome;
  const cols = clamp(Math.round(opts.cols), GEN_LIMITS.minCols, GEN_LIMITS.maxCols);
  const rows = clamp(Math.round(opts.rows), GEN_LIMITS.minRows, GEN_LIMITS.maxRows);
  const seed = seedOf(opts.seed);
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const g = biome.gen;
  const share = (v: number | undefined, d: number) => clamp(v ?? d, 0, 0.8);
  const wantWall = share(opts.wall, g.wall);
  const wantDifficult = share(opts.difficult, g.difficult);
  const wantWater = share(opts.water, g.water);
  const N = cols * rows;
  const at = (c: number, r: number) => r * cols + c;
  const grid: string[] = new Array(N).fill('.');
  const layout = g.layout ?? 'open';
  const locked = new Uint8Array(N); // fords stay open whatever the later layers want

  // noise position of a cell (real hex positions, so the blobs are round and not skewed by the odd-r shift)
  const px = (c: number, r: number) => (c + (r & 1) * 0.5) / g.scale;
  const py = (r: number) => (r * 0.866) / g.scale;
  const edgeDist = (c: number, r: number) => Math.min(c, cols - 1 - c, r, rows - 1 - r);
  const edgeBonus = (c: number, r: number, layer: 'wall' | 'water') => (g.edge === layer ? Math.max(0, (2.5 - edgeDist(c, r)) / 2.5) * 0.28 : 0);

  /** Mark the `want` highest scoring cells among those `ok` accepts as `ch`. */
  const pick = (want: number, score: (c: number, r: number) => number, ok: (i: number) => boolean, ch: string) => {
    const cand: { i: number; s: number }[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (ok(at(c, r))) cand.push({ i: at(c, r), s: score(c, r) });
    cand.sort((a, b) => b.s - a.s);
    for (let k = 0; k < Math.min(cand.length, Math.round(want * N)); k++) grid[cand[k].i] = ch;
  };
  const free = (i: number) => grid[i] === '.' && !locked[i];
  const countAround = (c: number, r: number, ch: string) => offsetNeighbors(c, r, cols, rows).filter(([cc, rr]) => grid[at(cc, rr)] === ch).length;

  // 0a. the sea: a wavy strip along one side. It takes the whole water share, or two thirds of it when rivers or lakes are asked for too.
  const seaDist = new Float32Array(N).fill(1e9); // how far a cell lies inland (cells)
  let seaCells = 0;
  if (g.sea && wantWater > 0) {
    // a river runs into the sea, so with one the sea lies at an end of it (rivers cross the shorter side)
    const sides: Side[] = opts.waterForm === 'river' ? (cols >= rows ? ['n'] : ['w', 'e']) : ['n', 'e', 'w'];
    const side = opts.seaSide ?? sides[Math.floor(rnd() * sides.length)];
    const off = (c: number, r: number) =>
      side === 'n' ? r * 0.866 : side === 's' ? (rows - 1 - r) * 0.866 : side === 'w' ? c + (r & 1) * 0.5 : cols - 1 - c - (r & 1) * 0.5;
    const line = (c: number, r: number) => off(c, r) - 7 * (fbm(px(c, r) * 0.7, py(r) * 0.7, seed + 53, 3) - 0.5);
    pick(wantWater * (opts.waterForm ? 0.65 : 1), (c, r) => -line(c, r), free, '~');
    const queue: number[] = [];
    for (let i = 0; i < N; i++)
      if (grid[i] === '~') {
        seaDist[i] = 0;
        queue.push(i);
      }
    seaCells = queue.length;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      for (const [cc, rr] of offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows)) {
        const j = at(cc, rr);
        if (seaDist[j] < 1e9) continue;
        seaDist[j] = seaDist[i] + 1;
        queue.push(j);
      }
    }
  }

  // 0. the water in the shape the user asked for. In solid rock it digs its own bed with a walkable bank around it, so it never
  // cuts a cave in two; in a mine the walkways between the rooms cross a river as fords, and lakes stay in the rooms.
  const form = wantWater > 0 ? opts.waterForm : undefined;
  const layWater = (keepOut?: Uint8Array, only?: Uint8Array) => {
    const around = (i: number) => offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows).map(([c, r]) => at(c, r));
    const edge = layout === 'open' ? 0 : 2;
    const inside = (i: number, d: number) => edgeDist(i % cols, Math.floor(i / cols)) >= d;
    const wg: WaterGrid = {
      cols,
      rows,
      seed,
      rnd,
      neighbors: around,
      ok: (i) => inside(i, edge) && seaDist[i] > 0 && (form === 'river' || !only || (only[i] === 1 && !keepOut?.[i])),
    };
    const want = Math.max(1, Math.round(wantWater * N) - seaCells);
    const river = form === 'river' ? riverWater(wg, want) : null;
    const wet = river?.water ?? lakeWater(wg, want);
    for (const i of wet) {
      if (river?.fords.has(i) || (river && keepOut?.[i])) {
        grid[i] = ',';
        locked[i] = 1;
        // both ends of a ford stay open: no tree may stand in the way
        for (const j of around(i)) if (!wet.has(j)) locked[j] = 1;
      } else grid[i] = '~';
    }
    if (layout !== 'open' && (river || !only)) for (const i of wet) for (const j of around(i)) if (grid[j] === '#' && inside(j, 1)) grid[j] = '.';
  };
  if (form && layout === 'open') layWater();

  // 1. a river across the map with two fords
  let riverCells = 0;
  if (!form && layout === 'open' && g.river && wantWater > 0.02) {
    const vertical = cols >= rows; // it crosses the shorter side
    const along = vertical ? rows : cols;
    const across = vertical ? cols : rows;
    const pts: [number, number][] = [];
    const base = across * (0.3 + rnd() * 0.4);
    const amp = across * 0.22;
    for (let a = 0; a < along; a += 5)
      pts.push([Math.round(a === 0 ? 0 : Math.min(along - 1, a)), clamp(Math.round(base + (fbm(a / 9, 3.3, seed + 7) - 0.5) * 2 * amp), 1, across - 2)]);
    pts.push([along - 1, clamp(Math.round(base + (fbm(along / 9, 3.3, seed + 7) - 0.5) * 2 * amp), 1, across - 2)]);
    const cellOf = (a: number, x: number) => (vertical ? { col: x, row: a } : { col: a, row: x });
    const river: number[] = [];
    for (let k = 1; k < pts.length; k++) {
      const a0 = cellOf(pts[k - 1][0], pts[k - 1][1]);
      const a1 = cellOf(pts[k][0], pts[k][1]);
      for (const h of lineCells(offsetToAxial(a0.col, a0.row), offsetToAxial(a1.col, a1.row), cols, rows)) {
        const o = axialToOffset(h.q, h.r);
        river.push(at(o.col, o.row));
      }
    }
    for (const i of river) {
      grid[i] = '~';
      if (rnd() < 0.5)
        // some stretches are wider
        for (const [cc, rr] of offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows)) if (rnd() < 0.35) grid[at(cc, rr)] = '~';
    }
    // two fords: shallow crossings (difficult ground) about a third and two thirds along
    for (const f of [0.33, 0.68]) {
      const a = Math.round(along * (f + (rnd() - 0.5) * 0.12));
      for (let x = 0; x < across; x++) {
        const o = vertical ? { col: x, row: a } : { col: a, row: x };
        for (const dd of [0, 1]) {
          const cc = vertical ? o.col : o.col + dd;
          const rr = vertical ? o.row + dd : o.row;
          if (cc < cols && rr < rows && grid[at(cc, rr)] === '~') {
            grid[at(cc, rr)] = ',';
            locked[at(cc, rr)] = 1;
          }
        }
      }
    }
    riverCells = grid.filter((ch) => ch === '~').length;
  }

  // 1b. caves and mines start as solid rock and are carved out
  const inRoom = new Uint8Array(N); // cells inside a room (rooms layout)
  const spine = new Uint8Array(N); // the walkways between the rooms: ponds never take them, so the mine stays in one piece
  if (layout === 'cave') {
    grid.fill('#');
    const score = (c: number, r: number) => fbm(px(c, r), py(r), seed + 41, 4) + (edgeDist(c, r) < 2 ? 1 : 0);
    const cells: { i: number; s: number }[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ i: at(c, r), s: score(c, r) });
    cells.sort((a, b) => a.s - b.s);
    for (let k = 0; k < Math.round((1 - wantWall) * N); k++) if (cells[k].s < 1) grid[cells[k].i] = '.';
    // smooth the blobs into cave walls: a cell becomes rock when most of its neighbours are rock
    for (let pass = 0; pass < 3; pass++) {
      const next = grid.slice();
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const nb = offsetNeighbors(c, r, cols, rows);
          const rock = nb.filter(([cc, rr]) => grid[at(cc, rr)] === '#').length + (6 - nb.length);
          next[at(c, r)] = edgeDist(c, r) < 1 || rock >= 4 ? '#' : '.';
        }
      for (let i = 0; i < N; i++) grid[i] = next[i];
    }
    if (form) layWater();
  } else if (layout === 'rooms') {
    grid.fill('#');
    type Room = { c0: number; r0: number; c1: number; r1: number };
    const rooms: Room[] = [];
    const targetFloor = (1 - wantWall) * N;
    let floor = 0;
    for (let attempt = 0; attempt < 700 && floor < targetFloor * 0.7; attempt++) {
      const w = 4 + Math.floor(rnd() * 8);
      const h = 3 + Math.floor(rnd() * 5);
      if (cols < w + 6 || rows < h + 6) break;
      const c0 = 3 + Math.floor(rnd() * (cols - w - 5));
      const r0 = 3 + Math.floor(rnd() * (rows - h - 5));
      const room = { c0, r0, c1: c0 + w - 1, r1: r0 + h - 1 };
      if (rooms.some((o) => !(room.c1 + 2 < o.c0 || room.c0 > o.c1 + 2 || room.r1 + 2 < o.r0 || room.r0 > o.r1 + 2))) continue;
      rooms.push(room);
      const cut = rnd() < 0.5; // chamfered corners
      for (let r = room.r0; r <= room.r1; r++)
        for (let c = room.c0; c <= room.c1; c++) {
          const corner = (r === room.r0 || r === room.r1) && (c === room.c0 || c === room.c1);
          if (cut && corner) continue;
          grid[at(c, r)] = '.';
          inRoom[at(c, r)] = 1;
          floor++;
        }
    }
    if (rooms.length < 2) {
      // a tiny map: one big hall
      const hall = { c0: 3, r0: 3, c1: Math.max(4, cols - 4), r1: Math.max(4, rows - 4) };
      rooms.length = 0;
      rooms.push(hall);
      for (let r = hall.r0; r <= hall.r1; r++)
        for (let c = hall.c0; c <= hall.c1; c++) {
          grid[at(c, r)] = '.';
          inRoom[at(c, r)] = 1;
        }
    }
    const centre = (o: Room): [number, number] => [Math.floor((o.c0 + o.c1) / 2), Math.floor((o.r0 + o.r1) / 2)];
    const dig = (c: number, r: number) => {
      if (c > 0 && c < cols - 1 && r > 0 && r < rows - 1 && grid[at(c, r)] === '#') grid[at(c, r)] = '.';
    };
    const corridor = (a: Room, b: Room) => {
      let [c, r] = centre(a);
      const [tc, tr] = centre(b);
      const wide = rnd() < 0.3;
      spine[at(c, r)] = 1;
      spine[at(tc, tr)] = 1;
      const stepH = () => {
        while (c !== tc) {
          c += Math.sign(tc - c);
          spine[at(c, r)] = 1;
          dig(c, r);
          if (wide) dig(c, r + 1);
        }
      };
      const stepV = () => {
        while (r !== tr) {
          r += Math.sign(tr - r);
          spine[at(c, r)] = 1;
          dig(c, r);
          if (wide) dig(c + 1, r);
        }
      };
      if (rnd() < 0.5) {
        stepH();
        stepV();
      } else {
        stepV();
        stepH();
      }
    };
    const order = rooms.slice().sort((a, b) => centre(a)[0] - centre(b)[0]);
    for (let k = 1; k < order.length; k++) corridor(order[k - 1], order[k]);
    for (let k = 0; k < Math.floor(order.length / 3); k++) corridor(order[Math.floor(rnd() * order.length)], order[Math.floor(rnd() * order.length)]); // loops
    if (form) layWater(spine, inRoom);
    // doors where a corridor meets a room: a corridor cell with exactly two open neighbours, one of them inside a room
    for (let r = 1; r < rows - 1; r++)
      for (let c = 1; c < cols - 1; c++) {
        const i = at(c, r);
        if (grid[i] !== '.' || inRoom[i]) continue;
        const open = offsetNeighbors(c, r, cols, rows).filter(([cc, rr]) => grid[at(cc, rr)] !== '#');
        if (open.length === 2 && open.some(([cc, rr]) => inRoom[at(cc, rr)]) && rnd() < 0.55) grid[i] = '+';
      }
  }

  // 2. ponds / lakes / swamp water
  const waterLeft = Math.max(0, wantWater - riverCells / N);
  // in a mine only the rooms flood (a flooded corridor would cut the mine in two)
  const pondOk = (i: number) => free(i) && (layout !== 'rooms' || (inRoom[i] === 1 && !spine[i]));
  if (!form && !g.sea && waterLeft > 0) pick(waterLeft, (c, r) => fbm(px(c, r), py(r), seed + 11, 4) + edgeBonus(c, r, 'water'), pondOk, '~');

  // 3. walls (trees, dead trees, rocks)
  if (layout === 'open') pick(wantWall, (c, r) => fbm(px(c, r) * 1.15, py(r) * 1.15, seed + 23, 4) + edgeBonus(c, r, 'wall'), free, '#');

  // 4. difficult ground gathers around walls and water
  const nw = g.nearWall;
  const nWat = g.nearWater;
  // the dunes of a coast lie in a broken belt behind an open beach
  const belt = (c: number, r: number) => {
    if (!seaCells) return 0;
    const d = seaDist[at(c, r)];
    return (d < 3 ? -0.7 : 0.4 * clamp(1.8 - d / 5, 0, 1)) + 1.1 * fbm(px(c, r) * 1.2, py(r) * 1.2, seed + 59, 2);
  };
  pick(
    wantDifficult,
    (c, r) =>
      0.45 * fbm(px(c, r) * 1.3, py(r) * 1.3, seed + 37, 3) +
      nw * (countAround(c, r, '#') / 6) +
      nWat * (countAround(c, r, '~') / 6) +
      belt(c, r) +
      0.05 * rnd(),
    free,
    ',',
  );

  // 5. one walkable piece: everything the biggest connected area does not reach turns into the biome's pocket filler
  const walkable = (ch: string) => ch === '.' || ch === ',' || ch === '+' || ch === "'" || ch === 'L';
  let comp = new Int32Array(N).fill(-1);
  let sizes: number[] = [];
  const label = () => {
    comp = new Int32Array(N).fill(-1);
    sizes = [];
    for (let s = 0; s < N; s++) {
      if (comp[s] !== -1 || !walkable(grid[s])) continue;
      const id = sizes.length;
      let size = 0;
      const stack = [s];
      comp[s] = id;
      while (stack.length) {
        const i = stack.pop()!;
        size++;
        for (const [cc, rr] of offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows)) {
          const j = at(cc, rr);
          if (comp[j] === -1 && walkable(grid[j])) {
            comp[j] = id;
            stack.push(j);
          }
        }
      }
      sizes.push(size);
    }
  };
  label();
  if (layout === 'cave') {
    // separate chambers get a winding tunnel to the main one, so a cave is not thrown away as soon as it has two halls
    const main0 = sizes.indexOf(Math.max(...sizes, 0));
    const mainCells: number[] = [];
    for (let i = 0; i < N; i++) if (comp[i] === main0) mainCells.push(i);
    const seen = new Set<number>([main0]);
    for (let s = 0; s < N && mainCells.length; s++) {
      const id = comp[s];
      if (id === -1 || seen.has(id) || sizes[id] < 6) continue;
      seen.add(id);
      let nearest = mainCells[0];
      let nd = Infinity;
      for (const m of mainCells) {
        const d = Math.hypot((m % cols) - (s % cols), Math.floor(m / cols) - Math.floor(s / cols));
        if (d < nd) {
          nd = d;
          nearest = m;
        }
      }
      const mc = clamp(Math.round(((s % cols) + (nearest % cols)) / 2 + (rnd() - 0.5) * 4), 1, cols - 2);
      const mr = clamp(Math.round((Math.floor(s / cols) + Math.floor(nearest / cols)) / 2 + (rnd() - 0.5) * 4), 1, rows - 2);
      const pts = [offsetToAxial(s % cols, Math.floor(s / cols)), offsetToAxial(mc, mr), offsetToAxial(nearest % cols, Math.floor(nearest / cols))];
      for (let k = 1; k < pts.length; k++)
        for (const hx of lineCells(pts[k - 1], pts[k], cols, rows)) {
          const o = axialToOffset(hx.q, hx.r);
          if (edgeDist(o.col, o.row) >= 1 && grid[at(o.col, o.row)] === '#') grid[at(o.col, o.row)] = '.';
        }
    }
    label();
  }
  if (form) {
    // rivers and lakes may leave big pieces of ground behind them: a path through the trees (or, if there is no other way, a ford) joins them
    const pieces = sizes.slice();
    const from = comp;
    const home = pieces.indexOf(Math.max(...pieces, 0));
    const joined = new Set<number>([home]);
    for (let s = 0; s < N; s++) {
      const id = from[s];
      if (id === -1 || joined.has(id) || pieces[id] < 6) continue;
      const way = new Map<number, number>();
      const cost = new Map<number, number>();
      const steps: number[][] = [[]];
      for (let i = 0; i < N; i++)
        if (from[i] === id) {
          cost.set(i, 0);
          steps[0].push(i);
        }
      let goal = -1;
      for (let d = 0; d < steps.length && goal === -1; d++)
        for (const i of steps[d] ?? []) {
          if (cost.get(i) !== d) continue;
          if (from[i] !== -1 && joined.has(from[i])) {
            goal = i;
            break;
          }
          for (const [cc, rr] of offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows)) {
            const j = at(cc, rr);
            if (layout !== 'open' && edgeDist(cc, rr) < 1) continue;
            const nd = d + (walkable(grid[j]) ? 1 : grid[j] === '~' ? 6 : 2);
            if (nd >= (cost.get(j) ?? Infinity)) continue;
            cost.set(j, nd);
            way.set(j, i);
            (steps[nd] ??= []).push(j);
          }
        }
      for (let i: number | undefined = goal === -1 ? undefined : goal; i !== undefined; i = way.get(i)) {
        if (!walkable(grid[i])) grid[i] = grid[i] === '~' ? ',' : '.';
        if (from[i] !== -1) joined.add(from[i]);
      }
    }
    label();
  }
  const main = sizes.indexOf(Math.max(...sizes, 0));
  const filler = g.pocket === 'water' ? '~' : '#';
  for (let i = 0; i < N; i++) if (comp[i] !== -1 && comp[i] !== main) grid[i] = filler;
  if (layout !== 'open' && g.pocket === 'wall') {
    // water that no walkable cell touches (a flooded hall cut off from the rest) is rock again
    const keep = new Uint8Array(N);
    const stack: number[] = [];
    for (let i = 0; i < N; i++)
      if (grid[i] === '~' && offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows).some(([cc, rr]) => comp[at(cc, rr)] === main)) {
        keep[i] = 1;
        stack.push(i);
      }
    while (stack.length) {
      const i = stack.pop()!;
      for (const [cc, rr] of offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows)) {
        const j = at(cc, rr);
        if (grid[j] === '~' && !keep[j]) {
          keep[j] = 1;
          stack.push(j);
        }
      }
    }
    for (let i = 0; i < N; i++) if (grid[i] === '~' && !keep[i]) grid[i] = '#';
  }

  // 6. the party arrives at the bottom edge, on open ground of the main piece
  let best = -1;
  let bestScore = Infinity;
  for (let r = rows - 1; r >= Math.max(0, layout === 'open' ? rows - 6 : 0); r--)
    for (let c = 0; c < cols; c++) {
      const i = at(c, r);
      if (grid[i] !== '.' || comp[i] !== main) continue;
      const score = (rows - 1 - r) * 2 + Math.abs(c - cols / 2) * 0.5 + rnd();
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
  if (best === -1) best = grid.findIndex((ch, i) => ch === '.' && comp[i] === main);
  if (best === -1) best = grid.findIndex((ch, i) => walkable(ch) && comp[i] === main); // no open ground left, only difficult
  if (best === -1) best = Math.floor(N / 2);
  const ec = best % cols;
  const er = Math.floor(best / cols);
  grid[best] = '.';
  const a = offsetToAxial(ec, er);
  const entrance = cellCenterFraction(cols, rows, a.q, a.r);

  const terrain: string[] = [];
  for (let r = 0; r < rows; r++) terrain.push(grid.slice(r * cols, (r + 1) * cols).join(''));
  return { cols, rows, terrain, entrance };
}
