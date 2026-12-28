// World map module: uploaded map images with pins (locations). The DM decides what the players see.

export type PinKind = 'place' | 'town' | 'castle' | 'mountain' | 'forest' | 'dungeon' | 'danger' | 'quest' | 'secret';

export const PIN_KINDS: Record<PinKind, { icon: string; label: string }> = {
  place: { icon: '📍', label: 'Hely' },
  town: { icon: '🏘️', label: 'Város / falu' },
  castle: { icon: '🏰', label: 'Vár' },
  mountain: { icon: '⛰️', label: 'Hegy' },
  forest: { icon: '🌲', label: 'Erdő' },
  dungeon: { icon: '🕳️', label: 'Dungeon' },
  danger: { icon: '💀', label: 'Veszély' },
  quest: { icon: '❗', label: 'Küldetés' },
  secret: { icon: '❓', label: 'Titok' },
};

export interface Pin {
  id: string;
  x: number; // 0..1 of the image width
  y: number; // 0..1 of the image height
  kind: PinKind;
  title: string;
  note: string; // DM-only notes
  publicNote: string; // what the players read once the pin is revealed
  revealed: boolean; // visible to the players
  sceneId: string | null; // link to an adventure scene (DM-only)
}

export interface WorldMap {
  id: string;
  name: string;
  file: string | null; // stored image file name (server side)
  shared: boolean; // the players can open this map
  pins: Pin[];
  /** Imported from the global atlas: a live link (picture and pins come from the atlas, read-only here; the pins can only be hidden). */
  atlasId?: string | null;
  /** The picture was made for this scene while it was being built: it goes when the scene does, and does not count among the DM's own maps. */
  forScene?: string;
}

export interface WorldState {
  maps: WorldMap[];
  focusMapId: string | null; // the map the DM is currently showing to the table
}

export const emptyWorld = (): WorldState => ({ maps: [], focusMapId: null });

/** `maps`: the pictures a DM uploads into an adventure; `sceneMaps`: the ones made for its scenes; `linked`: all its maps together (the atlas maps are only links: a whole world fits). */
/** What the map generator calls the picture it makes for a table. */
export const GENERATED_NAME = 'Generált háttér';

export const WORLD_LIMITS = { maps: 12, sceneMaps: 80, linked: 300, pins: 80 } as const;

/** What a client receives. Players only get revealed pins with their public text. */
export interface PinView {
  id: string;
  x: number;
  y: number;
  kind: PinKind;
  title: string;
  publicNote: string;
  // DM only:
  note?: string;
  revealed?: boolean;
  sceneId?: string | null;
}

export interface WorldMapView {
  id: string;
  name: string;
  shared: boolean;
  image: string | null; // file name, also used as cache-buster in the image URL
  pins: PinView[];
  /** Imported from the atlas (read-only picture and pins) and what kind of atlas map it is. */
  atlasId?: string | null;
  atlasKind?: 'free' | 'battle';
  /** Made for this scene (see WorldMap.forScene). */
  forScene?: string;
}

export interface WorldView {
  maps: WorldMapView[];
  focusMapId: string | null;
}

export type PinPatch = Partial<Pick<Pin, 'x' | 'y' | 'kind' | 'title' | 'note' | 'publicNote' | 'revealed' | 'sceneId'>>;

export const mapImageUrl = (code: string, mapId: string, image: string, key: string): string =>
  `/api/rooms/${encodeURIComponent(code)}/maps/${encodeURIComponent(mapId)}/image?v=${encodeURIComponent(image)}&k=${encodeURIComponent(key)}`;
