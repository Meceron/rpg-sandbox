// Thin walls: straight pieces that stand BETWEEN the cells (a wall cell takes a whole hex, which a small house has no room for). They lie
// anywhere on the map, so they fit the picture under it. A step or a line of sight goes from the centre of a cell to the centre of another:
// what it crosses is in its way.
import { framePoint, hexKey, hexToPixel, inBounds, neighbors, pixelToHex, type Hex, type PictureFrame, SQRT3 } from './hex';

export const THIN_KINDS = ['wall', 'window', 'door', 'opendoor', 'lockeddoor'] as const;
export type ThinKind = (typeof THIN_KINDS)[number];
export const THIN_NAMES: Record<ThinKind, string> = {
  wall: 'Fal',
  window: 'Ablak, korlát (átlátni rajta)',
  door: 'Ajtó',
  opendoor: 'Nyitott ajtó',
  lockeddoor: 'Bezárt ajtó',
};

/** A piece of wall or a door, in unit geometry (hex corner radius = 1, the centre of the top left hex = 0,0). */
export interface ThinWall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: ThinKind;
}

export const THIN_LIMITS = { walls: 1500, coordinate: 1000 } as const;

export const isThinDoor = (k: ThinKind): boolean => k === 'door' || k === 'opendoor' || k === 'lockeddoor';
/** Nobody walks through it (a closed door opens for who walks). */
const stops = (k: ThinKind) => k === 'wall' || k === 'window' || k === 'lockeddoor';
/** Nothing is seen (or cast) through it. */
const hides = (k: ThinKind) => k === 'wall' || k === 'door' || k === 'lockeddoor';

interface Point {
  x: number;
  y: number;
}

/** Walls meet at their ends, a hair apart after rounding: each counts a little longer than it is, so nothing slips through a corner. */
const JOINT = 0.03;

/** Does the way from a to b cross the wall? */
function crosses(a: Point, b: Point, w: ThinWall): boolean {
  const wx = w.x2 - w.x1;
  const wy = w.y2 - w.y1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const det = dx * wy - dy * wx;
  if (Math.abs(det) < 1e-12) return false; // along the wall
  const t = ((w.x1 - a.x) * wy - (w.y1 - a.y) * wx) / det; // where on the way
  const u = ((w.x1 - a.x) * dy - (w.y1 - a.y) * dx) / det; // where on the wall
  const slack = JOINT / Math.max(1e-6, Math.hypot(wx, wy));
  // a centre exactly on a wall belongs to one side only: the way away from it is open, the way to it is not
  return t > 1e-9 && t <= 1 + 1e-9 && u >= -slack && u <= 1 + slack;
}

const centre = (h: Hex): Point => hexToPixel(h.q, h.r, 1);

// The lists are never changed in place (an edit makes a new one), so what is worked out from one can be kept with it.
const steps = new WeakMap<readonly ThinWall[], Map<string, ThinWall[]>>();
const stepKey = (a: Hex, b: Hex) => `${a.q},${a.r}>${b.q},${b.r}`;

/** The walls between neighbouring cells, by step. */
function stepsOf(walls: readonly ThinWall[]): Map<string, ThinWall[]> {
  const known = steps.get(walls);
  if (known) return known;
  const out = new Map<string, ThinWall[]>();
  for (const w of walls) {
    const near = new Map<string, Hex>();
    const n = Math.ceil(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / 0.5) + 1;
    for (let i = 0; i <= n; i++) {
      const h = pixelToHex(w.x1 + ((w.x2 - w.x1) * i) / n, w.y1 + ((w.y2 - w.y1) * i) / n, 1);
      for (const c of [h, ...neighbors(h)]) near.set(hexKey(c.q, c.r), c);
    }
    for (const a of near.values())
      for (const b of neighbors(a)) {
        if (!crosses(centre(a), centre(b), w)) continue;
        const k = stepKey(a, b);
        const list = out.get(k);
        if (list) list.push(w);
        else out.set(k, [w]);
      }
  }
  steps.set(walls, out);
  return out;
}

/** The thin walls and doors a step to a neighbouring cell goes through. */
export const wallsOnStep = (walls: readonly ThinWall[] | undefined, a: Hex, b: Hex): ThinWall[] =>
  walls?.length ? (stepsOf(walls).get(stepKey(a, b)) ?? []) : [];

/** Is a step to a neighbouring cell closed? */
export const stepBlocked = (walls: readonly ThinWall[] | undefined, a: Hex, b: Hex): boolean => wallsOnStep(walls, a, b).some((w) => stops(w.kind));

/** Is something that hides between the centres of two cells? */
export function sightBlocked(walls: readonly ThinWall[] | undefined, a: Hex, b: Hex): boolean {
  if (!walls?.length || (a.q === b.q && a.r === b.r)) return false;
  const from = centre(a);
  const to = centre(b);
  return walls.some((w) => hides(w.kind) && crosses(from, to, w));
}

/** Does something that hides stand between two points (unit geometry)? */
export const wallBetween = (walls: readonly ThinWall[], a: Point, b: Point): boolean => walls.some((w) => hides(w.kind) && crosses(a, b, w));

/** The walls that hide something from a place, within a distance (in cells): what a look all around has to check. */
export function hidingAround(walls: readonly ThinWall[] | undefined, at: Hex, cells: number): ThinWall[] {
  if (!walls) return [];
  const c = centre(at);
  return walls.filter((w) => hides(w.kind) && awayFrom(w, c) <= cells * SQRT3);
}

/** The distance of a point from a wall. */
function awayFrom(w: ThinWall, p: Point): number {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const t = Math.min(1, Math.max(0, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
  return Math.hypot(p.x - w.x1 - t * dx, p.y - w.y1 - t * dy);
}

/** Can a creature on the cell reach the door? It stands at it, on either side: a wall on the middles of one row is a whole row (1.5) from the next. */
export const atThinWall = (w: ThinWall, h: Hex): boolean => awayFrom(w, centre(h)) <= 1.5;

/** The cells along a wall, both sides. */
export function cellsAlong(w: ThinWall, cols: number, rows: number): Hex[] {
  const out = new Map<string, Hex>();
  const n = Math.ceil(Math.hypot(w.x2 - w.x1, w.y2 - w.y1)) + 1;
  for (let i = 0; i <= n; i++) {
    const h = pixelToHex(w.x1 + ((w.x2 - w.x1) * i) / n, w.y1 + ((w.y2 - w.y1) * i) / n, 1);
    for (const c of [h, ...neighbors(h)]) if (inBounds(cols, rows, c.q, c.r) && atThinWall(w, c)) out.set(hexKey(c.q, c.r), c);
  }
  return [...out.values()];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Walls from outside (a message, a file): only whole, finite pieces of a known kind, with ids of their own. */
export function cleanWalls(input: unknown): ThinWall[] {
  if (!Array.isArray(input)) return [];
  const out: ThinWall[] = [];
  const used = new Set<string>();
  for (const v of input.slice(0, THIN_LIMITS.walls)) {
    const w = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const at = [w.x1, w.y1, w.x2, w.y2];
    if (!at.every((n): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= THIN_LIMITS.coordinate)) continue;
    if (!THIN_KINDS.includes(w.kind as ThinKind)) continue;
    const [x1, y1, x2, y2] = at.map(round);
    if (Math.hypot(x2 - x1, y2 - y1) < 0.05) continue;
    let id = typeof w.id === 'string' && /^\w{1,12}$/.test(w.id) ? w.id : '';
    for (let n = out.length + 1; !id || used.has(id); n++) id = `w${n}`;
    used.add(id);
    out.push({ id, x1, y1, x2, y2, kind: w.kind as ThinKind });
  }
  return out;
}

// ---------- Universal VTT files (.dd2vtt, .uvtt, .df2vtt) ----------

export interface UvttMap {
  /** Size in squares; one square is as wide as one hex. */
  width: number;
  height: number;
  /** Pixels of the picture per square. */
  pixels: number;
  /** The corner of the picture, in squares. */
  origin: Point;
  /** The picture, base64. */
  image: string;
  /** In squares. */
  walls: { a: Point; b: Point; kind: ThinKind }[];
  /** In squares; `range` = how far it shines. */
  lights: { x: number; y: number; range: number }[];
}

const point = (v: unknown): Point | null => {
  const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
};

/** Read a Universal VTT file. Throws (with a message for the DM) when it is not one. */
export function readUvtt(text: string): UvttMap {
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch {
    throw new Error('Ez nem Universal VTT fájl.');
  }
  const res = (doc?.resolution ?? {}) as Record<string, unknown>;
  const size = point(res.map_size);
  const pixels = Number(res.pixels_per_grid);
  if (!size || size.x <= 0 || size.y <= 0 || !(pixels > 0)) throw new Error('Ez nem Universal VTT fájl (nincs benne a térkép mérete).');
  if (typeof doc.image !== 'string' || !doc.image) throw new Error('A fájlban nincs kép.');
  const walls: UvttMap['walls'] = [];
  for (const key of ['line_of_sight', 'objects_line_of_sight'])
    for (const line of Array.isArray(doc[key]) ? (doc[key] as unknown[]) : []) {
      const points = (Array.isArray(line) ? line : []).map(point);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        if (a && b) walls.push({ a, b, kind: 'wall' });
      }
    }
  for (const p of Array.isArray(doc.portals) ? (doc.portals as Record<string, unknown>[]) : []) {
    const [a, b] = (Array.isArray(p?.bounds) ? p.bounds : []).map(point);
    if (a && b) walls.push({ a, b, kind: p.closed ? 'door' : 'opendoor' });
  }
  const lights: UvttMap['lights'] = [];
  for (const l of Array.isArray(doc.lights) ? (doc.lights as Record<string, unknown>[]) : []) {
    const at = point(l?.position);
    const range = Number(l?.range);
    if (at && range > 0 && Number.isFinite(range) && !(Number(l.intensity ?? 1) <= 0)) lights.push({ ...at, range });
  }
  return { width: size.x, height: size.y, pixels, origin: point(res.map_origin) ?? { x: 0, y: 0 }, image: doc.image, walls, lights };
}

/** Where a point of the file (in its squares) is on the game's grid, and how big a square is there. */
export function uvttPlace(map: UvttMap, frame: PictureFrame): { square: number; put: (p: Point) => Point } {
  const box = { minX: frame.x, minY: frame.y, width: frame.w, height: frame.h };
  return {
    square: (frame.turned ? frame.h : frame.w) / map.width,
    put: (p) => framePoint(box, !!frame.turned, (p.x - map.origin.x) / map.width, (p.y - map.origin.y) / map.height),
  };
}

/** The walls of the file on the game's grid: those that stand between two cells of it (the rim of the map stops nobody). */
export function uvttWalls(map: UvttMap, cols: number, rows: number, frame: PictureFrame): ThinWall[] {
  const { square: k, put } = uvttPlace(map, frame);
  const all = cleanWalls(
    map.walls.map(({ a, b, kind }) => {
      const [p, q] = [put(a), put(b)];
      return { x1: p.x, y1: p.y, x2: q.x, y2: q.y, kind };
    }),
  );
  // A thing that hangs on a wall is a piece of its own a hand's breadth beside it: a cell whose centre falls between the two would be shut
  // off on both sides. The longer wall is enough.
  const length = (w: ThinWall) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const beside = (w: ThinWall, o: ThinWall) =>
    o.kind === 'wall' && length(o) > length(w) && awayFrom(o, { x: w.x1, y: w.y1 }) < 0.15 * k && awayFrom(o, { x: w.x2, y: w.y2 }) < 0.15 * k;
  return all.filter((w) => {
    if (w.kind === 'wall' && all.some((o) => beside(w, o))) return false;
    const cells = cellsAlong(w, cols, rows);
    return cells.some((c) => cells.some((d) => wallsOnStep([w], c, d).length));
  });
}
