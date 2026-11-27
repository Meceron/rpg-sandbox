// Line of sight and "fog of war" (discovery) on the hex grid: what the party's tokens can see, and what they have seen.
import { type Hex, distance, hexKey, hexRound, offsetToAxial } from './hex';

export const FOG_LIMITS = { minFt: 5, maxFt: 300, defaultFt: 60 };

/** The hexes on the straight line between two hexes, both ends included. */
export function hexLine(a: Hex, b: Hex): Hex[] {
  const n = distance(a, b);
  if (n === 0) return [{ q: a.q, r: a.r }];
  const e = 1e-6; // nudge off the cell edges so ties always round the same way
  const out: Hex[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(hexRound(a.q + e + (b.q - a.q) * t, a.r + e + (b.r - a.r) * t));
  }
  return out;
}

export interface SightOptions {
  inBounds: (q: number, r: number) => boolean;
  /** Blocks the view (a wall): the blocking hex itself can be seen, nothing behind it. */
  opaque: (q: number, r: number) => boolean;
}

/** Every hex within `radius` hexes of `origin` that has a clear line of sight (the origin always, blockers at the edge included). */
export function visibleFrom(origin: Hex, radius: number, opts: SightOptions): Set<string> {
  const seen = new Set<string>([hexKey(origin.q, origin.r)]);
  for (let dq = -radius; dq <= radius; dq++) {
    for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) {
      const target = { q: origin.q + dq, r: origin.r + dr };
      if (!opts.inBounds(target.q, target.r)) continue;
      const line = hexLine(origin, target);
      let clear = true;
      for (let i = 1; i < line.length - 1; i++) {
        if (opts.opaque(line[i].q, line[i].r)) {
          clear = false;
          break;
        }
      }
      if (clear) seen.add(hexKey(target.q, target.r));
    }
  }
  return seen;
}

// ---- the compact text form: one string per grid row, one character per cell (like the terrain rows) ----

/** Set of cells -> rows of '1' (in the set) and '0'. */
export function cellsToRows(cells: Set<string>, cols: number, rowCount: number): string[] {
  const rows: string[] = [];
  for (let row = 0; row < rowCount; row++) {
    let line = '';
    for (let col = 0; col < cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      line += cells.has(hexKey(q, r)) ? '1' : '0';
    }
    rows.push(line);
  }
  return rows;
}

/** Rows -> the set of cells whose character is one of `chars` (default '1'). Missing cells are not in the set. */
export function rowsToCells(rows: string[] | undefined, cols: number, rowCount: number, chars = '1'): Set<string> {
  const out = new Set<string>();
  if (!rows) return out;
  for (let row = 0; row < Math.min(rows.length, rowCount); row++) {
    const line = rows[row];
    for (let col = 0; col < Math.min(line.length, cols); col++) {
      if (chars.includes(line[col])) {
        const { q, r } = offsetToAxial(col, row);
        out.add(hexKey(q, r));
      }
    }
  }
  return out;
}

/** What a player sees per cell: '2' in sight right now, '1' seen before, '0' never seen. */
export function fogRows(cols: number, rowCount: number, explored: Set<string>, visible: Set<string>): string[] {
  const rows: string[] = [];
  for (let row = 0; row < rowCount; row++) {
    let line = '';
    for (let col = 0; col < cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const k = hexKey(q, r);
      line += visible.has(k) ? '2' : explored.has(k) ? '1' : '0';
    }
    rows.push(line);
  }
  return rows;
}
