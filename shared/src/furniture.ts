// Furniture and other things standing on the battle map: a bed, a workbench, an anvil. The DM puts them down, moves, turns and
// removes them at any time; they lie over the map picture and may slow or block whoever walks there. They never block the view.
import { stepBlocked, type ThinWall } from './walls';
import { hexKey } from './hex';
import { TERRAINS, terrainAt, type Terrain } from './types';

/** What it does to the cell it stands on. */
export type FurnitureEffect = 'free' | 'difficult' | 'block';
export const FURNITURE_EFFECTS: Record<FurnitureEffect, string> = { free: 'Szabad az út', difficult: 'Nehéz terep', block: 'Elállja az utat' };

export const FURNITURE_LIMITS = { items: 300, images: 40, imageBytes: 1024 * 1024, minSize: 0.5, maxSize: 3 } as const;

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
  /** Degrees clockwise, in steps of 30. */
  rot: number;
  /** 1 = about one cell. Only the look: the effect is that of the one cell it stands on. */
  size: number;
  effect: FurnitureEffect;
}

export interface FurnitureDef {
  id: string;
  name: string;
  group: 'Lakás' | 'Műhely' | 'Egyéb';
  /** What a new one does and how big it is; the DM may change both on the map. */
  effect: FurnitureEffect;
  size: number;
}

const list = (group: FurnitureDef['group'], entries: [string, string, FurnitureEffect, number][]): FurnitureDef[] =>
  entries.map(([id, name, effect, size]) => ({ id, name, group, effect, size }));

export const FURNITURE: FurnitureDef[] = [
  ...list('Lakás', [
    ['bed', 'Ágy', 'difficult', 1.5],
    ['table', 'Asztal', 'difficult', 1.25],
    ['longtable', 'Hosszú asztal', 'difficult', 2.5],
    ['chair', 'Szék', 'free', 0.5],
    ['rug', 'Szőnyeg', 'free', 2.5],
    ['shelf', 'Könyvespolc', 'block', 1.5],
    ['wardrobe', 'Szekrény', 'block', 1.25],
    ['hearth', 'Tűzhely', 'block', 1.5],
  ]),
  ...list('Műhely', [
    ['workbench', 'Szerszámos asztal', 'difficult', 1.75],
    ['anvil', 'Üllő', 'difficult', 1],
    ['grindstone', 'Köszörűkő', 'difficult', 1],
    ['forge', 'Kohó', 'block', 1.5],
    ['weaponrack', 'Fegyverállvány', 'block', 1.5],
  ]),
  ...list('Egyéb', [
    ['barrel', 'Hordó', 'difficult', 0.75],
    ['crate', 'Láda', 'difficult', 0.75],
    ['sacks', 'Zsákok', 'difficult', 1],
    ['cauldron', 'Üst', 'difficult', 0.75],
    ['campfire', 'Tábortűz', 'difficult', 1],
    ['altar', 'Oltár', 'difficult', 1.5],
    ['throne', 'Trón', 'difficult', 1],
    ['statue', 'Szobor', 'block', 1],
    ['well', 'Kút', 'block', 1.25],
    ['cart', 'Szekér', 'block', 2.25],
  ]),
];
export const furnitureById = (id: string): FurnitureDef | undefined => FURNITURE.find((f) => f.id === id);

const IMAGE_NAME = /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/;

/** A piece cleaned up (from the DM's message, a saved scene); null when it is nothing known or has no place. */
export function sanitizeFurniture(input: unknown, makeId: () => string): Furniture | null {
  const f = (input && typeof input === 'object' ? input : null) as Record<string, unknown> | null;
  if (!f || !Number.isInteger(f.q) || !Number.isInteger(f.r) || Math.abs(f.q as number) > 1000 || Math.abs(f.r as number) > 1000) return null;
  const known = typeof f.kind === 'string' ? furnitureById(f.kind) : undefined;
  const image = f.kind === 'custom' && typeof f.image === 'string' && IMAGE_NAME.test(f.image) ? f.image : null;
  if (!known && !image) return null;
  const rot = typeof f.rot === 'number' && Number.isFinite(f.rot) ? (((Math.round(f.rot / 30) * 30) % 360) + 360) % 360 : 0;
  const size = typeof f.size === 'number' && Number.isFinite(f.size) ? f.size : (known?.size ?? 1);
  return {
    id: typeof f.id === 'string' && /^[\w-]{1,24}$/.test(f.id) ? f.id : makeId(),
    kind: known ? known.id : 'custom',
    ...(image ? { image } : {}),
    q: f.q as number,
    r: f.r as number,
    rot,
    size: Math.round(Math.min(FURNITURE_LIMITS.maxSize, Math.max(FURNITURE_LIMITS.minSize, size)) * 4) / 4,
    effect: typeof f.effect === 'string' && Object.hasOwn(FURNITURE_EFFECTS, f.effect) ? (f.effect as FurnitureEffect) : (known?.effect ?? 'difficult'),
  };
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
