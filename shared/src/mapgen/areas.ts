// Areas placed on a generated map: a patch of another landscape (a swamp in the forest), a clearing, a road, a furnished building
// (an inn, a castle) or a whole settlement (see town.ts; it stands for the list of its parts). They are part of the recipe (MapGenSettings.areas) as plain rectangles; everything else follows from their
// place, so the generator (stampAreas) and the painter (areaLayout) agree without storing anything more.
import { GRID_LIMITS, SQRT3, axialToOffset, cellCenterFraction, fractionToCell, gridBox, hexKey, offsetToAxial } from '../hex';
import { BIOMES, type BiomeDef, type BiomeStyle } from './biomes';
import {
  BUILDINGS,
  CROPS,
  FLOOR_STYLES,
  RAMPARTS,
  VOID_STYLE,
  buildingById,
  leastSize,
  shapesOf,
  type BuildingForm,
  type BuildingKind,
  type BuildingPlan,
  type FloorKind,
  type Prop,
  type PropKind,
} from './buildings';
import { fitFloors, floorFrame, packFloors, planStoreys, within, type GenFloor, type Rect } from './floors';
import { furnitureById, type Furniture } from '../furniture';
import { fbm, hash2, mulberry32, seedOf } from './noise';
import { GEN_LIMITS, generateTerrain, offsetNeighbors, type GenOptions, type GeneratedTerrain, type Side } from './terrain';
import { TOWNS, TOWN_EXTRAS, planTown, townAround, townById, townLeast, townMargin, type TownExtras, type TownKind } from './town';
import { bendCell, boxed, fitBend, wander } from './ways';

export interface GenArea extends BuildingForm, TownExtras {
  /** The id of an AREA_KINDS entry: a biome (a patch of that landscape), a clearing, a road, a building or a settlement. */
  kind: string;
  /** The top left cell and the size, in columns and rows. */
  col: number;
  row: number;
  w: number;
  h: number;
  /** A building's cellar and upper floors: where each lies in the strip of the map kept for them (see floors.ts). */
  floors?: GenFloor[];
  /** A settlement's layout: another number gives another one at the same place (absent = 0). */
  variant?: number;
  /** How a settlement is laid out: 2 = with a smithy, houses of other shapes and doors to the lanes; absent = as before those, so an old recipe gives the same map. */
  plan?: 2;
  /** A settlement whose main street goes on to the edges of the map. */
  roads?: boolean;
  /** A road or a river that winds inside of its box (see ways.ts); absent = it is straight and fills the box. */
  bend?: number[];
}

export const MAX_AREAS = 120;
const MAX_VARIANT = 9999;
const MIN_PATCH = 4;

export interface AreaKind {
  id: string;
  name: string;
  icon: string;
  /** Where it is offered: a landscape, a road, a single building, or a settlement made of all of them. */
  group: 'land' | 'road' | 'building' | 'town';
  minW: number;
  minH: number;
  w: number;
  h: number;
}

/** The roads: trodden earth with ragged edges, and straight-edged cobbles. Laid west to east, or north to south when they are higher than wide. */
const ROADS: Record<string, FloorKind> = { road: 'dirt', street: 'yard' };

/** What else is laid like a road: a river, a field, and the walls that run along the edge of their box. */
const LINES: Omit<AreaKind, 'group'>[] = [
  { id: 'river', name: 'Folyó', icon: '🏞', minW: 2, minH: 2, w: 6, h: GRID_LIMITS.maxRows },
  { id: 'field', name: 'Szántóföld', icon: '🌾', minW: 3, minH: 3, w: 10, h: 6 },
  { id: 'palisade', name: 'Cölöpfal', icon: '🪵', minW: 8, minH: 8, w: 24, h: 18 },
  { id: 'townwall', name: 'Városfal', icon: '🏯', minW: 8, minH: 8, w: 28, h: 20 },
];

/** Everything that can be placed: the landscapes first, then the roads, the buildings and the settlements. */
export const AREA_KINDS: AreaKind[] = [
  ...BIOMES.map((b) => ({ id: b.id, name: b.name, icon: b.icon, group: 'land' as const, minW: MIN_PATCH, minH: MIN_PATCH, w: 14, h: 11 })),
  { id: 'clearing', name: 'Tisztás', icon: '🌿', group: 'land', minW: MIN_PATCH, minH: MIN_PATCH, w: 14, h: 11 },
  { id: 'road', name: 'Földút', icon: '🟫', group: 'road', minW: 1, minH: 1, w: 14, h: 2 },
  { id: 'street', name: 'Kövezett utca', icon: '🧱', group: 'road', minW: 1, minH: 1, w: 14, h: 2 },
  ...LINES.map((l) => ({ ...l, group: 'road' as const })),
  ...BUILDINGS.map((b) => ({ ...b, group: 'building' as const })),
  ...TOWNS.map((t) => ({ ...t, group: 'town' as const })),
];
export const areaKindById = (id: string): AreaKind | undefined => AREA_KINDS.find((k) => k.id === id);
/** Is there a settlement among the areas: then the people of a town live there, not the creatures of the landscape around it. */
export const hasTown = (areas: GenArea[]): boolean => areas.some((a) => !!townById(a.kind));

/** An area pushed inside the grid, at least as big as its kind needs; null when the grid is too small for it. */
export function fitArea(a: GenArea, cols: number, rows: number): GenArea | null {
  const k = areaKindById(a.kind);
  if (!k) return null;
  const form: BuildingForm = {};
  if (k.group === 'building') {
    if (a.kind !== 'market' && (a.door === 'e' || a.door === 'w')) form.door = a.door;
    else if (a.flip) form.flip = true;
    if (a.shape && shapesOf(a.kind).includes(a.shape)) form.shape = a.shape;
  }
  const town = townById(a.kind);
  const extras: TownExtras = {};
  if (town) for (const x of TOWN_EXTRAS) if (a[x] === true) extras[x] = true;
  const least = town ? townLeast(town, extras) : leastSize(k, form);
  if (cols < least.w || rows < least.h) return null;
  const w = Math.min(cols, Math.max(least.w, Math.round(a.w)));
  const h = Math.min(rows, Math.max(least.h, Math.round(a.h)));
  const col = Math.max(0, Math.min(cols - w, Math.round(a.col)));
  const row = Math.max(0, Math.min(rows - h, Math.round(a.row)));
  const floors = fitFloors(a.kind, a.floors);
  const bend = ROADS[a.kind] || a.kind === 'river' ? fitBend(a.bend, Math.max(w, h), Math.min(w, h)) : undefined;
  return {
    kind: a.kind,
    col,
    row,
    w,
    h,
    ...form,
    ...(floors.length ? { floors } : {}),
    ...(town && a.variant ? { variant: a.variant } : {}),
    ...(town && a.plan === 2 ? { plan: 2 as const } : {}),
    ...(town && a.roads ? { roads: true } : {}),
    ...extras,
    ...(bend ? { bend } : {}),
  };
}

/**
 * The other floors of the buildings lie outside of the landscape, in a strip of their own along the bottom or the right side of the
 * map. The strip is an entry of the areas too (never offered to the DM), so the size of a map always means all of it.
 */
export const ANNEX = 'annex';
type Size = { cols: number; rows: number };

/** The strip of the floors, when the list has one that lies on the map. */
export function annexOf(areas: GenArea[], cols: number, rows: number): GenArea | null {
  const a = areas.find((x) => x.kind === ANNEX);
  if (!a || ![a.col, a.row, a.w, a.h].every(Number.isInteger) || a.w < 1 || a.h < 1) return null;
  const { col, row, w, h } = a;
  return within({ col, row, w, h }, { col: 0, row: 0, w: cols, h: rows }) ? { kind: ANNEX, col, row, w, h } : null;
}

/** The landscape's part of the map: all of it but the strip of the floors. */
export function landOf(areas: GenArea[], cols: number, rows: number): Size {
  const a = annexOf(areas, cols, rows);
  if (a && a.col === 0 && a.w === cols && a.row > 0 && a.row + a.h === rows) return { cols, rows: a.row };
  if (a && a.row === 0 && a.h === rows && a.col > 0 && a.col + a.w === cols) return { cols: a.col, rows };
  return { cols, rows };
}

/** Areas on a map of a size, with their floors in place. */
export interface LaidOut extends Size {
  areas: GenArea[];
}

/** The areas without any floor and strip, on the landscape alone. */
export const groundOnly = (areas: GenArea[], land: Size): LaidOut => ({
  ...land,
  areas: areas.filter((a) => a.kind !== ANNEX).map(({ floors: _, ...a }) => a),
});

/**
 * Give every floor its place: a strip beside the landscape (below it or on its right, whichever makes the map grow less), so the
 * landscape keeps every one of its cells. Null when the map would grow too big. Without floors nothing is added.
 */
export function layOut(areas: GenArea[], land: Size): LaidOut | null {
  const own = areas.filter((a) => a.kind !== ANNEX);
  const frames = own.flatMap((a) => (a.floors ?? []).map(() => floorFrame(a)));
  if (!frames.length) return { ...land, areas: own };
  const below = packFloors(frames, land.cols);
  const beside = packFloors(
    frames.map(({ w, h }) => ({ w: h, h: w })),
    land.rows,
  );
  const fits = (n: number, max: number, by: { deep: number } | null) => !!by && n + by.deep <= max;
  const down = fits(land.rows, GRID_LIMITS.maxRows, below) ? below : null;
  const right = fits(land.cols, GRID_LIMITS.maxCols, beside) ? beside : null;
  if (!down && !right) return null;
  const low = !!down && (!right || down.deep * land.cols <= right.deep * land.rows);
  const spots = low ? down.spots.map((p) => ({ col: p.at, row: land.rows + p.deep })) : right!.spots.map((p) => ({ col: land.cols + p.deep, row: p.at }));
  let n = 0;
  const placed = own.map((a) => (a.floors ? { ...a, floors: a.floors.map((f): GenFloor => ({ level: f.level, ...spots[n++] })) } : a));
  const strip: Rect = low ? { col: 0, row: land.rows, w: land.cols, h: down.deep } : { col: land.cols, row: 0, w: right!.deep, h: land.rows };
  return {
    cols: land.cols + (low ? 0 : strip.w),
    rows: land.rows + (low ? strip.h : 0),
    areas: [{ kind: ANNEX, ...strip }, ...placed],
  };
}

/** A terrain cut to the landscape and grown to a bigger map with rock (the areas lay their strip over that). */
export const regrid = (terrain: string[], land: Size, cols: number, rows: number): string[] =>
  Array.from({ length: rows }, (_, r) => (r < land.rows ? (terrain[r] ?? '').slice(0, land.cols).padEnd(land.cols, '.') : '').padEnd(cols, '#'));

/** What the terrain on a grid was made with, when the strip of its floors is still there (rock all around it, but for a few cells); else null. */
export function stillThere(drawn: LaidOut | null, terrain: string[]): LaidOut | null {
  const a = drawn && annexOf(drawn.areas, terrain[0]?.length ?? 0, terrain.length);
  if (!a) return null;
  let [edge, rock] = [0, 0];
  for (let row = a.row; row < a.row + a.h; row++)
    for (let col = a.col; col < a.col + a.w; col++) {
      if (row > a.row && row < a.row + a.h - 1 && col > a.col && col < a.col + a.w - 1) continue;
      edge++;
      if (terrain[row][col] === '#') rock++;
    }
  return rock >= edge * 0.8 ? drawn : null;
}

/**
 * The areas for painting a terrain again as it is. `now`: as the DM has them; `drawn`: as the terrain was made with them. The floors on
 * the ground are those of the last drawing, whatever was switched since.
 */
export function onGround(now: LaidOut, drawn: LaidOut | null, terrain: string[]): GenArea[] {
  const [cols, rows] = [terrain[0]?.length ?? 0, terrain.length];
  const strip = (areas: GenArea[]) =>
    JSON.stringify([
      annexOf(areas, cols, rows),
      areas.flatMap((a) => (a.floors ? [[a.kind, a.col, a.row, a.w, a.h, !!a.flip, a.door, a.shape, a.floors]] : [])),
    ]);
  const was = stillThere(drawn, terrain);
  if (was) return strip(was.areas) === strip(now.areas) ? now.areas : was.areas;
  return groundOnly(now.areas, { cols, rows }).areas;
}

/** Clean areas from an untrusted source. */
export function sanitizeAreas(input: unknown, cols: number, rows: number): GenArea[] {
  if (!Array.isArray(input)) return [];
  const list = input.filter((v) => v && typeof v === 'object') as Record<string, unknown>[];
  const annex = annexOf(list as unknown as GenArea[], cols, rows);
  const land = annex ? landOf([annex], cols, rows) : { cols, rows };
  const out: GenArea[] = annex ? [annex] : [];
  for (const a of list.filter((v) => v.kind !== ANNEX).slice(0, MAX_AREAS)) {
    if (typeof a.kind !== 'string' || ![a.col, a.row, a.w, a.h].every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    const variant = typeof a.variant === 'number' && Number.isFinite(a.variant) ? Math.max(0, Math.min(MAX_VARIANT, Math.round(a.variant))) : 0;
    const fit = fitArea({ ...(a as unknown as GenArea), flip: a.flip === true, variant, roads: a.roads === true }, land.cols, land.rows);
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

/** Another layout number for a settlement; an old one gets today's kind of layout with it. */
export const nextVariant = (a: GenArea): GenArea => ({ ...a, plan: 2, variant: ((a.variant ?? 0) % MAX_VARIANT) + 1 });

/** The core of a settlement: its box without the wall and the fields. */
function townCore(a: GenArea): Rect {
  const m = townMargin(townById(a.kind)!, a.w, a.h, a);
  return { col: a.col + m.x, row: a.row + m.y, w: a.w - 2 * m.x, h: a.h - 2 * m.y };
}

/**
 * A settlement with one of its extras switched. The houses keep their place where they can: the wall and the fields are added around
 * them as far as the landscape has space, then the settlement itself gets smaller. Null when it does not fit at all.
 */
export function switchExtra(a: GenArea, extra: keyof TownExtras, cols: number, rows: number): GenArea | null {
  const { [extra]: was, ...rest } = a;
  const next: GenArea = { ...rest, plan: 2, ...(was ? {} : { [extra]: true }) };
  const core = townCore(a);
  const size = townAround(core, next);
  return fitArea({ ...next, col: Math.round(core.col - (size.w - core.w) / 2), row: Math.round(core.row - (size.h - core.h) / 2), ...size }, cols, rows);
}

/** The parts of a settlement as ordinary areas, in the order they are laid down; any other area is its own only part. */
export function areaParts(raw: GenArea, cols: number, rows: number): GenArea[] {
  const a = fitArea(raw, cols, rows);
  if (!a) return [];
  const town = townById(a.kind);
  if (!town) return [a];
  // the place of the core decides, so a wall or fields around it leave the houses as they were
  const core = townCore(a);
  const seed = seedOf(`${a.kind}:${core.col}:${core.row}:${a.variant ?? 0}`);
  const { parts, gates } = planTown(town.id as TownKind, a.w, a.h, seed, a.plan === 2, a, { above: a.row, below: rows - a.row - a.h });
  const out: GenArea[] = [];
  if (a.roads) {
    const [right, low] = [a.col + a.w, a.row + a.h];
    if (a.col > 0) out.push({ kind: 'road', col: 0, row: a.row + gates.west, w: a.col, h: 2 });
    if (right < cols) out.push({ kind: 'road', col: right, row: a.row + gates.east, w: cols - right, h: 2 });
    if (gates.south !== null && low < rows) out.push({ kind: 'road', col: a.col + gates.south, row: low, w: 2, h: rows - low });
  }
  return [...out, ...parts.map((p) => ({ ...p, col: a.col + p.col, row: a.row + p.row }))];
}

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
  group: Uint16Array;
  /** The strip of the other floors, reached only by their stairs: 1 = the dark between them, 2 = a floor itself. */
  sealed: Uint8Array;
  /** The roads: 0 = none, 1 = runs west to east, 2 = north to south. */
  path: Uint8Array;
  /** 1 = drawn on the straight grid like the buildings: the straight roads and the fields. */
  flat: Uint8Array;
  /** The winding roads, and the cells of theirs that no straight one covers: the painter draws their curve, with the look of `under` beside it. */
  curves: GenArea[];
  curved: Uint8Array;
  under: Uint8Array;
  /** A town wall: 1 = the wall and its gates, 2 = a tower in it. */
  ring: Uint8Array;
  /** `of` = the building it belongs to (areaKey). */
  props: (Prop & { of: string })[];
  /** The terrain the areas bring, '' where the map keeps its own. */
  cells: string[];
}

/** The cells of a road or a river. */
function wayCells(a: GenArea, cols: number): number[] {
  const flat = a.w >= a.h;
  const [length, depth] = flat ? [a.w, a.h] : [a.h, a.w];
  const wide = depth - (a.bend ? Math.max(...a.bend) : 0);
  return Array.from({ length }, (_, x) => {
    const at = bendCell(a.bend, x);
    return Array.from({ length: wide }, (_, y) => (flat ? (a.row + at + y) * cols + a.col + x : (a.row + x) * cols + a.col + at + y));
  }).flat();
}

/** A river that winds inside of its box where that has space for it (its place decides how). */
export function windRiver(a: GenArea): GenArea {
  const [length, depth] = [Math.max(a.w, a.h), Math.min(a.w, a.h)];
  const sway = depth - Math.max(2, Math.round(depth * 0.55));
  if (sway < 1 || length < 8) return a;
  const { bend } = boxed(wander(length, () => [0, sway], [], mulberry32(areaSeed(a))));
  return bend ? { ...a, bend } : a;
}

/** How far apart the towers of a town wall stand at most. */
const TOWERS = 10;

/** A town wall along the edge of its box: a gate where a road passes (without any, one in the south), a gap where water does, towers beside the gates. */
function layRampart(out: AreaLayout, a: GenArea, group: number, look: number, cols: number): void {
  // once around, clockwise from the top left corner
  const at = (c: number, r: number) => (a.row + r) * cols + a.col + c;
  const sides = [
    Array.from({ length: a.w - 1 }, (_, n) => at(n, 0)),
    Array.from({ length: a.h - 1 }, (_, n) => at(a.w - 1, n)),
    Array.from({ length: a.w - 1 }, (_, n) => at(a.w - 1 - n, a.h - 1)),
    Array.from({ length: a.h - 1 }, (_, n) => at(0, a.h - 1 - n)),
  ];
  const ring = sides.flat();
  const water = (i: number) => out.cells[i] === '~';
  const gates = new Set(ring.filter((i) => out.path[i]));
  const mid = Math.floor(a.w / 2);
  if (!gates.size) for (const c of [mid - 1, mid]) if (!water(at(c, a.h - 1)) && !out.built[at(c, a.h - 1)]) gates.add(at(c, a.h - 1));
  const open = (i: number) => gates.has(i) || water(i);
  const towers = new Set(ring.filter((i, n) => !open(i) && (open(ring[(n + 1) % ring.length]) || open(ring[(n || ring.length) - 1]))));
  for (const side of sides) {
    towers.add(side[0]);
    const between = Math.ceil(side.length / TOWERS);
    for (let n = 1; n < between; n++) {
      const i = Math.round((side.length * n) / between);
      if (![-2, -1, 0, 1, 2].some((d) => side[i + d] === undefined || open(side[i + d]) || towers.has(side[i + d]))) towers.add(side[i]);
    }
  }
  for (const i of ring) {
    if (out.built[i] || water(i)) continue;
    const gate = gates.has(i);
    const under = out.look[i];
    out.path[i] = out.flat[i] = out.curved[i] = 0;
    out.built[i] = 1;
    out.group[i] = group;
    out.ring[i] = towers.has(i) ? 2 : 1;
    out.look[i] = gate ? under : look;
    out.cells[i] = gate ? '+' : '#';
  }
}

/** Lay the areas out on a grid; a later area covers an earlier one. */
export function areaLayout(biome: BiomeDef, areas: GenArea[], cols: number, rows: number): AreaLayout {
  const N = cols * rows;
  const out: AreaLayout = {
    styles: [{ style: biome.style, biome }],
    look: new Uint8Array(N),
    built: new Uint8Array(N),
    group: new Uint16Array(N),
    sealed: new Uint8Array(N),
    path: new Uint8Array(N),
    flat: new Uint8Array(N),
    curves: [],
    curved: new Uint8Array(N),
    under: new Uint8Array(N),
    ring: new Uint8Array(N),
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
  const floorLook = (f: FloorKind) => lookOf(`floor:${f}`, FLOOR_STYLES[f], null);
  /** Nothing that was laid on a cell before is left there, but for its look. */
  const bare = (i: number) => {
    out.built[i] = out.group[i] = out.path[i] = out.flat[i] = out.curved[i] = out.ring[i] = 0;
  };
  const annex = annexOf(areas, cols, rows);
  const land = landOf(areas, cols, rows);
  const upstairs: (() => void)[] = [];
  for (const [k, a] of areas.flatMap((x) => areaParts(x, land.cols, land.rows)).entries()) {
    const s = areaSeed(a);
    const covered = new Set<number>();
    const b = buildingById(a.kind);
    if (b) {
      const lay = (plan: BuildingPlan, col: number, row: number, sealed: 0 | 2) => {
        const covered = new Set<number>();
        for (let r = 0; r < plan.h; r++)
          for (let c = 0; c < plan.w; c++) {
            const ch = plan.cells[r * plan.w + c];
            if (!ch) continue; // the ground beside a wing stays what it is
            const i = (row + r) * cols + col + c;
            covered.add(i);
            const under = out.group[i];
            if (under && under !== k + 1) out.group.forEach((g, j) => g === under && (out.group[j] = k + 1));
            bare(i);
            out.group[i] = k + 1;
            out.look[i] = floorLook(plan.floors[r * plan.w + c]);
            out.built[i] = 1;
            out.sealed[i] = sealed;
            out.cells[i] = ch;
          }
        out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
        out.props.push(...plan.props.map((p) => ({ ...p, col: col + p.col, row: row + p.row, of: areaKey(a) })));
      };
      const frame = floorFrame(a);
      const known = annex ? (a.floors ?? []).filter((f) => within({ ...f, ...frame }, annex)) : [];
      const { ground, floors } = planStoreys(b.id as BuildingKind, a.w, a.h, s, a, known, areaKey(a));
      lay(ground, a.col, a.row, 0);
      upstairs.push(
        ...floors.map(
          ({ floor, plan }) =>
            () =>
              lay(plan, floor.col + 1, floor.row + 1, 2),
        ),
      );
    } else if (ROADS[a.kind]) {
      const look = floorLook(ROADS[a.kind]);
      if (a.bend) out.curves.push(a);
      for (const i of wayCells(a, cols)) {
        if (out.ring[i]) out.cells[i] = '+'; // a road through a town wall gets a gate
        if (out.built[i]) continue; // a road leads up to a building, never through it
        if (!a.bend) out.curved[i] = 0;
        else if (!out.path[i]) {
          out.curved[i] = 1;
          out.under[i] = out.look[i];
        }
        out.look[i] = look;
        out.path[i] = a.w >= a.h ? 1 : 2;
        out.flat[i] = a.bend ? 0 : 1;
        out.cells[i] = '.';
      }
    } else if (a.kind === 'river') {
      for (const i of wayCells(a, cols)) {
        covered.add(i);
        bare(i);
        out.look[i] = 0;
        out.cells[i] = '~';
      }
      out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
    } else if (a.kind === 'field') {
      const crops = CROPS.filter((c) => c.id.endsWith('Down') === a.w < a.h && (biome.id !== 'snow' || c.id.startsWith('ploughed')));
      const crop = crops[Math.floor(hash2(a.col, a.row, s) * crops.length)];
      const look = lookOf(`crop:${crop.id}`, crop.style, null);
      for (let r = a.row; r < a.row + a.h; r++)
        for (let c = a.col; c < a.col + a.w; c++) {
          const i = r * cols + c;
          if (out.built[i] || out.path[i]) continue;
          out.look[i] = look;
          out.flat[i] = 1;
          out.cells[i] = crop.high ? ',' : '.';
        }
    } else if (RAMPARTS[a.kind]) {
      layRampart(out, a, k + 1, lookOf(a.kind, RAMPARTS[a.kind].style, null), cols);
    } else if (a.kind === 'clearing') {
      for (let r = 0; r < a.h; r++)
        for (let c = 0; c < a.w; c++) {
          const [col, row] = [a.col + c, a.row + r];
          if (!inPatch(a, col, row, s)) continue;
          const i = row * cols + col;
          covered.add(i);
          if (out.built[i] || out.path[i] || out.flat[i]) out.look[i] = 0; // otherwise the ground stays what it is
          bare(i);
          const v = hash2(col, row, s + 5);
          out.cells[i] = v < 0.05 ? '#' : v < 0.11 ? ',' : '.'; // a few trees and bushes
        }
      out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
    } else {
      const patch = BIOMES.find((x) => x.id === a.kind)!;
      // the landscape's own generator, cut to the patch (one row more on an odd start, so the hexes keep their neighbours)
      const odd = a.row & 1;
      const sea = patch.gen.sea ? seaSide(a, land.cols, land.rows) : undefined;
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
          if (!inPatch(a, a.col + c, a.row + r, s, sea && land)) continue;
          const i = (a.row + r) * cols + a.col + c;
          covered.add(i);
          out.look[i] = look;
          bare(i);
          out.cells[i] = g.terrain[r + odd][c];
        }
      out.props = out.props.filter((p) => !covered.has(p.row * cols + p.col));
    }
  }
  if (annex) {
    // the strip of the floors: all dark, then the floors in it
    const dark = lookOf('void', VOID_STYLE, null);
    for (let r = annex.row; r < annex.row + annex.h; r++)
      for (let c = annex.col; c < annex.col + annex.w; c++) {
        const i = r * cols + c;
        out.look[i] = dark;
        bare(i);
        out.sealed[i] = 1;
        out.cells[i] = '#';
      }
    out.props = out.props.filter((p) => !within({ ...p, w: 1, h: 1 }, annex));
    for (const layFloor of upstairs) layFloor();
  }
  return out;
}

/** The road cells that lie over water (it goes on at both sides of the road): the painter draws a bridge there. */
export function bridges({ path }: AreaLayout, terrain: string[], cols: number, rows: number): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const water = (col: number, row: number, dc: number, dr: number): boolean => {
    while (col >= 0 && row >= 0 && col < cols && row < rows && path[row * cols + col]) {
      col += dc;
      row += dr;
    }
    return terrain[row]?.[col] === '~';
  };
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const way = path[row * cols + col];
      if (way === 1 && water(col, row, 0, -1) && water(col, row, 0, 1)) out[row * cols + col] = 1;
      if (way === 2 && water(col, row, -1, 0) && water(col, row, 1, 0)) out[row * cols + col] = 1;
    }
  return out;
}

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
  const { built, group, look, cells, styles, ring } = layout;
  const ramparts = new Map(Object.values(RAMPARTS).map((x) => [x.style, x.half]));
  const solid = (i: number) => (terrain[Math.floor(i / cols)]?.[i % cols] ?? '.') === '#';
  // a doorway (also one the DM cut) belongs to the line of the wall: the wall runs up to it, and its floor ends where the wall does
  const line = Uint8Array.from(built, (b, i) => (b && (solid(i) || cells[i] === '#' || cells[i] === '+') ? 1 : 0));
  const at = (col: number, row: number) => (col < 0 || row < 0 || col >= cols || row >= rows ? -1 : row * cols + col);
  const halfOf = (i: number) => ramparts.get(styles[look[i]].style) ?? (styles[look[i]].style === FLOOR_STYLES.wood ? WOOD_WALL : STONE_WALL);
  return (ux, uy) => {
    const { col, row } = straightCell(cols, rows, ux, uy);
    const i = row * cols + col;
    if (!line[i]) return 'own';
    if (ring[i] === 2 && solid(i)) return 'wall'; // a tower fills its cell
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
  forge: 1.25,
  anvil: 1,
  grindstone: 1,
  workbench: 1.25,
  weaponrack: 1,
  sacks: 1,
  cart: 1.75,
  statue: 1,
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
  const land = landOf(areas, cols, rows);
  const keys = new Set(areas.flatMap((a) => areaParts(a, land.cols, land.rows)).map(areaKey)); // the houses of a settlement each have their own
  const { cells } = areaLayout(BIOMES[0], areas, cols, rows);
  const covered = (f: Furniture) => {
    const { col, row } = axialToOffset(f.q, f.r);
    return col >= cols || row >= rows || !!cells[row * cols + col];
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
  const { cells, built, sealed, ring, props } = areaLayout(biome, areas, cols, rows);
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
      if (ring[i] && cells[j] === '~') continue; // the river runs on under a town wall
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
  if (!opts.areas?.length) return generateTerrain(opts);
  const land = landOf(opts.areas, opts.cols, opts.rows);
  const base = generateTerrain({ ...opts, ...land });
  // the size of the whole map, with the strip of the floors
  const [cols, rows] = [base.cols + opts.cols - land.cols, base.rows + opts.rows - land.rows];
  const biome = typeof opts.biome === 'string' ? (BIOMES.find((b) => b.id === opts.biome) ?? BIOMES[0]) : opts.biome;
  const terrain = stampAreas(regrid(base.terrain, base, cols, rows), cols, rows, opts.areas, biome, true);
  const { built, path } = areaLayout(biome, opts.areas, cols, rows);
  const enter = (col: number, row: number): GeneratedTerrain => {
    const o = offsetToAxial(col, row);
    return { cols, rows, terrain, entrance: cellCenterFraction(cols, rows, o.q, o.r) };
  };
  // a road that leaves the landscape at the bottom is where the heroes come from
  const low = base.rows - 1;
  const ways = [...path.subarray(low * cols, low * cols + base.cols)].flatMap((p, col) => (p === 2 && terrain[low][col] === '.' ? [col] : []));
  if (ways.length)
    return enter(
      ways.reduce((x, y) => (Math.abs(y - base.cols / 2) < Math.abs(x - base.cols / 2) ? y : x)),
      low,
    );
  const cell = fractionToCell(base.cols, base.rows, base.entrance.x, base.entrance.y);
  const o = axialToOffset(cell.q, cell.r);
  if (terrain[o.row][o.col] === '.' && !built[o.row * cols + o.col])
    return cols === base.cols && rows === base.rows ? { ...base, terrain } : enter(o.col, o.row);
  let best = o;
  let bestScore = Infinity;
  for (let row = 0; row < base.rows; row++)
    for (let col = 0; col < base.cols; col++) {
      if (terrain[row][col] !== '.') continue;
      const score = (low - row) * 2 + Math.abs(col - base.cols / 2) * 0.5 + (built[row * cols + col] ? 1000 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { col, row };
      }
    }
  return enter(best.col, best.row);
}
