// The terrain layout of a generated map: '.' floor, '#' wall, '~' water, ',' difficult (the same text rows as every
// other battle map, see TERRAIN_CHARS). Layers are laid down in a fixed order (river, ponds, walls, difficult ground),
// then every pocket the party could not reach is filled in, so a generated map is always one walkable piece.
import { lineCells } from '../brush';
import { axialToOffset, cellCenterFraction, offsetToAxial } from '../hex';
import { BIOMES, FOREST, type BiomeDef } from './biomes';
import { fbm, mulberry32, seedOf } from './noise';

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
}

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

  // 1. a river across the map with two fords
  let riverCells = 0;
  if (g.river && wantWater > 0.02) {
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

  // 2. ponds / lakes / swamp water
  const waterLeft = Math.max(0, wantWater - riverCells / N);
  if (waterLeft > 0) pick(waterLeft, (c, r) => fbm(px(c, r), py(r), seed + 11, 4) + edgeBonus(c, r, 'water'), free, '~');

  // 3. walls (trees, dead trees, rocks)
  pick(wantWall, (c, r) => fbm(px(c, r) * 1.15, py(r) * 1.15, seed + 23, 4) + edgeBonus(c, r, 'wall'), free, '#');

  // 4. difficult ground gathers around walls and water
  const nw = g.nearWall;
  const nWat = g.nearWater;
  pick(
    wantDifficult,
    (c, r) => 0.45 * fbm(px(c, r) * 1.3, py(r) * 1.3, seed + 37, 3) + nw * (countAround(c, r, '#') / 6) + nWat * (countAround(c, r, '~') / 6) + 0.05 * rnd(),
    free,
    ',',
  );

  // 5. one walkable piece: everything the biggest connected area does not reach turns into the biome's pocket filler
  const walkable = (ch: string) => ch === '.' || ch === ',';
  const comp = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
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
  const main = sizes.indexOf(Math.max(...sizes, 0));
  const filler = g.pocket === 'water' ? '~' : '#';
  for (let i = 0; i < N; i++) if (comp[i] !== -1 && comp[i] !== main) grid[i] = filler;

  // 6. the party arrives at the bottom edge, on open ground of the main piece
  let best = -1;
  let bestScore = Infinity;
  for (let r = rows - 1; r >= Math.max(0, rows - 6); r--)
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
