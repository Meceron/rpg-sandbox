// Areas of effect on the hex grid: which cells a sphere / cone / line / cube / cylinder / emanation covers.
import { sightBlocked, type ThinWall } from './walls';
import type { SpellArea } from './spell';
import type { Hex } from './hex';
import { distance, hexToPixel, inBounds } from './hex';
import { blocksSight, terrainAt, type Terrain } from './types';
import { hexLine } from './vision';

export interface AreaBounds {
  cols: number;
  rows: number;
  /** Blocks the spread (a wall, a closed door): the blocking cell itself can be covered, nothing behind it. */
  opaque?: (q: number, r: number) => boolean;
  /** A cell nobody can stand in (a wall): it is never covered. */
  solid?: (q: number, r: number) => boolean;
  /** Thin walls between the cells: nothing spreads through them. */
  walls?: ThinWall[];
}

/** The bounds of a battle map with its walls: a template stops at walls and closed doors (see AreaBounds). */
export function areaBounds(terrain: Record<string, Terrain>, cols: number, rows: number, walls?: ThinWall[]): AreaBounds {
  return { cols, rows, opaque: (q, r) => blocksSight(terrainAt(terrain, q, r)), solid: (q, r) => terrainAt(terrain, q, r) === 'wall', walls };
}

/** Every hex within `radius` steps of the centre (the centre included). */
function disc(c: Hex, radius: number): Hex[] {
  const out: Hex[] = [];
  for (let dq = -radius; dq <= radius; dq++)
    for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr++) out.push({ q: c.q + dq, r: c.r + dr });
  return out;
}

/** How many hexes a length in feet is (at least one for a positive length). */
export const feetToHexes = (feet: number, feetPerHex: number): number => (feet > 0 ? Math.max(1, Math.round(feet / feetPerHex)) : 0);

/** Does the cell centre sit in the strip along the segment `a` -> `b`: `len` long, `half` to each side (units of the pixel plane)? */
function inStrip(p: { x: number; y: number }, a: { x: number; y: number }, ux: number, uy: number, len: number, half: number): boolean {
  const px = p.x - a.x;
  const py = p.y - a.y;
  const along = px * ux + py * uy;
  const across = Math.abs(-px * uy + py * ux);
  return along > 1e-6 && along <= len + 1e-6 && across <= half + 1e-6;
}

/**
 * The cells of an area of effect.
 *  - sphere / cylinder / emanation: a disc around the caster (origin 'self') or the aimed cell; the radius in cells is size / feetPerHex.
 *  - cube: from a point, a disc whose width matches the cube side; from the caster, a square-ish block in front of them.
 *  - cone: a wedge (the width at the far end equals its length) from the caster towards `aim`.
 *  - line: a strip `width` feet wide from the caster towards `aim`.
 * The caster's own cell is only part of the point-origin shapes (a fireball can burn you), never of the self-origin ones.
 * With wall information in `bounds` (areaBounds) the area also stops at walls and closed doors: a cell is covered only if a straight
 * line from the point of origin to it passes no blocking cell, and a wall cell itself is never covered.
 */
export function areaCells(area: SpellArea, caster: Hex, aim: Hex, feetPerHex: number, bounds?: AreaBounds): Hex[] {
  const ft = Math.max(1, feetPerHex);
  const keep = (h: Hex) => !bounds || inBounds(bounds.cols, bounds.rows, h.q, h.r);
  const self = area.origin === 'self';
  const origin = self ? caster : aim;
  let cells: Hex[] = [];

  switch (area.shape) {
    case 'sphere':
    case 'cylinder':
    case 'emanation':
      cells = disc(origin, feetToHexes(area.size, ft));
      if (self) cells = cells.filter((h) => h.q !== caster.q || h.r !== caster.r);
      break;
    case 'cube': {
      const side = Math.max(1, Math.round(area.size / ft));
      if (!self) {
        cells = disc(aim, Math.round((side - 1) / 2));
        break;
      }
      cells = strip(caster, aim, side * ft, side * ft, ft);
      break;
    }
    case 'cone':
      cells = cone(caster, aim, area.size, ft);
      break;
    case 'line':
      cells = strip(caster, aim, area.size, area.width ?? 5, ft);
      break;
  }
  cells = cells.filter(keep);
  if (bounds?.opaque || bounds?.solid) {
    const { opaque, solid } = bounds;
    cells = cells.filter((h) => {
      if (solid?.(h.q, h.r)) return false;
      if (!opaque || (h.q === origin.q && h.r === origin.r)) return true;
      if (sightBlocked(bounds.walls, origin, h)) return false;
      const line = hexLine(origin, h);
      for (let i = 1; i < line.length - 1; i++) if (opaque(line[i].q, line[i].r)) return false;
      return true;
    });
  }
  return cells;
}

/** A strip (line, or the block of a cube) from the caster towards the aimed cell; `length` and `width` in feet. */
function strip(caster: Hex, aim: Hex, length: number, width: number, ft: number): Hex[] {
  if (caster.q === aim.q && caster.r === aim.r) return [];
  const a = hexToPixel(caster.q, caster.r, 1);
  const b = hexToPixel(aim.q, aim.r, 1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const ux = dx / d;
  const uy = dy / d;
  const unit = Math.sqrt(3) / ft; // pixel plane units per foot (two neighbours are sqrt(3) apart)
  const len = length * unit;
  const half = Math.max(width / 2, ft * 0.55) * unit;
  const reach = Math.ceil(length / ft) + 1;
  return disc(caster, reach).filter((h) => inStrip(hexToPixel(h.q, h.r, 1), a, ux, uy, len, half));
}

/** A cone from the caster towards the aimed cell: the half angle is atan(1/2), so the far end is as wide as the cone is long. */
function cone(caster: Hex, aim: Hex, length: number, ft: number): Hex[] {
  if (caster.q === aim.q && caster.r === aim.r) return [];
  const a = hexToPixel(caster.q, caster.r, 1);
  const b = hexToPixel(aim.q, aim.r, 1);
  const base = Math.atan2(b.y - a.y, b.x - a.x);
  const unit = Math.sqrt(3) / ft;
  const len = length * unit;
  const half = Math.atan(0.5) + 0.07; // a little slack: a hex centre on the edge counts
  const reach = Math.ceil(length / ft) + 1;
  return disc(caster, reach).filter((h) => {
    if (h.q === caster.q && h.r === caster.r) return false;
    const p = hexToPixel(h.q, h.r, 1);
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    if (d > len + 1e-6) return false;
    let diff = Math.atan2(p.y - a.y, p.x - a.x) - base;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    return Math.abs(diff) <= half;
  });
}

/** The furthest distance in cells at which a point-origin area can be aimed. */
export const aimDistance = (caster: Hex, aim: Hex): number => distance(caster, aim);

export const AREA_SHAPE_NAMES: Record<SpellArea['shape'], string> = {
  sphere: 'gömb',
  cone: 'kúp',
  line: 'vonal',
  cube: 'kocka',
  cylinder: 'henger',
  emanation: 'aura',
};

/** "20 láb sugarú gömb" for the panel. */
export function describeArea(area: SpellArea): string {
  const name = AREA_SHAPE_NAMES[area.shape];
  if (area.shape === 'line') return `${area.size} láb hosszú, ${area.width ?? 5} láb széles ${name}`;
  if (area.shape === 'cone' || area.shape === 'cube') return `${area.size} láb ${name}`;
  return `${area.size} láb sugarú ${name}`;
}
