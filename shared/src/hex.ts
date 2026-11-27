// Hex math (axial coordinates, "pointy-top" layout, odd-r offset for the rectangular grid).
// Reference: redblobgames.com/grids/hexagons

export interface Hex {
  q: number;
  r: number;
}

export const SQRT3 = Math.sqrt(3);

export const hexKey = (q: number, r: number): string => `${q},${r}`;

export function parseKey(key: string): Hex {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

/** Rectangular grid (col,row) -> axial. Rows are shifted by odd-r. */
export function offsetToAxial(col: number, row: number): Hex {
  return { q: col - (row - (row & 1)) / 2, r: row };
}

export function axialToOffset(q: number, r: number): { col: number; row: number } {
  return { col: q + (r - (r & 1)) / 2, row: r };
}

export function inBounds(cols: number, rows: number, q: number, r: number): boolean {
  if (!Number.isInteger(q) || !Number.isInteger(r)) return false;
  const { col, row } = axialToOffset(q, r);
  return col >= 0 && col < cols && row >= 0 && row < rows;
}

export function distance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dq + dr) + Math.abs(dr)) / 2;
}

export const DIRECTIONS: Hex[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export function neighbors(h: Hex): Hex[] {
  return DIRECTIONS.map((d) => ({ q: h.q + d.q, r: h.r + d.r }));
}

export function hexToPixel(q: number, r: number, size: number): { x: number; y: number } {
  return { x: size * SQRT3 * (q + r / 2), y: size * 1.5 * r };
}

export function pixelToHex(x: number, y: number, size: number): Hex {
  const q = ((SQRT3 / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  return hexRound(q, r);
}

export function hexRound(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq + 0, r: rr + 0 }; // "+ 0" normalizes -0
}

/** SVG polygon points for one pointy-top hex centered at (cx, cy). */
export function hexCorners(cx: number, cy: number, size: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + size * Math.cos(angle)).toFixed(2)},${(cy + size * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export interface ReachOptions {
  inBounds: (q: number, r: number) => boolean;
  /** Cost of ENTERING the hex; null = impassable. */
  cost: (q: number, r: number) => number | null;
}

/** Dijkstra: every hex reachable within `budget` movement cost -> minimal cost. Start hex has cost 0. */
export function reachable(start: Hex, budget: number, opts: ReachOptions): Map<string, number> {
  const best = new Map<string, number>([[hexKey(start.q, start.r), 0]]);
  const open: { h: Hex; c: number }[] = [{ h: start, c: 0 }];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].c < open[bi].c) bi = i;
    const { h, c } = open.splice(bi, 1)[0];
    if (c > (best.get(hexKey(h.q, h.r)) ?? Infinity)) continue;
    for (const n of neighbors(h)) {
      if (!opts.inBounds(n.q, n.r)) continue;
      const step = opts.cost(n.q, n.r);
      if (step === null) continue;
      const nc = c + step;
      if (nc > budget) continue;
      const k = hexKey(n.q, n.r);
      if (nc < (best.get(k) ?? Infinity)) {
        best.set(k, nc);
        open.push({ h: n, c: nc });
      }
    }
  }
  return best;
}
