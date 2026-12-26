// Line of sight and "fog of war" (discovery) on the hex grid: what the party's tokens can see, and what they have seen.
import { hidingAround, sightBlocked, type ThinWall } from './walls';
import { type Hex, distance, hexKey, hexRound, hexToPixel, offsetToAxial } from './hex';

export const FOG_LIMITS = { minFt: 5, maxFt: 300, defaultFt: 60 };

// ---- facing: which way a hero looks, and how wide its field of view is ----

/** The field of view in degrees. 360 = sees all around: no facing at all (the default; the DM sets a narrower one per map). */
export const VISION_ARCS = [360, 180, 120] as const;
export type VisionArc = (typeof VISION_ARCS)[number];

/** Any number the DM sends -> one of the three arcs (anything else means "sees all around"). */
export const cleanArc = (v: unknown): VisionArc => ((VISION_ARCS as readonly unknown[]).includes(v) ? (v as VisionArc) : 360);

/** A facing is one of the six hex directions: an index into DIRECTIONS (0 = east, then counter-clockwise on the screen: 1 = north-east ...). */
export const FACINGS = 6;

export const cleanFacing = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) ? ((n % FACINGS) + FACINGS) % FACINGS : fallback;
};

/** The facing `steps` turns clockwise (negative = counter-clockwise). */
export const turnedFacing = (facing: number, steps: number): number => cleanFacing(facing - steps);

/** The screen angle of a facing in degrees, clockwise from east (the y axis points down on the screen): what an arrow is rotated by. */
export const facingAngle = (facing: number): number => ((FACINGS - cleanFacing(facing)) % FACINGS) * 60;

/** The facing that looks from `a` towards `b` (the nearest of the six directions). */
export function facingToward(a: Hex, b: Hex, fallback = 0): number {
  const pa = hexToPixel(a.q, a.r, 1);
  const pb = hexToPixel(b.q, b.r, 1);
  if (pa.x === pb.x && pa.y === pb.y) return fallback;
  const deg = (Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180) / Math.PI; // clockwise from east on the screen
  const clockwise = Math.round((((deg % 360) + 360) % 360) / 60) % FACINGS;
  return cleanFacing(-clockwise);
}

/** Is `target` inside the field of view of a creature on `origin` that looks the way `facing` says? The edge of the cone counts as inside; the origin always does. */
export function inArc(origin: Hex, target: Hex, facing: number, arc: number): boolean {
  if (arc >= 360 || (origin.q === target.q && origin.r === target.r)) return true;
  const a = hexToPixel(origin.q, origin.r, 1);
  const b = hexToPixel(target.q, target.r, 1);
  const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const off = Math.abs(((((deg - facingAngle(facing)) % 360) + 540) % 360) - 180);
  return off <= arc / 2 + 1e-6;
}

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
  /** Thin walls between the cells. */
  walls?: ThinWall[];
}

/**
 * Every hex within `radius` hexes of `origin` that has a clear line of sight (the origin always, blockers at the edge included).
 * With `look` only the cone the creature faces counts (a facing and the field of view in degrees); without it, it sees all around.
 */
export function visibleFrom(origin: Hex, radius: number, opts: SightOptions, look?: { facing: number; arc: number }): Set<string> {
  const seen = new Set<string>([hexKey(origin.q, origin.r)]);
  const thin = hidingAround(opts.walls, origin, radius);
  for (let dq = -radius; dq <= radius; dq++) {
    for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) {
      const target = { q: origin.q + dq, r: origin.r + dr };
      if (!opts.inBounds(target.q, target.r)) continue;
      if (look && !inArc(origin, target, look.facing, look.arc)) continue;
      if (sightBlocked(thin, origin, target)) continue;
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
