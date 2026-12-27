// Cover (5e): what stands between an attacker (or the point a spell's effect comes from) and its target. A creature in the way gives half
// cover (+2 AC and Dexterity saves), a wall or a closed door that blocks one side of the line three-quarters cover (+5), a wall on both
// sides total cover (no target). On the hex grid two lines are drawn between the two centres, one nudged to each side of the cells' edges:
// a line along an edge touches the cells on both sides of it, so a wall corner covers only one of them.
import { sightBlocked, type ThinWall } from './walls';
import { distance, hexRound, type Hex } from './hex';

/** The cover the DM marks on a token by hand (a low wall, a tree, an arrow slit ...). */
export type CoverMark = 'half' | 'three' | 'total';
export const COVER_MARKS: CoverMark[] = ['half', 'three', 'total'];
export const COVER_NAMES: Record<CoverMark, string> = { half: 'félfedezék (+2)', three: 'háromnegyed fedezék (+5)', total: 'teljes fedezék' };
/** What a cover adds to the AC and the Dexterity saves. */
export const COVER_BONUS: Record<CoverMark, number> = { half: 2, three: 5, total: 0 };

export interface CoverMap {
  /** Blocks the line (a wall, a closed door). */
  solid: (q: number, r: number) => boolean;
  /** Thin walls between the cells: one across the way is total cover (they give no partial one). */
  walls?: ThinWall[];
  /** A creature stands here (neither end of the line). */
  creature: (q: number, r: number) => boolean;
}

/** The cells strictly between two hexes on the line nudged to one side (`side` = 1 or -1). */
function between(a: Hex, b: Hex, side: number): Hex[] {
  const n = distance(a, b);
  const out: Hex[] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    out.push(hexRound(a.q + (b.q - a.q) * t + side * 1e-6, a.r + (b.r - a.r) * t + side * 2e-6));
  }
  return out;
}

/** The cover of `to` against something at `from`, read from the map: null when nothing is in the way. */
export function coverBetween(from: Hex, to: Hex, map: CoverMap): CoverMark | null {
  if (sightBlocked(map.walls, from, to)) return 'total';
  const lines = [between(from, to, 1), between(from, to, -1)];
  const walled = lines.map((cells) => cells.some((c) => map.solid(c.q, c.r)));
  if (walled[0] && walled[1]) return 'total';
  if (walled[0] || walled[1]) return 'three';
  return lines.some((cells) => cells.some((c) => map.creature(c.q, c.r))) ? 'half' : null;
}

/** The better of two covers (the map's and the DM's mark). */
export function strongerCover(a: CoverMark | null | undefined, b: CoverMark | null | undefined): CoverMark | null {
  const rank = (c: CoverMark | null | undefined) => (c ? COVER_MARKS.indexOf(c) + 1 : 0);
  return rank(a) >= rank(b) ? (a ?? null) : (b ?? null);
}

export const cleanCover = (v: unknown): CoverMark | undefined => (COVER_MARKS.includes(v as CoverMark) ? (v as CoverMark) : undefined);
