// Ready-made settlements of the map generator: a village or a town quarter laid out from its size and seed alone. The plan is
// only a list of the ordinary parts (a clearing, streets, a market square, buildings), so everything that knows those parts
// knows a settlement too, and it can be taken apart and changed piece by piece.
//
// The streets run from west to east and most doors look north or south to them; lanes cross them, and today's plan turns some of the
// corner houses to those. Between the streets lie bands of ground, cut into plots by the lanes. The square, the inn, the temple and the shop are placed first,
// around the middle, then houses fill what is left.
//
// What a settlement may have besides (TownExtras): winding streets, a river running through it, a wall, and fields around it. The wall
// and the fields take the outer part of its box, the streets and houses lie in the middle (the core).
import { BUILDINGS, buildingById, leastSize, type BuildingForm, type BuildingKind, type BuildingShape } from './buildings';
import { mulberry32 } from './noise';
import { bendCell, boxed, wander } from './ways';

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

/** What a settlement can have besides its streets and houses. */
export interface TownExtras {
  /** The streets and lanes bend, and the houses follow them. */
  winding?: boolean;
  /** A wall around the houses with gates at the roads: a palisade in the village, stone in the town. */
  wall?: boolean;
  /** Fields around it. */
  fields?: boolean;
  /** A river runs through it from north to south, the streets cross it on bridges. */
  river?: boolean;
}
export const TOWN_EXTRAS = ['winding', 'wall', 'fields', 'river'] as const satisfies (keyof TownExtras)[];

/** The wall with the free ground at its foot, and the depth of the fields with the balk beside them. */
const WALL_RING = 2;
const FIELD_RING = [4, 7];

/** The least size of the core, where the streets and the houses are. */
const coreLeast = (t: TownDef, x: TownExtras): { w: number; h: number } => ({
  w: t.minW + (x.river ? (t.id === 'village' ? 10 : 16) : x.winding ? 2 : 0),
  h: t.minH + (x.winding ? 2 : 0),
});

/** The least size of a settlement with everything asked for. */
export function townLeast(t: TownDef, x: TownExtras): { w: number; h: number } {
  const { w, h } = coreLeast(t, x);
  const ring = 2 * ((x.wall ? WALL_RING : 0) + (x.fields ? FIELD_RING[0] : 0));
  return { w: w + ring, h: h + ring };
}

/** How far the core lies from the sides of the box. */
export function townMargin(t: TownDef, w: number, h: number, x: TownExtras): { x: number; y: number } {
  const least = coreLeast(t, x);
  const wall = x.wall ? WALL_RING : 0;
  const deep = (size: number, core: number) => wall + (x.fields ? Math.max(FIELD_RING[0], Math.min(FIELD_RING[1], Math.floor((size - core) / 2) - wall)) : 0);
  return { x: deep(w, least.w), y: deep(h, least.h) };
}

/** The size that leaves a core of this size as it is, where there is space for that. */
export function townAround(core: { w: number; h: number }, x: TownExtras): { w: number; h: number } {
  const ring = 2 * ((x.wall ? WALL_RING : 0) + (x.fields ? FIELD_RING[1] : 0));
  return { w: core.w + ring, h: core.h + ring };
}

/** A part of a settlement; the place is counted from its top left corner. */
export interface TownPart extends BuildingForm {
  kind: BuildingKind | 'clearing' | 'road' | 'street' | 'river' | 'field' | 'palisade' | 'townwall';
  col: number;
  row: number;
  w: number;
  h: number;
  /** A winding street or river (see ways.ts). */
  bend?: number[];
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
  /** Its band: the streets k - 1 and k are above and below it. */
  k: number;
}

/** A street, a lane or the river: `at` = where its box begins across its run, `from` = where it starts along it. */
interface Way {
  at: number;
  wide: number;
  from: number;
  bend: number[];
}
/** The first and the last cell of a way across its run, over a stretch of its length. */
function reachOf(y: Way, a: number, b: number): { lo: number; hi: number; loMost: number; hiLeast: number } {
  const all = Array.from({ length: b - a + 1 }, (_, i) => y.at + bendCell(y.bend, a + i - y.from));
  const [lo, loMost] = [Math.min(...all), Math.max(...all)];
  return { lo, loMost, hi: loMost + y.wide - 1, hiLeast: lo + y.wide - 1 };
}

/**
 * The parts of a settlement. `now` = today's plan, with a smithy, houses with wings and doors to the lanes; without it the plan is the
 * first one, which old recipes were made with: that has to stay as it is, number by number. Without `extras` today's plan has to stay so
 * as well. `beyond`: how many rows the river goes on above and below the settlement.
 */
export function planTown(kind: TownKind, w: number, h: number, seed: number, now = false, extras: TownExtras = {}, beyond = { above: 0, below: 0 }): TownPlan {
  const rnd = mulberry32(seed);
  const more = mulberry32(seed ^ 0x5bd1e995); // the extras draw from their own numbers
  const { x: mx, y: my } = townMargin(townById(kind)!, w, h, extras);
  // from here on everything is counted from the core
  w -= 2 * mx;
  h -= 2 * my;
  const between = (a: number, b: number): number => a + Math.floor(rnd() * (Math.max(a, b) - a + 1));
  const village = kind === 'village';
  const main = village ? 2 : 3; // the width of the main street; the others and the lanes are 2 wide
  const paving = village ? 'road' : 'street';
  const parts: TownPart[] = [{ kind: 'clearing', col: -mx, row: -my, w: w + 2 * mx, h: h + 2 * my }];

  // the streets and the bands between them
  const streets = Math.max(1, 1 + Math.floor((h - 2 * BAND - main - (extras.winding ? 2 : 0)) / (BAND + 3 + (extras.winding ? 2 : 0))));
  const middle = Math.floor((streets - 1) / 2);
  const free = h - (streets + 1) * BAND - (main + 2 * (streets - 1));
  const sway = extras.winding ? Math.max(0, Math.min(4, Math.floor(free / streets))) : 0; // how far a street bends
  const spare = free - sway * streets;

  // the lanes, and the river among them: what divides the ground from west to east
  const brook = village ? 3 : 4;
  const swell = 3; // how far the river bends
  const stream = extras.river ? brook + swell + 2 : 0; // with its banks
  const lanes = w - stream < 34 ? 0 : Math.max(1, Math.round((w - stream) / 26) - 1);
  const cuts: ('lane' | 'river')[] = Array.from({ length: lanes }, () => 'lane');
  if (extras.river) cuts.splice(Math.floor(more() * (lanes + 1)), 0, 'river');
  const block = (w - 2 * lanes - stream) / (cuts.length + 1);
  const turn = extras.winding ? Math.max(0, Math.min(3, Math.floor(block) - 15)) : 0; // how far a lane bends
  const cutCol: number[] = [];
  let used = 0;
  cuts.forEach((cut, n) => {
    cutCol.push(Math.round(block * (n + 1) + used) + (block >= 18 ? between(-1, 1) : 0));
    used += cut === 'lane' ? 2 : stream;
  });
  const riverAt = extras.river ? cutCol[cuts.indexOf('river')] : 0;
  const crossing: [number, number][] = extras.river ? [[riverAt - 1, riverAt + stream]] : [];

  const bands: { r0: number; r1: number }[] = [];
  const street: Way[] = [];
  let at = 0;
  for (let k = 0; k <= streets; k++) {
    const deep = BAND + Math.floor(((k + 1) * spare) / (streets + 1)) - Math.floor((k * spare) / (streets + 1));
    bands.push({ r0: at, r1: at + deep - 1 });
    at += deep;
    if (k === streets) break;
    const wide = k === middle ? main : 2;
    const [from, length] = k === middle ? [-mx, w + 2 * mx] : [0, w]; // the main street leads out
    const level = (a: number, b: number): [number, number] => [a - from, b - from];
    const flat = [...crossing.map(([a, b]) => level(a, b)), ...(k === middle && mx ? [level(-mx, 0), level(w, w + mx)] : [])];
    const bend = sway ? wander(length, () => [0, sway], flat, more) : [0];
    const box = boxed(bend);
    street.push({ at, wide, from, bend });
    parts.push({ kind: paving, col: from, row: at + box.least, w: length, h: wide + box.most - box.least, ...(box.bend ? { bend: box.bend } : {}) });
    at += wide + sway;
  }

  // the lanes across them, the middle one leads out to the south
  const lane: Way[] = [];
  const cutWay = cuts.map((cut, n): Way => {
    if (cut === 'river') {
      // it bends more outside of the settlement, and runs straight on under the streets
      const from = -my - beyond.above;
      const length = h + 2 * my + beyond.above + beyond.below;
      const wild = (row: number) => Math.min(4, Math.floor(Math.max(0, -my - row, row - h - my) / 2));
      const flat = street.map((y): [number, number] => [y.at - 1 - from, y.at + y.wide + sway - from]);
      const bend = wander(length, (x) => [-wild(x + from), swell + wild(x + from)], flat, more);
      const box = boxed(bend);
      const at = cutCol[n] + 1;
      const [col, across] = [at + box.least, brook + box.most - box.least];
      parts.splice(1, 0, { kind: 'river', col, row: from, w: across, h: length, ...(box.bend ? { bend: box.bend } : {}) });
      return { at, wide: brook, from, bend };
    }
    const out = lane.length === Math.floor(lanes / 2);
    const length = h + (out ? my : 0);
    const bend = turn ? wander(length, () => [0, turn], out && my ? [[h, h + my]] : [], more) : [0];
    const box = boxed(bend);
    const way: Way = { at: cutCol[n] - Math.floor(turn / 2), wide: 2, from: 0, bend };
    lane.push(way);
    parts.push({ kind: paving, col: way.at + box.least, row: 0, w: 2 + box.most - box.least, h: length, ...(box.bend ? { bend: box.bend } : {}) });
    return way;
  });

  const plots: Plot[] = bands.flatMap((b, k) => {
    const [r0, r1] = [Math.max(0, b.r0 - sway), Math.min(h - 1, b.r1 + sway)];
    return Array.from({ length: cuts.length + 1 }, (_, n): Plot => {
      const [before, after] = [n ? cutWay[n - 1] : null, cutWay[n] ?? null];
      const bank = (cut?: string) => (cut === 'river' ? 1 : 0);
      const c0 = before ? reachOf(before, r0, r1).hi + 1 + bank(cuts[n - 1]) : 0;
      const c1 = after ? reachOf(after, r0, r1).lo - 1 - bank(cuts[n]) : w - 1;
      return { c0, c1, ...b, north: k > 0, south: k < streets, west: cuts[n - 1] === 'lane' ? c0 : null, east: cuts[n] === 'lane' ? c1 : null, k };
    });
  });
  /** How much nearer a building of these columns can stand to a winding street than its plot reaches. */
  const nearer = (p: Plot, side: 'n' | 's', col: number, bw: number): number => {
    const y = sway ? street[side === 'n' ? p.k - 1 : p.k] : undefined;
    if (!y) return 0;
    const r = reachOf(y, col, col + bw - 1);
    return side === 'n' ? p.r0 - r.hi - 1 : r.lo - 1 - p.r1;
  };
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
    const row = north ? p.r0 + back - nearer(p, 'n', col, bw) : p.r1 - bh + 1 - back + (p.south ? nearer(p, 's', col, bw) : 0);
    parts.push({ kind: id, col, row, w: bw, h: bh, ...form });
    if (left) p.c0 = col + bw + gap;
    else p.c1 = col - gap - 1;
  };
  const room = (p: Plot): number => p.c1 - p.c0 + 1;

  // the square: by the main street, in the block nearest to the middle, at the crossing when there is one
  const blocks = cuts.length + 1;
  const inner = streets > 1 ? middle + 1 : between(0, 1);
  const bi = blocks === 1 ? 0 : between(Math.floor((blocks - 1) / 2), Math.ceil((blocks - 1) / 2));
  const home = plots[inner * blocks + bi];
  const deep = home.r1 - home.r0 + 1;
  const sw = Math.min(Math.max(8, Math.round(w * (village ? 0.26 : 0.28))), 16, room(home));
  const sh = home.north && home.south ? deep : Math.min(deep, 11);
  const left = blocks === 1 ? rnd() < 0.5 : bi > 0;
  const square: TownPart = { kind: 'market', col: left ? home.c0 : home.c1 - sw + 1, row: home.south ? home.r1 - sh + 1 : home.r0, w: sw, h: sh };
  if (home.north && home.south) {
    const up = nearer(home, 'n', square.col, sw);
    square.row -= up;
    square.h += up + nearer(home, 's', square.col, sw);
  } else if (home.south) square.row += nearer(home, 's', square.col, sw);
  else square.row -= nearer(home, 'n', square.col, sw);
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

  /** With extras the plots may be few: the first ones are for houses. */
  const settled = () => !TOWN_EXTRAS.some((x) => extras[x]) || parts.filter((p) => p.kind === 'house').length >= 2;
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
        parts.push({ kind: 'house', col: p.c0, row: p.r0 - nearer(p, 'n', p.c0, bw), w: bw, h: bh, flip: true });
        parts.push({ kind: 'house', col: p.c0, row: p.r1 - bh + 1 + nearer(p, 's', p.c0, bw), w: bw, h: bh });
        p.c0 += bw + gap;
      } else if (!village && bw >= 7 && rnd() < 0.2 && settled()) build(p, 'shop', bw, Math.min(high, 9), true, gap);
      else if (now && bw >= 8 && high >= 8 && rnd() < 0.4) build(p, 'house', bw, Math.min(high, between(8, 10)), true, gap, rnd() < 0.5 ? 'l' : 'j');
      else build(p, 'house', bw, Math.min(high, between(6, 8)), true, gap);
    }

  const main0 = street[middle];
  const exit = lane[Math.floor(lane.length / 2)] as Way | undefined;
  const west = main0.at + bendCell(main0.bend, 0);
  const east = main0.at + bendCell(main0.bend, w - 1 + mx - main0.from);
  const south = exit ? exit.at + bendCell(exit.bend, h - 1 + my) : null;
  const river = cutWay[cuts.indexOf('river')] as Way | undefined;

  if (extras.fields) {
    const deep = [mx, my].map((m) => m - (extras.wall ? WALL_RING : 0) - 1); // a balk is left at the houses or the wall
    /** Strips of ground cut into fields, around the roads and the river that cross them. */
    const strip = (from: number, to: number, taken: [number, number][], lay: (a: number, n: number) => TownPart) => {
      let a = from;
      while (a <= to) {
        const over = taken.find(([lo, hi]) => a >= lo && a <= hi);
        if (over) {
          a = over[1] + 1;
          continue;
        }
        const end = Math.min(to, ...taken.filter(([lo]) => lo > a).map(([lo]) => lo - 1));
        const room = end - a + 1;
        let n = 7 + Math.floor(more() * 6);
        if (room - n < 6) n = Math.min(room, 14);
        if (n >= 3) fields.push(lay(a, n));
        a += n + 1;
      }
    };
    const fields: TownPart[] = [];
    const wet = (r0: number, r1: number): [number, number][] => {
      if (!river) return [];
      const { lo, hi } = reachOf(river, r0, r1);
      return [[lo - 2, hi + 2]];
    };
    const [dx, dy] = deep;
    strip(-mx, w + mx - 1, wet(-my, -my + dy - 1), (a, n) => ({ kind: 'field', col: a, row: -my, w: n, h: dy }));
    strip(-mx, w + mx - 1, [...wet(h + my - dy, h + my - 1), ...(south === null ? [] : [[south - 1, south + 2] as [number, number]])], (a, n) => ({
      kind: 'field',
      col: a,
      row: h + my - dy,
      w: n,
      h: dy,
    }));
    for (const [col, gate] of [
      [-mx, west],
      [w + mx - dx, east],
    ])
      strip(dy + 1 - my, h + my - dy - 2, [[gate - 1, gate + main]], (a, n) => ({ kind: 'field', col, row: a, w: dx, h: n }));
    parts.splice(river ? 2 : 1, 0, ...fields);
  }
  if (extras.wall) {
    const wall: TownPart = { kind: village ? 'palisade' : 'townwall', col: -WALL_RING, row: -WALL_RING, w: w + 2 * WALL_RING, h: h + 2 * WALL_RING };
    parts.splice(parts.indexOf(square), 0, wall); // after the roads, so it leaves its gates to them
  }

  const moved = mx || my ? parts.map((p) => ({ ...p, col: p.col + mx, row: p.row + my })) : parts;
  return { parts: moved, gates: { west: west + my, east: east + my, south: south === null ? null : south + mx } };
}
