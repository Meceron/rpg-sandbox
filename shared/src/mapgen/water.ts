// The shape of the water on a generated map when the user asks for one: rivers running across it, or a few round lakes.
// Both grow from a seed (the river's middle line, the lake's middle) cell by cell until the asked share is reached, so the
// water is always in connected pieces and the slider keeps its meaning.
import { lineCells } from '../brush';
import { axialToOffset, offsetToAxial } from '../hex';
import { fbm } from './noise';

/** 'river' or 'lake'; a map without one gets the biome's own mix (forest: a stream and ponds, swamp: pools ...). */
export type WaterForm = 'river' | 'lake';

export interface WaterGrid {
  cols: number;
  rows: number;
  seed: number;
  rnd: () => number;
  neighbors: (i: number) => number[];
  /** May this cell be water? */
  ok: (i: number) => boolean;
}

/** Take the cheapest cell at the edge of the growing water again and again, until there are `want` cells or no way on. */
function grow(g: WaterGrid, water: Set<number>, starts: number[], want: number, cost: (i: number, origin: number) => number): void {
  const edge: { i: number; origin: number; cost: number }[] = [];
  const seen = new Set<number>(water);
  const push = (i: number, origin: number) => {
    if (seen.has(i) || !g.ok(i)) return;
    seen.add(i);
    edge.push({ i, origin, cost: cost(i, origin) });
  };
  for (const s of starts) push(s, s);
  while (edge.length && water.size < want) {
    let k = 0;
    for (let n = 1; n < edge.length; n++) if (edge[n].cost < edge[k].cost) k = n;
    const { i, origin } = edge[k];
    edge[k] = edge[edge.length - 1];
    edge.pop();
    water.add(i);
    for (const j of g.neighbors(i)) push(j, origin);
  }
}

/** One to three winding rivers across the shorter side (more water = wider, then more of them), and their fords. */
export function riverWater(g: WaterGrid, want: number): { water: Set<number>; fords: Set<number> } {
  const { cols, rows, seed, rnd } = g;
  const vertical = cols >= rows;
  const along = vertical ? rows : cols;
  const across = vertical ? cols : rows;
  const at = (a: number, x: number) => (vertical ? a * cols + x : x * cols + a);
  const count = Math.max(1, Math.min(3, Math.ceil(want / along / Math.max(3, across * 0.16))));
  const lane = across / count;
  const middle: number[] = [];
  const fords = new Set<number>();
  for (let n = 0; n < count; n++) {
    const base = lane * (n + 0.5 + (rnd() - 0.5) * (count === 1 ? 0.35 : 0.15));
    const x = (a: number) => Math.max(1, Math.min(across - 2, Math.round(base + (fbm(a / 8, 3.3 + n * 5, seed + 7) - 0.5) * lane * 0.9)));
    for (let a = 0; a < along - 1;) {
      const b = Math.min(along - 1, a + 3);
      const from = at(a, x(a));
      const to = at(b, x(b));
      const axial = (i: number) => offsetToAxial(i % cols, Math.floor(i / cols));
      for (const h of lineCells(axial(from), axial(to), cols, rows)) {
        const o = axialToOffset(h.q, h.r);
        middle.push(o.row * cols + o.col);
      }
      a = b;
    }
    // two shallow crossings, about a third and two thirds along
    for (const f of [0.33, 0.68]) {
      const a = Math.round(along * (f + (rnd() - 0.5) * 0.2));
      const lo = Math.floor(lane * n);
      const hi = Math.min(across, Math.ceil(lane * (n + 1)));
      for (let c = lo; c < hi; c++) for (const d of [0, 1]) fords.add(at(Math.min(along - 1, a + d), c));
    }
  }
  // how far every cell lies from the middle of the nearest river
  const dist = new Int32Array(cols * rows).fill(-1);
  const queue = [...new Set(middle)];
  for (const i of queue) dist[i] = 0;
  for (let k = 0; k < queue.length; k++)
    for (const j of g.neighbors(queue[k]))
      if (dist[j] === -1) {
        dist[j] = dist[queue[k]] + 1;
        queue.push(j);
      }
  const water = new Set(middle.filter(g.ok));
  const rest = [...water].flatMap(g.neighbors);
  grow(g, water, rest, want, (i) => dist[i] + 2 * fbm((i % cols) / 4, Math.floor(i / cols) / 4, seed + 13, 2));
  return { water, fords };
}

/** A few lakes of different sizes, away from each other and from the edge of the map. */
export function lakeWater(g: WaterGrid, want: number): Set<number> {
  const { cols, rows, seed, rnd } = g;
  const x = (i: number) => (i % cols) + (Math.floor(i / cols) & 1) * 0.5;
  const y = (i: number) => Math.floor(i / cols) * 0.866;
  const gap = (i: number, j: number) => Math.hypot(x(i) - x(j), y(i) - y(j));
  const cells: number[] = [];
  for (let i = 0; i < cols * rows; i++) if (g.ok(i)) cells.push(i);
  const water = new Set<number>();
  const lakes: number[] = [];
  const size = new Map<number, number>();
  const addLake = (): boolean => {
    let best = -1;
    let bestScore = -Infinity;
    for (let t = 0; t < 14 && cells.length; t++) {
      const i = cells[Math.floor(rnd() * cells.length)];
      if (water.has(i) || size.has(i)) continue;
      const border = 2 * Math.min(x(i), cols - x(i), y(i), rows * 0.866 - y(i));
      const score = Math.min(border, ...lakes.map((l) => gap(i, l)));
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best === -1) return false;
    lakes.push(best);
    size.set(best, 0.7 + rnd() * 0.6);
    return true;
  };
  const count = Math.max(want >= 24 ? 2 : 1, Math.min(6, Math.round(Math.sqrt(want) / 5)));
  const radius = Math.sqrt(want / count / Math.PI) + 0.5;
  const cost = (i: number, lake: number) => gap(i, lake) / (radius * size.get(lake)!) + 0.8 * fbm(x(i) / 3.5, y(i) / 3.5, seed + 11, 3);
  for (let n = 0; n < count; n++) addLake();
  grow(g, water, lakes, want, cost);
  // the rooms of a mine are small: when they are full, the next one floods
  for (let n = 0; n < 40 && water.size < want && addLake(); n++) grow(g, water, lakes.slice(-1), want, cost);
  return water;
}
