// The atlas: the shared, global world (Azeroth -> Kalimdor -> the Barrens -> the Deadmines), kept by world editors.
// A map is either a FREE map (a big picture the party travels on: no hex grid, no fog of war) or a BATTLE map
// (a dungeon / encounter area played on a hex grid with terrain and fog of war).
import { GRID_LIMITS } from './hex';
import type { PinKind } from './world';
import type { MapThings, SceneToken } from './adventure';
import type { Furniture, FurnitureImage } from './furniture';
import type { VisionArc } from './vision';
import type { MapGenSettings } from './mapgen/settings';

export type AtlasKind = 'free' | 'battle';

export const ATLAS_KINDS: Record<AtlasKind, { label: string; hint: string }> = {
  free: { label: 'Szabad térkép', hint: 'Nagy kép, amin a csapat szabadon kalandozik (nincs hexa, nincs köd).' },
  battle: { label: 'Harci térkép', hint: 'Dungeon / helyszín hexa rácson, terepmezőkkel és köddel.' },
};

export interface AtlasPin {
  id: string;
  x: number; // 0..1 of the image width
  y: number; // 0..1 of the image height
  kind: PinKind;
  title: string;
  note: string; // shown to everybody who sees the map
  /** The map this pin leads to (a region, a town, a dungeon). */
  linkMapId: string | null;
  /** A pin of a data pack: its key in the pack, so a newer version of the pack finds it again (see docs/PACKS.md). */
  packKey?: string;
}

/**
 * How a battle map is played: grid, scale, the walkable layout, where the party enters, and what an editor prepared on it (thin walls,
 * furniture, chests, enemies, light). An adventure takes all of it when its party arrives for the first time.
 */
export interface AtlasBattle extends MapThings {
  cols: number;
  rows: number;
  feetPerHex: number;
  /** Terrain rows (see TERRAIN_CHARS): '.' floor, '#' wall, '~' water, ',' difficult, '+' closed door, "'" open door, 'L' locked door. */
  terrain: string[];
  /** Where the party arrives: fractions of the picture's width / height. */
  entrance: { x: number; y: number };
  /** The enemies waiting on the map. */
  tokens?: SceneToken[];
  /** How strongly the picture shows under the grid (0.2 .. 1); absent = fully. */
  opacity?: number;
  /** Fog of war switched on or off for this map; absent = as the adventure has it. */
  fog?: boolean;
  /** How far the heroes see on this map in feet; absent = as the adventure has it. */
  visionFt?: number;
  /** The heroes' field of view on this map in degrees: 360 (absent) = they see all around, 180 / 120 = each sees only the way it faces. */
  arc?: VisionArc;
}

/** A zoomed part of a map's picture (fractions of its width / height): the map shows only this region. Pins stay in picture coordinates. */
export interface AtlasCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasMap {
  id: string;
  name: string;
  /** The map this one is part of (Kalimdor is in Azeroth); null = a top level map. */
  parentId: string | null;
  kind: AtlasKind;
  description: string;
  file: string | null; // stored image file name (server side)
  pins: AtlasPin[];
  /** Free maps only: show just this part of the picture (e.g. Kalimdor out of the world map). */
  crop?: AtlasCrop | null;
  /** Only for battle maps. */
  battle: AtlasBattle | null;
  /** The pictures of their own the editors uploaded for the furniture of this map (files beside the maps' pictures). */
  furnitureImages?: FurnitureImage[];
  /** The recipe the map generator made this map from (biome, seed, sliders ...), so it can be tweaked and drawn again. Absent = not a generated map. */
  gen?: MapGenSettings;
  /** A map of a data pack: its key in the pack, so a newer version of the pack updates this very map (ids that adventures refer to stay). */
  packKey?: string;
}

export interface Atlas {
  maps: AtlasMap[];
}

export const emptyAtlas = (): Atlas => ({ maps: [] });

export const ATLAS_LIMITS = {
  maps: 300,
  pins: 100,
  name: 60,
  text: 2000,
  tokens: 200,
  terrainCols: GRID_LIMITS.maxCols,
  terrainRows: GRID_LIMITS.maxRows,
} as const;

/** What a client receives: like AtlasMap, but with the image's file name instead of the server-side file. */
export interface AtlasMapView extends Omit<AtlasMap, 'file'> {
  image: string | null;
}

export type AtlasMapPatch = Partial<Pick<AtlasMap, 'name' | 'parentId' | 'kind' | 'description'>> & {
  /** What it does not name stays; null takes a thing off the map. */
  battle?:
    | (Partial<Omit<AtlasBattle, keyof MapThings>> & { [K in keyof MapThings]?: MapThings[K] | null } & {
        /** The unseen lights of the fires on a newly painted picture (see withPictureLights): of a new map with `terrain`, else of the same one drawn again. */
        lights?: Partial<Furniture>[];
      })
    | null;
  crop?: AtlasCrop | null;
  /** Generator settings to remember; null = forget them. */
  gen?: MapGenSettings | null;
};
export type AtlasPinPatch = Partial<Pick<AtlasPin, 'x' | 'y' | 'kind' | 'title' | 'note' | 'linkMapId'>>;

export const DEFAULT_BATTLE: AtlasBattle = { cols: 40, rows: 30, feetPerHex: 5, terrain: [], entrance: { x: 0.5, y: 0.5 } };

export const atlasChildren = (atlas: { maps: { id: string; parentId: string | null }[] }, id: string | null) => atlas.maps.filter((m) => m.parentId === id);

/** The chain of maps from the top level one down to `id` (inclusive); empty for an unknown id. */
export function atlasPath<T extends { id: string; parentId: string | null }>(atlas: { maps: T[] }, id: string | null): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (let cur = atlas.maps.find((m) => m.id === id); cur && !seen.has(cur.id); cur = atlas.maps.find((m) => m.id === cur!.parentId)) {
    seen.add(cur.id);
    out.unshift(cur);
  }
  return out;
}

/** Would making `parentId` the parent of `id` create a loop (or make a map its own ancestor)? */
export const atlasWouldLoop = (atlas: { maps: { id: string; parentId: string | null }[] }, id: string, parentId: string | null): boolean =>
  parentId !== null && atlasPath(atlas, parentId).some((m) => m.id === id);

/** Every map below `id` (children, grandchildren, ...). */
export function atlasDescendants(atlas: { maps: { id: string; parentId: string | null }[] }, id: string): string[] {
  const out: string[] = [];
  for (const c of atlasChildren(atlas, id)) out.push(c.id, ...atlasDescendants(atlas, c.id));
  return out;
}

// ---------- the atlas inside an adventure ----------
// An adventure has a LOCATION in the atlas: where the party is. A free map is shown big on the main screen (the party
// marker moves on it); a battle map is played on the hex grid. The DM moves the party ("travel"); players only see
// the map the party is on and the maps it has been to.

/** Where the party is and where its marker stands on each free map (server-side state of an adventure). */
export interface RoomAtlas {
  locationId: string | null;
  visited: string[];
  marks: Record<string, { x: number; y: number }>;
  /** Pins the DM hid from the players in this adventure ("mapId:pinId"). The pins themselves belong to the atlas and cannot be changed here. */
  hiddenPins: string[];
}

export const emptyRoomAtlas = (): RoomAtlas => ({ locationId: null, visited: [], marks: {}, hiddenPins: [] });

export const pinKey = (mapId: string, pinId: string): string => `${mapId}:${pinId}`;

export interface AtlasPinView {
  id: string;
  x: number;
  y: number;
  kind: PinKind;
  title: string;
  note: string;
  /** DM only: the map the pin leads to (a click travels there). */
  linkMapId?: string | null;
  /** DM only: hidden from the players in this adventure (only set when true). */
  hidden?: boolean;
}

export interface AtlasMapBrief {
  id: string;
  name: string;
  parentId: string | null;
  kind: AtlasKind;
  /** The landscape of a generated map (a biome's id). */
  land?: string;
}

export const atlasBrief = ({ id, name, parentId, kind, gen }: AtlasMap): AtlasMapBrief => ({ id, name, parentId, kind, ...(gen ? { land: gen.biome } : {}) });

export interface AtlasRoomView {
  locationId: string | null;
  /** The map the party is on (null = no location chosen yet: the hex battle map is shown as before). */
  location: (Omit<AtlasMapView, 'pins' | 'battle'> & { pins: AtlasPinView[] }) | null; // includes the crop
  /** The chain of maps down to the location (Azeroth > Kalimdor > the Barrens). */
  path: AtlasMapBrief[];
  marks: Record<string, { x: number; y: number }>;
  /** DM only: the pins of the maps the scenes are linked to (imported with the map; read-only, they can only be hidden). */
  scenePins?: Record<string, AtlasPinView[]>;
  /** DM: the creatures that wait on the battle maps the scenes are linked to, by map (one entry each). */
  sceneFoes?: Record<string, { monsterId: string | null; name: string }[]>;
  /** DM: every map (to travel anywhere); players: the maps the party has been to. */
  maps: AtlasMapBrief[];
}

/** `key` is the image key the server issues (POST /api/auth/image-key), never the session token. */
export const atlasImageUrl = (code: string, mapId: string, image: string, key: string): string =>
  `/api/rooms/${encodeURIComponent(code)}/atlas/${encodeURIComponent(mapId)}/image?v=${encodeURIComponent(image)}&k=${encodeURIComponent(key)}`;

/** A map name from an image file name: "eastern_kingdoms-01.PNG" -> "eastern kingdoms 01". */
export function atlasNameFromFile(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{2,5}$/, '');
  const name = base
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ATLAS_LIMITS.name);
  return name || 'Új térkép';
}
