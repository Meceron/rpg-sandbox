// Furniture and other things standing on the battle map: a bed, a workbench, an anvil. The DM puts them down, moves, turns and
// removes them at any time; they lie over the map picture and may slow or block whoever walks there. They never block the view.
import { stepBlocked, type ThinWall } from './walls';
import { hexKey } from './hex';
import { TERRAINS, terrainAt, type Terrain } from './types';

/** What it does to the cell it stands on. */
export type FurnitureEffect = 'free' | 'difficult' | 'block';
export const FURNITURE_EFFECTS: Record<FurnitureEffect, string> = { free: 'Szabad az út', difficult: 'Nehéz terep', block: 'Elállja az utat' };

export const FURNITURE_LIMITS = { items: 600, images: 40, imageBytes: 1024 * 1024, minSize: 0.5, maxSize: 3, light: 300 } as const;

/** A picture the DM uploaded for this adventure, usable for any number of things. */
export interface FurnitureImage {
  file: string;
  name: string;
}

export interface Furniture {
  id: string;
  /** An entry of FURNITURE, or 'custom': a picture of the DM's own (`image`). */
  kind: string;
  image?: string;
  q: number;
  r: number;
  /** Its picture stands this much beside the middle of the cell (in cell widths): the buildings are drawn on a straight grid. A move ends it. */
  dx?: number;
  /** Degrees clockwise, in steps of 30. */
  rot: number;
  /** 1 = about one cell. Only the look: the effect is that of the one cell it stands on. */
  size: number;
  effect: FurnitureEffect;
  /** How far it shines, in feet, when that is not what its kind does (0 = it gives no light at all). */
  light?: number;
  /** Put out: it gives no light until it is lit again. */
  out?: boolean;
  /** An unseen light of something painted on the map's picture (a lamp of a VTT file, a hearth on an older generated map): it goes when the picture is drawn again without it. */
  painted?: boolean;
  /** The generated building it came with (see areaFurniture): it goes when that is built again or a new terrain is made. */
  of?: string;
  /** Stairs: the other end is the piece with the same link; a creature on one end can go over to the other (see useStairs). */
  link?: string;
}

export interface FurnitureDef {
  id: string;
  name: string;
  group: 'Lakás' | 'Műhely' | 'Egyéb' | 'Fények';
  /** What a new one does and how big it is; the DM may change both on the map. */
  effect: FurnitureEffect;
  size: number;
  /** A thing that shines: how far, in feet (the inner half is bright light). */
  light?: number;
}

const list = (group: FurnitureDef['group'], entries: [string, string, FurnitureEffect, number, number?][]): FurnitureDef[] =>
  entries.map(([id, name, effect, size, light]) => ({ id, name, group, effect, size, ...(light ? { light } : {}) }));

export const FURNITURE: FurnitureDef[] = [
  ...list('Lakás', [
    ['bed', 'Ágy', 'difficult', 1.5],
    ['table', 'Asztal', 'difficult', 1.25],
    ['longtable', 'Hosszú asztal', 'difficult', 2.5],
    ['chair', 'Szék', 'free', 0.5],
    ['rug', 'Szőnyeg', 'free', 2.5],
    ['shelf', 'Könyvespolc', 'block', 1.5],
    ['wardrobe', 'Szekrény', 'block', 1.25],
    ['hearth', 'Tűzhely', 'block', 1.5, 40],
  ]),
  ...list('Műhely', [
    ['workbench', 'Szerszámos asztal', 'difficult', 1.75],
    ['anvil', 'Üllő', 'difficult', 1],
    ['grindstone', 'Köszörűkő', 'difficult', 1],
    ['forge', 'Kohó', 'block', 1.5, 40],
    ['weaponrack', 'Fegyverállvány', 'block', 1.5],
  ]),
  ...list('Egyéb', [
    ['barrel', 'Hordó', 'difficult', 0.75],
    ['crate', 'Láda', 'difficult', 0.75],
    ['sacks', 'Zsákok', 'difficult', 1],
    ['cauldron', 'Üst', 'difficult', 0.75],
    ['altar', 'Oltár', 'difficult', 1.5],
    ['throne', 'Trón', 'difficult', 1],
    ['statue', 'Szobor', 'block', 1],
    ['well', 'Kút', 'block', 1.25],
    ['stairsup', 'Lépcső fel', 'free', 1.25],
    ['stairsdown', 'Lépcső le', 'free', 1.25],
    ['cart', 'Szekér', 'block', 2.25],
    ['counter', 'Pult', 'difficult', 1],
    ['pew', 'Templomi pad', 'difficult', 1],
    ['stall', 'Piros stand', 'difficult', 1],
    ['stallblue', 'Kék stand', 'difficult', 1],
    ['stallgreen', 'Zöld stand', 'difficult', 1],
  ]),
  ...list('Fények', [
    ['campfire', 'Tábortűz', 'difficult', 1, 40],
    ['torch', 'Fáklya', 'free', 0.75, 40],
    ['lantern', 'Lámpás', 'free', 0.5, 60],
    ['candle', 'Gyertya', 'free', 0.5, 10],
    ['glow', 'Láthatatlan fény', 'free', 0.5, 30],
  ]),
];
export const furnitureById = (id: string): FurnitureDef | undefined => FURNITURE.find((f) => f.id === id);

/** How far a piece shines now, in feet (0 = not at all). */
export const furnitureLight = (f: Pick<Furniture, 'kind' | 'light' | 'out'>): number => (f.out ? 0 : (f.light ?? furnitureById(f.kind)?.light ?? 0));

const IMAGE_NAME = /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/;

/** A piece cleaned up (from the DM's message, a saved scene); null when it is nothing known or has no place. */
export function sanitizeFurniture(input: unknown, makeId: () => string): Furniture | null {
  const f = (input && typeof input === 'object' ? input : null) as Record<string, unknown> | null;
  if (!f || !Number.isInteger(f.q) || !Number.isInteger(f.r) || Math.abs(f.q as number) > 1000 || Math.abs(f.r as number) > 1000) return null;
  const known = typeof f.kind === 'string' ? furnitureById(f.kind) : undefined;
  const image = f.kind === 'custom' && typeof f.image === 'string' && IMAGE_NAME.test(f.image) ? f.image : null;
  if (!known && !image) return null;
  const rot = typeof f.rot === 'number' && Number.isFinite(f.rot) ? (((Math.round(f.rot / 30) * 30) % 360) + 360) % 360 : 0;
  const light = typeof f.light === 'number' && Number.isFinite(f.light) ? Math.round(Math.min(FURNITURE_LIMITS.light, Math.max(0, f.light))) : undefined;
  const dx = typeof f.dx === 'number' && Number.isFinite(f.dx) ? Math.round(Math.min(0.5, Math.max(-0.5, f.dx)) * 100) / 100 : 0;
  const size = typeof f.size === 'number' && Number.isFinite(f.size) ? f.size : (known?.size ?? 1);
  return {
    id: typeof f.id === 'string' && /^[\w-]{1,24}$/.test(f.id) ? f.id : makeId(),
    kind: known ? known.id : 'custom',
    ...(image ? { image } : {}),
    q: f.q as number,
    r: f.r as number,
    ...(dx ? { dx } : {}),
    rot,
    size: Math.round(Math.min(FURNITURE_LIMITS.maxSize, Math.max(FURNITURE_LIMITS.minSize, size)) * 4) / 4,
    effect: typeof f.effect === 'string' && Object.hasOwn(FURNITURE_EFFECTS, f.effect) ? (f.effect as FurnitureEffect) : (known?.effect ?? 'difficult'),
    ...(light !== undefined && light !== (known?.light ?? 0) ? { light } : {}),
    ...(f.out === true ? { out: true } : {}),
    ...(f.painted === true && known?.id === 'glow' ? { painted: true } : {}),
    ...(typeof f.of === 'string' && /^[a-z]{1,20}:\d{1,4}:\d{1,4}$/.test(f.of) ? { of: f.of } : {}),
    ...(isStairs(f.kind) && typeof f.link === 'string' && /^[\w:-]{1,40}$/.test(f.link) ? { link: f.link } : {}),
  };
}

/** Stairs lead to another floor: a second pair of stairs somewhere else on the same map. */
export const isStairs = (kind: unknown): boolean => kind === 'stairsup' || kind === 'stairsdown';
export const stairsAt = (list: Furniture[] | undefined, at: { q: number; r: number }): Furniture | undefined =>
  list?.find((f) => isStairs(f.kind) && f.q === at.q && f.r === at.r);
/** The other end of stairs; undefined while there is none. */
export const stairsEnd = (list: Furniture[] | undefined, f: Furniture): Furniture | undefined =>
  f.link ? list?.find((x) => x.link === f.link && x.id !== f.id && isStairs(x.kind)) : undefined;
/** What going over costs in a fight, in cells: the height of a floor. */
export const STAIRS_COST = 2;

/**
 * The furniture with the unseen lights of the map's picture. A new picture takes every unseen light there was with it; the same map drawn
 * again (`redrawn`) keeps the DM's own, and a painted one that still has its fire as the DM left it (put out, dimmed).
 */
export function withPictureLights(
  furniture: Furniture[],
  lights: unknown,
  redrawn: boolean,
  inside: (at: Furniture) => boolean,
  makeId: () => string,
): Furniture[] {
  const now = new Map<string, Furniture>();
  for (const l of Array.isArray(lights) ? lights.slice(0, FURNITURE_LIMITS.items) : []) {
    const light = sanitizeFurniture({ ...l, kind: 'glow', id: undefined, painted: true }, makeId);
    if (light && inside(light)) now.set(hexKey(light.q, light.r), light);
  }
  const rest = furniture.filter((f) => {
    if (f.kind !== 'glow') return true;
    if (!redrawn) return false;
    return f.painted ? now.delete(hexKey(f.q, f.r)) : true;
  });
  return [...rest, ...[...now.values()].slice(0, Math.max(0, FURNITURE_LIMITS.items - rest.length))];
}

type Ground = { terrain: Record<string, Terrain>; furniture?: Furniture[]; walls?: ThinWall[] };

/** What the furniture does, by cell ("q,r"); the strongest counts where several stand. */
export function furnitureEffects(list: Furniture[] | undefined): Map<string, FurnitureEffect> {
  const out = new Map<string, FurnitureEffect>();
  for (const f of list ?? []) {
    const k = hexKey(f.q, f.r);
    if (f.effect === 'block' || (f.effect === 'difficult' && out.get(k) !== 'block')) out.set(k, f.effect);
  }
  return out;
}

/** The price of stepping on a cell: the terrain's, more or none (null: no way) with furniture on it, or a thin wall before it (seen only with `from`). */
export function groundCost(b: Ground): (q: number, r: number, from?: { q: number; r: number }) => number | null {
  const effects = furnitureEffects(b.furniture);
  return (q, r, from) => {
    if (from && stepBlocked(b.walls, from, { q, r })) return null;
    const cost = TERRAINS[terrainAt(b.terrain, q, r)].cost;
    const effect = effects.get(hexKey(q, r));
    if (cost === null || effect === 'block') return null;
    return effect === 'difficult' ? Math.max(cost, 2) : cost;
  };
}

/** The address of a picture of the DM's own. */
export const furnitureImageUrl = (code: string, file: string, key: string): string =>
  `/api/rooms/${encodeURIComponent(code)}/furniture/${encodeURIComponent(file)}?k=${encodeURIComponent(key)}`;
