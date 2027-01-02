// Where the buildings of a generated map stand. On the grid a wall and a tree are both "wall": a view that raises the map in space has to
// know which one is the wall of a house, and what to put a roof on.
import type { Furniture } from '../furniture';
import { axialToOffset, GRID_LIMITS } from '../hex';
import { areaLayout, areaParts, type AreaLayout, type GenArea, landOf } from './areas';
import { biomeById, BIOMES } from './biomes';
import { FLOOR_STYLES } from './buildings';

/** A rectangle of a building (cells of the grid, its walls included). */
export interface BuiltPart {
  /** The building's kind, 'floor' = an upper floor or a cellar (never with a roof), 'void' = the dark strip around those. */
  kind: string;
  /** The parts with the same number make one building. */
  n: number;
  col: number;
  row: number;
  w: number;
  h: number;
  /** No roof: a yard, a market, a town wall. */
  open?: boolean;
}

const BUILT_PARTS = 800;
const KIND = /^[a-z]{1,16}$/;

/** What came in a message or a file -> only real parts of a grid; undefined when there are none. */
export function cleanBuilt(input: unknown): BuiltPart[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  const out = input.slice(0, BUILT_PARTS).flatMap((x: unknown): BuiltPart[] => {
    const p = (x && typeof x === 'object' ? x : {}) as Partial<BuiltPart>;
    const { kind, n, col, row, w, h } = p;
    if (typeof kind !== 'string' || !KIND.test(kind) || !whole(n, 0, 99_999)) return [];
    if (!whole(col, 0, GRID_LIMITS.maxCols - 1) || !whole(row, 0, GRID_LIMITS.maxRows - 1)) return [];
    if (!whole(w, 1, GRID_LIMITS.maxCols) || !whole(h, 1, GRID_LIMITS.maxRows)) return [];
    return [{ kind, n, col, row, w, h, ...(p.open === true ? { open: true } : {}) }];
  });
  return out.length ? out : undefined;
}

/** A set of cells as rectangles that do not overlap, the biggest first: the main block of a house, then its wings. */
export function rectangles(cells: Iterable<number>, cols: number): { col: number; row: number; w: number; h: number }[] {
  const left = new Set(cells);
  const out: { col: number; row: number; w: number; h: number }[] = [];
  while (left.size) {
    let best = { col: 0, row: 0, w: 0, h: 0 };
    // how many cells of the set follow each other to the right, from every cell
    const run = new Map<number, number>();
    for (const i of [...left].sort((a, b) => b - a)) run.set(i, (i % cols) + 1 < cols ? (run.get(i + 1) ?? 0) + 1 : 1);
    for (const i of left) {
      let w = Infinity;
      for (let h = 1; left.has(i + (h - 1) * cols); h++) {
        w = Math.min(w, run.get(i + (h - 1) * cols)!);
        if (w * h > best.w * best.h) best = { col: i % cols, row: Math.floor(i / cols), w, h };
      }
    }
    for (let r = 0; r < best.h; r++) for (let c = 0; c < best.w; c++) left.delete((best.row + r) * cols + best.col + c);
    out.push(best);
  }
  return out;
}

const aside = (i: number, cols: number, N: number): number[] =>
  [i % cols ? i - 1 : -1, (i + 1) % cols ? i + 1 : -1, i - cols, i + cols].filter((j) => j >= 0 && j < N);

/** The cells of a building under its roof: not its yard, and nothing that can be reached from outside without a door. */
function indoors(cells: Set<number>, { cells: plan, look, styles }: AreaLayout, cols: number): Set<number> {
  const wall = (i: number) => plan[i] === '#' || plan[i] === '+';
  const yard = (i: number) => styles[look[i]].style === FLOOR_STYLES.yard;
  const outside = new Set([...cells].filter((i) => !wall(i) && aside(i, cols, plan.length).filter((j) => cells.has(j)).length < 4));
  for (const i of outside) for (const j of aside(i, cols, plan.length)) if (cells.has(j) && !wall(j)) outside.add(j); // (a set may grow while it is walked)
  return new Set([...cells].filter((i) => !yard(i) && !outside.has(i)));
}

/** The buildings a generated map was made with. */
export function builtOf(biome: string, areas: GenArea[], cols: number, rows: number): BuiltPart[] {
  if (!areas.length) return [];
  const layout = areaLayout(biomeById(biome) ?? BIOMES[0], areas, cols, rows);
  const land = landOf(areas, cols, rows);
  const kinds = areas.flatMap((a) => areaParts(a, land.cols, land.rows)).map((a) => a.kind);
  const groups = new Map<string, Set<number>>();
  layout.built.forEach((b, i) => {
    if (!b) return;
    const key = `${layout.group[i]}:${layout.sealed[i] === 2 ? 1 : 0}`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(i);
  });
  const out: BuiltPart[] = [];
  for (const [key, cells] of groups) {
    const [group, upstairs] = key.split(':').map(Number);
    const kind = kinds[group - 1];
    const n = upstairs ? 50_000 + group : group;
    const put = (list: Iterable<number>, more: { kind: string; open?: boolean }) => out.push(...rectangles(list, cols).map((r) => ({ ...more, n, ...r })));
    if (upstairs) put(cells, { kind: 'floor', open: true });
    else if ([...cells].some((i) => layout.ring[i])) {
      put(
        [...cells].filter((i) => layout.ring[i] === 2),
        { kind: 'tower', open: true },
      );
      put(
        [...cells].filter((i) => layout.ring[i] !== 2),
        { kind, open: true },
      );
    } else {
      const roofed = indoors(cells, layout, cols);
      put(roofed, { kind });
      put(
        [...cells].filter((i) => !roofed.has(i)),
        { kind, open: true },
      );
    }
  }
  const dark = [...layout.sealed.keys()].filter((i) => layout.sealed[i] === 1);
  out.push(...rectangles(dark, cols).map((r) => ({ kind: 'void', n: 0, open: true, ...r })));
  return out.slice(0, BUILT_PARTS);
}

/** A room is not bigger than this: more cells mean that the search got out of the house. */
const ROOM = 420;
/**
 * The buildings of a map that was generated before they were noted: around every piece of furniture that came with one, the room up to its
 * walls. What has no furniture (an empty room, a town wall) is not found.
 */
export function measureBuilt(terrain: string[], cols: number, rows: number, furniture: Pick<Furniture, 'q' | 'r' | 'of'>[]): BuiltPart[] {
  const N = cols * rows;
  const at = (i: number) => terrain[Math.floor(i / cols)]?.[i % cols] ?? '.';
  const wall = (i: number) => "#+L'".includes(at(i));
  const houses = new Map<string, Set<number>>();
  for (const f of furniture) {
    const kind = f.of?.split(':')[0];
    if (!f.of || !kind || kind === 'market' || !KIND.test(kind)) continue;
    const { col, row } = axialToOffset(f.q, f.r);
    const start = row * cols + col;
    if (col < 0 || row < 0 || col >= cols || row >= rows || wall(start)) continue;
    const known = houses.get(f.of) ?? new Set<number>();
    if (known.has(start)) continue;
    const room = new Set([start]);
    for (const i of room) {
      for (const j of aside(i, cols, N)) if (!wall(j)) room.add(j);
      if (room.size > ROOM) break;
    }
    if (room.size > ROOM) continue; // it stands in the open
    houses.set(f.of, new Set([...known, ...room]));
  }
  return [...houses].flatMap(([of, rooms], n) => {
    const kind = of.split(':')[0];
    const cells = new Set(rooms);
    for (const i of rooms)
      for (const dr of [-1, 0, 1])
        for (const dc of [-1, 0, 1]) {
          const [c, r] = [(i % cols) + dc, Math.floor(i / cols) + dr];
          if (c >= 0 && r >= 0 && c < cols && r < rows) cells.add(r * cols + c);
        }
    return rectangles(cells, cols).map((r) => ({ kind, n: n + 1, ...r, ...(kind === 'castle' ? { open: true } : {}) }));
  });
}
