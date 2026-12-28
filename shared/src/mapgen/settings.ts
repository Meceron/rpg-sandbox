// The settings of a generated map, as the editor panel holds them and as they are stored with the map (AtlasMap.gen), so
// a map can be re-opened, tweaked and drawn again later. The picture and the terrain are stored as usual; these are only
// the recipe.
import { sanitizeAreas, type GenArea } from './areas';
import { biomeById } from './biomes';
import type { RenderOptions, MapStyle } from './render';
import { GEN_LIMITS, type GenOptions } from './terrain';
import type { WaterForm } from './water';

export interface MapGenSettings {
  biome: string;
  style: MapStyle;
  /** Any text; the same seed and settings give the same map. */
  seed: string;
  cols: number;
  rows: number;
  feetPerHex: number;
  /** Shares of the cells (0..0.8); absent = the biome's default. */
  wall?: number;
  difficult?: number;
  water?: number;
  /** Rivers or lakes; absent = the biome's own mix. */
  waterForm?: WaterForm;
  /** Size of the trees / rocks (0.5..1.6). */
  treeScale: number;
  /** The decoration layer: on / off, and its density (0.25..2). */
  decorOn: boolean;
  decorDensity: number;
  /** Landscapes and buildings placed on the map; absent = none. */
  areas?: GenArea[];
}

export const GEN_SEED_MAX = 60;

const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.max(lo, Math.min(hi, n));
};
const share = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(0.8, v)) : undefined);

export function defaultGenSettings(biome = 'forest'): MapGenSettings {
  return {
    biome,
    style: 'cartoon',
    seed: String(Math.floor(Math.random() * 1_000_000)),
    cols: 40,
    rows: 30,
    feetPerHex: 5,
    treeScale: 1,
    decorOn: true,
    decorDensity: 1,
  };
}

/** Clean settings from an untrusted source (the request body, an old file); null when there is nothing usable (unknown biome ...). */
export function sanitizeGenSettings(input: unknown): MapGenSettings | null {
  if (!input || typeof input !== 'object') return null;
  const s = input as Record<string, unknown>;
  if (typeof s.biome !== 'string' || !biomeById(s.biome)) return null;
  const seed = (typeof s.seed === 'string' ? s.seed : typeof s.seed === 'number' ? String(s.seed) : '').trim().slice(0, GEN_SEED_MAX);
  const out: MapGenSettings = {
    biome: s.biome,
    style: s.style === 'realistic' ? 'realistic' : 'cartoon',
    seed: seed || '1',
    cols: Math.round(num(s.cols, GEN_LIMITS.minCols, GEN_LIMITS.maxCols, 40)),
    rows: Math.round(num(s.rows, GEN_LIMITS.minRows, GEN_LIMITS.maxRows, 30)),
    feetPerHex: Math.round(num(s.feetPerHex, 1, 100, 5)),
    treeScale: num(s.treeScale, 0.5, 1.6, 1),
    decorOn: s.decorOn !== false,
    decorDensity: num(s.decorDensity, 0.25, 2, 1),
  };
  for (const k of ['wall', 'difficult', 'water'] as const) {
    const v = share(s[k]);
    if (v !== undefined) out[k] = v;
  }
  if (s.waterForm === 'river' || s.waterForm === 'lake') out.waterForm = s.waterForm;
  const areas = sanitizeAreas(s.areas, out.cols, out.rows);
  if (areas.length) out.areas = areas;
  return out;
}

/** The terrain generator's options for these settings. */
export const genOptionsOf = (s: MapGenSettings): GenOptions & { areas?: GenArea[] } => ({
  biome: s.biome,
  cols: s.cols,
  rows: s.rows,
  seed: s.seed,
  wall: s.wall,
  difficult: s.difficult,
  water: s.water,
  ...(s.waterForm ? { waterForm: s.waterForm } : {}),
  ...(s.areas ? { areas: s.areas } : {}),
});

/** The renderer's options for these settings at a hex size (px). */
export const renderOptionsOf = (s: MapGenSettings, hexPx: number): RenderOptions => ({
  biome: s.biome,
  seed: s.seed,
  hexPx,
  treeScale: s.treeScale,
  decor: s.decorOn ? s.decorDensity : 0,
  style: s.style,
  ...(s.areas ? { areas: s.areas } : {}),
});
