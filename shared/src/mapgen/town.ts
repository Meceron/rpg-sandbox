// Ready-made settlements of the map generator: a village or a town quarter laid out from its size and seed alone. The plan is
// only a list of the ordinary parts (a clearing, streets, a market square, buildings), so everything that knows those parts
// knows a settlement too, and it can be taken apart and changed piece by piece.
//
// The streets run from west to east and most doors look north or south to them; lanes cross them, and today's plan turns some of the
// corner houses to those. Between the streets lie bands of ground, cut into plots by the lanes. The square, the inn, the temple and the shop are placed first,
// around the middle, then houses fill what is left.
import { BUILDINGS, buildingById, leastSize, type BuildingForm, type BuildingKind, type BuildingShape } from './buildings';
import { mulberry32 } from './noise';

export type TownKind = 'village' | 'quarter';

export interface TownDef {
  id: TownKind;
  name: string;
  icon: string;
  minW: number;
  minH: number;
  w: number;
  h: number;
}

export const TOWNS: TownDef[] = [
  { id: 'village', name: 'Falu', icon: '🏡', minW: 30, minH: 20, w: 38, h: 26 },
  { id: 'quarter', name: 'Városnegyed', icon: '🏙', minW: 34, minH: 31, w: 56, h: 44 },
];

export const townById = (id: string): TownDef | undefined => TOWNS.find((t) => t.id === id);

/** A part of a settlement; the place is counted from its top left corner. */
export interface TownPart extends BuildingForm {
  kind: BuildingKind | 'clearing' | 'road' | 'street';
  col: number;
  row: number;
  w: number;
  h: number;
}

export interface TownPlan {
  parts: TownPart[];
  /** Where the settlement's roads reach its edge, from this column / row on, two cells wide: the west and east end, the south end. */
  gates: { west: number; east: number; south: number | null };
}

/** The depth a band needs, so that every kind of building fits into it. */
const BAND = 9;

/** A free plot: the cells c0..c1 of a band (r0..r1), with the sides that have a street. */
interface Plot {
  c0: number;
  c1: number;
  r0: number;
  r1: number;
  north: boolean;
  south: boolean;
  /** The columns that lie at a lane, on its west and its east side. */
  west: number | null;
  east: number | null;
}

/**
 * The parts of a settlement. `now` = today's plan, with a smithy, houses with wings and doors to the lanes; without it the plan is the
 * first one, which old recipes were made with: that has to stay as it is, number by number.
 */
export function planTown(kind: TownKind, w: number, h: number, seed: number, now = false): TownPlan {
  const rnd = mulberry32(seed);
  const between = (a: number, b: number): number => a + Math.floor(rnd() * (Math.max(a, b) - a + 1));
  const village = kind === 'village';
  const main = village ? 2 : 3; // the width of the main street; the others and the lanes are 2 wide
  const paving = village ? 'road' : 'street';
  const parts: TownPart[] = [{ kind: 'clearing', col: 0, row: 0, w, h }];

  // the streets and the bands between them
  const streets = Math.max(1, 1 + Math.floor((h - 2 * BAND - main) / (BAND + 3)));
  const middle = Math.floor((streets - 1) / 2);
  const spare = h - (streets + 1) * BAND - (main + 2 * (streets - 1));
  const bands: { r0: number; r1: number }[] = [];
  const streetRow: number[] = [];
  let at = 0;
  for (let k = 0; k <= streets; k++) {
    const deep = BAND + Math.floor(((k + 1) * spare) / (streets + 1)) - Math.floor((k * spare) / (streets + 1));
    bands.push({ r0: at, r1: at + deep - 1 });
    at += deep;
    if (k === streets) break;
    streetRow.push(at);
    const wide = k === middle ? main : 2;
    parts.push({ kind: paving, col: 0, row: at, w, h: wide });
    at += wide;
  }

  // the lanes across them
  const lanes = w < 34 ? 0 : Math.max(1, Math.round(w / 26) - 1);
  const blocks: { c0: number; c1: number }[] = [];
  const laneCol: number[] = [];
  let from = 0;
  for (let k = 1; k <= lanes; k++) {
    const block = (w - 2 * lanes) / (lanes + 1);
    const col = Math.round(block * k + 2 * (k - 1)) + (block >= 18 ? between(-1, 1) : 0);
    laneCol.push(col);
    parts.push({ kind: paving, col, row: 0, w: 2, h });
    blocks.push({ c0: from, c1: col - 1 });
    from = col + 2;
  }
  blocks.push({ c0: from, c1: w - 1 });

  const plots: Plot[] = bands.flatMap((b, k) =>
    blocks.map((x, n) => ({ ...x, ...b, north: k > 0, south: k < streets, west: n > 0 ? x.c0 : null, east: n < blocks.length - 1 ? x.c1 : null })),
  );
  /** A building on a plot at one of its ends, its door on a street; the rest of the plot stays free. */
  const build = (p: Plot, id: BuildingKind, bw: number, bh: number, left: boolean, gap: number, shape?: BuildingShape): void => {
    const north = p.north && (!p.south || rnd() < 0.5);
    const deep = p.r1 - p.r0 + 1;
    const back = village && bh < deep && rnd() < 0.4 ? 1 : 0; // some stand a little back from the street
    const col = left ? p.c0 : p.c1 - bw + 1;
    // a corner house may look at the lane
    const lane = !now || shape ? undefined : col === p.west ? 'w' : col + bw - 1 === p.east ? 'e' : undefined;
    const least = lane && leastSize(buildingById(id)!, { door: lane });
    const door = least && bw >= least.w && bh >= least.h && rnd() < 0.5 ? lane : undefined;
    const form: BuildingForm = { ...(door ? { door } : north ? { flip: true } : {}), ...(shape ? { shape } : {}) };
    parts.push({ kind: id, col, row: north ? p.r0 + back : p.r1 - bh + 1 - back, w: bw, h: bh, ...form });
    if (left) p.c0 = col + bw + gap;
    else p.c1 = col - gap - 1;
  };
  const room = (p: Plot): number => p.c1 - p.c0 + 1;

  // the square: by the main street, in the block nearest to the middle, at the crossing when there is one
  const inner = streets > 1 ? middle + 1 : between(0, 1);
  const bi = blocks.length === 1 ? 0 : between(Math.floor((blocks.length - 1) / 2), Math.ceil((blocks.length - 1) / 2));
  const home = plots[inner * blocks.length + bi];
  const deep = home.r1 - home.r0 + 1;
  const sw = Math.min(Math.max(8, Math.round(w * (village ? 0.26 : 0.28))), 16, room(home));
  const sh = home.north && home.south ? deep : Math.min(deep, 11);
  const left = blocks.length === 1 ? rnd() < 0.5 : bi > 0;
  const square: TownPart = { kind: 'market', col: left ? home.c0 : home.c1 - sw + 1, row: home.south ? home.r1 - sh + 1 : home.r0, w: sw, h: sh };
  parts.push(square);
  if (left) home.c0 += sw + 1;
  else home.c1 -= sw + 1;

  // the inn, the temple and the shop, each on the nearest plot to the square that can hold it
  const mc = square.col + sw / 2;
  const mr = square.row + sh / 2;
  const far = (p: Plot): number => Math.max(0, p.c0 - mc, mc - p.c1) + Math.abs((p.r0 + p.r1) / 2 - mr) * 0.8;
  for (const id of ['inn', 'temple', 'shop'] as const) {
    const def = BUILDINGS.find((b) => b.id === id)!;
    const fits = plots.filter((p) => room(p) >= def.minW).sort((a, b) => far(a) - far(b));
    const p = fits[0];
    if (!p) continue;
    // where the plots are few, a building leaves space for the next one
    const wide = room(p) - def.w >= 8 ? def.w : def.minW + between(0, Math.min(2, Math.max(0, room(p) - def.minW - 8)));
    const high = p.r1 - p.r0 + 1;
    // where there is space: a cross for the temple, a wing or two for the inn
    const shapes: BuildingShape[] = !now ? [] : id === 'temple' ? ['cross'] : id === 'inn' ? ['u', 'l', 'j'] : [];
    const can = shapes.filter((shape) => wide >= leastSize(def, { shape }).w && high >= leastSize(def, { shape }).h);
    const shape = can.length && rnd() < 0.6 ? can[between(0, can.length - 1)] : undefined;
    build(p, id, wide, Math.min(high, shape ? def.h : def.h - between(0, 2)), Math.abs(p.c0 - mc) <= Math.abs(p.c1 - mc), 1, shape);
  }

  // the smithy with its fire and noise as far from the square as it can be, where a house or two still have space elsewhere
  if (now) {
    const def = buildingById('smithy')!;
    const houses = (p: Plot, less = 0): number => Math.floor(Math.max(0, room(p) - less) / 8);
    const total = plots.reduce((n, p) => n + houses(p), 0);
    const fits = plots.filter((p) => room(p) >= def.minW && total - houses(p) + houses(p, def.minW + 1) >= 2).sort((a, b) => far(b) - far(a));
    const p = fits[0];
    if (p) {
      const wide = room(p) >= def.w + 6 || room(p) === def.w ? def.w : def.minW + between(0, Math.min(2, room(p) - def.minW));
      const high = p.r1 - p.r0 + 1;
      const yard = leastSize(def, { shape: 'l' });
      const shape = wide >= yard.w && high >= yard.h && rnd() < 0.6 ? (rnd() < 0.5 ? 'l' : 'j') : undefined;
      build(p, 'smithy', wide, Math.min(high, shape ? 11 : between(def.minH, def.h)), Math.abs(p.c0 - mc) > Math.abs(p.c1 - mc), village ? 2 : 1, shape);
    }
  }

  // houses on the rest (in a town a workshop or a store among them)
  for (const p of plots)
    while (room(p) >= 5) {
      const high = p.r1 - p.r0 + 1;
      const gap = village ? between(1, 2) : 1;
      let bw = between(6, 9);
      if (room(p) - bw - gap < 5) bw = Math.min(room(p), 10); // no useless strip at the end
      const pair = p.north && p.south && high >= 13; // two houses back to back between two streets
      if (pair) {
        const top = Math.floor((high - 1) / 2);
        const bh = Math.min(top, between(6, 8));
        parts.push({ kind: 'house', col: p.c0, row: p.r0, w: bw, h: bh, flip: true });
        parts.push({ kind: 'house', col: p.c0, row: p.r1 - bh + 1, w: bw, h: bh });
        p.c0 += bw + gap;
      } else if (!village && bw >= 7 && rnd() < 0.2) build(p, 'shop', bw, Math.min(high, 9), true, gap);
      else if (now && bw >= 8 && high >= 8 && rnd() < 0.4) build(p, 'house', bw, Math.min(high, between(8, 10)), true, gap, rnd() < 0.5 ? 'l' : 'j');
      else build(p, 'house', bw, Math.min(high, between(6, 8)), true, gap);
    }

  return { parts, gates: { west: streetRow[middle], east: streetRow[middle], south: laneCol.length ? laneCol[Math.floor(laneCol.length / 2)] : null } };
}
