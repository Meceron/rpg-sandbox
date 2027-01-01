// The other floors of a generated building: a cellar, one or two floors above. Everything that happens on a battle map happens on
// one grid, so the floors lie on the same map too, but outside of the landscape: in a dark strip along its edge (layOut in areas.ts),
// and stairs (a pair of pieces of furniture with the same `link`) join them to the building. Fights, fog, light and furniture work
// on every floor without knowing of floors, and the ground around the building stays free.
//
// Like the ground floor, a floor is a plan made from its size, the stairs and a seed; the recipe only stores where it lies.
import {
  buildingById,
  keepDepth,
  mainBlock,
  planBuilding,
  sideways,
  type BuildingForm,
  type BuildingKind,
  type BuildingPlan,
  type FloorKind,
  type Prop,
  type PropKind,
} from './buildings';
import { hash2 } from './noise';

/** Below the ground (-1), above it (1, 2). */
export type Level = -1 | 1 | 2;

/** A floor of a building in the recipe: the top left cell of its frame. */
export interface GenFloor {
  level: Level;
  col: number;
  row: number;
}

/** The floors a building can have, and what they are called. */
const LEVELS: Record<BuildingKind, Partial<Record<Level, string>>> = {
  house: { [-1]: 'Pince', 1: 'Emelet' },
  inn: { [-1]: 'Pince', 1: 'Emelet', 2: '2. emelet' },
  shop: { [-1]: 'Pince', 1: 'Emelet' },
  smithy: { [-1]: 'Pince', 1: 'Emelet' },
  market: {},
  temple: { [-1]: 'Kripta' },
  castle: { [-1]: 'Tömlöc', 1: 'Lakótorony emelete' },
};
const ORDER: Level[] = [-1, 1, 2];

export const levelsOf = (kind: string): { level: Level; name: string }[] => {
  const names = buildingById(kind) ? LEVELS[kind as BuildingKind] : {};
  return ORDER.flatMap((level) => (names[level] ? [{ level, name: names[level] }] : []));
};
/** The floor one comes from to this one: the second floor from the first, the others from the ground (0). */
const below = (level: Level): Level | 0 => (level === 2 ? 1 : 0);

type Size = { w: number; h: number };
export type Rect = Size & { col: number; row: number };

/** The part of a building that has other floors, counted from its corner: all of it, of a castle the keep, none of the wings. (Not for a door to the east or west.) */
function core(kind: BuildingKind, { w, h }: Size, { flip, shape }: BuildingForm): Rect {
  if (kind !== 'castle') {
    const main = mainBlock(kind, w, h, shape);
    return flip ? { ...main, row: h - main.h } : main;
  }
  const deep = keepDepth(h) + 1;
  return { col: 5, row: flip ? h - deep : 0, w: w - 10, h: deep };
}

/** The size of a floor with its frame. */
export function floorFrame({ kind, w, h, door, shape }: BuildingForm & Size & { kind: string }): Size {
  const c = core(kind as BuildingKind, door ? { w: h, h: w } : { w, h }, { shape });
  return door ? { w: c.h + 2, h: c.w + 2 } : { w: c.w + 2, h: c.h + 2 };
}

/** The floors of an area cleaned up: known ones, each once, in order, none without the one below it. (Only a place in the map's strip counts, see areaLayout.) */
export function fitFloors(kind: string, input: unknown): GenFloor[] {
  if (!Array.isArray(input)) return [];
  const out: GenFloor[] = [];
  for (const { level } of levelsOf(kind)) {
    const f = input.find((x) => x && typeof x === 'object' && x.level === level) as GenFloor | undefined;
    if (!f || !Number.isInteger(f.col) || !Number.isInteger(f.row)) continue;
    if (below(level) && !out.some((x) => x.level === below(level))) continue;
    out.push({ level, col: f.col, row: f.row });
  }
  return out;
}

/** A building with a floor put on or taken off (the second goes with the first); its place comes from layOut. */
export function switchFloor<T extends { kind: string; floors?: GenFloor[] }>(a: T, level: Level): T {
  const { floors = [], ...rest } = a;
  const next = floors.some((f) => f.level === level) ? floors.filter((f) => f.level !== level) : [...floors, { level, col: 0, row: 0 }];
  const fit = fitFloors(a.kind, next);
  return { ...rest, ...(fit.length ? { floors: fit } : {}) } as T;
}

/** Does the rectangle `a` lie inside `b`? */
export const within = (a: Rect, b: Rect): boolean => a.col >= b.col && a.row >= b.row && a.col + a.w <= b.col + b.w && a.row + a.h <= b.row + b.h;

/**
 * The floors side by side in a strip `long` cells long: row after row, each on the first row that has room for it. The answer: where each
 * lies along the strip and how deep in it, and the depth of the strip; null when one is longer than the strip.
 */
export function packFloors(frames: Size[], long: number): { spots: { at: number; deep: number }[]; deep: number } | null {
  if (frames.some((f) => f.w > long)) return null;
  const spots = frames.map(() => ({ at: 0, deep: 0 }));
  const lines: { used: number; deep: number; h: number }[] = [];
  let deep = 0;
  // the deepest first, so the rows are filled well; those of the same depth (the floors of one building) stay side by side
  const order = frames.map((_, i) => i).sort((a, b) => frames[b].h - frames[a].h || a - b);
  for (const i of order) {
    const { w, h } = frames[i];
    let line = lines.find((l) => l.used + w <= long);
    if (!line) {
      lines.push((line = { used: 0, deep, h }));
      deep += h;
    }
    spots[i] = { at: line.used, deep: line.deep };
    line.used += w;
  }
  return { spots, deep };
}

type Cell = { col: number; row: number };

/** Free cells for `n` stairs in a plan: by a wall, best in a corner, away from the doors, in its biggest room, not on top of furniture. */
function stairCells(plan: BuildingPlan, within: Rect, n: number): Cell[] {
  const { w, h, cells } = plan;
  const at = (c: number, r: number): string => (c < 0 || r < 0 || c >= w || r >= h ? '#' : cells[r * w + c]);
  const inside = (c: number, r: number): boolean => c > within.col && r > within.row && c < within.col + within.w - 1 && r < within.row + within.h - 1;
  // the rooms: floor joined without passing a door
  const room = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (room[s] !== -1 || cells[s] !== '.' || !inside(s % w, Math.floor(s / w))) continue;
    const cellsOf = [s];
    room[s] = sizes.length;
    for (const i of cellsOf)
      for (const [dc, dr] of SIDES) {
        const [c, r] = [(i % w) + dc, Math.floor(i / w) + dr];
        if (!inside(c, r) || at(c, r) !== '.' || room[r * w + c] !== -1) continue;
        room[r * w + c] = sizes.length;
        cellsOf.push(r * w + c);
      }
    sizes.push(cellsOf.length);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  const props = new Map(plan.props.map((p) => [p.row * w + p.col, p.kind]));
  const out: Cell[] = [];
  while (out.length < n) {
    let best: Cell | null = null;
    let least = Infinity;
    for (let row = 1; row < h - 1; row++)
      for (let col = 1; col < w - 1; col++) {
        if (at(col, row) !== '.' || !inside(col, row) || out.some((o) => o.col === col && o.row === row)) continue;
        const prop = props.get(row * w + col);
        const walls = SIDES.filter(([dc, dr]) => at(col + dc, row + dr) === '#').length;
        const door = AROUND.some(([dc, dr]) => at(col + dc, row + dr) === '+');
        const crowd = out.length ? 12 / Math.max(1, Math.abs(out[0].col - col) + Math.abs(out[0].row - row)) : 0; // the two ways apart
        const cost =
          (prop ? (prop === 'rug' ? 12 : prop === 'hearth' ? 90 : 40) : 0) +
          (room[row * w + col] === main ? 0 : 60) +
          (door ? 20 : 0) +
          [10, 2, 0, 6, 9][walls] +
          crowd;
        if (cost < least) {
          least = cost;
          best = { col, row };
        }
      }
    if (!best) break;
    out.push(best);
  }
  return out;
}
const SIDES = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
const AROUND = [...SIDES, [-1, -1], [1, -1], [-1, 1], [1, 1]];

type Use = 'bed' | 'study' | 'store' | 'cell';

/** A floor being drawn: all of it open, walled around. */
class Sheet {
  readonly cells: string[];
  readonly props: Prop[] = [];
  constructor(
    readonly w: number,
    readonly h: number,
    /** Nothing may be built or put here. */
    readonly keep: Cell[],
  ) {
    this.cells = Array.from({ length: w * h }, (_, i) => (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1 ? '#' : '.'));
  }
  at(c: number, r: number): string {
    return this.cells[r * this.w + c] ?? '#';
  }
  set(c: number, r: number, ch: string): void {
    if (!this.keep.some((k) => k.col === c && k.row === r)) this.cells[r * this.w + c] = ch;
  }
  /** Furniture on free floor, never before a door. */
  put(kind: PropKind, c: number, r: number): void {
    if (this.at(c, r) !== '.' || this.keep.some((k) => k.col === c && k.row === r) || this.props.some((p) => p.col === c && p.row === r)) return;
    if (kind !== 'rug' && kind !== 'candle' && SIDES.some(([dc, dr]) => this.at(c + dc, r + dr) === '+')) return;
    this.props.push({ kind, col: c, row: r, rot: 0 });
  }
}

/** What stands in a room (its floor, corner to corner), the door in the wall below or above it. */
function furnish(s: Sheet, use: Use, c0: number, r0: number, c1: number, r1: number, doorBelow: boolean, seed: number): void {
  const back = doorBelow ? r0 : r1;
  const front = doorBelow ? r1 : r0;
  if (use === 'cell') return s.put('bed', c0, back);
  if (use === 'store') {
    for (let c = c0; c <= c1; c++) if (hash2(c, back, seed) < 0.8) s.put(hash2(c, back, seed + 1) < 0.5 ? 'crate' : 'barrel', c, back);
    if (c1 > c0 && front !== back) s.put('shelf', c1, front);
    return;
  }
  if (use === 'study') {
    for (let c = c0; c <= c1; c++) s.put('shelf', c, back);
    s.put('candle', c0, front);
    if (r1 - r0 >= 2) s.put('table', Math.floor((c0 + c1) / 2), Math.floor((r0 + r1) / 2));
    return;
  }
  s.put('bed', c0, back);
  if (c1 - c0 >= 3) s.put('bed', c1, back);
  else if (c1 > c0) s.put('crate', c1, back);
}

/** Rooms along a passage. The stairs stand in the passage, or in a small hall open to it. */
function roomed(s: Sheet, stairs: Cell[], uses: Use[], seed: number): void {
  const { w, h } = s;
  const inner = h - 2;
  const low = h - 2;
  if (inner < 5) {
    // too shallow for a passage: the stairs' half and a room beside it
    const right = stairs.every((k) => k.col < w / 2);
    const wall = right ? Math.max(3, ...stairs.map((k) => k.col + 1)) : Math.min(w - 4, ...stairs.map((k) => k.col - 1));
    const [c0, c1] = right ? [wall + 1, w - 2] : [1, wall - 1];
    if (c1 - c0 < 1 || stairs.some((k) => k.col >= c0 && k.col <= c1)) return s.put('bed', stairs[0].col === 1 ? w - 2 : 1, stairs[0].row === 1 ? low : 1);
    for (let r = 1; r <= low; r++) s.set(wall, r, '#');
    s.set(wall, Math.floor((1 + low) / 2), '+');
    furnish(s, uses[0], c0, 1, c1, low, true, seed);
    return;
  }
  // rooms above the passage, below it too when there is space
  const both = inner >= 8;
  const wide = both ? (inner >= 9 ? 2 : 1) : Math.max(1, inner - 1 - Math.min(3, inner - 3));
  const upper = both ? Math.ceil((inner - 2 - wide) / 2) : inner - 1 - wide;
  const top = 1 + upper; // the wall above the passage
  const bottom = both ? top + wide + 1 : h - 1; // and below it
  let made = 0;
  for (const above of both ? [true, false] : [true]) {
    const wall = above ? top : bottom;
    const [r0, r1] = above ? [1, top - 1] : [bottom + 1, low];
    // a hall where the stairs are among the rooms
    const halls = stairs.filter((k) => (above ? k.row <= wall : k.row >= wall)).map((k) => (k.col + 1 <= w - 2 ? [k.col, k.col + 1] : [k.col - 1, k.col]));
    const open = new Set(halls.flat());
    for (let c = 1; c <= w - 2; c++) if (!open.has(c)) s.set(c, wall, '#');
    // what is left between the halls is cut into rooms
    let from = 1;
    for (let c = 1; c <= w - 1; c++) {
      if (c < w - 1 && !open.has(c)) continue;
      const left = from > 1 ? from + 1 : from; // a wall beside a hall
      const right = c < w - 1 ? c - 2 : c - 1;
      if (right - left >= 1) {
        for (const x of [left - 1, right + 1]) if (x > 0 && x < w - 1) for (let r = r0; r <= r1; r++) s.set(x, r, '#');
        const n = Math.max(1, Math.round((right - left + 2) / 4.5));
        const edge = (k: number): number => left - 1 + Math.round((k * (right - left + 2)) / n);
        for (let k = 0; k < n; k++) {
          const [c0, c1] = [edge(k) + 1, edge(k + 1) - 1];
          if (k) for (let r = r0; r <= r1; r++) s.set(edge(k), r, '#');
          s.set(Math.floor((c0 + c1) / 2), wall, '+');
          furnish(s, uses[made % uses.length], c0, r0, c1, r1, above, seed + made);
          made++;
        }
      } else for (let x = from; x < c; x++) s.set(x, wall, '.'); // a useless strip belongs to the hall
      from = c + 1;
    }
  }
  // a light and something to sit at in the passage
  const mid = top + 1 + Math.floor((wide - 1) / 2);
  s.put('candle', stairs[0].col < w / 2 ? w - 2 : 1, mid);
  if (wide >= 3) s.put('table', Math.floor(w / 2), mid);
}

/** One vault under the house: pillars in a big one, goods along the walls. */
function vault(s: Sheet, seed: number): void {
  const { w, h } = s;
  if (w >= 9 && h >= 9) for (let r = 3; r < h - 3; r += 3) for (let c = 3; c < w - 3; c += 4) s.set(c, r, '#');
  const goods: PropKind[] = ['barrel', 'barrel', 'crate', 'crate', 'shelf'];
  for (let r = 1; r < h - 1; r++)
    for (let c = 1; c < w - 1; c++) {
      const edge = r === 1 || r === h - 2 || c === 1 || c === w - 2;
      if (edge && hash2(c, r, seed) < 0.55) s.put(goods[Math.floor(hash2(c, r, seed + 1) * goods.length)], c, r);
    }
  s.put('candle', Math.floor(w / 2), Math.floor(h / 2));
}

/** The crypt under a temple: an altar at the far end, candles beside it, two rows of pillars. */
function crypt(s: Sheet, stairs: Cell[]): void {
  const { w, h } = s;
  const north = stairs[0].row > h / 2;
  const row = (r: number): number => (north ? r : h - 1 - r);
  const [m0, m1] = [Math.floor((w - 1) / 2), Math.ceil((w - 1) / 2)];
  for (let r = 4; r < h - 2; r += 3) for (const c of [2, w - 3]) if (w >= 7) s.set(c, row(r), '#');
  for (let c = m0; c <= m1; c++) {
    s.put('altar', c, row(2));
    for (let r = 3; r < h - 2; r++) s.put('rug', c, row(r));
  }
  for (const c of [m0 - 2, m1 + 2]) s.put('candle', c, row(2));
  for (const c of [1, w - 2]) for (let r = 2; r < h - 2; r += 3) s.put('shelf', c, row(r));
}

const USES: Record<BuildingKind, Use[]> = {
  house: ['bed', 'study', 'bed'],
  inn: ['bed'],
  shop: ['bed', 'store'],
  smithy: ['bed', 'store'],
  market: ['store'],
  temple: ['store'],
  castle: ['bed', 'study', 'bed', 'store'],
};

/** Everything that depends on the walls: which way the pieces are turned. */
function turned(s: Sheet): Prop[] {
  const wall = (c: number, r: number) => s.at(c, r) === '#';
  return s.props.map((p) => {
    if (p.kind === 'bed') return { ...p, rot: wall(p.col, p.row + 1) && !wall(p.col, p.row - 1) ? 180 : 0 };
    if (p.kind === 'altar') return { ...p, rot: p.row > s.h / 2 ? 180 : 0 };
    if (p.kind !== 'shelf' || wall(p.col, p.row - 1)) return p;
    return { ...p, rot: wall(p.col - 1, p.row) ? 270 : wall(p.col + 1, p.row) ? 90 : wall(p.col, p.row + 1) ? 180 : 0 };
  });
}

/** The plan of a floor without its frame; the stairs are counted from its corner and stay free. */
export function planFloor(kind: BuildingKind, level: Level, w: number, h: number, stairs: Cell[], seed: number): BuildingPlan {
  const s = new Sheet(w, h, stairs);
  const deep = level < 0;
  if (!deep) roomed(s, stairs, USES[kind], seed + level);
  else if (kind === 'temple') crypt(s, stairs);
  else if (kind === 'castle') roomed(s, stairs, ['cell'], seed);
  else vault(s, seed);
  const floor: FloorKind = deep || kind === 'castle' ? 'stone' : 'wood';
  return { w, h, cells: s.cells, floors: new Array<FloorKind>(w * h).fill(floor), props: turned(s) };
}

/** A building with its floors: the ground floor's plan with the stairs in it, and the plan of every other floor. */
export interface Storeys {
  ground: BuildingPlan;
  floors: { floor: GenFloor; plan: BuildingPlan }[];
}

export function planStoreys(kind: BuildingKind, w: number, h: number, seed: number, form: BuildingForm, floors: GenFloor[], key: string): Storeys {
  const { door, shape } = form;
  if (door) {
    const s = planStoreys(kind, h, w, seed, { shape }, floors, key);
    return { ground: sideways(s.ground, door), floors: s.floors.map((f) => ({ ...f, plan: sideways(f.plan, door) })) };
  }
  const ground = planBuilding(kind, w, h, seed, form);
  if (!floors.length) return { ground, floors: [] };
  const c = core(kind, { w, h }, form);
  const has = (l: Level) => floors.some((f) => f.level === l);
  const stair = (up: boolean, cell: Cell, to: Level): Prop => ({ kind: up ? 'stairsup' : 'stairsdown', ...cell, rot: 0, link: `${key}:${to}` });
  const withStairs = (plan: BuildingPlan, list: Prop[]): BuildingPlan => ({
    ...plan,
    props: [...plan.props.filter((p) => !list.some((x) => x.col === p.col && x.row === p.row)), ...list],
  });

  // the ways from the ground floor; the same cell is the foot or the head of the stairs on the other floor
  const starts = floors.map((f) => f.level).filter((l) => !below(l));
  const cells = stairCells(ground, c, starts.length);
  const from = new Map(starts.flatMap((l, i) => (cells[i] ? [[l, cells[i]] as const] : [])));
  const out: Storeys = {
    ground: withStairs(
      ground,
      [...from].map(([l, cell]) => stair(l > 0, cell, l)),
    ),
    floors: [],
  };
  let second: Cell | undefined; // where the way from the first floor to the second is
  for (const floor of floors) {
    const { level } = floor;
    const g = from.get(level);
    const arrive = level === 2 ? second : g && { col: g.col - c.col, row: g.row - c.row };
    if (!arrive) continue;
    let plan = planFloor(kind, level, c.w, c.h, [arrive], seed);
    const own = [stair(level < 0, arrive, level)];
    if (level === 1 && has(2)) {
      second = stairCells(withStairs(plan, own), { col: 0, row: 0, w: c.w, h: c.h }, 2).find((x) => x.col !== arrive.col || x.row !== arrive.row);
      if (second) own.push(stair(true, second, 2));
    }
    plan = withStairs(plan, own);
    out.floors.push({ floor, plan });
  }
  return out;
}
