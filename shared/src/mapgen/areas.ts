// Areas placed on a generated map: a patch of another landscape (a swamp in the forest) or a furnished building (an inn, a
// castle). They are part of the recipe (MapGenSettings.areas) as plain rectangles; everything else follows from their
// place, so the generator (stampAreas) and the painter (areaLayout) agree without storing anything more.
import { SQRT3, axialToOffset, cellCenterFraction, fractionToCell, gridBox, hexKey, offsetToAxial } from '../hex';
import { BIOMES, type BiomeDef, type BiomeStyle } from './biomes';
import { BUILDINGS, FLOOR_STYLES, VOID_STYLE, buildingById, type BuildingKind, type BuildingPlan, type FloorKind, type Prop, type PropKind } from './buildings';
import { apart, fitFloors, floorFrame, floorSpot, planStoreys, type GenFloor, type Level } from './floors';
import { furnitureById, type Furniture } from '../furniture';
import { fbm, seedOf } from './noise';
import { GEN_LIMITS, generateTerrain, offsetNeighbors, type GenOptions, type GeneratedTerrain, type Side } from './terrain';

export interface GenArea {
  /** A biome's id (a patch of that landscape) or a building's. */
  kind: string;
  /** The top left cell and the size, in columns and rows. */
  col: number;
  row: number;
  w: number;
  h: number;
  /** A building with its entrance to the north. */
  flip?: boolean;
  /** A building's cellar and upper floors: where each lies on the map (see floors.ts). */
  floors?: GenFloor[];
}

export const MAX_AREAS = 40;
const MIN_PATCH = 4;

export interface AreaKind {
  id: string;
  name: string;
  icon: string;
  building: boolean;
  minW: number;
  minH: number;
  w: number;
  h: number;
}

/** Everything that can be placed: the landscapes first, then the buildings. */
export const AREA_KINDS: AreaKind[] = [
  ...BIOMES.map((b) => ({ id: b.id, name: b.name, icon: b.icon, building: false, minW: MIN_PATCH, minH: MIN_PATCH, w: 14, h: 11 })),
  ...BUILDINGS.map((b) => ({ ...b, building: true })),
];
export const areaKindById = (id: string): AreaKind | undefined => AREA_KINDS.find((k) => k.id === id);

/** An area pushed inside the grid, at least as big as its kind needs; null when the grid is too small for it. */
export function fitArea(a: GenArea, cols: number, rows: number): GenArea | null {
  const k = areaKindById(a.kind);
  if (!k || cols < k.minW || rows < k.minH) return null;
  const w = Math.min(cols, Math.max(k.minW, Math.round(a.w)));
  const h = Math.min(rows, Math.max(k.minH, Math.round(a.h)));
  const col = Math.max(0, Math.min(cols - w, Math.round(a.col)));
  const row = Math.max(0, Math.min(rows - h, Math.round(a.row)));
  const floors = fitFloors(a.kind, { col, row, w, h }, a.floors, cols, rows);
  return { kind: a.kind, col, row, w, h, ...(a.flip && k.building ? { flip: true } : {}), ...(floors.length ? { floors } : {}) };
}

/** Clean areas from an untrusted source. */
export function sanitizeAreas(input: unknown, cols: number, rows: number): GenArea[] {
  if (!Array.isArray(input)) return [];
  const out: GenArea[] = [];
  for (const v of input.slice(0, MAX_AREAS)) {
    if (!v || typeof v !== 'object') continue;
    const a = v as Record<string, unknown>;
    if (typeof a.kind !== 'string' || ![a.col, a.row, a.w, a.h].every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    const fit = fitArea({ ...(a as unknown as GenArea), flip: a.flip === true }, cols, rows);
    if (fit) out.push(fit);
  }
  return out;
}

/** The cell over a point (hex sizes) on the straight grid buildings are drawn on: every other row is not shifted by half a cell. */
export function straightCell(cols: number, rows: number, ux: number, uy: number): { col: number; row: number } {
  return {
    col: Math.max(0, Math.min(cols - 1, Math.round(ux / SQRT3 - 0.25))),
    row: Math.max(0, Math.min(rows - 1, Math.round(uy / 1.5))),
  };
}

/** The same for a point of the picture given as fractions (a click on the preview). */
export function pictureCell(cols: number, rows: number, fx: number, fy: number): { col: number; row: number } {
  const b = gridBox(cols, rows);
  return straightCell(cols, rows, b.minX + fx * b.width, b.minY + fy * b.height);
}

/** Where an area lies on the picture, as fractions of it. */
export function areaFrame(a: Pick<GenArea, 'col' | 'row' | 'w' | 'h'>, cols: number, rows: number): { x: number; y: number; w: number; h: number } {
  const b = gridBox(cols, rows);
  return {
    x: (SQRT3 * (a.col - 0.25) - b.minX) / b.width,
    y: (1.5 * (a.row - 0.5) - b.minY) / b.height,
    w: (SQRT3 * a.w) / b.width,
    h: (1.5 * a.h) / b.height,
  };
}

/** The place decides the details, not the map's seed: a picture drawn again with another seed still fits the terrain on the grid. */
const areaKey = (a: GenArea): string => `${a.kind}:${a.col}:${a.row}`;
const areaSeed = (a: GenArea): number => seedOf(areaKey(a));

/** The side of the map a placed coast looks at: the nearest one (of equally near ones the side it lies along). */
function seaSide(a: GenArea, cols: number, rows: number): Side {
  const sides: [Side, number, number][] = [
    ['n', a.row, a.w],
    ['w', a.col, a.h],
    ['e', cols - a.col - a.w, a.h],
    ['s', rows - a.row - a.h, a.w],
  ];
  return sides.sort((p, q) => p[1] - q[1] || q[2] - p[2])[0][0];
}

/** The cells of a landscape patch: an oval with a ragged edge. With `open` it runs straight on over the sides of the map it touches. */
function inPatch(a: GenArea, col: number, row: number, seed: number, open?: { cols: number; rows: number }): boolean {
  let dx = (col + 0.5 - a.col - a.w / 2) / (a.w / 2);
  let dy = (row + 0.5 - a.row - a.h / 2) / (a.h / 2);
  if (open && ((dx < 0 && a.col === 0) || (dx > 0 && a.col + a.w === open.cols))) dx = 0;
  if (open && ((dy < 0 && a.row === 0) || (dy > 0 && a.row + a.h === open.rows))) dy = 0;
  return Math.pow(Math.abs(dx), 2.6) + Math.pow(Math.abs(dy), 2.6) < 0.62 + 0.7 * fbm(col / 3, row / 3, seed + 3, 2);
}

export interface AreaLayout {
  /** The looks on this map; 0 is the map's own biome. */
  styles: { style: BiomeStyle; biome: BiomeDef | null }[];
  /** The look of every cell (an index of `styles`). */
  look: Uint8Array;
  /** 1 = a cell of a building (or of a market square). */
  built: Uint8Array;
  /** Which buildings belong together: 0 = none, the same number = one building, or several placed over each other. */
  group: Uint8Array;
  /** The other floors of the buildings, reached only by their stairs: 1 = the dark frame around one, 2 = the floor itself. */
  sealed: Uint8Array;
  /** `of` = the building it belongs to (areaKey). */
  props: (Prop & { of: string })[];
  /** The terrain the areas bring, '' where the map keeps its own. */
  cells: string[];
}

/** Lay the areas out on a grid; a later area covers an earlier one. */
export function areaLayout(biome: BiomeDef, areas: GenArea[], cols: number, rows: number): AreaLayout {
  const N = cols * rows;
  const out: AreaLayout = {
    styles: [{ style: biome.style, biome }],
    look: new Uint8Array(N),
    built: new Uint8Array(N),
    group: new Uint8Array(N),
    sealed: new Uint8Array(N),
    props: [],
    cells: new Array<string>(N).fill(''),
  };
  const ids = [biome.id];
  const lookOf = (id: string, style: BiomeStyle, of: BiomeDef | null): number => {
    const at = ids.indexOf(id);
    if (at >= 0) return at;
    ids.push(id);
    return out.styles.push({ style, biome: of }) - 1;
  };
  const upstairs: (() => void)[] = []; // the other floors are laid last: no landscape covers them
  for (const [k, raw] of areas.entries()) {
    const a = fitArea(raw, cols, rows);
    if (!a) continue;
    const s = areaSeed(a);
    const covered = new Set<number>();
    const b = buildingById(a.kind);
    if (b) {
      const floorLook = (f: FloorKind) => lookOf(`floor:${f}`, FLOOR_STYLES[f], null);
      const lay = (plan: BuildingPlan, col: number, row: number, sealed: 0 | 2) => {
        const covered = new Set<number>();
        for (let r = 0; r < plan.h; r++)
          for (let c = 0; c < plan.w; c++) {
            const i = (row + r) * cols + col + c;
            covered.add(i);
            const under = out.group[i];
            if (under && under !== k + 1) out.group.forEach((g, j) => g === under && (out.group[j] = k + 1));
            out.group[i] = k + 1;
            out.look[i] = floorLook(plan.floors[r * plan.w + c]);
            out.built[i] = 1;
            out.sealed[i] = sealed;
            out.cells[i] = plan.cells[r * plan.w + c];
          }
        out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
        out.props.push(...plan.props.map((p) => ({ ...p, col: col + p.col, row: row + p.row, of: areaKey(a) })));
      };
      const { ground, floors } = planStoreys(b.id as BuildingKind, a.w, a.h, s, a.flip, a.floors ?? [], areaKey(a));
      lay(ground, a.col, a.row, 0);
      const layFloor = ({ floor, plan }: (typeof floors)[number]) => {
        const frame = floorFrame(a.kind, a);
        const dark = lookOf('void', VOID_STYLE, null);
        for (let r = floor.row; r < floor.row + frame.h; r++)
          for (let c = floor.col; c < floor.col + frame.w; c++) {
            const i = r * cols + c;
            out.look[i] = dark;
            out.built[i] = 0;
            out.group[i] = 0;
            out.sealed[i] = 1;
            out.cells[i] = '#';
          }
        const inFrame = (p: Prop) => p.col >= floor.col && p.row >= floor.row && p.col < floor.col + frame.w && p.row < floor.row + frame.h;
        out.props = out.props.filter((p) => !inFrame(p));
        lay(plan, floor.col + 1, floor.row + 1, 2);
      };
      upstairs.push(...floors.map((f) => () => layFloor(f)));
    } else {
      const patch = BIOMES.find((x) => x.id === a.kind)!;
      // the landscape's own generator, cut to the patch (one row more on an odd start, so the hexes keep their neighbours)
      const odd = a.row & 1;
      const sea = patch.gen.sea ? seaSide(a, cols, rows) : undefined;
      const g = generateTerrain({
        biome: patch,
        cols: Math.max(GEN_LIMITS.minCols, a.w),
        rows: Math.max(GEN_LIMITS.minRows, a.h + odd),
        seed: s,
        seaSide: sea,
      });
      const look = lookOf(patch.id, patch.style, patch);
      for (let r = 0; r < a.h; r++)
        for (let c = 0; c < a.w; c++) {
          if (!inPatch(a, a.col + c, a.row + r, s, sea && { cols, rows })) continue;
          const i = (a.row + r) * cols + a.col + c;
          covered.add(i);
          out.look[i] = look;
          out.built[i] = 0;
          out.group[i] = 0;
          out.sealed[i] = 0;
          out.cells[i] = g.terrain[r + odd][c];
        }
      out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
    }
  }
  for (const layFloor of upstairs) layFloor();
  return out;
}

const framesOf = (a: GenArea) => (a.floors ?? []).map((f) => ({ ...f, ...floorFrame(a.kind, a) }));
/** What a floor must not cover: the buildings and the other floors. */
const standing = (areas: GenArea[]) => areas.filter((a) => areaKindById(a.kind)?.building).flatMap((a) => [a, ...framesOf(a)]);

/** The area with one more floor on a free part of the map; null when there is no room for it. `others`: the rest of the areas. */
export function withFloor(a: GenArea, level: Level, others: GenArea[], cols: number, rows: number): GenArea | null {
  const fit = fitArea({ ...a, floors: [...(a.floors ?? []), ...placeFor(a, level, others, cols, rows)] }, cols, rows);
  return fit?.floors?.some((f) => f.level === level) ? fit : null;
}

/** The areas with their floors moved out of the way of a building that was put on them; a floor with no other place is left out. */
export function settleFloors(areas: GenArea[], cols: number, rows: number): GenArea[] {
  const out = [...areas];
  for (const [i, a] of areas.entries()) {
    if (!a.floors) continue;
    const others = out.filter((_, j) => j !== i);
    const blocks = [a, ...standing(others)];
    const clear = (f: GenFloor) => blocks.every((b) => apart({ ...f, ...floorFrame(a.kind, a) }, b, 0));
    if (a.floors.every(clear)) continue;
    const { floors, ...bare } = a;
    // the free ones stay where they are, then the others look for a new place
    let now: GenArea = { ...bare, floors: floors.filter(clear) };
    for (const f of floors) if (!clear(f)) now = { ...now, floors: [...now.floors!, ...placeFor(now, f.level, others, cols, rows)] };
    out[i] = fitArea(now, cols, rows) ?? bare;
  }
  return out;
}
const placeFor = (a: GenArea, level: Level, others: GenArea[], cols: number, rows: number): GenFloor[] => {
  const spot = floorSpot(a.kind, a, [...standing(others), ...framesOf(a)], cols, rows);
  return spot ? [{ level, ...spot }] : [];
};

/** Half the thickness of a painted wall in hex sizes (a cell is 1.73 wide and 1.5 high), and half the side of a free-standing column. */
const WOOD_WALL = 0.17;
const STONE_WALL = 0.26;
const COLUMN = 0.45;

/** What the painter puts on a point of a building: its own cell, the wall itself, or the ground of the cell beside the wall. */
export type WallSpot = 'own' | 'wall' | 'outside' | number;

/**
 * The walls of the buildings are painted thinner than the cells they take: a band along the middle of the cells, the floor and the
 * ground outside go on up to it. Only the picture; on the grid a wall still takes whole cells. The answer for a point (hex sizes):
 * 'own' = the cell as it is, a number = the ground of that cell (a floor, or the landscape outside), 'outside' = the map's own biome.
 */
export function wallPainter(layout: AreaLayout, terrain: string[], cols: number, rows: number): (ux: number, uy: number) => WallSpot {
  const { built, group, look, cells, styles } = layout;
  const solid = (i: number) => (terrain[Math.floor(i / cols)]?.[i % cols] ?? '.') === '#';
  // a doorway (also one the DM cut) belongs to the line of the wall: the wall runs up to it, and its floor ends where the wall does
  const line = Uint8Array.from(built, (b, i) => (b && (solid(i) || cells[i] === '#' || cells[i] === '+') ? 1 : 0));
  const at = (col: number, row: number) => (col < 0 || row < 0 || col >= cols || row >= rows ? -1 : row * cols + col);
  const halfOf = (i: number) => (styles[look[i]].style === FLOOR_STYLES.wood ? WOOD_WALL : STONE_WALL);
  return (ux, uy) => {
    const { col, row } = straightCell(cols, rows, ux, uy);
    const i = row * cols + col;
    if (!line[i]) return 'own';
    const joins = (j: number) => j >= 0 && line[j] === 1 && group[j] === group[i];
    const dx = ux - SQRT3 * (col + 0.25);
    const dy = uy - 1.5 * row;
    const side = at(col + (dx < 0 ? -1 : 1), row);
    const above = at(col, row + (dy < 0 ? -1 : 1));
    const across = at(col + (dx < 0 ? -1 : 1), row + (dy < 0 ? -1 : 1));
    const alongX = joins(side);
    const alongY = joins(above);
    const alone = !alongX && !alongY && !joins(at(col + (dx < 0 ? 1 : -1), row)) && !joins(at(col, row + (dy < 0 ? 1 : -1)));
    const half = alone ? COLUMN : halfOf(i);
    const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
    const block = alongX && alongY && joins(across); // a wall several cells thick stays whole
    if ((ax <= half && ay <= half) || (alongX && ay <= Math.min(half, halfOf(side))) || (alongY && ax <= Math.min(half, halfOf(above))) || block)
      return solid(i) ? 'wall' : 'own';
    const beside = alongX && alongY ? across : alongX ? above : alongY ? side : ax > ay ? side : above;
    return beside >= 0 && !line[beside] ? beside : 'outside';
  };
}

/** What a piece of a plan is among the movable furniture, and how big; a carpet is a part of the floor and stays on the picture. */
const MOVABLE: Record<Exclude<PropKind, 'rug' | 'stall'>, number> = {
  table: 1,
  longtable: 1,
  bed: 1,
  counter: 1,
  shelf: 1,
  hearth: 1,
  altar: 1,
  pew: 1,
  throne: 1,
  candle: 0.5,
  well: 1,
  crate: 0.75,
  barrel: 0.75,
  stairsup: 1.25,
  stairsdown: 1.25,
};
const FREE = new Set<PropKind>(['candle', 'stairsup', 'stairsdown']);
const STALLS = ['stall', 'stallblue', 'stallgreen'];

/** Does the painter leave this piece to the objects on the map? */
export const isMovable = (p: Pick<Prop, 'kind'>): boolean => p.kind !== 'rug';

type Piece = Omit<Furniture, 'id'>;

/** The furniture of the placed buildings as objects for the battle map: in the way, but not blocking it, so every room can be reached. */
export function areaFurniture(terrain: string[], cols: number, rows: number, areas: GenArea[]): Piece[] {
  return areaLayout(BIOMES[0], areas, cols, rows).props.flatMap((p): Piece[] => {
    // nothing stands where the DM painted a wall or water (a missing cell is floor)
    if (p.kind === 'rug' || !walkable(terrain[p.row]?.[p.col] ?? '.')) return [];
    return [
      {
        kind: p.kind === 'stall' ? STALLS[Math.min(2, Math.floor((p.tone ?? 0) * 3))] : p.kind,
        ...offsetToAxial(p.col, p.row),
        dx: p.row & 1 ? -0.25 : 0.25, // on the straight grid of the buildings
        rot: p.rot,
        size: p.kind === 'stall' ? 1 : MOVABLE[p.kind],
        effect: FREE.has(p.kind) ? 'free' : 'difficult',
        of: p.of,
        ...(p.link ? { link: p.link } : {}),
      },
    ];
  });
}

/**
 * What happens to the furniture of the map when a picture is drawn with buildings on it. `new`: another terrain, what was generated for
 * the old one goes. `place`: the areas are built (again) on the terrain, with fresh furniture. `redraw`: the same map painted again; the
 * pieces stay as the DM arranged them, only a building from the time when they were a part of the picture (they stood on difficult ground)
 * gets its own. The DM's own things always stay. The terrain comes back with the ground under such old pieces cleared.
 */
export function furnishAreas(
  terrain: string[],
  cols: number,
  rows: number,
  areas: GenArea[],
  current: Furniture[],
  how: 'new' | 'place' | 'redraw',
): { drop: string[]; add: Piece[]; terrain: string[] } {
  const keys = new Set(areas.map(areaKey));
  const { cells } = areaLayout(BIOMES[0], areas, cols, rows);
  const covered = (f: Furniture) => {
    const { col, row } = axialToOffset(f.q, f.r);
    return !!cells[row * cols + col];
  };
  const goes = (f: Furniture): boolean => {
    if (f.kind === 'glow') return how === 'new' || !!f.painted; // the light of a fire on the old picture
    return !!f.of && (how === 'new' || (how === 'place' && (keys.has(f.of) || covered(f))));
  };
  const drop = current.filter(goes).map((f) => f.id);
  const all = areaFurniture(terrain, cols, rows, areas);
  if (how !== 'redraw') return { drop, add: all, terrain };

  const at = (p: Piece) => axialToOffset(p.q, p.r);
  const rubble = (p: Piece) => p.effect !== 'free' && terrain[at(p).row]?.[at(p).col] === ',';
  const standing = new Set(current.map((f) => f.of));
  const old = new Set(all.filter((p) => rubble(p) && !standing.has(p.of)).map((p) => p.of));
  const add = all.filter((p) => old.has(p.of));
  const clear = new Set(add.filter(rubble).map((p) => at(p).row * cols + at(p).col));
  // a fire the DM put out or dimmed stays so
  const glows = new Map(current.filter((f) => f.painted).map((f) => [hexKey(f.q, f.r), f]));
  return {
    drop,
    add: add.map((p) => {
      const glow = furnitureById(p.kind)?.light ? glows.get(hexKey(p.q, p.r)) : undefined;
      return glow ? { ...p, light: glow.light ?? furnitureById('glow')!.light, ...(glow.out ? { out: true } : {}) } : p;
    }),
    terrain: clear.size ? terrain.map((line, r) => [...line].map((ch, c) => (clear.has(r * cols + c) ? '.' : ch)).join('')) : terrain,
  };
}

const walkable = (ch: string): boolean => ch !== '#' && ch !== '~';

/**
 * Put the areas onto a terrain (a generated or a hand-painted one). Every building gets a free strip around it, and whatever
 * the areas cut off is joined to the biggest walkable piece again. `joinAll` joins every piece, not just those the areas touch.
 */
export function stampAreas(terrain: string[], cols: number, rows: number, areas: GenArea[], biome: BiomeDef, joinAll = false): string[] {
  if (!areas.length) return terrain;
  const N = cols * rows;
  const { cells, built, sealed, props } = areaLayout(biome, areas, cols, rows);
  const grid = Array.from({ length: N }, (_, i) => cells[i] || terrain[Math.floor(i / cols)]?.[i % cols] || '.');
  const beside = (i: number): number[] => offsetNeighbors(i % cols, Math.floor(i / cols), cols, rows).map(([c, r]) => r * cols + c);
  // stairs lead on to their other end
  const stairs = new Map<number, number>();
  for (const p of props) {
    const other = p.link && props.find((x) => x.link === p.link && x !== p);
    if (other) stairs.set(p.row * cols + p.col, other.row * cols + other.col);
  }
  const around = (i: number): number[] => (stairs.has(i) ? [...beside(i), stairs.get(i)!] : beside(i));
  const touched = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (cells[i]) touched[i] = 1;
    if (!built[i] || sealed[i]) continue;
    for (const j of beside(i)) {
      if (sealed[j]) continue;
      touched[j] = 1;
      if (!built[j] && !walkable(grid[j])) grid[j] = '.';
    }
  }

  const label = () => {
    const comp = new Int32Array(N).fill(-1);
    const pieces: { cells: number[]; touched: number }[] = [];
    for (let s = 0; s < N; s++) {
      if (comp[s] !== -1 || !walkable(grid[s])) continue;
      const piece = { cells: [s], touched: 0 };
      comp[s] = pieces.length;
      for (let k = 0; k < piece.cells.length; k++) {
        const i = piece.cells[k];
        piece.touched += touched[i];
        for (const j of around(i))
          if (comp[j] === -1 && walkable(grid[j])) {
            comp[j] = pieces.length;
            piece.cells.push(j);
          }
      }
      pieces.push(piece);
    }
    return { comp, pieces };
  };

  const { comp, pieces } = label();
  // the main ground is the biggest piece by what was there before: a castle in a lake is led to the shore, not the shore to the castle
  const own = (p: (typeof pieces)[number]) => p.cells.length - p.touched + p.cells.length / N;
  const main = pieces.reduce((best, p, k) => (own(p) > own(pieces[best]) ? k : best), 0);
  const joined = new Uint8Array(pieces.length);
  joined[main] = 1;
  pieces.forEach((p, id) => {
    if (joined[id] || (!joinAll && !p.touched)) return;
    // the scraps of a cut landscape are not worth a path
    if (p.cells.length < 4 && p.cells.every((i) => !built[i])) {
      const fill = p.cells.flatMap(around).some((j) => grid[j] === '~') ? '~' : '#';
      for (const i of p.cells) grid[i] = fill;
      return;
    }
    // the cheapest way to the joined ground: rock and water cost a little, breaking through a building's wall a lot
    const dist = new Float64Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const buckets: number[][] = [p.cells.slice()];
    for (const i of p.cells) dist[i] = 0;
    let goal = -1;
    for (let d = 0; d < buckets.length && goal === -1; d++)
      for (const i of buckets[d] ?? []) {
        if (dist[i] !== d) continue;
        if (comp[i] !== -1 && joined[comp[i]]) {
          goal = i;
          break;
        }
        for (const j of around(i)) {
          if (sealed[j] && !walkable(grid[j])) continue; // no way is broken into another floor
          const nd = d + (walkable(grid[j]) ? 1 : built[j] ? 60 : 2);
          if (nd >= dist[j]) continue;
          dist[j] = nd;
          from[j] = i;
          (buckets[nd] ??= []).push(j);
        }
      }
    for (let i = goal; i !== -1; i = from[i]) {
      if (!walkable(grid[i])) grid[i] = built[i] ? '+' : grid[i] === '~' ? ',' : '.';
      if (comp[i] !== -1) joined[comp[i]] = 1;
    }
    joined[id] = 1;
  });
  return Array.from({ length: rows }, (_, r) => grid.slice(r * cols, (r + 1) * cols).join(''));
}

/** A whole map: the biome's terrain with the areas on it, in one walkable piece, the entrance outside of the buildings where it can be. */
export function generateMap(opts: GenOptions & { areas?: GenArea[] }): GeneratedTerrain {
  const base = generateTerrain(opts);
  if (!opts.areas?.length) return base;
  const { cols, rows } = base;
  const biome = typeof opts.biome === 'string' ? (BIOMES.find((b) => b.id === opts.biome) ?? BIOMES[0]) : opts.biome;
  const terrain = stampAreas(base.terrain, cols, rows, opts.areas, biome, true);
  const { built } = areaLayout(biome, opts.areas, cols, rows);
  const cell = fractionToCell(cols, rows, base.entrance.x, base.entrance.y);
  const o = axialToOffset(cell.q, cell.r);
  if (terrain[o.row][o.col] === '.' && !built[o.row * cols + o.col]) return { ...base, terrain };
  let best = o;
  let bestScore = Infinity;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      if (terrain[row][col] !== '.') continue;
      const score = (rows - 1 - row) * 2 + Math.abs(col - cols / 2) * 0.5 + (built[row * cols + col] ? 1000 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { col, row };
      }
    }
  const a = offsetToAxial(best.col, best.row);
  return { cols, rows, terrain, entrance: cellCenterFraction(cols, rows, a.q, a.r) };
}
