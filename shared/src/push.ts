// Forced movement: a creature pushed "straight away" from the one that pushed it (Repelling Blast: up to 10 feet). The path is the straight
// line from the pusher through the target, one cell at a time; it ends early at a wall, another creature or the edge of the map.
import { distance, hexRound, hexToPixel, neighbors, pixelToHex, SQRT3, type Hex } from './hex';

/** What stands in a cell of the way: nothing (the push goes on), or what stops it. */
export type PushStop = 'wall' | 'thing' | 'creature' | 'edge';

export interface PushResult {
  /** Where the creature ends up (where it started when it cannot move at all). */
  to: Hex;
  /** Cells it moved. */
  steps: number;
  /** What stopped it before the full distance; undefined: it went all the way. */
  stop?: PushStop;
}

/** How many cells a push of `feet` is on a map where a cell is `feetPerHex` feet (a cell is never split). */
export const pushCells = (feet: number, feetPerHex: number): number => (feetPerHex > 0 ? Math.floor(feet / feetPerHex) : 0);

/** The cells of the straight line away from `pusher` through `target`, `n` of them, each next to the one before. */
export function lineAway(pusher: Hex, target: Hex, n: number): Hex[] {
  const a = hexToPixel(pusher.q, pusher.r, 1);
  const b = hexToPixel(target.q, target.r, 1);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!len || n <= 0) return [];
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const out: Hex[] = [];
  let prev = target;
  for (let i = 1; i <= n; i++) {
    const ideal = { x: b.x + ux * i * SQRT3, y: b.y + uy * i * SQRT3 };
    let cell = pixelToHex(ideal.x, ideal.y, 1);
    // in the directions between two cell directions the rounding may jump two cells: take the neighbour of the last cell nearest to the line
    if (distance(prev, cell) !== 1) {
      let best = Infinity;
      for (const c of neighbors(prev)) {
        const p = hexToPixel(c.q, c.r, 1);
        const d = Math.hypot(p.x - ideal.x, p.y - ideal.y);
        if (d < best) {
          best = d;
          cell = hexRound(c.q, c.r);
        }
      }
    }
    out.push(cell);
    prev = cell;
  }
  return out;
}

/**
 * Pushes `target` up to `n` cells straight away from `pusher`. `stopAt` says what is in a cell (undefined: free); the creature stops in the
 * last free cell before it.
 */
export function pushAway(pusher: Hex, target: Hex, n: number, stopAt: (q: number, r: number) => PushStop | undefined): PushResult {
  let to = target;
  let steps = 0;
  for (const cell of lineAway(pusher, target, n)) {
    const stop = stopAt(cell.q, cell.r);
    if (stop) return { to, steps, stop };
    to = cell;
    steps++;
  }
  return { to, steps };
}

const SIZE_ORDER = ['T', 'S', 'M', 'L', 'H', 'G'];

/** Is a creature of this size (T S M L H G; none known: Medium) small enough for a push that works on "Large or smaller" (no limit: anything)? */
export const pushableSize = (size: string | undefined, max: string | undefined): boolean =>
  !max || SIZE_ORDER.indexOf(size && SIZE_ORDER.includes(size) ? size : 'M') <= SIZE_ORDER.indexOf(max);
