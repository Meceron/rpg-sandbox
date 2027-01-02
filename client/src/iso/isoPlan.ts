// The isometric view's own geometry, without any drawing: which cells are walls of a house and which ones trees, how high a wall stands from
// where it is looked at, where the roofs lie. Units: the corner radius of a hex; x goes east, z south, a building lies on a straight grid.
import type { BuiltPart } from '@rpg/shared';

export const R3 = Math.sqrt(3);
/** The middle of a cell: of a hex, and of the straight grid the buildings are painted on. */
export const hexAt = (col: number, row: number): [number, number] => [R3 * (col + (row & 1) * 0.5), 1.5 * row];
export const wallX = (col: number): number => R3 * (col + 0.25);
export const wallZ = (row: number): number => 1.5 * row;

/** The corner of the map the viewer stands at. */
export type Side = 'sw' | 'se' | 'ne' | 'nw';
export const SIDES: { id: Side; azimuth: number; name: string; arrow: string }[] = [
  { id: 'sw', azimuth: -45, name: 'délnyugat', arrow: '↗' },
  { id: 'se', azimuth: 45, name: 'délkelet', arrow: '↖' },
  { id: 'ne', azimuth: 135, name: 'északkelet', arrow: '↙' },
  { id: 'nw', azimuth: 225, name: 'északnyugat', arrow: '↘' },
];

export interface Plan {
  cols: number;
  rows: number;
  /** The terrain as the viewer knows it (rows may be shorter than the grid: floor). */
  terrain: string[];
  built: BuiltPart[];
  /** What a player knows of the cells, '0' = nothing; null = everything is known. */
  fog: string[] | null;
}

export type Cells = ReturnType<typeof readPlan>;
const RING = new Set(['townwall', 'palisade', 'tower']);
const STONE = new Set(['temple', 'castle', 'smithy', 'townwall', 'tower']);

/** Questions about the cells of a map. */
export function readPlan({ cols, rows, terrain, built, fog }: Plan) {
  const owner = new Int32Array(cols * rows).fill(-1);
  built.forEach((p, k) => {
    for (let r = p.row; r < Math.min(rows, p.row + p.h); r++) for (let c = p.col; c < Math.min(cols, p.col + p.w); c++) owner[r * cols + c] = k;
  });
  const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows;
  const ch = (c: number, r: number): string => (inside(c, r) ? (terrain[r]?.[c] ?? '.') : '#');
  const part = (c: number, r: number): BuiltPart | null => (inside(c, r) ? (built[owner[r * cols + c]] ?? null) : null);
  const known = (c: number, r: number): boolean => !fog || (fog[r]?.[c] ?? '0') !== '0';
  const same = (p: BuiltPart, c: number, r: number): boolean => {
    const other = part(c, r);
    return !!other && other.n === p.n && other.kind !== 'void';
  };
  /** A wall, a door, or nothing of a building. What a player has not seen of a house is closed by a wall: its roof shows that it goes on. */
  const wall = (c: number, r: number): 'wall' | 'door' | 'open' | null => {
    const p = part(c, r);
    if (!p || p.kind === 'void') return null;
    const t = ch(c, r);
    if (t === '#') return 'wall';
    if (t === '+' || t === 'L') return 'door';
    if (t === "'") return 'open';
    if (p.open || known(c, r)) return null;
    return [-1, 0, 1].some((dr) => [-1, 0, 1].some((dc) => !same(p, c + dc, r + dr))) ? 'wall' : null;
  };
  const terrainHas = (t: string): boolean => terrain.some((line) => line.includes(t));
  return { cols, rows, built, ch, part, known, same, wall, terrainHas };
}

/** The cells of the landscape (not of a building) where a tree or a rock stands, those with bushes, those with water. */
export function wildCells(cells: Cells, char: '#' | ',' | '~'): [number, number][] {
  const out: [number, number][] = [];
  for (let r = 0; r < cells.rows; r++) for (let c = 0; c < cells.cols; c++) if (cells.ch(c, r) === char && !cells.part(c, r)) out.push([c, r]);
  return out;
}

/** A straight piece of wall, or a doorway in it. */
export interface WallPiece {
  what: 'wall' | 'door' | 'open' | 'post' | 'tower';
  kind: string;
  /** It goes along x ('x') or z ('z'), between `from` and `to`, at `at` of the other axis. */
  along: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  half: number;
  height: number;
  low: boolean;
  stone: boolean;
  /** Which of its two sides (towards smaller / bigger values) looks outside. */
  out: [boolean, boolean];
}

const LOW = 0.7;
const heightOf = (kind: string): number => ({ temple: 4.5, castle: 4.5, townwall: 2.9, tower: 4.4, palisade: 2.3, floor: 2.6 })[kind] ?? 3.4;
const halfOf = (kind: string): number => ({ townwall: 0.42, palisade: 0.24 })[kind] ?? (STONE.has(kind) ? 0.26 : 0.17);

/**
 * The walls. Under a roof they stand whole; where one looks into a house or a yard, the walls on the viewer's side and those between the rooms
 * are cut low, so that they hide nothing. `bare` = the buildings (by number) whose roof is off.
 */
export function wallPieces(cells: Cells, side: Side, bare: ReadonlySet<number>): WallPiece[] {
  const out: WallPiece[] = [];
  const near = { s: side[0] === 's', n: side[0] === 'n', w: side[1] === 'w', e: side[1] === 'e' };
  for (const along of ['x', 'z'] as const) {
    const flat = along === 'x';
    const [lines, length] = flat ? [cells.rows, cells.cols] : [cells.cols, cells.rows];
    const at = (line: number, i: number): [number, number] => (flat ? [i, line] : [line, i]);
    const pos = flat ? wallX : wallZ;
    const step = flat ? R3 : 1.5;
    /** A cell as a part of a wall in this direction: what it is there, how high, and whether the wall goes on to both sides. */
    const look = (line: number, i: number) => {
      const [c, r] = at(line, i);
      const what = cells.wall(c, r);
      const p = cells.part(c, r);
      if (!what || !p || p.kind === 'tower') return null;
      const before = !cells.same(p, ...at(line - 1, i));
      const after = !cells.same(p, ...at(line + 1, i));
      const ring = RING.has(p.kind);
      const far = flat ? (before && !near.n) || (after && !near.s) : (before && !near.w) || (after && !near.e);
      return { what, p, out: [before, after] as [boolean, boolean], low: !ring && (!!p.open || bare.has(p.n)) && !far };
    };
    for (let line = 0; line < lines; line++) {
      const row = Array.from({ length }, (_, i) => look(line, i));
      const joins = (i: number, j: number): boolean => {
        const [a, b] = [row[i], row[j]];
        if (!a) return false;
        if (b) return a.p.n === b.p.n;
        const other = j >= 0 && j < length ? cells.part(...at(line, j)) : null;
        return other?.kind === 'tower' && RING.has(a.p.kind);
      };
      for (let i = 0; i < length; i++) {
        const first = row[i];
        if (!first) continue;
        if (!joins(i, i - 1) && !joins(i, i + 1)) continue; // a wall of the other direction, or a post
        let j = i;
        const like = (k: number) =>
          joins(j, k) && row[k]?.what === first.what && row[k]!.low === first.low && row[k]!.out.join() === first.out.join() && row[k]!.p.kind === first.p.kind;
        while (j + 1 < length && row[j + 1] && like(j + 1)) j++;
        const { kind } = first.p;
        const half = halfOf(kind);
        out.push({
          what: first.what,
          kind,
          along,
          at: flat ? wallZ(line) : wallX(line),
          from: joins(i, i - 1) ? pos(i) - step / 2 : pos(i) - half,
          to: joins(j, j + 1) ? pos(j) + step / 2 : pos(j) + half,
          half,
          height: first.low ? LOW : heightOf(kind),
          low: first.low,
          stone: STONE.has(kind),
          out: first.out,
        });
        i = j;
      }
    }
  }
  // what stands alone: the columns of a temple; and the towers of a town wall
  for (let r = 0; r < cells.rows; r++)
    for (let c = 0; c < cells.cols; c++) {
      const p = cells.part(c, r);
      if (!p || cells.wall(c, r) !== 'wall') continue;
      const tower = p.kind === 'tower';
      const beside = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dc, dr]) => cells.same(p, c + dc, r + dr) && cells.wall(c + dc, r + dr)); // prettier-ignore
      if (!tower && beside) continue;
      const wide = tower ? 0.95 : 0.4;
      out.push({
        what: tower ? 'tower' : 'post',
        kind: p.kind,
        along: 'x',
        at: wallZ(r),
        from: wallX(c) - wide,
        to: wallX(c) + wide,
        half: wide,
        height: !tower && (p.open || bare.has(p.n)) ? LOW * 2 : heightOf(p.kind),
        low: false,
        stone: true,
        out: [true, true],
      });
    }
  return out;
}

/** A roof with two slopes; its ridge goes along `along`. The eaves hang over the walls, but not where it runs into the roof of the main block. */
export interface Roof {
  kind: string;
  n: number;
  along: 'x' | 'z';
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Where the roof starts, and how much higher its ridge is. */
  base: number;
  rise: number;
  /** Is there a gable at the end with the smaller / bigger coordinate? */
  gable: [boolean, boolean];
  /** The main block of its building. */
  main: boolean;
}
export const EAVES = 0.5;

export function roofs(cells: Cells, bare: ReadonlySet<number>): Roof[] {
  const covered = cells.built.filter((p) => !p.open && !bare.has(p.n) && Math.min(p.w, p.h) > 1);
  const size = (p: BuiltPart) => p.w * p.h;
  const steep = (p: BuiltPart) => (STONE.has(p.kind) ? 0.5 : 0.42);
  return covered.map((p): Roof => {
    const [x0, x1, z0, z1] = [wallX(p.col), wallX(p.col + p.w - 1), wallZ(p.row), wallZ(p.row + p.h - 1)];
    const own = { kind: p.kind, n: p.n, base: heightOf(p.kind) - 0.2 };
    // the bigger part it leans on, and on which side that is
    const across = (o: BuiltPart) => p.col < o.col + o.w && o.col < p.col + p.w;
    const level = (o: BuiltPart) => p.row < o.row + o.h && o.row < p.row + p.h;
    const sideOf = (o: BuiltPart) =>
      across(o) ? (o.row + o.h === p.row ? 'n' : p.row + p.h === o.row ? 's' : null) : level(o) ? (o.col + o.w === p.col ? 'w' : p.col + p.w === o.col ? 'e' : null) : null; // prettier-ignore
    const host = covered.filter((o) => o.n === p.n && size(o) > size(p) && sideOf(o)).sort((a, b) => size(b) - size(a))[0];
    if (!host) {
      const along = x1 - x0 >= z1 - z0 ? 'x' : 'z';
      const breadth = (along === 'x' ? z1 - z0 : x1 - x0) + 2 * EAVES;
      return {
        ...own,
        along,
        x0: x0 - EAVES,
        x1: x1 + EAVES,
        z0: z0 - EAVES,
        z1: z1 + EAVES,
        rise: breadth * steep(p),
        gable: [true, true],
        main: !covered.some((o) => o.n === p.n && size(o) > size(p)),
      };
    }
    const to = sideOf(host)!;
    const [mx, mz] = [(wallX(host.col) + wallX(host.col + host.w - 1)) / 2, (wallZ(host.row) + wallZ(host.row + host.h - 1)) / 2];
    const along = to === 'n' || to === 's' ? 'z' : 'x';
    const hostBreadth = Math.min(wallX(host.w - 1) - wallX(0), wallZ(host.h - 1)) + 2 * EAVES;
    const breadth = (along === 'x' ? z1 - z0 : x1 - x0) + 2 * EAVES;
    return {
      ...own,
      along,
      x0: to === 'w' ? mx : x0 - EAVES,
      x1: to === 'e' ? mx : x1 + EAVES,
      z0: to === 'n' ? mz : z0 - EAVES,
      z1: to === 's' ? mz : z1 + EAVES,
      rise: Math.min(breadth * steep(p), hostBreadth * steep(host) * 0.94),
      gable: [to !== 'n' && to !== 'w', to !== 's' && to !== 'e'],
      main: false,
    };
  });
}

/** The buildings somebody stands in: their roof is taken off. */
export function entered(cells: Cells, at: { col: number; row: number }[]): Set<number> {
  const out = new Set<number>();
  for (const { col, row } of at) {
    const p = cells.part(col, row);
    if (p && !p.open) out.add(p.n);
  }
  return out;
}

/** How much of the map's height the window shows when the whole map is to be seen from a corner. */
export const TILT = Math.atan(1 / Math.SQRT2);
export function wholeHeight(width: number, depth: number, aspect: number): number {
  const across = (width + depth) * Math.SQRT1_2;
  return Math.max(across * Math.sin(TILT) + 5, across / aspect) * 1.03;
}
