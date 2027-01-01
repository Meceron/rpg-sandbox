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
  /** Cost of ENTERING the hex (`from`: the hex it is entered from); null = impassable. */
  cost: (q: number, r: number, from?: Hex) => number | null;
}

/** Binary min-heap on a numeric key (the open set of the path search: grids can have thousands of cells). */
class MinHeap<T> {
  private items: { k: number; v: T }[] = [];
  get size(): number {
    return this.items.length;
  }
  push(k: number, v: T): void {
    const a = this.items;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): { k: number; v: T } {
    const a = this.items;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Dijkstra from `start`: minimal cost per hex (within `budget`) and the hex each one was reached from. */
function search(start: Hex, budget: number, opts: ReachOptions, goal?: Hex): { best: Map<string, number>; from: Map<string, Hex> } {
  const best = new Map<string, number>([[hexKey(start.q, start.r), 0]]);
  const from = new Map<string, Hex>();
  const goalKey = goal ? hexKey(goal.q, goal.r) : null;
  const open = new MinHeap<Hex>();
  open.push(0, start);
  while (open.size) {
    const { k: c, v: h } = open.pop();
    const hk = hexKey(h.q, h.r);
    if (c > (best.get(hk) ?? Infinity)) continue;
    if (hk === goalKey) break; // the goal's cost is final once it is popped
    for (const n of neighbors(h)) {
      if (!opts.inBounds(n.q, n.r)) continue;
      const step = opts.cost(n.q, n.r, h);
      if (step === null) continue;
      const nc = c + step;
      if (nc > budget) continue;
      const key = hexKey(n.q, n.r);
      if (nc < (best.get(key) ?? Infinity)) {
        best.set(key, nc);
        from.set(key, h);
        open.push(nc, n);
      }
    }
  }
  return { best, from };
}

/** Dijkstra: every hex reachable within `budget` movement cost -> minimal cost. Start hex has cost 0. */
export function reachable(start: Hex, budget: number, opts: ReachOptions): Map<string, number> {
  return search(start, budget, opts).best;
}

/** The cheapest walk from `start` to `goal` within `budget`: its cost and the hexes along it (start excluded, goal included); null if there is none. */
export function findPath(start: Hex, goal: Hex, budget: number, opts: ReachOptions): { cost: number; path: Hex[] } | null {
  const { best, from } = search(start, budget, opts, goal);
  const goalKey = hexKey(goal.q, goal.r);
  const cost = best.get(goalKey);
  if (cost === undefined) return null;
  const path: Hex[] = [];
  for (let h = goal; hexKey(h.q, h.r) !== hexKey(start.q, start.r);) {
    path.unshift(h);
    h = from.get(hexKey(h.q, h.r))!;
  }
  return { cost, path };
}

// ---------- grid <-> picture geometry (battle maps drawn over a map image) ----------
// Unit geometry (hex corner radius = 1). The image is stretched over the bounding box of the whole grid.

export interface GridBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function gridBox(cols: number, rows: number): GridBox {
  return { minX: -SQRT3 / 2, minY: -1, width: SQRT3 * (cols + 0.5), height: 1.5 * rows + 0.5 };
}

/**
 * Where the picture lies when it is NOT stretched over the grid's box: its rectangle in unit geometry (hex corner radius = 1, the
 * centre of the top left hex = 0,0). Set for a picture with a hex grid of its own, so the two grids lie on each other.
 */
export interface PictureFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * The picture has flat-top hexes. The grid stays as it is everywhere in the game; it is the picture that lies on it turned a quarter to
   * the left (`w` and `h` are its sides as it lies there), and the screen turns the whole map back (see onScreen). So the rules, the
   * walls, the fog and the light know nothing of it.
   */
  turned?: true;
}

/** A point of the grid's geometry -> where the screen shows it, and back: a turned map is shown a quarter to the right. */
export const onScreen = (p: { x: number; y: number }, turned: boolean): { x: number; y: number } => (turned ? { x: -p.y, y: p.x } : p);
export const offScreen = (p: { x: number; y: number }, turned: boolean): { x: number; y: number } => (turned ? { x: p.y, y: -p.x } : p);

/** The size of a grid as its DM sees it: cells across x cells down. */
export const sizeOnScreen = (cols: number, rows: number, frame?: PictureFrame | null): string => (frame?.turned ? `${rows} × ${cols}` : `${cols} × ${rows}`);

/** A point of the picture (fractions of its width and height) in unit geometry, and back. */
export function framePoint(b: GridBox, turned: boolean, fx: number, fy: number): { x: number; y: number } {
  return turned ? { x: b.minX + fy * b.width, y: b.minY + (1 - fx) * b.height } : { x: b.minX + fx * b.width, y: b.minY + fy * b.height };
}
function frameFraction(b: GridBox, turned: boolean, p: { x: number; y: number }): { x: number; y: number } {
  const [u, v] = [(p.x - b.minX) / b.width, (p.y - b.minY) / b.height];
  return turned ? { x: 1 - v, y: u } : { x: u, y: v };
}

/** The rectangle of the picture under a grid: its own frame, or the grid's bounding box. */
export function pictureBox(cols: number, rows: number, frame?: PictureFrame | null): GridBox {
  return frame ? { minX: frame.x, minY: frame.y, width: frame.w, height: frame.h } : gridBox(cols, rows);
}

/** A frame from outside (a message, a file) -> a usable one, or undefined. */
export function cleanFrame(v: unknown): PictureFrame | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { x, y, w, h, turned } = v as Record<string, unknown>;
  const ok = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
  return ok(x, -1000, 1000) && ok(y, -1000, 1000) && ok(w, 1, 1000) && ok(h, 1, 1000) ? { x, y, w, h, ...(turned === true ? { turned } : {}) } : undefined;
}

/** Where a hex centre lies on the picture, as fractions (0..1) of its width and height. */
export function cellCenterFraction(cols: number, rows: number, q: number, r: number, frame?: PictureFrame | null): { x: number; y: number } {
  return frameFraction(pictureBox(cols, rows, frame), !!frame?.turned, hexToPixel(q, r, 1));
}

/** The hex under a point of the picture (fractions of width / height), clamped into the grid. */
export function fractionToCell(cols: number, rows: number, fx: number, fy: number, frame?: PictureFrame | null): Hex {
  const p = framePoint(pictureBox(cols, rows, frame), !!frame?.turned, fx, fy);
  const h = pixelToHex(p.x, p.y, 1);
  const { col, row } = axialToOffset(h.q, h.r);
  return offsetToAxial(Math.min(cols - 1, Math.max(0, col)), Math.min(rows - 1, Math.max(0, row)));
}

/** The biggest grid a battle map may have (the server clamps to it). */
// 150 x 150 = 22 500 cells: the grid is drawn as a few big paths and sent as compact text rows (see BattleView.terrainRows).
export const GRID_LIMITS = { minCols: 4, minRows: 4, maxCols: 150, maxRows: 150 } as const;

/**
 * The grid (columns and rows) that fits a picture's aspect ratio, as close to `rows` rows as the limits allow: when the
 * picture is so wide that `rows` rows would need more than the maximum columns, the rows shrink instead (the server would
 * otherwise clamp the columns silently and the grid would no longer match the picture).
 */
export function fitGrid(aspect: number, rows: number): { cols: number; rows: number } {
  let r = Math.min(GRID_LIMITS.maxRows, Math.max(GRID_LIMITS.minRows, Math.round(rows)));
  let cols = fitCols(aspect, r);
  while (cols > GRID_LIMITS.maxCols && r > GRID_LIMITS.minRows) cols = fitCols(aspect, --r);
  return { cols: Math.min(GRID_LIMITS.maxCols, cols), rows: r };
}

/** Number of columns that makes the grid's bounding box match a picture's aspect ratio (width / height) for a given row count. */
export function fitCols(aspect: number, rows: number): number {
  return Math.max(4, Math.round((aspect * (1.5 * rows + 0.5)) / SQRT3 - 0.5));
}
