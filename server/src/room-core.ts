// The core of a room that everything else builds on: the room, the people in it, the rules catalog and the character library
// it reads, and the small helpers of every handler. The message handling (rooms.ts) and the rule engines (rules/) both import
// from here, so neither needs the other for these.
import {
  type WorldState,
  type Adventure,
  type JournalEntry,
  BUILTIN_CATALOG,
  catalogFor,
  mergeByName,
  type Catalog,
  type BattleState,
  type LogEntry,
  type LootRoll,
  type FurnitureImage,
  type Shop,
  type Token,
  getRuleset,
  inBounds,
  FOG_LIMITS,
  type RoomAtlas,
  visibleFrom,
  type DiceRollEntry,
  terrainAt,
  blocksSight,
  cleanArc,
  type VisionArc,
  type Character,
  type LitMap,
  furnitureLight,
  inTheDark,
  lampLight,
} from '@rpg/shared';
import { type CharacterBook, MemoryBook } from './characters';

export interface Player {
  id: string; // for account users this is the user id
  name: string;
  userId?: string;
}

export interface Room {
  code: string;
  name: string;
  rulesetId: string;
  /** The setting (module id) the adventure is played in; absent = the world of its preset. */
  worldId?: string;
  dmToken?: string; // only rooms made before accounts have one: it proves ownership when a legacy DM claims the room
  ownerUserId?: string | null; // the account that runs (DMs) this adventure
  players: Record<string, Player>;
  /** Accounts the DM removed: the invite key does not admit them again until the DM lets them back. */
  banned?: { id: string; name: string }[];
  /** playerId -> ids of the account characters that player brought into this adventure. */
  attached: Record<string, string[]>;
  adventure: Adventure;
  journal: JournalEntry[];
  world: WorldState;
  /** Where the party is in the global atlas, and where its marker stands on the free maps. */
  atlas: RoomAtlas;
  battle: BattleState;
  /** Need / greed rolls still open. */
  lootRolls?: LootRoll[];
  shop?: Shop;
  /** The DM's own pictures for the furniture of the battle map (files of the uploads folder). */
  furnitureImages?: FurnitureImage[];
  log: LogEntry[];
  /** The latest throws of the 3D dice (a ring buffer) and the id of the newest. */
  rolls: DiceRollEntry[];
  rollSeq: number;
  createdAt: number;
  /** Not an adventure: the table on which a world editor works on a battle map of the atlas (see workshop.ts). Never stored. */
  workshop?: Workshop;
}

export interface Workshop {
  /** The atlas map on the table. */
  mapId: string;
  /** The map's picture that lies on the table (a new one starts stretched over the grid). */
  file: string | null;
  /** The map as it was prepared, while a trial fight runs: it comes back when the fight ends. */
  prepared: BattleState | null;
}

export interface Actor {
  role: 'dm' | 'player';
  playerId: string | null;
}

/** Error whose message can safely be shown to the user. */
export class UserError extends Error {}

// Rules catalog (races, classes, ...). Replaced at startup with builtin + imported data.
let catalog: Catalog = BUILTIN_CATALOG;
export const setCatalog = (c: Catalog) => (catalog = c);
export const getCatalog = () => catalog;
/** The catalog as a ruleset sees it (only its rulebooks). */
export const catalogOf = (rulesetId: string, worldId?: string | null): Catalog => {
  const rs = getRuleset(rulesetId, worldId); // the books of its world (the preset's own world when none is given)
  const own = catalogFor(catalog, rs.sources, rs.itemSources, rs.spellSources);
  const merged = rs.bookOrder ? mergeByName(own, rs.bookOrder) : own; // a composed world: one entry per name, the later book's
  // a world without subclasses offers none (a hero keeps the id of an earlier choice: it counts again if they are switched back on)
  return rs.noSubclasses ? { ...merged, classes: merged.classes.map(({ subclasses: _, ...c }) => c) } : merged;
};

// The account-level character library (swapped for the file-backed one at startup).
let book: CharacterBook = new MemoryBook();
export const setCharacterBook = (b: CharacterBook) => (book = b);
export const getCharacterBook = () => book;

/**
 * A character of the DM's own account brought into the adventure: a support / story NPC of the party. The DM plays it (its token has no
 * player owner), it is on the party cards, and it stays out of what is shared out by itself (XP, coins, the loot rolls): the DM gives it
 * those by hand.
 */
export const isDmCharacter = (room: Pick<Room, 'ownerUserId'>, c: { ownerId: string | null }): boolean => !!room.ownerUserId && c.ownerId === room.ownerUserId;

/** The player who controls a character's token in this adventure (none: the DM does, as for a DM character or a player who left). */
export const tokenOwnerOf = (room: Pick<Room, 'ownerUserId' | 'players'>, c: { ownerId: string | null }): string | null =>
  c.ownerId && !isDmCharacter(room, c) && room.players[c.ownerId] ? c.ownerId : null;

// A rule changed a sheet: the room writes the new numbers on its tokens (rooms.ts does that and registers itself here).
let sheetRefresh: (room: Room, c: Character) => void = () => {};
export const setSheetRefresh = (f: typeof sheetRefresh) => (sheetRefresh = f);
export const sheetChanged = (room: Room, c: Character) => sheetRefresh(room, c);

export function addLog(room: Room, text: string, dmOnly = false): void {
  room.log.push({ t: Date.now(), text, ...(dmOnly ? { dmOnly: true } : {}) });
  if (room.log.length > 150) room.log.splice(0, room.log.length - 150);
}

export const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

export const cleanStr = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) || fallback : fallback);

export function findToken(room: Room, id: unknown): Token {
  const t = room.battle.tokens.find((x) => x.id === id);
  if (!t) throw new UserError('Nincs ilyen token.');
  return t;
}

/** Feet per hex on this battle map: the map's own scale, else the ruleset's. */
export const feetPerHex = (room: Room): number => room.battle.feetPerHex ?? getRuleset(room.rulesetId).hexFeet;

/** A hero's place and the way it looks (see Token.facing). */
export interface Viewpoint {
  q: number;
  r: number;
  facing?: number;
}

/** The heroes (player tokens): where they stand and which way they look. */
export const heroCells = (room: Room): Viewpoint[] => room.battle.tokens.filter((t) => t.kind === 'pc').map((t) => ({ q: t.q, r: t.r, facing: t.facing ?? 0 }));

/** The field of view of the heroes on this battle map: 360 = all around, 180 / 120 = the cone they face. */
export const visionArc = (room: Room): VisionArc => cleanArc(room.battle.fog?.arc);

/** Everything the heroes at `origins` can see right now (walls included as the edge of the view). */
export function sightFrom(room: Room, origins: Viewpoint[]): Set<string> {
  const b = room.battle;
  const arc = visionArc(room);
  const radius = Math.min(40, Math.max(1, Math.floor((b.fog?.visionFt ?? FOG_LIMITS.defaultFt) / feetPerHex(room))));
  const opts = {
    inBounds: (q: number, r: number) => inBounds(b.cols, b.rows, q, r),
    opaque: (q: number, r: number) => blocksSight(terrainAt(b.terrain, q, r)),
    walls: b.walls,
  };
  const seen = new Set<string>();
  for (const o of origins) for (const k of visibleFrom(o, radius, opts, arc < 360 ? { facing: o.facing ?? 0, arc } : undefined)) seen.add(k);
  return b.ambient === 'dark' ? inTheDark(seen, origins, lampsOf(room)) : seen;
}

const lamps = new WeakMap<Room, { of: string; walls: unknown; lit: Map<string, number> }>();
/** The cells the lamps of the battle map light up. Asked for every client at every message: worked out again only when something that matters changed. */
export function lampsOf(room: Room): Map<string, number> {
  const b = room.battle;
  const map = litMap(room);
  const shining = (b.furniture ?? []).filter(furnitureLight).map((f) => [f.q, f.r, furnitureLight(f)]);
  if (!shining.length) return new Map();
  let opaque = '';
  for (const k in b.terrain) if (blocksSight(b.terrain[k])) opaque += `${k};`;
  const of = `${map.cols}x${map.rows}/${map.feetPerHex}|${shining.join(';')}|${opaque}`;
  const known = lamps.get(room);
  if (known?.of === of && known.walls === b.walls) return known.lit;
  const lit = lampLight(map);
  lamps.set(room, { of, walls: b.walls, lit });
  return lit;
}
export const litMap = (room: Room): LitMap => ({ ...room.battle, feetPerHex: feetPerHex(room) });

/** Walls are never "seen": the unreachable rock stays dark, only the open cells of a view are discovered. */
export function openCells(room: Room, cells: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const k of cells) {
    const [q, r] = k.split(',').map(Number);
    if (terrainAt(room.battle.terrain, q, r) !== 'wall') out.add(k);
  }
  return out;
}

export function publicName(t: Token): string {
  return t.hidden ? 'Valaki' : t.name;
}
