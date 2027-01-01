// Light and darkness on the battle map: which cell gets how much light from the fires and lamps standing on it (see Furniture.light), and
// what of that the heroes' sight needs. Without an ambient setting it is day: nothing is worked out, nothing is drawn.
import { type Hex, SQRT3, distance, hexKey, hexToPixel, inBounds, neighbors, offsetToAxial, pixelToHex, type PictureFrame } from './hex';
import { furnitureById, type Furniture } from './furniture';
import { blocksSight, terrainAt, type Terrain } from './types';
import { visibleFrom } from './vision';
import { uvttPlace, wallBetween, type ThinWall, type UvttMap } from './walls';

/** The light there is without any lamp. */
export const AMBIENTS = { dim: 'Félhomály', dark: 'Sötét' } as const;
export type Ambient = keyof typeof AMBIENTS;
export const cleanAmbient = (v: unknown): Ambient | undefined => (v === 'dim' || v === 'dark' ? v : undefined);

/** The light of a cell: 0 = dark (nobody sees there), 1..3 = dim, ever brighter, 4 = bright. */
export const BRIGHT = 4;
const DIM_AMBIENT = 2;
/** The light of a cell no lamp reaches. */
export const unlit = (ambient: Ambient): number => (ambient === 'dim' ? DIM_AMBIENT : 0);

export interface LitMap {
  cols: number;
  rows: number;
  feetPerHex: number;
  terrain: Record<string, Terrain>;
  walls?: ThinWall[];
  ambient?: Ambient;
}

/** What a creature can carry to light its way: it shines like the same thing standing on the map. */
export const CARRIED = ['torch', 'lantern', 'candle'] as const;
export type Carried = (typeof CARRIED)[number];
export const cleanCarried = (v: unknown): Carried | undefined => CARRIED.find((c) => c === v);
export const carriedLight = (c: Carried): number => furnitureById(c)?.light ?? 0;

/** Something that shines: where it is and how far its light goes, in feet. */
export interface Lamp extends Hex {
  feet: number;
}

/** What the lamps light up: the cells with light on them and how much. Walls and closed doors stop it. */
export function lampLight(m: LitMap, lamps: Lamp[]): Map<string, number> {
  const out = new Map<string, number>();
  const opts = {
    inBounds: (q: number, r: number) => inBounds(m.cols, m.rows, q, r),
    opaque: (q: number, r: number) => blocksSight(terrainAt(m.terrain, q, r)),
    walls: m.walls,
  };
  for (const f of lamps) {
    const reach = Math.max(1, Math.round(f.feet / m.feetPerHex));
    for (const k of visibleFrom(f, reach, opts)) {
      const [q, r] = k.split(',').map(Number);
      const part = distance(f, { q, r }) / reach;
      // the inner half is bright, the outer one fades out in three steps
      const level = part <= 0.5 ? BRIGHT : part <= 0.7 ? 3 : part <= 0.85 ? 2 : 1;
      if (level > (out.get(k) ?? 0)) out.set(k, level);
    }
  }
  return out;
}

/** The light of every cell as text rows, a digit per cell; null by day. `known`: the cells to tell about (the others are
 * 0); `night`: the ones seen by darkvision, which are dim to those eyes. */
export function lightRows(m: LitMap, lamps: Map<string, number>, known?: Set<string>, night?: Set<string>): string[] | null {
  if (!m.ambient) return null;
  const least = unlit(m.ambient);
  const rows: string[] = [];
  for (let row = 0; row < m.rows; row++) {
    let line = '';
    for (let col = 0; col < m.cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const k = hexKey(q, r);
      line += known && !known.has(k) ? '0' : Math.max(least, lamps.get(k) ?? 0, night?.has(k) ? 1 : 0);
    }
    rows.push(line.replace(/0+$/, ''));
  }
  return rows;
}

/** Is the cell within so many hexes of the place? */
const within = (k: string, at: Hex, hexes: number): boolean => {
  const [q, r] = k.split(',').map(Number);
  return distance(at, { q, r }) <= hexes;
};

/** Of what a creature would see by day, what it sees in the dark: the lit cells, and those its darkvision reaches (`hexes`; at least the ones around it). */
export const inTheDark = (seen: Set<string>, at: Hex, hexes: number, lamps: Map<string, number>): string[] =>
  [...seen].filter((k) => lamps.has(k) || within(k, at, Math.max(1, hexes)));

/** The cells of a view that lie in the reach of somebody's darkvision. */
export const nightSight = (visible: Set<string>, eyes: (Hex & { hexes: number })[]): Set<string> =>
  new Set([...visible].filter((k) => eyes.some((e) => e.hexes > 0 && within(k, e, e.hexes))));

// ---------- darkvision ----------

// (the counts are bounded: a long run of digits in somebody's text must not make it slow)
const FEET = /(\d{1,4})[\s-]{0,3}(?:feet|foot|ft|láb)/i;
/** A sentence that only holds for a while or on a condition: the DM sets what it gives. */
const PASSING = /\b(?:when|while|until|for \d+ (?:minutes?|hours?)|as an? (?:action|bonus action)|creature|target)\b/i;

/** How far a hero sees in the dark, in feet, by its features (the race's trait, Umbral Sight, Devil's Sight ...); 0 = it does not. */
export function darkvisionIn(features: { name: string; text?: string }[]): number {
  let feet = 0;
  let more = 0;
  for (const f of features) {
    const text = f.text ?? '';
    if (/^(?:superior )?(?:darkvision|sötétlátás)\b/i.test(f.name.trim()))
      feet = Math.max(feet, Number(FEET.exec(text)?.[1]) || (/^superior/i.test(f.name.trim()) ? 120 : 60));
    for (const s of text.split(/(?<=[.!])\s+|\n+/)) {
      if (!/darkvision|in (?:dim light and )?darkness|sötétlátás/i.test(s)) continue;
      const by = /increases by (\d+)/i.exec(s);
      if (!by && PASSING.test(s)) continue;
      const plain = /(?:you (?:have|gain) darkvision|darkvision increases to|you can see normally in)\b/i.test(s) ? FEET.exec(s) : null;
      if (by) more = Math.max(more, Number(by[1]));
      else if (plain) feet = Math.max(feet, Number(plain[1]));
    }
  }
  // "if you already have it, its range increases": only with a darkvision of another feature
  const others = features.filter((f) => !/increases by \d+/i.test(f.text ?? ''));
  const base = more && others.length < features.length ? darkvisionIn(others) : 0;
  return base ? Math.max(feet, base + more) : feet;
}

/** How far a creature sees without light by its stat block's senses ("Darkvision 120 ft."), in feet. */
export const darkSenses = (senses: string[] | undefined): number =>
  Math.max(0, ...(senses ?? []).filter((s) => /darkvision|blindsight|truesight|sötétlátás/i.test(s)).map((s) => Number(FEET.exec(s)?.[1]) || 0));

/** The lights of a Universal VTT file on the game's grid: unseen lights, since the lamps themselves are painted on the picture. */
export function uvttLights(map: UvttMap, cols: number, rows: number, frame: PictureFrame, walls: ThinWall[]): Pick<Furniture, 'kind' | 'q' | 'r' | 'light'>[] {
  const { square: k, put } = uvttPlace(map, frame);
  const squares = SQRT3 / k; // a hex is as wide as a square of the file, up to rounding
  const best = new Map<string, Pick<Furniture, 'kind' | 'q' | 'r' | 'light'>>();
  for (const l of map.lights) {
    const p = put(l);
    const h = pixelToHex(p.x, p.y, 1);
    // a lamp on a wall must not end up on the other side of it: the nearest cell it shines on
    const away = (c: Hex) => {
      const at = hexToPixel(c.q, c.r, 1);
      return Math.hypot(at.x - p.x, at.y - p.y) + (wallBetween(walls, p, at) ? 10 : 0);
    };
    const [cell] = [h, ...neighbors(h)].filter((c) => inBounds(cols, rows, c.q, c.r)).sort((a, b) => away(a) - away(b));
    const light = Math.round((l.range / squares) * 5);
    if (!cell || light < 1) continue;
    const key = hexKey(cell.q, cell.r);
    // two in one cell (a lamp and its glow): the stronger one does for both
    if ((best.get(key)?.light ?? 0) < light) best.set(key, { kind: 'glow', q: cell.q, r: cell.r, light });
  }
  return [...best.values()];
}
