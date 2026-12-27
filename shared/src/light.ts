// Light and darkness on the battle map: which cell gets how much light from the fires and lamps standing on it (see Furniture.light), and
// what of that the heroes' sight needs. Without an ambient setting it is day: nothing is worked out, nothing is drawn.
import { type Hex, SQRT3, distance, hexKey, hexToPixel, inBounds, neighbors, offsetToAxial, pixelToHex, type PictureFrame } from './hex';
import { furnitureLight, type Furniture } from './furniture';
import { blocksSight, terrainAt, type Terrain } from './types';
import { visibleFrom } from './vision';
import { wallBetween, type ThinWall, type UvttMap } from './walls';

/** The light there is without any lamp. */
export const AMBIENTS = { dim: 'Félhomály', dark: 'Sötét' } as const;
export type Ambient = keyof typeof AMBIENTS;
export const cleanAmbient = (v: unknown): Ambient | undefined => (v === 'dim' || v === 'dark' ? v : undefined);

/** The light of a cell: 0 = dark (nobody sees there), 1..3 = dim, ever brighter, 4 = bright. */
export const BRIGHT = 4;
const DIM_AMBIENT = 2;

export interface LitMap {
  cols: number;
  rows: number;
  feetPerHex: number;
  terrain: Record<string, Terrain>;
  walls?: ThinWall[];
  furniture?: Furniture[];
  ambient?: Ambient;
}

/** What the lamps light up: the cells with light on them and how much. Walls and closed doors stop it. */
export function lampLight(m: LitMap): Map<string, number> {
  const out = new Map<string, number>();
  const opts = {
    inBounds: (q: number, r: number) => inBounds(m.cols, m.rows, q, r),
    opaque: (q: number, r: number) => blocksSight(terrainAt(m.terrain, q, r)),
    walls: m.walls,
  };
  for (const f of m.furniture ?? []) {
    const feet = furnitureLight(f);
    if (!feet) continue;
    const reach = Math.max(1, Math.round(feet / m.feetPerHex));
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

/** The light of every cell as text rows, a digit per cell; null by day. `known`: the cells to tell about (the others are 0). */
export function lightRows(m: LitMap, lamps: Map<string, number>, known?: Set<string>): string[] | null {
  if (!m.ambient) return null;
  const least = m.ambient === 'dim' ? DIM_AMBIENT : 0;
  const rows: string[] = [];
  for (let row = 0; row < m.rows; row++) {
    let line = '';
    for (let col = 0; col < m.cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const k = hexKey(q, r);
      line += known && !known.has(k) ? '0' : Math.max(least, lamps.get(k) ?? 0);
    }
    rows.push(line.replace(/0+$/, ''));
  }
  return rows;
}

/** In the dark a hero sees what is lit, and what is within reach of an arm: the cell it stands on and the ones around it. */
export function inTheDark(seen: Set<string>, origins: Hex[], lamps: Map<string, number>): Set<string> {
  const near = new Set(origins.flatMap((o) => [o, ...neighbors(o)]).map((h) => hexKey(h.q, h.r)));
  return new Set([...seen].filter((k) => lamps.has(k) || near.has(k)));
}

/** The lights of a Universal VTT file on the game's grid: unseen lights, since the lamps themselves are painted on the picture. */
export function uvttLights(map: UvttMap, cols: number, rows: number, frame: PictureFrame, walls: ThinWall[]): Pick<Furniture, 'kind' | 'q' | 'r' | 'light'>[] {
  const k = frame.w / map.width;
  const squares = SQRT3 / k; // a hex is as wide as a square of the file, up to rounding
  const best = new Map<string, Pick<Furniture, 'kind' | 'q' | 'r' | 'light'>>();
  for (const l of map.lights) {
    const p = { x: frame.x + (l.x - map.origin.x) * k, y: frame.y + (l.y - map.origin.y) * k };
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
