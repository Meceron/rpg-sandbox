// Adventure module: backstory, scenes (story, read-aloud text, hints, encounters, loot) + the players' journal.
// The adventure is DM-only; the DM shares pieces of it with the players through journal entries.
import type { EquipmentKind } from './character';
import { sanitizeCoins, type Coins } from './money';
import { CHEST_LIMITS, type Chest } from './chests';
import { FURNITURE_LIMITS, sanitizeFurniture, type Furniture } from './furniture';
import { cleanAmbient, type Ambient } from './light';
import { cleanPassages, type Passage } from './passages';
import { cleanWalls, type ThinWall } from './walls';
import { GRID_LIMITS, cleanFrame, type PictureFrame } from './hex';
import { FOG_LIMITS, cleanArc, type VisionArc } from './vision';
import { cleanBuilt, type BuiltPart } from './mapgen/built';
import { isMapStyle, type MapStyle } from './mapgen/render';
import { TERRAIN_CHARS, parseTerrainRows, sanitizeLocks, type DoorLock } from './types';

/** A style from outside (a message, a file) -> one of the two, or undefined. */
export const cleanStyle = (v: unknown): MapStyle | undefined => (isMapStyle(v) ? v : undefined);

export interface Hint {
  id: string;
  text: string;
  revealed: boolean; // already shared with the players
}

export interface EncounterEntry {
  monsterId: string; // bestiary id
  count: number;
  hidden: boolean;
}

export interface LootItem {
  id: string;
  name: string;
  qty: number;
  kind: EquipmentKind; // item | armor | shield (armor/shield carry AC info for the character sheet)
  ac: number;
  dexCap: number | null;
  itemId?: string; // catalog item the loot was picked from
  /** Money instead of a thing: goes into purses. */
  coins?: Coins;
  note: string;
  awardedTo: string | null; // characterId
}

/** One enemy of a saved battle: what it is and where it stands. */
export interface SceneToken {
  /** The bestiary entry it was made from (null for a hand-made token). */
  monsterId: string | null;
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  speed: number;
  initBonus: number;
  color: string;
  hidden: boolean;
  q: number;
  r: number;
}

/**
 * A whole battle saved into a scene: the map picture, the grid and its scale, the painted terrain (walls, doors ...), where the
 * enemies stand and where the party starts. "Start the scene" puts the table back into exactly this.
 */
export interface SceneBattle extends MapThings {
  /** The picture: an adventure map (`atlas` false) or a global atlas map (true); empty = a bare grid without one. */
  mapId: string;
  atlas: boolean;
  /** The landscape of the generated picture (a biome's id). */
  land?: string;
  /** There is a settlement on that landscape. */
  town?: boolean;
  /** How that picture is painted. */
  style?: MapStyle;
  /** The buildings on it. */
  built?: BuiltPart[];
  opacity: number;
  cols: number;
  rows: number;
  feetPerHex: number;
  /** Terrain as text rows (see TERRAIN_CHARS). */
  terrain: string[];
  tokens: SceneToken[];
  /** A cell next to which the heroes are put (the middle of where the party stood when it was saved). */
  party: { q: number; r: number } | null;
  /** The fog of war as it was prepared (absent in older saves: the table keeps its own). */
  fog?: boolean;
  visionFt?: number;
  arc?: VisionArc;
}

export const SCENE_BATTLE_LIMITS = { tokens: 100 } as const;

export interface Scene {
  id: string;
  title: string;
  story: string; // DM notes: what happens here
  readAloud: string; // boxed text the DM can read out / share
  hints: Hint[];
  encounters: EncounterEntry[];
  /** Where on the battle map picture the encounter starts (fractions of its width / height); absent = near the party's side. */
  at?: { x: number; y: number } | null;
  /** The global (atlas) map this scene is played on: a live link, the party travels there from the editor. */
  atlasMapId?: string | null;
  /** A saved battle (map, grid, terrain, enemies, party start); see SceneBattle. */
  battle?: SceneBattle;
  loot: LootItem[];
  done: boolean;
}

export interface Adventure {
  title: string;
  backstory: string;
  scenes: Scene[];
  currentSceneId: string | null;
  /** What joins the maps of the scenes (absent = nothing). */
  passages?: Passage[];
}

export interface JournalEntry {
  id: string;
  t: number;
  title: string;
  text: string;
}

export const emptyAdventure = (): Adventure => ({ title: '', backstory: '', scenes: [], currentSceneId: null });

export const emptyScene = (id: string): Scene => ({
  id,
  title: 'Új jelenet',
  story: '',
  readAloud: '',
  hints: [],
  encounters: [],
  loot: [],
  done: false,
});

export const ADVENTURE_LIMITS = { scenes: 60, hints: 30, encounters: 20, loot: 40, journal: 200 } as const;

const num = (v: unknown, min: number, max: number, fb: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
};
const text = (v: unknown, max: number, fb = ''): string => (typeof v === 'string' ? v.slice(0, max) : fb);
const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const uid = (v: unknown, makeId: () => string, used: Set<string>): string => {
  const id = typeof v === 'string' && /^[\w-]{1,24}$/.test(v) && !used.has(v) ? v : makeId();
  used.add(id);
  return id;
};

const COLOR = /^#[0-9a-fA-F]{6}$/;
const TERRAIN_SET = new Set(Object.values(TERRAIN_CHARS));

/** A list of loot entries cleaned up; one with no name is dropped. */
function sanitizeLoot(input: unknown, max: number, makeId: () => string, used: Set<string>): LootItem[] {
  return list(input, max)
    .filter((l) => typeof l?.name === 'string' && l.name.trim())
    .map((l): LootItem => {
      const kind: EquipmentKind = l.kind === 'armor' || l.kind === 'shield' ? l.kind : 'item';
      return {
        id: uid(l?.id, makeId, used),
        name: text(l.name, 60).trim(),
        qty: num(l.qty, 1, 9999, 1),
        kind,
        ac: kind === 'item' ? 0 : num(l.ac, 0, 30, kind === 'shield' ? 2 : 11),
        dexCap: kind === 'armor' && l.dexCap !== null && l.dexCap !== undefined && l.dexCap !== '' ? num(l.dexCap, 0, 10, 2) : null,
        ...(typeof l.itemId === 'string' && l.itemId ? { itemId: l.itemId.slice(0, 80) } : {}),
        ...(l.coins && typeof l.coins === 'object' ? { coins: sanitizeCoins(l.coins) } : {}),
        note: text(l.note, 300),
        awardedTo: typeof l.awardedTo === 'string' && l.awardedTo ? text(l.awardedTo, 24) : null,
      };
    });
}

/** A chest cleaned up (as written by the DM or saved with a battle); null when it has no place. */
export function sanitizeChest(input: unknown, makeId: () => string): Chest | null {
  const c = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!c || !Number.isFinite(Number(c.q)) || !Number.isFinite(Number(c.r))) return null;
  const used = new Set<string>();
  return {
    id: uid(c.id, makeId, used),
    q: num(c.q, -1000, 1000, 0),
    r: num(c.r, -1000, 1000, 0),
    name: text(c.name, 40).trim() || 'Láda',
    coins: sanitizeCoins(c.coins),
    items: sanitizeLoot(c.items, CHEST_LIMITS.items, makeId, used).map((l) => ({ ...l, awardedTo: null })),
    revealed: !!c.revealed,
    opened: !!c.opened,
  };
}

/** What a saved map carries besides its terrain (a scene's battle, a battle map of the atlas). */
export interface MapThings {
  /** Where the picture lies under the grid; absent = stretched over it. */
  frame?: PictureFrame;
  /** Thin walls and doors between the cells. */
  walls?: ThinWall[];
  /** The locks of the locked doors of the map ("q,r" -> lock); a locked door with no lock is bolted. */
  locks?: Record<string, DoorLock>;
  /** The chests of the map, closed and not yet found. */
  chests?: Chest[];
  /** The furniture of the map. */
  furniture?: Furniture[];
  /** The light without lamps; absent = day. */
  ambient?: Ambient;
}

/** The things of a saved map cleaned; what is empty is left out. `terrain` are the cleaned rows of the same map (a lock needs its door). */
export function cleanMapThings(b: Partial<Record<keyof MapThings, unknown>>, terrain: string[], cols: number, rows: number): MapThings {
  return {
    ...((): { frame?: PictureFrame } => {
      const frame = cleanFrame(b.frame);
      return frame ? { frame } : {};
    })(),
    ...((): { walls?: ThinWall[] } => {
      const walls = cleanWalls(b.walls);
      return walls.length ? { walls } : {};
    })(),
    ...((): { locks?: Record<string, DoorLock> } => {
      const locks = sanitizeLocks(b.locks, parseTerrainRows(terrain, cols, rows), cols, rows);
      return locks ? { locks } : {};
    })(),
    ...((): { chests?: Chest[] } => {
      let n = 0;
      const chests = list(b.chests, CHEST_LIMITS.chests)
        .map((c) => sanitizeChest(c, () => `c${++n}`))
        .filter((c): c is Chest => !!c && !c.opened)
        .map((c) => ({ ...c, revealed: false }));
      return chests.length ? { chests } : {};
    })(),
    ...((): { furniture?: Furniture[] } => {
      const furniture = list(b.furniture, FURNITURE_LIMITS.items)
        .map((f, i) => sanitizeFurniture({ ...f, id: `f${i}` }, () => `f${i}`))
        .filter((f): f is Furniture => !!f);
      return furniture.length ? { furniture } : {};
    })(),
    ...(cleanAmbient(b.ambient) ? { ambient: cleanAmbient(b.ambient) } : {}),
  };
}

/** The enemies of a saved map cleaned, at most `limit` of them. */
export const cleanSceneTokens = (input: unknown, limit: number): SceneToken[] =>
  list(input, limit)
    .filter((x) => x && typeof x.name === 'string' && Number.isFinite(Number(x.q)) && Number.isFinite(Number(x.r)))
    .map((x): SceneToken => {
      const maxHp = num(x.maxHp ?? x.hp, 1, 9999, 10);
      return {
        monsterId: typeof x.monsterId === 'string' && x.monsterId ? text(x.monsterId, 80) : null,
        name: text(x.name, 40, 'Ellenség').trim() || 'Ellenség',
        hp: num(x.hp, 0, 9999, maxHp),
        maxHp,
        ac: num(x.ac, 0, 50, 10),
        speed: num(x.speed, 0, 300, 30),
        initBonus: num(x.initBonus, -10, 30, 0),
        color: typeof x.color === 'string' && COLOR.test(x.color) ? x.color : '#e0524d',
        hidden: !!x.hidden,
        q: num(x.q, -1000, 1000, 0),
        r: num(x.r, -1000, 1000, 0),
      };
    });

/** A saved battle cleaned up: sizes within the grid limits, terrain rows exactly rows x cols of known characters, at most 100 tokens inside the grid. */
export function sanitizeSceneBattle(input: unknown): SceneBattle | null {
  const b = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!b || typeof b.mapId !== 'string' || !/^[\w-]{0,40}$/.test(b.mapId)) return null;
  const cols = num(b.cols, GRID_LIMITS.minCols, GRID_LIMITS.maxCols, 0);
  const rows = num(b.rows, GRID_LIMITS.minRows, GRID_LIMITS.maxRows, 0);
  if (!cols || !rows) return null;
  const src = list(b.terrain, GRID_LIMITS.maxRows);
  const terrain = Array.from({ length: rows }, (_, r) => {
    const line = typeof src[r] === 'string' ? (src[r] as string) : '';
    let out = '';
    for (let c = 0; c < cols; c++) out += TERRAIN_SET.has(line[c]) ? line[c] : TERRAIN_CHARS.floor;
    return out.replace(/\.+$/, ''); // trailing floor is the default and is not stored
  });
  const tokens = cleanSceneTokens(b.tokens, SCENE_BATTLE_LIMITS.tokens);
  const party =
    b.party && Number.isFinite(Number(b.party.q)) && Number.isFinite(Number(b.party.r))
      ? { q: num(b.party.q, -1000, 1000, 0), r: num(b.party.r, -1000, 1000, 0) }
      : null;
  return {
    mapId: b.mapId,
    atlas: !!b.atlas && !!b.mapId,
    ...(typeof b.land === 'string' && b.land && b.mapId ? { land: b.land.slice(0, 40) } : {}),
    ...(b.town === true && b.mapId ? { town: true } : {}),
    ...(cleanStyle(b.style) && b.mapId ? { style: cleanStyle(b.style) } : {}),
    ...(cleanBuilt(b.built) && b.mapId ? { built: cleanBuilt(b.built) } : {}),
    opacity: Math.min(1, Math.max(0.2, Number.isFinite(Number(b.opacity)) ? Number(b.opacity) : 1)),
    cols,
    rows,
    feetPerHex: num(b.feetPerHex, 1, 100, 5),
    terrain,
    tokens,
    party,
    ...(typeof b.fog === 'boolean' ? { fog: b.fog } : {}),
    ...(b.visionFt !== undefined ? { visionFt: num(b.visionFt, FOG_LIMITS.minFt, FOG_LIMITS.maxFt, FOG_LIMITS.defaultFt) } : {}),
    ...(b.arc !== undefined ? { arc: cleanArc(b.arc) } : {}),
    ...cleanMapThings(b, terrain, cols, rows),
  };
}

/** Validates and normalizes a whole adventure received from the DM's editor. */
export function sanitizeAdventure(input: unknown, makeId: () => string): Adventure {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const used = new Set<string>();
  const scenes = list(i.scenes, ADVENTURE_LIMITS.scenes).map((s): Scene => {
    return {
      id: uid(s?.id, makeId, used),
      title: text(s?.title, 80, 'Jelenet').trim() || 'Jelenet',
      story: text(s?.story, 8000),
      readAloud: text(s?.readAloud, 4000),
      hints: list(s?.hints, ADVENTURE_LIMITS.hints)
        .filter((h) => typeof h?.text === 'string' && h.text.trim())
        .map((h): Hint => ({ id: uid(h?.id, makeId, used), text: text(h.text, 1000), revealed: !!h.revealed })),
      encounters: list(s?.encounters, ADVENTURE_LIMITS.encounters)
        .filter((e) => typeof e?.monsterId === 'string' && e.monsterId)
        .map((e): EncounterEntry => ({ monsterId: text(e.monsterId, 80), count: num(e.count, 1, 20, 1), hidden: !!e.hidden })),
      loot: sanitizeLoot(s?.loot, ADVENTURE_LIMITS.loot, makeId, used),
      at:
        s?.at && Number.isFinite(Number(s.at.x)) && Number.isFinite(Number(s.at.y))
          ? { x: Math.min(1, Math.max(0, Number(s.at.x))), y: Math.min(1, Math.max(0, Number(s.at.y))) }
          : null,
      ...(typeof s?.atlasMapId === 'string' && /^[\w-]{1,40}$/.test(s.atlasMapId) ? { atlasMapId: s.atlasMapId } : {}),
      ...((): { battle?: SceneBattle } => {
        const battle = sanitizeSceneBattle(s?.battle);
        return battle ? { battle } : {};
      })(),
      done: !!s?.done,
    };
  });
  const passages = cleanPassages(i.passages, new Set(scenes.map((s) => s.id)), makeId);
  return {
    title: text(i.title, 80).trim(),
    backstory: text(i.backstory, 8000),
    scenes,
    currentSceneId: scenes.some((s) => s.id === i.currentSceneId) ? i.currentSceneId : null,
    ...(passages.length ? { passages } : {}),
  };
}
