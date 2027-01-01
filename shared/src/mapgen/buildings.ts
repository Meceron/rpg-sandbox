// The furnished buildings of the map generator: floor plans on a small rectangular grid (walls, doors, rooms, furniture).
// A plan is made from its size and seed alone, so the generator and the painter always agree on it. The furniture stands on
// plain floor: on the battle map it is made of objects the DM can move (areaFurniture), and those slow whoever climbs over.
import type { BiomeStyle } from './biomes';
import { hash2, mulberry32, valueNoise } from './noise';

export type BuildingKind = 'house' | 'inn' | 'shop' | 'smithy' | 'market' | 'temple' | 'castle';

/** Ground plans that are not a rectangle: a wing at the right (l) or the left (j) of the door, one on both sides around a yard (u), a cross. */
export type BuildingShape = 'l' | 'j' | 'u' | 'cross';
export const SHAPE_NAMES: Record<BuildingShape, string> = { l: 'L alak', j: 'L alak, tükrözve', u: 'U alak, udvarral', cross: 'Kereszt' };

/** How a building stands: its entrance looks south, or north (`flip`), or east / west (`door`); without a `shape` it is a rectangle. */
export interface BuildingForm {
  flip?: boolean;
  door?: 'e' | 'w';
  shape?: BuildingShape;
}

/** What the floor of a cell is made of: planks, stone slabs, the cobbles of a yard or street, or the trodden earth of a road. */
export type FloorKind = 'wood' | 'stone' | 'yard' | 'dirt';

export type PropKind =
  | 'table'
  | 'longtable'
  | 'bed'
  | 'counter'
  | 'shelf'
  | 'hearth'
  | 'altar'
  | 'pew'
  | 'throne'
  | 'rug'
  | 'candle'
  | 'stall'
  | 'well'
  | 'crate'
  | 'barrel'
  | 'forge'
  | 'anvil'
  | 'grindstone'
  | 'workbench'
  | 'weaponrack'
  | 'sacks'
  | 'cart'
  | 'statue'
  | 'stairsup'
  | 'stairsdown';

export interface Prop {
  kind: PropKind;
  /** The cell of the map it stands on. */
  col: number;
  row: number;
  /** Which way it is turned (degrees clockwise; 0 = its front faces south). */
  rot: number;
  /** The colour (0..1) when neighbours have to match; absent = by the cell. */
  tone?: number;
  /** It lies across: in a building whose entrance looks east or west (for the painter; `rot` already counts with it). */
  across?: boolean;
  /** Stairs: the same on both ends (see Furniture.link). */
  link?: string;
}

export interface BuildingPlan {
  w: number;
  h: number;
  /** One terrain character per cell, row after row; '' = the ground outside, in the corner of a building that is not a rectangle. */
  cells: string[];
  floors: FloorKind[];
  props: Prop[];
}

export interface BuildingDef {
  id: BuildingKind;
  name: string;
  icon: string;
  minW: number;
  minH: number;
  /** The size of one placed with a click. */
  w: number;
  h: number;
}

export const BUILDINGS: BuildingDef[] = [
  { id: 'house', name: 'Ház', icon: '🏠', minW: 5, minH: 5, w: 9, h: 7 },
  { id: 'inn', name: 'Fogadó', icon: '🍺', minW: 10, minH: 9, w: 15, h: 12 },
  { id: 'shop', name: 'Bolt', icon: '🛒', minW: 7, minH: 7, w: 9, h: 9 },
  { id: 'smithy', name: 'Kovácsműhely', icon: '⚒️', minW: 8, minH: 7, w: 12, h: 9 },
  { id: 'market', name: 'Piac', icon: '🎪', minW: 8, minH: 7, w: 14, h: 11 },
  { id: 'temple', name: 'Templom', icon: '⛪', minW: 7, minH: 9, w: 11, h: 15 },
  { id: 'castle', name: 'Vár', icon: '🏰', minW: 18, minH: 16, w: 24, h: 22 },
];

export const buildingById = (id: string): BuildingDef | undefined => BUILDINGS.find((b) => b.id === id);

/** The shapes a building can have besides the rectangle. */
export const shapesOf = (kind: string): BuildingShape[] =>
  kind === 'temple' ? ['cross'] : ['house', 'inn', 'shop', 'smithy'].includes(kind) ? ['l', 'j', 'u'] : [];

/** The least size of a building as it stands on the map. */
export function leastSize(def: { id: string; minW: number; minH: number }, { door, shape }: BuildingForm): { w: number; h: number } {
  let [w, h] = [def.minW, def.minH];
  if (shape === 'cross') [w, h] = [11, 12];
  else if (shape) [w, h] = [shape === 'u' ? Math.max(11, w + 3) : Math.max(8, w + 1), h + WING];
  return door ? { w: h, h: w } : { w, h };
}
/** How far a wing stands out at least. */
const WING = 3;

/** The part of a shaped building (its entrance to the south) that is a rectangle of its own and can have other floors: without the wings, of a cross the nave. */
export function mainBlock(kind: BuildingKind, w: number, h: number, shape?: BuildingShape): { col: number; row: number; w: number; h: number } {
  if (shape === 'cross') {
    const cut = crossCut(w);
    return { col: cut, row: 0, w: w - 2 * cut, h };
  }
  return { col: 0, row: 0, w, h: shape ? Math.max(buildingById(kind)!.minH, h - Math.max(WING, Math.round(h * 0.4))) : h };
}
/** How wide the corners cut from a cross are. */
const crossCut = (w: number): number => Math.min(Math.floor(w / 4), Math.floor((w - 7) / 2));

const NO_WATER = { shallow: [92, 140, 150], deep: [38, 84, 108], foam: [186, 208, 200] } as BiomeStyle['water'];

/** The looks of the floors, in the same form as a biome's style, so the same painter fills them. */
export const FLOOR_STYLES: Record<FloorKind, BiomeStyle> = {
  wood: {
    floor: 'planks',
    ground: [
      [146, 106, 68],
      [164, 122, 80],
    ],
    patch: [176, 134, 90],
    wall: {
      kind: 'solid',
      ground: [92, 74, 60],
      colors: [
        [50, 38, 30],
        [150, 122, 96],
      ],
      accent: [96, 78, 56],
    },
    difficult: {
      kind: 'rubble',
      ground: [130, 96, 62],
      colors: [
        [80, 62, 44],
        [168, 134, 96],
      ],
    },
    water: NO_WATER,
    floorScatter: [],
    waterScatter: [],
  },
  stone: {
    floor: 'slabs',
    ground: [
      [150, 144, 134],
      [166, 160, 148],
    ],
    patch: [178, 172, 160],
    wall: {
      kind: 'solid',
      ground: [86, 84, 88],
      colors: [
        [44, 42, 46],
        [150, 146, 146],
      ],
      accent: [80, 88, 80],
    },
    difficult: {
      kind: 'rubble',
      ground: [130, 125, 116],
      colors: [
        [84, 80, 76],
        [170, 164, 152],
      ],
    },
    water: NO_WATER,
    floorScatter: [],
    waterScatter: [],
  },
  yard: {
    floor: 'cobbles',
    ground: [
      [138, 126, 106],
      [154, 142, 120],
    ],
    patch: [164, 152, 130],
    wall: {
      kind: 'solid',
      ground: [86, 84, 88],
      colors: [
        [44, 42, 46],
        [150, 146, 146],
      ],
      accent: [80, 88, 80],
    },
    difficult: {
      kind: 'rubble',
      ground: [122, 112, 94],
      colors: [
        [84, 78, 68],
        [170, 158, 136],
      ],
    },
    water: NO_WATER,
    floorScatter: [
      { kind: 'pebble', colors: [[128, 120, 106]], density: 0.05 },
      {
        kind: 'tuft',
        colors: [
          [92, 110, 60],
          [128, 140, 78],
        ],
        density: 0.05,
      },
    ],
    waterScatter: [],
  },
  dirt: {
    ground: [
      [142, 116, 80],
      [164, 136, 96],
    ],
    patch: [122, 98, 68],
    wall: {
      kind: 'solid',
      ground: [86, 84, 88],
      colors: [
        [44, 42, 46],
        [150, 146, 146],
      ],
      accent: [80, 88, 80],
    },
    difficult: {
      kind: 'rubble',
      ground: [124, 102, 72],
      colors: [
        [84, 78, 68],
        [170, 158, 136],
      ],
    },
    water: NO_WATER,
    floorScatter: [
      { kind: 'pebble', colors: [[136, 124, 106]], density: 0.12 },
      { kind: 'pebble', colors: [[112, 92, 66]], density: 0.08 },
    ],
    waterScatter: [],
  },
};

/** The town walls: how they look, and half their thickness on the picture (hex sizes). */
export const RAMPARTS: Record<string, { style: BiomeStyle; half: number }> = {
  palisade: {
    half: 0.24,
    style: {
      ...FLOOR_STYLES.dirt,
      wall: {
        kind: 'solid',
        ground: [116, 84, 54],
        colors: [
          [62, 44, 28],
          [158, 120, 80],
        ],
        accent: [96, 88, 56],
      },
    },
  },
  townwall: {
    half: 0.42,
    style: {
      ...FLOOR_STYLES.yard,
      wall: {
        kind: 'solid',
        ground: [128, 124, 122],
        colors: [
          [60, 58, 62],
          [176, 172, 168],
        ],
        accent: [96, 104, 92],
      },
    },
  },
};

const PLOUGHED: BiomeStyle = {
  ...FLOOR_STYLES.dirt,
  floor: 'furrows',
  ground: [
    [112, 82, 54],
    [130, 98, 64],
  ],
  patch: [98, 72, 48],
  floorScatter: [],
};
const GREENS: BiomeStyle = {
  ...PLOUGHED,
  ground: [
    [96, 108, 54],
    [116, 122, 62],
  ],
  patch: [120, 98, 62],
  floorScatter: [
    {
      kind: 'tuft',
      colors: [
        [84, 134, 58],
        [142, 176, 84],
      ],
      density: 0.7,
    },
  ],
};
const WHEAT: BiomeStyle = {
  ...PLOUGHED,
  ground: [
    [186, 154, 74],
    [204, 172, 90],
  ],
  patch: [170, 138, 66],
  difficult: {
    kind: 'reeds',
    ground: [188, 154, 72],
    colors: [
      [198, 162, 70],
      [236, 206, 116],
    ],
  },
};
/** What grows on a field; it stands high enough on the last one to be difficult ground. The furrows run east, or south with `Down`. */
export const CROPS: { id: string; style: BiomeStyle; high?: boolean }[] = [
  { id: 'ploughed', style: PLOUGHED },
  { id: 'greens', style: GREENS },
  { id: 'wheat', style: WHEAT, high: true },
  { id: 'ploughedDown', style: { ...PLOUGHED, floor: 'furrowsdown' } },
  { id: 'greensDown', style: { ...GREENS, floor: 'furrowsdown' } },
  { id: 'wheatDown', style: { ...WHEAT, floor: 'furrowsdown' }, high: true },
];

/** The dark around a floor that is not the ground floor: it lies on the same map, but nothing leads there except its stairs. */
export const VOID_STYLE: BiomeStyle = {
  ...FLOOR_STYLES.stone,
  floor: undefined,
  ground: [
    [22, 20, 26],
    [26, 24, 30],
  ],
  patch: [24, 22, 28],
  wall: {
    kind: 'solid',
    ground: [22, 20, 26],
    colors: [
      [16, 14, 20],
      [30, 28, 34],
    ],
    accent: [24, 22, 28],
  },
};

const frac = (v: number): number => v - Math.floor(v);

/** The pattern of a made floor as a brightness factor at a point (hex sizes): the seams are dark, every plank / slab has its own tone. */
export function floorPattern(kind: NonNullable<BiomeStyle['floor']>, x: number, y: number, seed: number): number {
  if (kind === 'furrows' || kind === 'furrowsdown') {
    const [across, along] = kind === 'furrows' ? [y, x] : [x, y];
    return 0.92 + 0.2 * Math.sin((across + 0.12 * (valueNoise(along * 0.8, across * 0.8, seed + 63) - 0.5)) * ((Math.PI * 2) / 0.5));
  }
  const [len, wid, seam] = kind === 'planks' ? [2.6, 0.3, 0.035] : kind === 'slabs' ? [0.87, 0.75, 0.03] : [0.34, 0.28, 0.05];
  const row = Math.floor(y / wid);
  const shift = kind === 'slabs' ? (row & 1) * 0.5 : hash2(row, 5, seed + 61);
  const u = x / len + shift;
  const dx = Math.min(frac(u), 1 - frac(u)) * len;
  const dy = Math.min(frac(y / wid), 1 - frac(y / wid)) * wid;
  const tone = 0.9 + 0.2 * hash2(Math.floor(u), row, seed + 62);
  return Math.min(dx, dy) < seam ? tone * 0.72 : tone;
}

class Draft {
  readonly cells: string[];
  readonly floors: FloorKind[];
  readonly props: Prop[] = [];
  private taken = new Set<number>();
  constructor(
    readonly w: number,
    readonly h: number,
    floor: FloorKind,
  ) {
    this.cells = new Array(w * h).fill('.');
    this.floors = new Array(w * h).fill(floor);
  }
  set(c: number, r: number, ch: string): void {
    if (c >= 0 && r >= 0 && c < this.w && r < this.h) {
      this.cells[r * this.w + c] = ch;
      this.taken.delete(r * this.w + c);
    }
  }
  /** A walled room (corner to corner, the walls included) with a floor of its own. */
  room(c0: number, r0: number, c1: number, r1: number, floor: FloorKind): void {
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        this.set(c, r, r === r0 || r === r1 || c === c0 || c === c1 ? '#' : '.');
        this.floors[r * this.w + c] = floor;
      }
  }
  /** Furniture out of the way of the doors. */
  tuck(kind: PropKind, c: number, r: number): void {
    const door = (x: number, y: number) => x >= 0 && x < this.w && this.cells[y * this.w + x] === '+';
    if (!door(c, r - 1) && !door(c, r + 1) && !door(c - 1, r) && !door(c + 1, r)) this.put(kind, c, r);
  }
  /** Furniture on a free cell; something may still stand on `flat` things (a rug, a candle). */
  put(kind: PropKind, c: number, r: number, flat = false, tone?: number): void {
    const i = r * this.w + c;
    if (c < 0 || r < 0 || c >= this.w || r >= this.h || this.cells[i] !== '.' || this.taken.has(i)) return;
    this.props.push({ kind, col: c, row: r, rot: 0, ...(tone === undefined ? {} : { tone }) });
    if (!flat) this.taken.add(i);
  }
}

const mid = (a: number, b: number): number => Math.floor((a + b) / 2);

function house(d: Draft, rnd: () => number): void {
  const { w, h } = d;
  d.room(0, 0, w - 1, h - 1, 'wood');
  // a bedroom on the right when there is space for one
  const split = w >= 8 ? w - 4 - Math.floor(rnd() * Math.max(1, w - 9) * 0.4) : w - 1;
  if (split < w - 1) {
    for (let r = 1; r < h - 1; r++) d.set(split, r, '#');
    d.set(split, 1 + Math.floor(rnd() * (h - 2)), '+');
    d.put('bed', w - 2, 1);
    if (h >= 7) d.put('bed', w - 2, 3);
    d.put('crate', w - 2, h - 2);
  } else {
    d.put('bed', w - 2, 1);
  }
  d.put('hearth', mid(1, split - 1), 1);
  d.put('table', mid(1, split - 1), mid(1, h - 1));
  d.put('barrel', 1, 1);
  d.put('shelf', 1, h - 2);
  d.set(mid(1, split - 1) + (split > 4 ? 1 : 0), h - 1, '+');
}

function inn(d: Draft): void {
  const { w, h } = d;
  d.room(0, 0, w - 1, h - 1, 'wood');
  // the guest rooms in a row at the top, each with its own door to the common room
  const wall = h >= 11 ? 4 : 3;
  for (let c = 1; c < w - 1; c++) d.set(c, wall, '#');
  const n = Math.max(2, Math.floor((w - 1) / 4));
  const edge = (k: number) => Math.round((k * (w - 1)) / n);
  for (let k = 0; k < n; k++) {
    if (k) for (let r = 1; r < wall; r++) d.set(edge(k), r, '#');
    d.set(mid(edge(k), edge(k + 1)), wall, '+');
    d.put('bed', edge(k) + 1, 1);
    if (edge(k + 1) - edge(k) > 3) d.put('crate', edge(k + 1) - 1, 1);
  }
  // the bar on the right with the barrels behind it, tables in the rest
  const bar = w - 4;
  for (let r = wall + 2; r <= h - 3; r++) {
    d.put('counter', bar, r);
    d.put('barrel', w - 2, r);
  }
  d.put('hearth', 1, mid(wall + 1, h - 2));
  for (let r = wall + 2; r <= h - 3; r += 2) for (let c = 3 + ((r - wall) % 4 === 0 ? 1 : 0); c < bar - 1; c += 3) d.put('table', c, r);
  d.set(mid(1, bar), h - 1, '+');
}

function shop(d: Draft): void {
  const { w, h } = d;
  d.room(0, 0, w - 1, h - 1, 'wood');
  const wall = h >= 9 ? 3 : 2; // the storeroom behind
  for (let c = 1; c < w - 1; c++) d.set(c, wall, '#');
  d.set(w - 3, wall, '+');
  for (let c = 1; c < w - 3; c++) d.put(c % 2 ? 'crate' : 'barrel', c, 1);
  for (let c = 1; c < w - 3; c++) d.put('counter', c, wall + 2);
  for (let r = wall + 3; r < h - 1; r++) {
    d.put('shelf', 1, r);
    d.put('shelf', w - 2, r);
  }
  d.set(mid(0, w - 1), h - 1, '+');
}

function smithy(d: Draft): void {
  const { w, h } = d;
  d.room(0, 0, w - 1, h - 1, 'stone');
  let e = w - 2; // the last column of the workshop
  if (w >= 11) {
    // the smith's room beside it
    const wall = w - 4;
    e = wall - 1;
    for (let r = 1; r < h - 1; r++) {
      d.set(wall, r, '#');
      for (const c of [wall + 1, wall + 2]) d.floors[r * w + c] = 'wood';
    }
    d.set(wall, h - 3, '+');
    d.put('bed', w - 2, 1);
    d.put('crate', wall + 1, 1);
    d.put('shelf', w - 2, h - 2);
  }
  const m = mid(1, e);
  // the forge at the back wall with the coal and the water beside it, the anvil before it
  d.put('forge', m, 1);
  d.put('sacks', m - 1, 1);
  d.put('barrel', m + 1, 1);
  d.put('anvil', m, 3);
  d.put('weaponrack', 1, 1);
  d.put('shelf', e, 1);
  d.put('workbench', 1, 3);
  d.put('grindstone', e, 3);
  if (h >= 9) {
    d.put('crate', 1, h - 2);
    d.put('weaponrack', 1, 5);
  }
  if (e >= 10) d.put('anvil', m + 3, 3);
  // a wide door for the horses and carts
  d.set(m, h - 1, '+');
  d.set(m + 1, h - 1, '+');
}

function market(d: Draft): void {
  const { w, h } = d;
  const mc = mid(0, w - 1);
  const mr = mid(0, h - 1);
  d.put('well', mc, mr);
  const near = (c: number, r: number) => Math.abs(c - mc) <= 1 && Math.abs(r - mr) <= 1;
  for (let r = 1; r < h - 1; r += 2)
    for (let c = 1; c + 1 < w - 1; c += 4) {
      if (near(c, r) || near(c + 1, r)) continue;
      const tone = hash2(c, r, 9);
      d.put('stall', c, r, false, tone);
      d.put('stall', c + 1, r, false, tone);
      if (!near(c + 2, r) && c + 2 < w - 1 && (c + r) % 3 !== 0) d.put((c + r) % 2 ? 'crate' : 'barrel', c + 2, r);
    }
}

function temple(d: Draft): void {
  const { w, h } = d;
  d.room(0, 0, w - 1, h - 1, 'stone');
  const m0 = mid(0, w - 1);
  const m1 = Math.ceil((w - 1) / 2);
  const wide = w >= 11; // columns along the aisles
  if (wide)
    for (let r = 4; r < h - 2; r += 3) {
      d.set(2, r, '#');
      d.set(w - 3, r, '#');
    }
  for (let c = m0; c <= m1; c++) {
    d.put('altar', c, 2);
    for (let r = 3; r < h - 1; r++) d.put('rug', c, r, true);
    d.set(c, h - 1, '+');
  }
  d.put('candle', m0 - 2, 2, true);
  d.put('candle', m1 + 2, 2, true);
  for (let r = 5; r < h - 2; r += 2)
    for (let c = wide ? 3 : 1; c < m0; c++) {
      d.put('pew', c, r);
      d.put('pew', w - 1 - c, r);
    }
}

/** A temple with a crossing: the altar in the upper arm, the pews in the lower one, a statue in both side arms. */
function crossTemple(d: Draft): void {
  const { w, h } = d;
  const cut = crossCut(w);
  const t0 = Math.max(3, Math.round(h * 0.2));
  const t1 = t0 + Math.max(5, Math.floor(h * 0.35)) - 1;
  const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < w && r < h && ((c >= cut && c < w - cut) || (r >= t0 && r <= t1));
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      let edge = false;
      for (const dr of [-1, 0, 1]) for (const dc of [-1, 0, 1]) edge ||= !inside(c + dc, r + dr);
      d.set(c, r, !inside(c, r) ? '' : edge ? '#' : '.');
      d.floors[r * w + c] = 'stone';
    }
  const m0 = mid(0, w - 1);
  const m1 = Math.ceil((w - 1) / 2);
  for (let c = m0; c <= m1; c++) {
    d.put('altar', c, 2);
    for (let r = 3; r < h - 1; r++) d.put('rug', c, r, true);
    d.set(c, h - 1, '+');
  }
  d.put('candle', m0 - 2, 2, true);
  d.put('candle', m1 + 2, 2, true);
  for (const c of [1, w - 2]) {
    d.put('statue', c, mid(t0, t1));
    d.put('candle', c, t0 + 1, true);
    d.put('candle', c, t1 - 1, true);
  }
  for (let r = t1; r < h - 2; r += 2)
    for (let c = cut + 1; c < m0; c++) {
      d.put('pew', c, r);
      d.put('pew', w - 1 - c, r);
    }
}

/** What is in the wing at the right and in the one at the left of the door. */
type WingUse = 'store' | 'beds' | 'home' | 'parlour' | 'stable' | 'coal';
const WINGS: Partial<Record<BuildingKind, [WingUse, WingUse]>> = {
  house: ['store', 'beds'],
  inn: ['parlour', 'stable'],
  shop: ['home', 'store'],
  smithy: ['home', 'coal'],
};
/** What stands in a wing (its floor, corner to corner); `out` = the column at the outer wall. */
function wing(d: Draft, use: WingUse, c0: number, r0: number, c1: number, r1: number, out: number): void {
  const inner = out === c1 ? c0 : c1;
  if (use === 'beds') {
    d.tuck('bed', out, r0);
    if (r1 - r0 >= 3) d.tuck('bed', out, r1);
    d.tuck('crate', inner, r1);
  } else if (use === 'home') {
    d.tuck('bed', out, r1);
    d.tuck('shelf', out, r0);
    if (r1 - r0 >= 3) d.tuck('table', mid(c0, c1), mid(r0, r1));
  } else if (use === 'parlour') {
    d.tuck('hearth', mid(c0, c1), r1);
    d.tuck('table', out, r0);
    if (r1 - r0 >= 4) d.tuck('table', out, r1 - 1);
  } else {
    if (use === 'stable') for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) d.floors[r * d.w + c] = 'dirt';
    const goods: PropKind[] = use === 'store' ? ['shelf', 'crate', 'barrel'] : use === 'coal' ? ['sacks', 'sacks', 'crate'] : ['sacks', 'barrel'];
    for (let r = r0; r <= r1; r += use === 'stable' ? 2 : 1) d.tuck(goods[(r - r0) % goods.length], out, r);
    d.tuck(goods[1], inner, r1);
  }
}

/** A building with a wing at the right of its door, or with one on both sides: the usual plan as the main block at the back, the wings before it. */
function winged(d: Draft, kind: BuildingKind, both: boolean, rnd: () => number): void {
  const { w, h } = d;
  const main = new Draft(w, mainBlock(kind, w, h, 'l').h, 'yard');
  PLANS[kind](main, rnd);
  const m = main.h - 1; // the front wall of the main block, the back wall of the wings
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      d.set(c, r, r <= m ? main.cells[r * w + c] : '');
      if (r <= m) d.floors[r * w + c] = main.floors[r * w + c];
    }
  const wide = both ? Math.max(4, Math.min(6, Math.round(w * 0.28))) : Math.max(4, Math.min(7, Math.round(w * 0.34)));
  const free = [both ? wide : 1, w - wide - 1]; // where the main block can be entered from the front
  const wings = both ? [w - wide, 0] : [w - wide];

  // the ground between the wings: a paved yard, or the smith's
  const paved = both || kind === 'smithy';
  if (paved)
    for (let r = m + 1; r < h; r++)
      for (let c = both ? wide : 0; c < w - wide; c++) {
        d.set(c, r, '.');
        d.floors[r * w + c] = kind === 'smithy' ? 'dirt' : 'yard';
      }

  const doors = Array.from({ length: w }, (_, c) => c).filter((c) => main.cells[m * w + c] === '+');
  const opens = (c: number) => d.cells[(m - 1) * w + c] === '.';
  const things = main.props.filter((p) => p.kind !== 'rug').map((p) => p.row * w + p.col);
  const way: number[] = []; // the cells before the doors stay free
  for (const c of doors) d.set(c, m, '#');
  for (const c0 of wings) {
    const c1 = c0 + wide - 1;
    d.room(c0, m, c1, h - 1, 'wood');
    const inner = c0 ? c0 : c1; // its wall at the yard
    const cols = Array.from({ length: wide - 2 }, (_, k) => c0 + 1 + k).filter(opens);
    const cost = (c: number) => Math.abs(c - inner) + (things.includes((m - 1) * w + c) ? 5 : 0);
    const c = cols.reduce((x, y) => (cost(y) < cost(x) ? y : x));
    d.set(c, m, '+');
    way.push((m - 1) * w + c);
    d.set(inner, mid(m + 1, h - 2), '+');
  }
  let front = doors.filter((c) => c >= free[0] && c <= free[1]);
  if (!front.length) {
    const cols = Array.from({ length: free[1] - free[0] + 1 }, (_, k) => free[0] + k).filter(opens);
    front = [cols.reduce((x, y) => (Math.abs(y - doors[0]) < Math.abs(x - doors[0]) ? y : x))];
  }
  for (const c of front) {
    d.set(c, m, '+');
    way.push((m - 1) * w + c);
  }

  for (const p of main.props) if (!way.includes(p.row * w + p.col)) d.put(p.kind, p.col, p.row, p.kind === 'rug' || p.kind === 'candle', p.tone);
  wings.forEach((c0, k) => wing(d, WINGS[kind]![k], c0 + 1, m + 1, c0 + wide - 2, h - 2, c0 ? w - 2 : 1));
  if (!paved) return;
  const [y0, y1] = [both ? wide : 0, w - wide - 1];
  if (kind === 'smithy') {
    d.tuck('cart', mid(y0, y1), h - 2);
    d.tuck('sacks', y0, m + 1);
  } else if (y1 - y0 >= 4 && h - m >= 5) d.tuck('well', mid(y0, y1), mid(m + 1, h - 1));
  d.tuck('crate', y1, h - 1);
  d.tuck('barrel', y0, h - 1);
}

/** The row of the keep's front wall. */
export const keepDepth = (h: number): number => Math.max(6, Math.floor(h * 0.45));

function castle(d: Draft): void {
  const { w, h } = d;
  // the curtain wall, a yard inside it
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (r === 0 || r === h - 1 || c === 0 || c === w - 1) d.set(c, r, '#');
  // four corner towers, their doors open to the yard
  for (const right of [false, true])
    for (const low of [false, true]) {
      const c0 = right ? w - 4 : 0;
      const r0 = low ? h - 4 : 0;
      d.room(c0, r0, c0 + 3, r0 + 3, 'stone');
      d.set(right ? w - 4 : 3, low ? h - 3 : 2, '+');
      d.put(low ? 'barrel' : 'crate', right ? w - 2 : 1, low ? h - 2 : 1);
    }
  // the keep: great hall with the throne, two chambers beside it in a big one
  const kb = keepDepth(h);
  const k0 = 5;
  const k1 = w - 6;
  d.room(k0, 0, k1, kb, 'stone');
  let h0 = k0;
  let h1 = k1;
  if (k1 - k0 >= 13) {
    h0 = k0 + 4;
    h1 = k1 - 4;
    for (let r = 1; r < kb; r++) {
      d.set(h0, r, '#');
      d.set(h1, r, '#');
    }
    d.set(h0, kb - 2, '+');
    d.set(h1, kb - 2, '+');
    d.put('bed', k0 + 1, 1);
    d.put('hearth', k0 + 3, 1);
    d.put('table', k0 + 2, 4);
    for (let r = 1; r < kb - 3; r += 2) d.put('shelf', k1 - 1, r);
    d.put('crate', h1 + 1, 1);
  }
  const m0 = mid(h0, h1);
  const m1 = Math.ceil((h0 + h1) / 2);
  d.put('throne', m0, 1);
  for (let c = m0; c <= m1; c++) {
    for (let r = 2; r < kb; r++) d.put('rug', c, r, true);
    d.set(c, kb, '+');
  }
  if (m0 - h0 >= 3)
    for (let r = 3; r < kb - 1; r++) {
      d.put('longtable', m0 - 2, r);
      d.put('longtable', m1 + 2, r);
    }
  // the yard: a gate in the south wall, a well, quarters and a store against the side walls
  d.set(mid(0, w - 1), h - 1, '+');
  d.set(Math.ceil((w - 1) / 2), h - 1, '+');
  d.put('well', mid(0, w - 1), mid(kb, h - 1));
  const q0 = kb + 2;
  const q1 = h - 6;
  if (q1 - q0 >= 3) {
    d.room(0, q0, 5, q1, 'wood');
    d.set(5, mid(q0, q1), '+');
    d.room(w - 6, q0, w - 1, q1, 'wood');
    d.set(w - 6, mid(q0, q1), '+');
    for (let r = q0; r <= q1; r++) for (const c of [0, w - 1]) d.floors[r * w + c] = 'yard'; // the curtain wall stays stone
    for (let r = q0 + 1; r < q1; r += 2) {
      d.put('bed', 1, r);
      d.put('crate', w - 2, r);
      d.put('barrel', w - 3, r);
    }
  } else {
    d.put('crate', 1, kb + 1);
    d.put('barrel', w - 2, kb + 1);
  }
}

const AT_WALL = new Set<PropKind>(['shelf', 'hearth', 'forge', 'workbench', 'weaponrack']);

/** Which way every piece is turned: its back to the wall it stands at, a bar along its row, the pews to the altar. */
function turned(p: BuildingPlan, flip: boolean): BuildingPlan {
  const wall = (c: number, r: number) => p.cells[r * p.w + c] === '#';
  const same = (q: Prop, dc: number, dr: number) => p.props.some((o) => o.kind === q.kind && o.col === q.col + dc && o.row === q.row + dr);
  const rotOf = (q: Prop): number => {
    const [above, below] = [wall(q.col, q.row - 1), wall(q.col, q.row + 1)];
    if (q.kind === 'longtable') return 90;
    if (q.kind === 'counter') return same(q, 0, -1) || same(q, 0, 1) ? 90 : 0;
    if (q.kind === 'pew' || q.kind === 'altar' || q.kind === 'throne') return flip ? 180 : 0;
    if (q.kind === 'bed') return below && !above ? 180 : 0;
    if (!AT_WALL.has(q.kind)) return 0;
    if (above) return 0;
    return wall(q.col - 1, q.row) ? 270 : wall(q.col + 1, q.row) ? 90 : below ? 180 : 0;
  };
  return { ...p, props: p.props.map((q) => ({ ...q, rot: rotOf(q) })) };
}

const PLANS: Record<BuildingKind, (d: Draft, rnd: () => number) => void> = { house, inn, shop, smithy, market, temple, castle };

/** The same plan (its door to the south) with the door to the east or to the west. */
export function sideways(p: BuildingPlan, door: 'e' | 'w'): BuildingPlan {
  const [w, h] = [p.h, p.w];
  const col = (r: number) => (door === 'e' ? r : p.h - 1 - r);
  const turn = <T>(list: T[]): T[] => {
    const out = new Array<T>(w * h);
    list.forEach((x, i) => (out[(i % p.w) * w + col(Math.floor(i / p.w))] = x));
    return out;
  };
  const props = p.props.map((q): Prop => {
    const at = { ...q, col: col(q.row), row: q.col };
    if (q.link) return at; // stairs are always seen from the same side
    return { ...at, rot: door === 'e' ? (630 - q.rot) % 360 : (q.rot + 90) % 360, across: true };
  });
  return { w, h, cells: turn(p.cells), floors: turn(p.floors), props };
}

/** The floor plan of a building; its door looks south unless its form says otherwise. */
export function planBuilding(kind: BuildingKind, w: number, h: number, seed: number, { flip = false, door, shape }: BuildingForm = {}): BuildingPlan {
  if (door) return sideways(planBuilding(kind, h, w, seed, { shape }), door);
  const d = new Draft(w, h, 'yard');
  const rnd = mulberry32(seed);
  if (shape === 'cross') crossTemple(d);
  else if (shape) winged(d, kind, shape === 'u', rnd);
  else PLANS[kind](d, rnd);
  let p: BuildingPlan = { w, h, cells: d.cells, floors: d.floors, props: d.props };
  const at = (f: (c: number, r: number) => number) => {
    const mirror = <T>(list: T[]): T[] => list.map((_, i) => list[f(i % w, Math.floor(i / w))]);
    return { cells: mirror(p.cells), floors: mirror(p.floors) };
  };
  if (shape === 'j') p = { ...p, ...at((c, r) => r * w + w - 1 - c), props: p.props.map((q) => ({ ...q, col: w - 1 - q.col })) };
  if (flip) p = { ...p, ...at((c, r) => (h - 1 - r) * w + c), props: p.props.map((q) => ({ ...q, row: h - 1 - q.row })) };
  return turned(p, flip);
}
