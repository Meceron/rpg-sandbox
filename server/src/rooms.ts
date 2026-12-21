import { randomBytes, randomInt } from 'node:crypto';
import {
  PIN_KINDS,
  fractionToCell,
  neighbors,
  parseTerrainRows,
  WORLD_LIMITS,
  emptyWorld,
  type PinKind,
  type WorldMap,
  type WorldMapView,
  ADVENTURE_LIMITS,
  emptyAdventure,
  emptyScene,
  sanitizeSceneBattle,
  type SceneBattle,
  sanitizeAdventure,
  type Character,
  type BattleView,
  type ClientMsg,
  type RoomView,
  type Terrain,
  type Token,
  type TokenPatch,
  type TokenView,
  TERRAINS,
  zoneStepCost,
  addCoins,
  coinText,
  coinValue,
  payCoins,
  sanitizeCoins,
  splitCoins,
  type LootRollView,
  withHistory,
  getRuleset,
  canJoinTable,
  modules,
  hexKey,
  inBounds,
  initiativeOrder,
  offsetToAxial,
  FOG_LIMITS,
  cleanArc,
  cleanFacing,
  facingToward,
  GRID_LIMITS,
  terrainToRows,
  atlasPath,
  emptyRoomAtlas,
  pinKey,
  type AtlasPinView,
  type AtlasMap,
  type AtlasMapBrief,
  type AtlasRoomView,
  cellsToRows,
  findPath,
  reachable,
  fogEnabled,
  fogRows,
  rowsToCells,
  rollDice,
  summarizeDiceRoll,
  cleanConditionTurns,
  type AttackOption,
  type PartyMember,
  DICE_ROLL_LIMITS,
  formatRoll,
  terrainAt,
  areaCells,
  areaBounds,
  distance,
  toggledDoor,
  lockToggled,
  isDoor,
  mergeSheet,
  lockProgress,
  keepChoices,
  keepHands,
  raceLabel,
} from '@rpg/shared';

import { DEFAULT_WORLD } from './atlas';
import { NO_RULES, getEngine } from './rules/engine';
import './rules/dnd5e'; // the D&D 5e engine registers itself
import {
  UserError,
  addLog,
  catalogOf,
  clampInt,
  cleanStr,
  feetPerHex,
  findToken,
  getCatalog,
  getCharacterBook,
  isDmCharacter,
  tokenOwnerOf,
  setSheetRefresh,
  heroCells,
  openCells,
  sightFrom,
  visionArc,
  publicName,
  type Actor,
  type Player,
  type Room,
} from './room-core';
export * from './room-core';
import { collectFx, fxMove, type MapFx } from './fx';
import { openLock, setDoorLock, tidyLocks } from './locks';
import { chestMessage, giveItem } from './chests';
import { shopMessage, shopView } from './shop';
import './modules'; // loads the rule / world / lexicon modules into the registry

/** The rules engine of a room: the code of its rule system (see rules/engine.ts); a system without an engine plays with no rules. */
export const engineFor = (room: { rulesetId: string }) => getEngine(getRuleset(room.rulesetId).engine) ?? NO_RULES;

// The global atlas (swapped for the file-backed one at startup): adventures read the live maps through it.
/** The world (setting) an adventure is played in: its own choice, else the one of its preset. Every world has its own atlas. */
export const worldOf = (room: { worldId?: string; rulesetId: string }): string => room.worldId ?? getRuleset(room.rulesetId).world ?? DEFAULT_WORLD;

let atlasOf: (worldId: string) => AtlasMap[] = () => [];
/** The server tells the rooms where the atlas of a world is (a function of the world id). */
export const setAtlas = (f: (worldId: string) => AtlasMap[]) => (atlasOf = f);
/** The maps of the atlas of a world (the adventure files look for the maps they were made on). */
export const atlasMapsOf = (worldId: string): AtlasMap[] => atlasOf(worldId);
const atlasMaps = (room: Room): AtlasMap[] => atlasOf(worldOf(room));
const atlasMapById = (room: Room, id: string | null | undefined): AtlasMap | undefined => (id ? atlasMaps(room).find((m) => m.id === id) : undefined);
/** Does anything in this adventure refer to this map of the world's atlas (its location, a linked map, the battle background, a scene)? */
export function roomUsesAtlasMap(room: Room, mapId: string): boolean {
  return (
    room.atlas.locationId === mapId ||
    room.atlas.visited.includes(mapId) ||
    room.world.maps.some((m) => m.atlasId === mapId) ||
    (!!room.battle.background?.atlas && room.battle.background.mapId === mapId) ||
    room.adventure.scenes.some((s) => s.atlasMapId === mapId || (!!s.battle?.atlas && s.battle.mapId === mapId))
  );
}

/** Does the world atlas of this adventure have a map with this id? */
export const atlasHasMap = (room: Room, id: string | null | undefined): boolean => !!atlasMapById(room, id);

/** Ids of every character that is part of this adventure. */
/** The most characters the DM can bring into an adventure as support / story NPCs. */
export const MAX_DM_CHARACTERS = 6;

export const attachedIds = (room: Room): Set<string> => new Set(Object.values(room.attached).flat());

/** Re-derive the combat stats of a character's tokens in this room (after the sheet changed anywhere). */
export function refreshCharacterTokens(room: Room, c: Character): void {
  for (const t of room.battle.tokens) {
    if (t.characterId !== c.id) continue;
    syncTokenFromCharacter(room, t, c);
    t.ownerId = tokenOwnerOf(room, c);
  }
}
setSheetRefresh(refreshCharacterTokens);

/**
 * A player leaves an adventure: their characters are taken out, their tokens leave the map, they are no member any more (the invite
 * key admits them again). The DM cannot leave their own adventure (they delete it).
 */
export function leaveRoom(room: Room, userId: string): void {
  if (room.ownerUserId === userId) throw new UserError('A kaland gazdája nem léphet ki: töröld a kalandot.');
  const player = room.players[userId];
  if (!player) throw new UserError('Nem vagy tagja ennek a kalandnak.');
  dropPlayer(room, userId);
  addLog(room, `🚪 ${player.name} kilépett a kalandból.`);
}

/** The most accounts a DM can keep removed from one adventure. */
export const MAX_BANNED = 50;

/**
 * The DM removes a player: like leaving, but the invite key does not admit the account again (the ban list) until the DM lets them
 * back. Returns the player's name.
 */
export function kickPlayer(room: Room, userId: string): string {
  const player = room.players[userId];
  if (!player) throw new UserError('Ez a játékos nincs a kalandban.');
  const banned = (room.banned ??= []);
  if (banned.length >= MAX_BANNED) throw new UserError(`Legfeljebb ${MAX_BANNED} kitiltott lehet; engedj vissza valakit.`);
  dropPlayer(room, userId);
  banned.push({ id: userId, name: player.name });
  addLog(room, `🚫 ${player.name}-t eltávolította a DM a kalandból.`);
  return player.name;
}

/** The DM lets a removed account back: the invite key admits it again. */
export function unbanPlayer(room: Room, userId: string): void {
  const before = room.banned?.length ?? 0;
  room.banned = (room.banned ?? []).filter((b) => b.id !== userId);
  if (room.banned.length === before) throw new UserError('Ez a fiók nincs a kitiltottak között.');
}

export const isBanned = (room: Room, userId: string): boolean => !!room.banned?.some((b) => b.id === userId);

/** A player's characters and tokens leave the table and they stop being a member (the common part of leaving and being removed). */
function dropPlayer(room: Room, userId: string): void {
  for (const id of [...(room.attached[userId] ?? [])]) removeCharacterFromRoom(room, id);
  const turn = room.battle.combat.turnTokenId;
  const mine = room.battle.tokens.filter((t) => t.ownerId === userId);
  if (mine.length) {
    room.battle.tokens = room.battle.tokens.filter((t) => t.ownerId !== userId);
    if (turn && mine.some((t) => t.id === turn)) advanceTurn(room, turn);
  }
  delete room.players[userId];
  delete room.attached[userId];
}

/** Take a character out of an adventure (it leaves the map too). Returns whether it was part of it. */
/** The creatures the given tokens summoned leave the map with them (a familiar, a spirit, Mage Hand ...): their caster is gone or dead. */
export function dropSummonsOf(room: Room, casterIds: string[]): void {
  const b = room.battle;
  const gone = b.tokens.filter((t) => t.summon && casterIds.includes(t.summon.by));
  if (!gone.length) return;
  const turn = b.combat.turnTokenId;
  b.tokens = b.tokens.filter((t) => !gone.includes(t));
  for (const t of gone) addLog(room, `✨ ${publicName(t)} eltűnt (a gazdája már nincs itt).`, t.hidden);
  if (turn && gone.some((t) => t.id === turn)) advanceTurn(room, turn);
}

export function removeCharacterFromRoom(room: Room, characterId: string): boolean {
  let was = false;
  for (const [pid, list] of Object.entries(room.attached)) {
    if (list.includes(characterId)) {
      room.attached[pid] = list.filter((x) => x !== characterId);
      was = true;
    }
  }
  const gone = room.battle.tokens.filter((t) => t.characterId === characterId);
  if (gone.length) {
    const turn = room.battle.combat.turnTokenId;
    room.battle.tokens = room.battle.tokens.filter((t) => t.characterId !== characterId);
    if (turn && gone.some((t) => t.id === turn)) advanceTurn(room, turn);
    dropSummonsOf(
      room,
      gone.map((t) => t.id),
    );
  }
  return was;
}

const PALETTE = ['#e0524d', '#e6a23c', '#d4c14a', '#5cb85c', '#3fb6b2', '#4a90e2', '#8e6bd8', '#d86bb0'];
const TERRAIN_IDS = Object.keys(TERRAINS) as Terrain[];

// Token color by creature type, so a mixed encounter is readable at a glance.
const TYPE_COLORS: Record<string, string> = {
  undead: '#7d8f5a',
  fiend: '#c2412d',
  dragon: '#c28a2d',
  beast: '#8a6a3f',
  humanoid: '#b5524a',
  construct: '#7a8794',
  aberration: '#8e4fb0',
  elemental: '#3f8fc4',
  fey: '#52b58f',
  giant: '#a06a3a',
  monstrosity: '#b0603a',
  plant: '#4f9a4f',
};

export const newId = (bytes = 6) => randomBytes(bytes).toString('hex');

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** A room code: 8 characters (31^8 is ~8.5e11), drawn without modulo bias. It is the invite key, so it must not be guessable. */
export function newCode(): string {
  return Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

export function createRoom(code: string, name: string, rulesetId: string, ownerUserId: string | null = null, worldId?: string): Room {
  const preset = getRuleset(rulesetId);
  // the world of the table: the one asked for when the rule system can play it, else the preset's own
  const world = worldId && modules.worldsFor(preset.rulesModule).some((w) => w.id === worldId) ? worldId : (preset.world ?? DEFAULT_WORLD);
  return {
    code,
    ownerUserId,
    name: name.trim().slice(0, 60) || 'Új kaland',
    rulesetId: getRuleset(rulesetId).id,
    worldId: world,
    players: {},
    attached: {},
    adventure: emptyAdventure(),
    journal: [],
    world: emptyWorld(),
    atlas: emptyRoomAtlas(),
    battle: {
      cols: 20,
      rows: 14,
      terrain: {},
      tokens: [],
      combat: { active: false, round: 0, turnTokenId: null },
    },
    log: [],
    rolls: [],
    rollSeq: 0,
    createdAt: Date.now(),
  };
}

/** Add an account user as a player of this adventure (idempotent). The player id is the user id. */
export function addPlayer(room: Room, name: string, userId: string): Player {
  const existing = room.players[userId];
  if (existing) return existing;
  const player: Player = { id: userId, userId, name: name.trim().slice(0, 30) || 'Játékos' };
  room.players[player.id] = player;
  addLog(room, `${player.name} csatlakozott.`);
  return player;
}

/** Who is this account in this room? The owner is the DM, a member is a player, anybody else gets nothing. */
export function actorFor(room: Room, userId: string | null): Actor | null {
  if (!userId) return null;
  if (room.ownerUserId === userId) return { role: 'dm', playerId: null };
  return room.players[userId] ? { role: 'player', playerId: userId } : null;
}

// ---------- helpers ----------

const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

function makeToken(room: Room, input: Partial<Token> & { name: string; q: number; r: number }): Token {
  const maxHp = clampInt(input.maxHp ?? input.hp, 1, 9999, 10);
  const kind = input.kind === 'pc' ? 'pc' : 'npc';
  return {
    id: newId(4),
    name: cleanStr(input.name, 40, 'Névtelen'),
    kind,
    ownerId: kind === 'pc' && input.ownerId && room.players[input.ownerId] ? input.ownerId : null,
    characterId: input.characterId ?? null,
    ...(typeof input.portrait === 'string' && /^[a-f0-9]{16}\.(png|jpg|gif|webp)$/.test(input.portrait) ? { portrait: input.portrait } : {}), // only a stored picture's name
    monsterId: input.monsterId ?? null,
    q: input.q,
    r: input.r,
    color: isColor(input.color) ? input.color : kind === 'pc' ? '#4a90e2' : '#e0524d',
    hp: clampInt(input.hp, 0, 9999, maxHp),
    maxHp,
    ac: clampInt(input.ac, 0, 50, 10),
    speed: clampInt(input.speed, 0, 300, 30),
    initBonus: clampInt(input.initBonus, -10, 30, 0),
    initiative: input.initiative == null ? null : clampInt(input.initiative, -20, 60, 0),
    conditions: [],
    hidden: !!input.hidden,
    movementUsed: 0,
  };
}

function tokenAt(room: Room, q: number, r: number, exceptId?: string): Token | undefined {
  return room.battle.tokens.find((t) => t.q === q && t.r === r && t.id !== exceptId);
}

const MAX_COLS = GRID_LIMITS.maxCols;
const MAX_ROWS = GRID_LIMITS.maxRows;

/** Resize the grid; terrain outside the new bounds is dropped, tokens outside are moved to a free spot. */
function resizeBattle(room: Room, cols: unknown, rows: unknown): void {
  const b = room.battle;
  const was = `${b.cols}x${b.rows}`;
  b.cols = clampInt(cols, 4, MAX_COLS, b.cols);
  b.rows = clampInt(rows, 4, MAX_ROWS, b.rows);
  if (b.fog && was !== `${b.cols}x${b.rows}`) b.fog.explored = []; // the discovered cells belonged to the old grid
  for (const k of Object.keys(b.terrain)) {
    const [q, r] = k.split(',').map(Number);
    if (!inBounds(b.cols, b.rows, q, r)) delete b.terrain[k];
  }
  if (b.entrance && !inBounds(b.cols, b.rows, b.entrance.q, b.entrance.r)) delete b.entrance;
  if (b.chests) b.chests = b.chests.filter((c) => inBounds(b.cols, b.rows, c.q, c.r));
  for (const t of b.tokens) {
    if (!inBounds(b.cols, b.rows, t.q, t.r)) {
      const spot = freeSpot(room);
      if (spot) {
        t.q = spot.q;
        t.r = spot.r;
      }
    }
  }
}

/** The `count` closest free, non-wall cells around (q, r) (breadth-first over the grid); `ignore` = tokens that are about to move. */
export function nearestFree(room: Room, q: number, r: number, count: number, ignore: Set<string> = new Set()): { q: number; r: number }[] {
  const { cols, rows, terrain } = room.battle;
  const taken = new Set(room.battle.tokens.filter((t) => !ignore.has(t.id)).map((t) => hexKey(t.q, t.r)));
  const seen = new Set<string>([hexKey(q, r)]);
  const queue = [{ q, r }];
  const out: { q: number; r: number }[] = [];
  for (let i = 0; i < queue.length && out.length < count; i++) {
    const h = queue[i];
    if (terrainAt(terrain, h.q, h.r) !== 'wall' && !taken.has(hexKey(h.q, h.r))) out.push(h);
    for (const n of neighbors(h)) {
      const k = hexKey(n.q, n.r);
      if (!seen.has(k) && inBounds(cols, rows, n.q, n.r)) {
        seen.add(k);
        queue.push(n);
      }
    }
  }
  return out;
}

function freeSpot(room: Room): { q: number; r: number } | null {
  const { cols, rows, terrain } = room.battle;
  // Search outward from the left-middle so heroes line up on one side.
  for (let col = 0; col < cols; col++) {
    for (let k = 0; k < rows; k++) {
      const row = Math.floor(rows / 2) + (k % 2 ? -Math.ceil(k / 2) : Math.ceil(k / 2));
      if (row < 0 || row >= rows) continue;
      const { q, r } = offsetToAxial(col, row);
      if (terrainAt(terrain, q, r) === 'wall') continue;
      if (tokenAt(room, q, r)) continue;
      return { q, r };
    }
  }
  return null;
}

// ---------- the atlas: travelling ----------

/** Put every hero next to a point of the battle picture (fractions of its width / height). */
function gatherHeroes(room: Room, fx: number, fy: number): void {
  gatherHeroesAt(room, fractionToCell(room.battle.cols, room.battle.rows, fx, fy));
}

/** Put every hero on the free cells nearest to `at`. */
function gatherHeroesAt(room: Room, at: { q: number; r: number }): void {
  const b = room.battle;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  if (!heroes.length) return;
  const spots = nearestFree(room, at.q, at.r, heroes.length, new Set(heroes.map((t) => t.id)));
  if (spots.length < heroes.length) throw new UserError('Nincs elég szabad hely ott.');
  heroes.forEach((t, i) => {
    t.q = spots[i].q;
    t.r = spots[i].r;
  });
}

/** The party moves to an atlas map. A battle map becomes the hex battle (resumed if the party was already there). */
function travel(room: Room, mapId: string | null, fresh: boolean): void {
  const here = room.atlas;
  if (mapId === null) {
    here.locationId = null;
    return;
  }
  const map = atlasMapById(room, mapId);
  if (!map) throw new UserError('Nincs ilyen térkép.');
  if (map.kind === 'battle' && !map.battle) throw new UserError('Ennek a harci térképnek nincs rácsa beállítva.');
  if (map.kind === 'battle' && !map.file) throw new UserError('Ehhez a harci térképhez még nincs kép feltöltve.');
  here.locationId = map.id;
  // the way there is known too (Azeroth > Kalimdor > the Barrens)
  for (const p of atlasPath({ maps: atlasMaps(room) }, map.id)) if (!here.visited.includes(p.id)) here.visited.push(p.id);
  if (map.kind === 'free') {
    addLog(room, `🧭 A csapat ide érkezett: ${map.name}.`);
    return;
  }
  const b = room.battle;
  const cfg = map.battle!;
  const resume = !fresh && !!b.background?.atlas && b.background.mapId === map.id;
  if (!resume) {
    // a new place: its own grid, scale and terrain; the fog starts over, the enemies of the old place stay behind
    b.cols = cfg.cols;
    b.rows = cfg.rows;
    b.feetPerHex = cfg.feetPerHex;
    b.terrain = parseTerrainRows(cfg.terrain, cfg.cols, cfg.rows);
    if (cfg.locks) b.locks = structuredClone(cfg.locks);
    else delete b.locks;
    delete b.chests; // the treasure of the old place stays there
    b.background = { mapId: map.id, opacity: b.background?.opacity ?? 1, atlas: true };
    b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: [] };
    // the field of view is the map's own: 360 (all around) unless the map's editor narrowed it
    if (cfg.arc && cleanArc(cfg.arc) < 360) b.fog.arc = cleanArc(cfg.arc);
    else delete b.fog.arc;
    b.tokens = b.tokens.filter((t) => t.kind === 'pc');
    b.combat = { active: false, round: 0, turnTokenId: null };
    for (const t of b.tokens) t.initiative = null;
    resetMovement(room);
    gatherHeroes(room, cfg.entrance.x, cfg.entrance.y);
    b.entrance = fractionToCell(cfg.cols, cfg.rows, cfg.entrance.x, cfg.entrance.y); // marked on the map
  }
  addLog(room, `🧭 A csapat ide érkezett: ${map.name}${resume ? ' (folytatják)' : ''}.`);
}

// ---------- fog of war ----------

/** Remember what the heroes at `origins` see (no-op when the fog is off). */
function discover(room: Room, origins: { q: number; r: number }[]): void {
  const b = room.battle;
  if (!fogEnabled(b) || !origins.length) return;
  const explored = rowsToCells(b.fog?.explored, b.cols, b.rows);
  const before = explored.size;
  for (const k of openCells(room, sightFrom(room, origins))) explored.add(k);
  if (explored.size === before && b.fog) return;
  b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: cellsToRows(explored, b.cols, b.rows) };
}

// ---------- who gets into the turn order ----------

/** The cells the heroes see right now; null = no fog, everything is in sight. */
const partySight = (room: Room): Set<string> | null => (fogEnabled(room.battle) ? openCells(room, sightFrom(room, heroCells(room))) : null);

/** Do the players see this token now: not hidden, and (an enemy on a foggy map) standing on a cell in the heroes' sight. */
const playersSee = (t: Token, sight: Set<string> | null): boolean => !t.hidden && (t.kind === 'pc' || !sight || sight.has(hexKey(t.q, t.r)));

/** The enemies the party has found: the ones in sight, and the ones a walking hero saw on the way (`passed`). */
const foundFoes = (room: Room, passed?: Set<string>): Token[] => {
  const sight = partySight(room);
  return room.battle.tokens.filter((t) => t.kind === 'npc' && (playersSee(t, sight) || (!t.hidden && !!passed?.has(hexKey(t.q, t.r)))));
};

/** A token's name as the log may tell it: an enemy the players do not see stays nameless. */
const seenName = (t: Token, sight: Set<string> | null): string => (playersSee(t, sight) ? t.name : 'Valaki');

/** One initiative roll, logged (`secret`: for the DM only, the players have not seen the token). */
function rollInitiativeFor(room: Room, t: Token, secret: boolean): void {
  const die = getRuleset(room.rulesetId).initiativeDie;
  const own = engineFor(room).rollInitiative?.(room, t); // a system with its own initiative (a dice pool ...)
  if (own) {
    t.initiative = own.value;
    addLog(room, `🎲 Kezdeményezés – ${publicName(t)}: ${own.value} (${own.text})`, secret);
    return;
  }
  const r = rollDice(`d${die}`);
  t.initiative = r.total + t.initBonus;
  addLog(room, `🎲 Kezdeményezés – ${publicName(t)}: ${t.initiative} (d${die}: ${r.total}${t.initBonus >= 0 ? '+' : ''}${t.initBonus})`, secret);
}

/**
 * The found enemies that are not in the turn order yet roll and join it (the dead do not). A summoned creature whose summoner is in
 * the order acts in that turn, so it gets none of its own: the summoners go first.
 */
function joinFight(room: Room, found: Token[]): void {
  for (const t of [...found].sort((a, b) => Number(!!a.summon) - Number(!!b.summon))) {
    if (t.initiative !== null || t.dead) continue;
    if (t.summon && room.battle.tokens.some((m) => m.id === t.summon!.by && m.initiative !== null)) continue;
    rollInitiativeFor(room, t, false);
  }
}

function ensureDm(actor: Actor): void {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
}

function resetMovement(room: Room, id?: string): void {
  // a summon moves in its caster's turn, and so does a follower with no turn of its own
  const along = (t: Token) => t.summon?.by === id || (!t.summon && t.follows === id && t.initiative === null);
  for (const t of room.battle.tokens) if (!id || t.id === id || along(t)) t.movementUsed = 0;
}

// ---------- walking and following ----------

/** How far the step penalties may push a walk's price past the budget (they are rounded off it). */
const PENALTY_ROOM = 0.5;

/** What a walking token pays for the cells: walls, locked doors and the other side block, difficult ground and slowing zones cost double. */
function walkOptions(room: Room, t: Token) {
  const b = room.battle;
  const slow = engineFor(room).slowCells?.(room, t);
  const penalty = engineFor(room).stepPenalty?.(room, t);
  return {
    inBounds: (q: number, r: number) => inBounds(b.cols, b.rows, q, r),
    cost: (q: number, r: number, from?: { q: number; r: number }) => {
      const c = TERRAINS[terrainAt(b.terrain, q, r)].cost;
      if (c === null) return null;
      const occ = tokenAt(room, q, r, t.id);
      if (occ && occ.kind !== t.kind) return null; // cannot pass through enemies
      // the penalties are tiny: they only choose between ways of the same length, and are rounded off what the walk costs
      return zoneStepCost(c, !!slow?.has(hexKey(q, r))) + (from && penalty ? penalty(from, { q, r }) : 0);
    },
  };
}

/** A token walks a way on foot: it opens the doors it passes and sees what is along it. */
function walkAlong(room: Room, t: Token, path: { q: number; r: number }[], passed: Set<string>): void {
  const b = room.battle;
  const from = { q: t.q, r: t.r };
  const to = path[path.length - 1];
  for (const c of path) if (terrainAt(b.terrain, c.q, c.r) === 'door') b.terrain[hexKey(c.q, c.r)] = 'opendoor'; // walking through a closed door opens it
  // walking reveals what is seen all along the way, not only at the end; on each step the hero looks the way it walks
  let prev = from;
  const along = path.map((c) => {
    const here = { q: c.q, r: c.r, facing: facingToward(prev, c, t.facing ?? 0) };
    prev = c;
    return here;
  });
  if (t.kind === 'pc') {
    discover(room, along);
    if (b.combat.active) for (const k of openCells(room, sightFrom(room, along))) passed.add(k);
  }
  t.facing = along[along.length - 1]?.facing ?? t.facing;
  t.q = to.q;
  t.r = to.r;
  fxMove(t, 'walk', [from, ...path]);
}

/**
 * The tokens pinned to `leader` come after it (and theirs after them), each to the free cell it can reach that is the closest to the leader
 * on foot; one already next to it stays. In a fight only those come that act in the leader's turn (its own summon, or a token with no
 * initiative), and they spend their own movement. `byDm`: the DM moved the leader, so like the DM's drag it costs nothing, and a follower
 * with no way there jumps along.
 */
function followLeader(room: Room, leader: Token, byDm: boolean, passed: Set<string>, moved: Set<string> = new Set([leader.id])): void {
  const b = room.battle;
  const engine = engineFor(room);
  for (const t of b.tokens.filter((x) => x.follows === leader.id)) {
    if (moved.has(t.id)) continue;
    moved.add(t.id);
    if (distance(t, leader) <= 1 || engine.moveBlock(room, t)) continue;
    if (b.combat.active && (t.summon ? t.summon.by !== leader.id : t.initiative !== null)) continue;
    const from = { q: t.q, r: t.r };
    let walked: { q: number; r: number }[] | undefined;
    const opts = walkOptions(room, t);
    const budget = byDm ? Infinity : engine.moveBudget(room, t);
    // how far each cell is from the leader on foot (who stands where does not matter for this)
    const near = reachable(leader, Infinity, {
      inBounds: opts.inBounds,
      cost: (q, r) => TERRAINS[terrainAt(b.terrain, q, r)].cost,
    });
    let best = { q: t.q, r: t.r, away: near.get(hexKey(t.q, t.r)) ?? Infinity, cost: 0 };
    for (const [key, cost] of reachable(from, budget + PENALTY_ROOM, opts)) {
      const away = near.get(key) ?? Infinity;
      if (away > best.away || (away === best.away && cost >= best.cost)) continue;
      const [q, r] = key.split(',').map(Number);
      if (!tokenAt(room, q, r, t.id)) best = { q, r, away, cost };
    }
    if (best.away === Infinity) {
      const spot = byDm ? nearestFree(room, leader.q, leader.r, 1, new Set([t.id]))[0] : undefined;
      if (!spot) continue;
      t.q = spot.q;
      t.r = spot.r;
    } else {
      const walk = best.cost ? findPath(from, best, budget + PENALTY_ROOM, opts) : null;
      if (!walk) continue;
      if (!byDm) {
        walkAlong(room, t, walk.path, passed);
        walked = walk.path;
        if (b.combat.active) t.movementUsed += Math.floor(walk.cost);
      } else {
        t.q = best.q;
        t.r = best.r;
        t.facing = facingToward(from, best, t.facing ?? 0);
        if (walk.cost <= DM_WALK_LIMIT) fxMove(t, 'walk', [from, ...walk.path]); // a farther one is a jump
      }
    }
    engine.afterMove(room, t, from, byDm ? undefined : walked);
    followLeader(room, t, byDm, passed, moved);
  }
}

/** Pin a token to another one, or let it go (null). A player pins to the party only: following an enemy would give away where it goes. */
function setFollows(room: Room, t: Token, leaderId: unknown, isDm: boolean): void {
  if (!leaderId) {
    delete t.follows;
    return;
  }
  const find = (id: unknown) => room.battle.tokens.find((x) => x.id === id);
  const leader = find(leaderId);
  if (!leader || (!isDm && (leader.kind !== 'pc' || leader.hidden))) throw new UserError('Ehhez a tokenhez nem köthető.');
  for (let x: Token | undefined = leader; x; x = find(x.follows)) if (x.id === t.id) throw new UserError('Körbe nem követhetik egymást.');
  t.follows = leader.id;
}

// ---------- message handling ----------

/** Whatever a message did to the money, XP or ability scores of a hero goes into that hero's history, with who did it. */
function recordingHistory(room: Room, actor: Actor, apply: () => void): void {
  // copies: some changes are made on the book's own object
  const before = [...attachedIds(room)].map((id) => getCharacterBook().get(id)).flatMap((c) => (c ? [structuredClone(c)] : []));
  apply();
  const dm = actor.role === 'dm';
  const name = dm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos');
  for (const old of before) {
    const now = getCharacterBook().get(old.id);
    if (!now) continue;
    const next = withHistory(old, now, { name, dm });
    // (a re-sanitized sheet comes without its history: it is put back even when nothing tracked changed)
    if ((next.history?.length ?? 0) && JSON.stringify(next.history) !== JSON.stringify(now.history)) getCharacterBook().put(next);
  }
}

/** Handles one message of a client; returns what happened on the map (see fx.ts). */
export function handleMessage(room: Room, actor: Actor, msg: ClientMsg): MapFx[] {
  const fx = collectFx(room, () =>
    recordingHistory(room, actor, () => {
      // in a fight an enemy joins the turn order the moment the party finds it: what was already found is left as the DM set it
      const known = room.battle.combat.active ? new Set(foundFoes(room).map((t) => t.id)) : null;
      const passed = new Set<string>();
      applyMessage(room, actor, msg, passed);
      if (known && room.battle.combat.active)
        joinFight(
          room,
          foundFoes(room, passed).filter((t) => !known.has(t.id)),
        );
      engineFor(room).settle?.(room);
      // a follower whose leader left the map is free again
      const there = new Set(room.battle.tokens.map((t) => t.id));
      for (const t of room.battle.tokens) if (t.follows && !there.has(t.follows)) delete t.follows;
    }),
  );
  discover(room, heroCells(room)); // whatever changed (a step, a spawn, new terrain), the heroes now see something new
  return fx;
}

/** The longest way (in movement cost) the DM's drag is still shown as a walk; a farther one is a jump. */
const DM_WALK_LIMIT = 40;

/** `passed` is filled with the cells a walking hero sees on the way (only in a fight, where it decides who joins). */
function applyMessage(room: Room, actor: Actor, msg: ClientMsg, passed: Set<string>): void {
  const b = room.battle;
  if (chestMessage(room, actor, msg)) return;
  if (shopMessage(room, actor, msg)) return;
  // the messages of the room's rule system (attack, cast, ...) and its open "rule" channel
  const engine = engineFor(room);
  const own = engine.messages[msg.type] as ((room: Room, actor: Actor, msg: ClientMsg) => void) | undefined;
  if (own) return own(room, actor, msg);
  if (msg.type === 'rule') {
    const action = engine.actions?.[String(msg.action)];
    if (!action) throw new UserError('Ismeretlen szabály-művelet.');
    return action(room, actor, msg.payload);
  }
  switch (msg.type) {
    case 'moveToken': {
      const t = findToken(room, msg.id);
      if (!inBounds(b.cols, b.rows, msg.q, msg.r)) throw new UserError('A pályán kívül van.');
      if (tokenAt(room, msg.q, msg.r, t.id)) throw new UserError('Ez a mező foglalt.');
      const from = { q: t.q, r: t.r };
      if (actor.role === 'dm') {
        t.q = msg.q;
        t.r = msg.r;
        t.facing = facingToward(from, msg);
        // the DM goes where they like: it is shown as a walk when there is a way there on foot, else as a jump
        const way = findPath(from, { q: msg.q, r: msg.r }, DM_WALK_LIMIT, {
          inBounds: (q, r) => inBounds(b.cols, b.rows, q, r),
          cost: (q, r) => TERRAINS[terrainAt(b.terrain, q, r)].cost,
        });
        if (way) fxMove(t, 'walk', [from, ...way.path]);
        engineFor(room).afterMove(room, t, from);
        followLeader(room, t, true, passed);
        return;
      }
      if (t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      const blocked = engineFor(room).moveBlock(room, t);
      if (blocked) throw new UserError(blocked);
      if (terrainAt(b.terrain, msg.q, msg.r) === 'wall') throw new UserError('Falba nem léphetsz.');
      if (terrainAt(b.terrain, msg.q, msg.r) === 'lockeddoor') throw new UserError('Az ajtó zárva van.');
      if (b.combat.active && b.combat.turnTokenId !== t.id && b.combat.turnTokenId !== t.summon?.by) throw new UserError('Nem a te köröd.');
      // Players walk: the target must be connected to the token by passable cells (walls and enemies block, difficult
      // terrain and water cost double). In combat the turn's remaining movement is the budget; otherwise it is unlimited.
      const budget = engineFor(room).moveBudget(room, t);
      const walk = findPath({ q: t.q, r: t.r }, { q: msg.q, r: msg.r }, budget + PENALTY_ROOM, walkOptions(room, t));
      if (!walk) throw new UserError(b.combat.active ? 'Nincs elég mozgásod ehhez.' : 'Oda nem vezet út.');
      walkAlong(room, t, walk.path, passed);
      if (b.combat.active) t.movementUsed += Math.floor(walk.cost);
      engineFor(room).afterMove(room, t, from, walk.path);
      followLeader(room, t, false, passed);
      return;
    }

    case 'addToken': {
      ensureDm(actor);
      const spot = freeSpot(room);
      if (!spot) throw new UserError('Nincs szabad hely a pályán.');
      if (b.tokens.length >= 200) throw new UserError('Túl sok token.');
      const input = msg.token;
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new UserError('Érvénytelen token.');
      const placeOk =
        Number.isInteger(input.q) &&
        Number.isInteger(input.r) &&
        inBounds(b.cols, b.rows, input.q as number, input.r as number) &&
        !tokenAt(room, input.q as number, input.r as number);
      b.tokens.push(
        makeToken(room, {
          ...input,
          q: placeOk ? (input.q as number) : spot.q,
          r: placeOk ? (input.r as number) : spot.r,
        }),
      );
      return;
    }

    case 'updateToken': {
      const t = findToken(room, msg.id);
      const isOwner = actor.role === 'player' && t.ownerId === actor.playerId;
      if (actor.role !== 'dm' && !isOwner) throw new UserError('Ezt nem módosíthatod.');
      applyPatch(room, t, msg.patch ?? {}, actor.role === 'dm');
      return;
    }

    case 'removeToken': {
      const t = findToken(room, msg.id);
      // a player may dismiss their own summon (Mage Hand, Find Steed ...); anything else is the DM's
      if (!(t.summon && actor.role === 'player' && t.ownerId === actor.playerId)) ensureDm(actor);
      b.tokens = b.tokens.filter((x) => x.id !== t.id);
      if (b.combat.turnTokenId === t.id) advanceTurn(room, t.id);
      dropSummonsOf(room, [t.id]);
      return;
    }

    case 'paint': {
      ensureDm(actor);
      if (!Array.isArray(msg.cells) || msg.cells.length > 8000) throw new UserError('Érvénytelen festés.');
      for (const c of msg.cells) {
        if (!c || typeof c !== 'object' || !Number.isInteger(c.q) || !Number.isInteger(c.r)) continue; // junk in the list is skipped
        if (!TERRAIN_IDS.includes(c.terrain) || !inBounds(b.cols, b.rows, c.q, c.r)) continue;
        if (c.terrain === 'floor') delete b.terrain[hexKey(c.q, c.r)];
        else b.terrain[hexKey(c.q, c.r)] = c.terrain;
      }
      tidyLocks(b);
      return;
    }

    case 'setEntrance': {
      ensureDm(actor);
      if (msg.cell === null || msg.cell === undefined) {
        delete b.entrance;
        return;
      }
      const cell = { q: Math.round(Number(msg.cell.q)), r: Math.round(Number(msg.cell.r)) };
      if (!inBounds(b.cols, b.rows, cell.q, cell.r)) throw new UserError('A pályán kívül van.');
      if (terrainAt(b.terrain, cell.q, cell.r) === 'wall') throw new UserError('Falra nem lehet belépési pontot tenni.');
      b.entrance = cell;
      return;
    }

    case 'gatherAtEntrance': {
      ensureDm(actor);
      if (!b.entrance) throw new UserError('Előbb jelöld ki a belépési pontot.');
      gatherHeroesAt(room, b.entrance);
      discover(room, heroCells(room));
      return;
    }

    case 'setDoorLock':
      ensureDm(actor);
      setDoorLock(room, msg);
      return;

    case 'openLock':
      openLock(room, actor, msg);
      return;

    case 'toggleDoor': {
      const here = { q: Math.round(Number(msg.q)), r: Math.round(Number(msg.r)) };
      if (!inBounds(b.cols, b.rows, here.q, here.r)) throw new UserError('A pályán kívül van.');
      const now = terrainAt(b.terrain, here.q, here.r);
      if (!isDoor(now)) throw new UserError('Itt nincs ajtó.');
      // the DM locks and unlocks (a plain click of the DM on a locked door unlocks it); a player cannot touch a locked door
      const next = msg.lock ? (actor.role === 'dm' ? lockToggled(now) : null) : now === 'lockeddoor' ? (actor.role === 'dm' ? 'door' : null) : toggledDoor(now);
      if (!next) throw new UserError(msg.lock ? 'Csak a DM zárhat és nyithat reteszt.' : 'Az ajtó zárva van.');
      // a player opens what their own hero can reach (standing on it or next to it)
      const reach = b.tokens.some((t) => t.kind === 'pc' && t.ownerId === actor.playerId && !t.dead && distance({ q: t.q, r: t.r }, here) <= 1);
      if (actor.role !== 'dm' && !reach) throw new UserError('Túl messze vagy az ajtótól.');
      b.terrain[hexKey(here.q, here.r)] = next;
      if (next !== 'lockeddoor') tidyLocks(b); // the lock goes with the lock-state
      if (actor.role !== 'dm') {
        const who = b.tokens.find((t) => t.ownerId === actor.playerId && distance({ q: t.q, r: t.r }, here) <= 1);
        addLog(room, `🚪 ${who ? publicName(who) : 'Valaki'} ${next === 'opendoor' ? 'kinyitott' : 'becsukott'} egy ajtót.`);
      } else if (next === 'lockeddoor' || now === 'lockeddoor') {
        addLog(room, `🔒 Egy ajtó ${next === 'lockeddoor' ? 'bezárult' : 'kinyílt (a retesz elhúzva)'}.`, true);
      }
      discover(room, heroCells(room)); // a door that opened shows what is behind it
      return;
    }

    case 'clearTerrain':
      ensureDm(actor);
      b.terrain = {};
      tidyLocks(b);
      return;

    case 'resizeGrid': {
      ensureDm(actor);
      resizeBattle(room, msg.cols, msg.rows);
      return;
    }

    case 'setBattleBackground': {
      ensureDm(actor);
      if (msg.mapId === null) {
        b.background = null;
        return;
      }
      const map = room.world.maps.find((m) => m.id === msg.mapId);
      if (!map?.file) throw new UserError('Ehhez a térképhez még nincs kép feltöltve.');
      b.background = { mapId: map.id, opacity: clampFloat(msg.opacity, 0.2, 1, b.background?.opacity ?? 1) };
      if (msg.feetPerHex !== undefined) b.feetPerHex = clampInt(msg.feetPerHex, 1, 100, 5);
      if (msg.cols !== undefined || msg.rows !== undefined) resizeBattle(room, msg.cols ?? b.cols, msg.rows ?? b.rows);
      return;
    }

    case 'setTerrainRows': {
      ensureDm(actor);
      if (!Array.isArray(msg.rows) || msg.rows.length > MAX_ROWS || msg.rows.some((l) => typeof l !== 'string' || l.length > MAX_COLS))
        throw new UserError('Érvénytelen terep.');
      b.terrain = parseTerrainRows(msg.rows, b.cols, b.rows);
      tidyLocks(b);
      return;
    }

    case 'setFog': {
      ensureDm(actor);
      const f = (b.fog ??= { visionFt: FOG_LIMITS.defaultFt, explored: [] });
      if (msg.enabled !== undefined) f.enabled = !!msg.enabled;
      if (msg.visionFt !== undefined) f.visionFt = clampInt(msg.visionFt, FOG_LIMITS.minFt, FOG_LIMITS.maxFt, f.visionFt);
      if (msg.arc !== undefined) {
        const arc = cleanArc(msg.arc);
        if (arc < 360) f.arc = arc;
        else delete f.arc;
      }
      if (msg.reveal === 'none') f.explored = [];
      if (msg.reveal === 'all') {
        const all = new Set<string>();
        for (let row = 0; row < b.rows; row++)
          for (let col = 0; col < b.cols; col++) {
            const { q, r } = offsetToAxial(col, row);
            if (terrainAt(b.terrain, q, r) !== 'wall') all.add(hexKey(q, r));
          }
        f.explored = cellsToRows(all, b.cols, b.rows);
      }
      return;
    }

    case 'faceToken': {
      // turning to look another way is free (it is not an action): the token's owner or the DM
      const t = findToken(room, msg.id);
      if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      if (!Number.isInteger(msg.facing)) throw new UserError('Érvénytelen irány.');
      t.facing = cleanFacing(msg.facing);
      return;
    }

    case 'gatherParty': {
      ensureDm(actor);
      if (!b.tokens.some((t) => t.kind === 'pc')) throw new UserError('Nincs játékos token a pályán.');
      gatherHeroes(room, clampFloat(msg.x, 0, 1, 0.5), clampFloat(msg.y, 0, 1, 0.5));
      return;
    }

    case 'travel': {
      ensureDm(actor);
      travel(room, msg.mapId, !!msg.fresh);
      return;
    }

    case 'setPinHidden': {
      ensureDm(actor);
      const map = atlasMapById(room, msg.mapId);
      if (!map?.pins.some((p) => p.id === msg.pinId)) throw new UserError('Nincs ilyen pin.');
      const key = pinKey(map.id, msg.pinId);
      const rest = room.atlas.hiddenPins.filter((k) => k !== key);
      room.atlas.hiddenPins = msg.hidden ? [...rest, key] : rest;
      return;
    }

    case 'moveMarker': {
      const map = atlasMapById(room, msg.mapId);
      const here = room.atlas;
      if (!map || map.kind !== 'free' || (actor.role !== 'dm' && !here.visited.includes(map.id) && here.locationId !== map.id))
        throw new UserError('Ezen a térképen nem mozgathatod a jelölőt.');
      here.marks[map.id] = { x: clampFloat(msg.x, 0, 1, 0.5), y: clampFloat(msg.y, 0, 1, 0.5) };
      return;
    }

    case 'startCombat': {
      ensureDm(actor);
      if (!initiativeOrder(b.tokens).length) throw new UserError('Előbb dobj kezdeményezést legalább egy tokennek.');
      joinFight(room, foundFoes(room)); // an enemy found since the roll (or left out of it) is not left out of the fight
      const order = initiativeOrder(b.tokens);
      engineFor(room).combatStarted(room);
      const first = order.find((t) => !t.dead) ?? order[0];
      b.combat = { active: true, round: 1, turnTokenId: first.id };
      resetMovement(room);
      addLog(room, `⚔ Harc kezdődik! 1. kör – ${seenName(first, partySight(room))} jön.`);
      engineFor(room).turnStarted(room, first);
      return;
    }

    case 'nextTurn': {
      if (!b.combat.active) throw new UserError('Nincs aktív harc.');
      // the DM passes the turn on at any time; a player only ends their own: the token whose turn it is must be theirs
      if (actor.role !== 'dm') {
        const current = b.tokens.find((t) => t.id === b.combat.turnTokenId);
        if (!current || current.kind !== 'pc' || !actor.playerId || current.ownerId !== actor.playerId)
          throw new UserError('Csak a saját körödet fejezheted be.');
        addLog(room, `⏭ ${publicName(current)} befejezte a körét.`);
      }
      advanceTurn(room, b.combat.turnTokenId);
      return;
    }

    case 'endCombat': {
      ensureDm(actor);
      if (!b.combat.active) return;
      b.combat = { active: false, round: 0, turnTokenId: null };
      for (const t of b.tokens) t.initiative = null;
      engineFor(room).combatEnded(room);
      resetMovement(room);
      addLog(room, '🏁 A harc véget ért.');
      return;
    }

    case 'rollInitiative': {
      const sight = partySight(room);
      let targets: Token[];
      if (actor.role === 'dm') {
        // the DM may name any token; the roll for everybody who has none reaches only the enemies the party has found
        targets = msg.ids?.length
          ? msg.ids.map((id) => findToken(room, id))
          : b.tokens.filter((t) => t.initiative === null && (t.kind === 'pc' || playersSee(t, sight)));
      } else {
        const own = b.tokens.filter((t) => t.ownerId === actor.playerId && (!msg.ids || msg.ids.includes(t.id)));
        if (!own.length) throw new UserError('Nincs karaktered.');
        // one roll per fight: what is rolled (by the player or the DM) stays until the combat ends, only the DM changes it.
        // A summoned creature acts in its summoner's turn, so the player's roll does not reach it.
        targets = own.filter((t) => t.initiative === null && !(t.summon && b.tokens.some((m) => m.id === t.summon!.by)));
        if (!targets.length) throw new UserError('Már megvan a kezdeményezésed: a harc végéig csak a DM módosíthatja.');
      }
      for (const t of targets) rollInitiativeFor(room, t, !playersSee(t, sight));
      return;
    }

    case 'roll': {
      let r;
      try {
        r = rollDice(String(msg.expr ?? ''));
      } catch (e) {
        throw new UserError((e as Error).message);
      }
      const who = actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos');
      addLog(room, `🎲 ${who}: ${formatRoll(r)}`);
      return;
    }

    case 'diceRoll': {
      let s;
      try {
        s = summarizeDiceRoll(msg.dice, msg.mod, msg.keep);
      } catch (e) {
        throw new UserError((e as Error).message);
      }
      const dmRoll = actor.role === 'dm';
      const who = dmRoll ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos');
      const purpose = cleanStr(msg.purpose, DICE_ROLL_LIMITS.purpose, '');
      const secret = !!msg.secret;
      room.rollSeq += 1;
      room.rolls.push({ id: room.rollSeq, t: Date.now(), playerId: dmRoll ? null : actor.playerId, who, purpose, text: s.text, total: s.total, secret });
      if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
      addLog(room, `🎲 ${who}${purpose ? ` – ${purpose}` : ''}${secret ? ' (titkos)' : ''}: ${s.text}`, secret);
      return;
    }

    case 'spawnMonster': {
      ensureDm(actor);
      spawnMonsters(room, msg.monsterId, clampInt(msg.count, 1, 20, 1), !!msg.hidden, !!msg.rollHp);
      return;
    }

    case 'updateMap': {
      ensureDm(actor);
      const map = findMap(room, msg.id);
      if (msg.patch?.name !== undefined) map.name = cleanStr(msg.patch.name, 60, map.name);
      if (msg.patch?.shared !== undefined) {
        map.shared = !!msg.patch.shared;
        if (!map.shared && room.world.focusMapId === map.id) room.world.focusMapId = null;
      }
      return;
    }

    case 'deleteMap': {
      ensureDm(actor);
      const map = findMap(room, msg.id);
      room.world.maps = room.world.maps.filter((m) => m.id !== map.id);
      if (room.world.focusMapId === map.id) room.world.focusMapId = null;
      return; // the image file is removed by the server after the message (see index.ts)
    }

    case 'importAtlasMaps': {
      ensureDm(actor);
      const ids = [...new Set(Array.isArray(msg.atlasIds) ? msg.atlasIds.map(String) : [])];
      if (!ids.length) throw new UserError('Nincs kijelölt térkép.');
      const fresh = ids.filter((id) => !room.world.maps.some((m) => m.atlasId === id));
      const withPicture: string[] = [];
      let without = '';
      for (const id of fresh) {
        const a = atlasMapById(room, id);
        if (!a) throw new UserError('Nincs ilyen térkép az atlaszban.');
        if (a.file) withPicture.push(id);
        else without = a.name;
      }
      // a whole world at once: the maps with no picture are left out; asking only for such ones is an error
      if (without && !withPicture.length) throw new UserError(`Ehhez a térképhez nincs kép az atlaszban: ${without}`);
      if (room.world.maps.length + withPicture.length > WORLD_LIMITS.linked)
        throw new UserError(`Legfeljebb ${WORLD_LIMITS.linked} térkép lehet egy kalandban.`);
      if (without) addLog(room, `🗺 ${fresh.length - withPicture.length} térkép kimaradt, mert nincs képe az atlaszban.`, true);
      for (const id of withPicture)
        room.world.maps.push({ id: newId(4), name: cleanStr(atlasMapById(room, id)!.name, 60, 'Térkép'), file: null, shared: false, pins: [], atlasId: id });
      return;
    }

    case 'addPin': {
      ensureDm(actor);
      const map = findMap(room, msg.mapId);
      noAtlasPinEdit(map);
      if (map.pins.length >= WORLD_LIMITS.pins) throw new UserError('Ezen a térképen elfogyott a pin-hely.');
      map.pins.push({
        id: newId(4),
        x: clampFloat(msg.x, 0, 1, 0.5),
        y: clampFloat(msg.y, 0, 1, 0.5),
        kind: msg.kind && msg.kind in PIN_KINDS ? (msg.kind as PinKind) : 'place',
        title: 'Új hely',
        note: '',
        publicNote: '',
        revealed: false,
        sceneId: null,
      });
      return;
    }

    case 'updatePin': {
      ensureDm(actor);
      noAtlasPinEdit(findMap(room, msg.mapId));
      const pin = findMap(room, msg.mapId).pins.find((p) => p.id === msg.pinId);
      if (!pin) throw new UserError('Nincs ilyen pin.');
      const p = msg.patch ?? {};
      if (p.x !== undefined) pin.x = clampFloat(p.x, 0, 1, pin.x);
      if (p.y !== undefined) pin.y = clampFloat(p.y, 0, 1, pin.y);
      if (p.kind !== undefined && p.kind in PIN_KINDS) pin.kind = p.kind;
      if (p.title !== undefined) pin.title = cleanStr(p.title, 60, pin.title);
      if (p.note !== undefined) pin.note = typeof p.note === 'string' ? p.note.slice(0, 4000) : pin.note;
      if (p.publicNote !== undefined) pin.publicNote = typeof p.publicNote === 'string' ? p.publicNote.slice(0, 2000) : pin.publicNote;
      if (p.revealed !== undefined) pin.revealed = !!p.revealed;
      if (p.sceneId !== undefined) pin.sceneId = p.sceneId && room.adventure.scenes.some((s) => s.id === p.sceneId) ? p.sceneId : null;
      return;
    }

    case 'deletePin': {
      ensureDm(actor);
      const map = findMap(room, msg.mapId);
      noAtlasPinEdit(map);
      map.pins = map.pins.filter((p) => p.id !== msg.pinId);
      return;
    }

    case 'focusMap': {
      ensureDm(actor);
      if (msg.mapId === null) {
        room.world.focusMapId = null;
        return;
      }
      const map = findMap(room, msg.mapId);
      if (!mapFileOf(room, map)) throw new UserError('Ehhez a térképhez még nincs kép feltöltve.');
      map.shared = true; // showing a map to the table implies the players can open it
      room.world.focusMapId = map.id;
      addLog(room, `🗺 A DM megmutatta a térképet: ${map.name}`);
      return;
    }

    case 'saveAdventure': {
      ensureDm(actor);
      room.adventure = sanitizeAdventure(msg.adventure, () => newId(4));
      // a link to a global map that no longer exists is dropped
      for (const s of room.adventure.scenes) if (s.atlasMapId && !atlasMapById(room, s.atlasMapId)) delete s.atlasMapId;
      return;
    }

    case 'shareJournal': {
      ensureDm(actor);
      const title = cleanStr(msg.title, 80);
      const body = typeof msg.text === 'string' ? msg.text.trim().slice(0, 6000) : '';
      if (!title && !body) throw new UserError('Üres bejegyzést nem lehet megosztani.');
      if (room.journal.length >= ADVENTURE_LIMITS.journal) throw new UserError('Az útinapló megtelt, törölj régi bejegyzéseket.');
      room.journal.push({ id: newId(4), t: Date.now(), title: title || 'Jegyzet', text: body });
      // Sharing a hint marks it as revealed in the adventure, so the DM sees what is still hidden.
      if (msg.hintId) for (const s of room.adventure.scenes) for (const h of s.hints) if (h.id === msg.hintId) h.revealed = true;
      addLog(room, `📜 Új bejegyzés az útinaplóban: ${title || 'Jegyzet'}`);
      return;
    }

    case 'deleteJournal': {
      ensureDm(actor);
      room.journal = room.journal.filter((e) => e.id !== msg.id);
      return;
    }

    case 'spawnEncounter': {
      ensureDm(actor);
      const scene = room.adventure.scenes.find((s) => s.id === msg.sceneId);
      if (!scene) throw new UserError('Nincs ilyen jelenet.');
      if (!scene.encounters.length) throw new UserError('Ennek a jelenetnek nincsenek ellenfelei.');
      const missing = scene.encounters.filter((e) => !catalogOf(room.rulesetId, room.worldId).monsters.some((m) => m.id === e.monsterId));
      if (missing.length) throw new UserError(`Hiányzik a bestiaryból: ${missing.map((e) => e.monsterId).join(', ')}`);
      // a scene with its own battle map: the party is taken there first (nothing happens if they already stand on it)
      const sceneMap = scene.atlasMapId ? atlasMapById(room, scene.atlasMapId) : null;
      if (sceneMap?.kind === 'battle' && !(b.background?.atlas && b.background.mapId === sceneMap.id)) travel(room, sceneMap.id, false);
      for (const e of scene.encounters) spawnMonsters(room, e.monsterId, e.count, e.hidden, false, scene.at);
      return;
    }

    case 'saveSceneBattle': {
      ensureDm(actor);
      if (!b.background) throw new UserError('Előbb állíts be háttérképet a pályának (Háttérkép panel).');
      const snapshot = snapshotBattle(room);
      const scene = msg.sceneId ? room.adventure.scenes.find((s) => s.id === msg.sceneId) : undefined;
      if (msg.sceneId && !scene) throw new UserError('Nincs ilyen jelenet.');
      if (scene) {
        scene.battle = snapshot;
        addLog(room, `📋 A pálya elmentve a(z) „${scene.title}” jelenetbe.`, true);
        return;
      }
      if (room.adventure.scenes.length >= ADVENTURE_LIMITS.scenes) throw new UserError('Legfeljebb ' + ADVENTURE_LIMITS.scenes + ' jelenet lehet.');
      const created = emptyScene(newId(4));
      const mapName = b.background.atlas ? atlasMapById(room, b.background.mapId)?.name : room.world.maps.find((m) => m.id === b.background!.mapId)?.name;
      created.title = (mapName ?? 'Új pálya').slice(0, 80);
      created.battle = snapshot;
      room.adventure.scenes.push(created);
      addLog(room, `📋 Új jelenet a pályából: „${created.title}” (${snapshot.tokens.length} ellenség).`, true);
      return;
    }

    case 'startSceneBattle': {
      ensureDm(actor);
      const scene = room.adventure.scenes.find((s) => s.id === msg.sceneId);
      if (!scene?.battle) throw new UserError('Ebben a jelenetben nincs elmentett pálya.');
      applySceneBattle(room, scene.battle);
      room.adventure.currentSceneId = scene.id;
      addLog(room, `🎬 Jelenet: ${scene.title}.`);
      return;
    }

    case 'awardLoot': {
      ensureDm(actor);
      const scene = room.adventure.scenes.find((s) => s.id === msg.sceneId);
      const loot = scene?.loot.find((l) => l.id === msg.lootId);
      if (!scene || !loot) throw new UserError('Nincs ilyen zsákmány.');
      if (loot.awardedTo) throw new UserError('Ezt a zsákmányt már odaadtad.');
      if (loot.coins && msg.characterId === 'party') {
        // a DM character is not among them: its share is given by hand
        const heroes = [...attachedIds(room)].map((id) => getCharacterBook().get(id)).filter((x): x is Character => !!x && !isDmCharacter(room, x));
        if (!heroes.length) throw new UserError('Nincs karakter a kalandban.');
        const { each, rest } = splitCoins(loot.coins, heroes.length);
        for (const hero of heroes) {
          hero.coins = addCoins(hero.coins, each);
          getCharacterBook().put(hero);
        }
        loot.awardedTo = 'party';
        addLog(room, `💰 A csapat szétosztotta: ${coinText(loot.coins)} – fejenként ${coinText(each)}${coinValue(rest) ? ` (maradt ${coinText(rest)})` : ''}`);
        return;
      }
      const c = getCharacterBook().get(msg.characterId);
      if (!c || !attachedIds(room).has(c.id)) throw new UserError('Nincs ilyen karakter a kalandban.');
      if (loot.coins) {
        c.coins = addCoins(c.coins, loot.coins);
        loot.awardedTo = c.id;
        getCharacterBook().put(c);
        addLog(room, `💰 ${c.name} kapott: ${coinText(loot.coins)}`);
        return;
      }
      if (!giveItem(c, loot)) throw new UserError('A karakter felszerelés-listája megtelt.');
      loot.awardedTo = c.id;
      getCharacterBook().put(c); // the character is shared across adventures: the new item is there everywhere
      // Armor/shield may change AC only once worn, but the sheet stays the source of truth: re-sync the token anyway.
      refreshCharacterTokens(room, c);
      addLog(room, `💰 ${c.name} megkapta: ${loot.qty > 1 ? `${loot.qty}× ` : ''}${loot.name}`);
      return;
    }

    case 'money': {
      const coins = sanitizeCoins(msg.coins);
      if (!coinValue(coins)) throw new UserError('Adj meg egy összeget.');
      const hero = (id: unknown) => {
        if (!id) return null;
        const found = getCharacterBook().get(String(id));
        if (!found || !attachedIds(room).has(found.id)) throw new UserError('Nincs ilyen karakter a kalandban.');
        return found;
      };
      const from = hero(msg.from);
      const to = hero(msg.to);
      if (!from && !to) throw new UserError('Kinek a pénze?');
      if (from && to && from.id === to.id) throw new UserError('Saját magadnak nem adhatsz pénzt.');
      // a player moves only their own money; making money out of nothing is the DM's
      if (actor.role !== 'dm' && (!from || from.ownerId !== actor.playerId)) throw new UserError('Csak a saját karaktered erszényéből adhatsz.');
      if (from) {
        const left = payCoins(from.coins, coins);
        if (!left) throw new UserError(`${from.name} erszényében nincs ennyi (${coinText(from.coins)}).`);
        from.coins = left;
        getCharacterBook().put(from);
      }
      // two purses of one book entry: read the receiver again, the payer was just saved
      if (to) {
        const now = getCharacterBook().get(to.id)!;
        now.coins = addCoins(now.coins, coins);
        getCharacterBook().put(now);
      }
      addLog(
        room,
        from && to
          ? `💰 ${from.name} → ${to.name}: ${coinText(coins)}`
          : to
            ? `💰 ${to.name} kapott: ${coinText(coins)}`
            : `💰 ${from!.name} fizetett: ${coinText(coins)}`,
      );
      return;
    }

    case 'reward': {
      ensureDm(actor);
      // everything is checked before anything is given, so a bad row does not leave half of the party rewarded
      const rows = (Array.isArray(msg.rewards) ? msg.rewards.slice(0, 40) : []).flatMap((r) => {
        const hero = getCharacterBook().get(String(r?.characterId));
        if (!hero || !attachedIds(room).has(hero.id)) throw new UserError('Nincs ilyen karakter a kalandban.');
        const xp = clampInt(r.xp, 0, 1_000_000, 0);
        const coins = sanitizeCoins(r.coins);
        return xp || coinValue(coins) ? [{ id: hero.id, xp, coins }] : [];
      });
      if (!rows.length) throw new UserError('Adj meg XP-t vagy pénzt.');
      for (const { id, xp, coins } of rows) {
        const hero = getCharacterBook().get(id)!;
        getCharacterBook().put({ ...hero, xp: Math.min(10_000_000, hero.xp + xp), coins: addCoins(hero.coins, coins) });
        addLog(room, `🏆 ${hero.name} kapott: ${[xp && `${xp} xp`, coinValue(coins) && coinText(coins)].filter(Boolean).join(', ')}`);
      }
      return;
    }

    case 'attachCharacter': {
      // a player brings their own characters; the DM brings characters of their own account: support / story NPCs of the party
      const who = actor.role === 'dm' ? room.ownerUserId : actor.playerId;
      if (!who) throw new UserError('Karaktert a játékosok és a kaland gazdája hozhat a kalandba.');
      const c = getCharacterBook().get(String(msg.characterId));
      if (!c || c.ownerId !== who) throw new UserError('Ez nem a te karaktered.');
      if (!canJoinTable(c, room.rulesetId, worldOf(room)))
        throw new UserError(`Ez a karakter másik szabálykönyvhöz készült (${getRuleset(c.rulesetId).name}).`);
      const list = (room.attached[who] ??= []);
      if (list.includes(c.id)) return;
      const limit = actor.role === 'dm' ? MAX_DM_CHARACTERS : 3;
      if (list.length >= limit) throw new UserError(`Egy kalandba legfeljebb ${limit} karaktert hozhatsz.`);
      list.push(c.id);
      addLog(room, actor.role === 'dm' ? `📜 ${c.name} (DM-karakter) csatlakozott a csapathoz.` : `📜 ${c.name} csatlakozott a kalandhoz.`);
      return;
    }

    case 'detachCharacter': {
      const owner = Object.entries(room.attached).find(([, ids]) => ids.includes(msg.characterId))?.[0];
      if (!owner) throw new UserError('Ez a karakter nincs a kalandban.');
      if (actor.role !== 'dm' && actor.playerId !== owner) throw new UserError('Ez nem a te karaktered.');
      removeCharacterFromRoom(room, msg.characterId);
      return;
    }

    case 'saveCharacter': {
      const input = (msg.character ?? {}) as Partial<Character> & { id: string };
      const c = getCharacterBook().get(String(input.id));
      if (!c) throw new UserError('Új karaktert a fiókodban (Karaktereim) hozhatsz létre.');
      if (!attachedIds(room).has(c.id)) throw new UserError('Ez a karakter nincs a kalandban.');
      if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      // Ownership and rulebook never change here; the sheet is shared with the owner's other adventures.
      const catalog = catalogOf(c.rulesetId, c.worldId);
      const merged = mergeSheet(msg.base, input, c);
      const typed = engineFor(c).sanitizeCharacter(actor.role === 'dm' ? merged : keepChoices(c, merged, catalog), {
        id: c.id,
        ownerId: c.ownerId,
        rulesetId: c.rulesetId,
        ...(c.worldId ? { worldId: c.worldId } : {}),
        portrait: c.portrait,
        previousFeats: c.feats,
        dm: actor.role === 'dm',
      });
      const saved = actor.role === 'dm' ? typed : lockProgress(c, typed, catalog);
      if (actor.role !== 'dm' && b.combat.active && b.tokens.some((t) => t.characterId === c.id)) {
        saved.equipment = keepHands(c.equipment, saved.equipment, catalog.items);
        // a feature's options (Hunter's Prey ...) are changed between fights, not in one
        if (c.options) saved.options = c.options;
        else delete saved.options;
      }
      // a purse rewritten on the sheet shows in the log, so the table can follow the money
      if (coinValue(saved.coins) !== coinValue(c.coins)) addLog(room, `💰 ${saved.name} erszénye: ${coinText(c.coins)} → ${coinText(saved.coins)}`);
      getCharacterBook().put(saved);
      refreshCharacterTokens(room, saved);
      return;
    }

    case 'spawnCharacter': {
      const c = getCharacterBook().get(String(msg.id));
      if (!c || !attachedIds(room).has(c.id)) throw new UserError('Ez a karakter nincs a kalandban.');
      if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      let token = b.tokens.find((t) => t.characterId === c.id);
      // The starter token created when a player joins is adopted instead of creating a duplicate.
      token ??= c.ownerId ? b.tokens.find((t) => t.kind === 'pc' && t.ownerId === c.ownerId && !t.characterId && !t.summon) : undefined;
      if (token) {
        token.characterId = c.id;
        syncTokenFromCharacter(room, token, c);
        addLog(room, `📜 ${c.name} tokenje frissítve a karakterlapból.`);
        return;
      }
      const spot = (b.entrance ? nearestFree(room, b.entrance.q, b.entrance.r, 1)[0] : undefined) ?? freeSpot(room); // next to the entry point, if there is one
      if (!spot) throw new UserError('Nincs szabad hely a pályán.');
      const d = engineFor(room).characterStats(c, room);
      b.tokens.push(
        makeToken(room, {
          name: c.name,
          kind: 'pc',
          ownerId: tokenOwnerOf(room, c),
          characterId: c.id,
          ...(c.portrait ? { portrait: c.portrait } : {}),
          q: spot.q,
          r: spot.r,
          hp: d.maxHp,
          maxHp: d.maxHp,
          ac: d.ac,
          speed: d.speed,
          initBonus: d.initBonus,
          color: PALETTE[b.tokens.filter((t) => t.kind === 'pc').length % PALETTE.length],
        }),
      );
      const ownExt = engineFor(room).tokenExt?.(c, room);
      if (ownExt) b.tokens[b.tokens.length - 1].ext = ownExt;
      addLog(room, `📜 ${c.name} a pályán.`);
      return;
    }

    default:
      throw new UserError('Ismeretlen művelet.');
  }
}

const clampFloat = (v: unknown, min: number, max: number, fb: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
};

/** The picture of a map of this adventure: its own upload, or (imported) the atlas map's. */
export const mapFileOf = (room: Room, m: WorldMap): string | null => (m.atlasId ? (atlasMapById(room, m.atlasId)?.file ?? null) : m.file);

/** Pins of an imported map belong to the atlas: here they cannot be added, moved, edited or removed (see setPinHidden). */
function noAtlasPinEdit(m: WorldMap): void {
  if (m.atlasId) throw new UserError('Az atlaszból importált térkép pinjei nem módosíthatók, csak elrejthetők a játékosok elől.');
}

function findMap(room: Room, id: unknown): WorldMap {
  const m = room.world.maps.find((x) => x.id === id);
  if (!m) throw new UserError('Nincs ilyen térkép.');
  return m;
}

/** Called by the upload route: a new map entry that owns an already stored image file. */
export function addMap(room: Room, name: string, file: string | null): WorldMap {
  if (room.world.maps.filter((m) => !m.atlasId).length >= WORLD_LIMITS.maps)
    throw new UserError(`Legfeljebb ${WORLD_LIMITS.maps} saját térképkép lehet egy kalandban.`);
  const map: WorldMap = { id: newId(4), name: cleanStr(name, 60, 'Új térkép'), file, shared: false, pins: [] };
  room.world.maps.push(map);
  return map;
}

/** Replace a map's image; returns the previous file so the caller can delete it. */
export function setMapImage(room: Room, mapId: string, file: string): string | null {
  const map = findMap(room, mapId);
  if (map.atlasId) throw new UserError('Az atlaszból importált térkép képe az atlaszban cserélhető.');
  const old = map.file;
  map.file = file;
  return old;
}

/** May this role open the map's image? Players see shared maps, and the map the battle is drawn on (they play on it). */
export function canSeeMapImage(room: Room, map: WorldMap, role: 'dm' | 'player'): boolean {
  return role === 'dm' || map.shared || (!room.battle.background?.atlas && room.battle.background?.mapId === map.id);
}

/** May this role open the image of an atlas map in this adventure? The DM any, players only where the party is or has been. */
export function canSeeAtlasImage(room: Room, mapId: string, role: 'dm' | 'player'): boolean {
  if (!atlasMapById(room, mapId)) return false;
  const onBattleMap = !!room.battle.background?.atlas && room.battle.background.mapId === mapId;
  return role === 'dm' || room.atlas.locationId === mapId || room.atlas.visited.includes(mapId) || onBattleMap;
}

export const atlasImageFile = (room: Room, mapId: string): string | null => atlasMapById(room, mapId)?.file ?? null;

/** Map image files that are referenced by the room (everything else in its upload folder is garbage). */
export const usedMapFiles = (room: Room): Set<string> => new Set(room.world.maps.map((m) => m.file).filter((f): f is string => !!f));

/** Put `count` monsters of a bestiary entry on the map (used by the bestiary and by scene encounters). */
function spawnMonsters(room: Room, monsterId: string, count: number, hidden: boolean, rollHp: boolean, at?: { x: number; y: number } | null): void {
  const b = room.battle;
  const m = catalogOf(room.rulesetId, room.worldId).monsters.find((x) => x.id === monsterId);
  if (!m) throw new UserError('Nincs ilyen szörny a bestiaryban.');
  if (b.tokens.length + count > 200) throw new UserError('Túl sok token.');
  const existing = b.tokens.filter((t) => t.monsterId === m.id);
  // Name groups "Goblin 1, Goblin 2, ..."; a lone earlier token gets its number retroactively.
  const total = existing.length + count;
  if (total > 1 && existing.length === 1 && existing[0].name === m.name) existing[0].name = `${m.name} 1`;
  const color = TYPE_COLORS[m.type] ?? '#e0524d';
  // With a position the group appears around that point of the picture; otherwise at the party's side of the map.
  const start = at ? fractionToCell(b.cols, b.rows, at.x, at.y) : null;
  const near = start ? nearestFree(room, start.q, start.r, count) : [];
  for (let i = 1; i <= count; i++) {
    const spot = start ? near[i - 1] : freeSpot(room);
    if (!spot) throw new UserError('Nincs szabad hely a pályán.');
    let hp = m.hp;
    if (rollHp && m.hpFormula) {
      try {
        hp = Math.max(1, rollDice(m.hpFormula).total);
      } catch {
        /* unparsable formula: keep the average */
      }
    }
    b.tokens.push(
      makeToken(room, {
        name: total > 1 ? `${m.name} ${existing.length + i}` : m.name,
        kind: 'npc',
        monsterId: m.id,
        hidden,
        color,
        hp,
        maxHp: hp,
        ac: m.ac,
        speed: m.speed,
        initBonus: m.initBonus,
        q: spot.q,
        r: spot.r,
      }),
    );
  }
  addLog(room, `👹 ${count}× ${m.name} a pályán${hidden ? ' (rejtve)' : ''}.`, true);
}

/** Copy the combat-relevant derived stats of a sheet onto its token (current HP is kept, only clamped). */
function syncTokenFromCharacter(room: Room, t: Token, c: Character): void {
  const engine = engineFor(room);
  if (engine.syncSheet) engine.syncSheet(room, t, () => writeSheetStats(room, t, c));
  else writeSheetStats(room, t, c);
}

function writeSheetStats(room: Room, t: Token, c: Character): void {
  const d = engineFor(room).characterStats(c, room);
  t.name = c.name;
  if (c.portrait) t.portrait = c.portrait;
  else delete t.portrait;
  t.maxHp = d.maxHp;
  t.hp = Math.min(t.hp, d.maxHp);
  t.ac = d.ac;
  t.speed = d.speed;
  t.initBonus = d.initBonus;
  const ext = engineFor(room).tokenExt?.(c, room);
  if (ext) t.ext = { ...(t.ext ?? {}), ...ext };
}

function applyPatch(room: Room, t: Token, p: TokenPatch, isDm: boolean): void {
  const ruleset = getRuleset(room.rulesetId);
  if (p.follows !== undefined) setFollows(room, t, p.follows, isDm);
  // players: only the pinning of their own token. HP, max HP and AC change by the rules (hits, spells, rests) or by the DM.
  if (!isDm) return;
  if (p.hp !== undefined) {
    const before = t.hp;
    t.hp = clampInt(p.hp, 0, 9999, t.hp);
    if (t.hp !== before) {
      const delta = t.hp - before;
      addLog(room, `${delta < 0 ? '💥' : '💚'} ${publicName(t)}: ${delta > 0 ? '+' : ''}${delta} HP`, t.kind === 'npc');
      engineFor(room).hpChanged(room, t, before);
    }
  }
  if (p.maxHp !== undefined) {
    t.maxHp = clampInt(p.maxHp, 1, 9999, t.maxHp);
    if (t.hp > t.maxHp) t.hp = t.maxHp;
  }
  if (p.ac !== undefined) t.ac = clampInt(p.ac, 0, 50, t.ac);
  if (p.initBonus !== undefined) t.initBonus = clampInt(p.initBonus, -10, 30, t.initBonus);
  if (p.initiative !== undefined) t.initiative = p.initiative === null ? null : clampInt(p.initiative, -20, 60, 0);
  if (p.name !== undefined) t.name = cleanStr(p.name, 40, t.name);
  if (p.kind !== undefined) {
    t.kind = p.kind === 'pc' ? 'pc' : 'npc';
    if (t.kind === 'npc') t.ownerId = null;
  }
  if (p.ownerId !== undefined) t.ownerId = p.ownerId && room.players[p.ownerId] && t.kind === 'pc' ? p.ownerId : null;
  if (p.color !== undefined && isColor(p.color)) t.color = p.color;
  if (p.speed !== undefined) t.speed = clampInt(p.speed, 0, 300, t.speed);
  if (p.hidden !== undefined) t.hidden = !!p.hidden;
  if (Array.isArray(p.conditions)) {
    const valid = new Set(ruleset.conditions.map((c) => c.id));
    const before = t.conditions;
    t.conditions = [...new Set(p.conditions.filter((c): c is string => typeof c === 'string' && valid.has(c)))];
    engineFor(room).conditionsChanged?.(room, t, before);
  }
  if (p.conditionTurns !== undefined || Array.isArray(p.conditions)) {
    // timers only for conditions the token has; a condition that was removed loses its timer
    const turns = cleanConditionTurns(p.conditionTurns !== undefined ? p.conditionTurns : t.conditionTurns, t.conditions);
    if (Object.keys(turns).length) t.conditionTurns = turns;
    else delete t.conditionTurns;
  }
}

// ---------- scenes saved from a battle ----------

/** The battle on the table as a scene snapshot: the picture, the grid, the terrain, the enemies and the party's start. */
function snapshotBattle(room: Room): SceneBattle {
  const b = room.battle;
  const bg = b.background!;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  const party = b.entrance
    ? { q: b.entrance.q, r: b.entrance.r }
    : heroes.length
      ? { q: Math.round(heroes.reduce((s, t) => s + t.q, 0) / heroes.length), r: Math.round(heroes.reduce((s, t) => s + t.r, 0) / heroes.length) }
      : null;
  const snapshot = sanitizeSceneBattle({
    mapId: bg.mapId,
    atlas: !!bg.atlas,
    opacity: bg.opacity,
    cols: b.cols,
    rows: b.rows,
    feetPerHex: feetPerHex(room),
    terrain: terrainToRows(b.terrain, b.cols, b.rows),
    locks: b.locks,
    chests: b.chests,
    tokens: b.tokens
      .filter((t) => t.kind === 'npc')
      .map((t) => ({
        monsterId: t.monsterId,
        name: t.name,
        hp: t.maxHp,
        maxHp: t.maxHp,
        ac: t.ac,
        speed: t.speed,
        initBonus: t.initBonus,
        color: t.color,
        hidden: t.hidden,
        q: t.q,
        r: t.r,
      })),
    party,
  });
  if (!snapshot) throw new UserError('A pálya nem menthető.');
  return snapshot;
}

/** Put the table back into a saved battle: the picture, grid, terrain and enemies of the scene; the heroes are moved next to the party's start. */
function applySceneBattle(room: Room, s: SceneBattle): void {
  const b = room.battle;
  const mapOk = s.atlas ? !!atlasMapById(room, s.mapId)?.file : !!room.world.maps.find((m) => m.id === s.mapId)?.file;
  if (!mapOk) throw new UserError('A jelenet térképképe már nincs meg ebben a kalandban.');
  const monsters = catalogOf(room.rulesetId, room.worldId).monsters;
  const missing = [...new Set(s.tokens.filter((t) => t.monsterId && !monsters.some((m) => m.id === t.monsterId)).map((t) => t.monsterId))];
  if (missing.length) throw new UserError(`Hiányzik a bestiaryból: ${missing.join(', ')}`);
  b.cols = s.cols;
  b.rows = s.rows;
  b.feetPerHex = s.feetPerHex;
  b.terrain = parseTerrainRows(s.terrain, s.cols, s.rows);
  if (s.locks) b.locks = structuredClone(s.locks);
  else delete b.locks;
  if (s.chests) b.chests = structuredClone(s.chests);
  else delete b.chests;
  b.background = { mapId: s.mapId, opacity: s.opacity, ...(s.atlas ? { atlas: true } : {}) };
  b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: [] }; // a place the party has not seen yet
  b.tokens = b.tokens.filter((t) => t.kind === 'pc');
  b.combat = { active: false, round: 0, turnTokenId: null };
  for (const t of b.tokens) {
    t.initiative = null;
    t.movementUsed = 0;
  }
  const taken = new Set<string>();
  for (const t of s.tokens) {
    if (!inBounds(s.cols, s.rows, t.q, t.r) || taken.has(hexKey(t.q, t.r))) continue;
    taken.add(hexKey(t.q, t.r));
    b.tokens.push(
      makeToken(room, {
        name: t.name,
        kind: 'npc',
        monsterId: t.monsterId,
        hidden: t.hidden,
        color: t.color,
        hp: t.hp,
        maxHp: t.maxHp,
        ac: t.ac,
        speed: t.speed,
        initBonus: t.initBonus,
        q: t.q,
        r: t.r,
      }),
    );
  }
  if (s.party && inBounds(s.cols, s.rows, s.party.q, s.party.r)) b.entrance = { q: s.party.q, r: s.party.r };
  else delete b.entrance;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  if (heroes.length) {
    const at = s.party && inBounds(s.cols, s.rows, s.party.q, s.party.r) ? s.party : (freeSpot(room) ?? { q: 0, r: 0 });
    const spots = nearestFree(room, at.q, at.r, heroes.length, new Set(heroes.map((h) => h.id)));
    heroes.forEach((h, i) => {
      if (spots[i]) {
        h.q = spots[i].q;
        h.r = spots[i].r;
      }
    });
  }
  resetMovement(room);
  discover(room, heroCells(room));
}

// ---------- the turn order ----------

function advanceTurn(room: Room, currentId: string | null): void {
  const b = room.battle;
  // the turn that ends: the token's timed conditions count down
  const leaving = currentId ? b.tokens.find((t) => t.id === currentId) : undefined;
  if (leaving) engineFor(room).turnEnded(room, leaving);
  const order = initiativeOrder(b.tokens);
  if (!order.length) {
    b.combat = { active: false, round: 0, turnTokenId: null };
    return;
  }
  // a turn out of the order (Thief's Reflexes) ended: the order goes on after the token whose turn came before it
  const from = b.combat.resumeAfter !== undefined ? b.combat.resumeAfter : currentId;
  delete b.combat.resumeAfter;
  const idx = from ? order.findIndex((t) => t.id === from) : -1;
  const roundBefore = b.combat.round;
  let next = idx + 1;
  if (idx === -1) next = 0; // the current token vanished (deleted / initiative cleared): continue with the first one
  // the dead are skipped (when everybody is dead the turn goes on regardless)
  for (let i = 0; i < order.length; i++) {
    if (next >= order.length) {
      next = 0;
      if (idx !== -1 || i > 0) b.combat.round += 1;
    }
    if (!order[next].dead) break;
    next += 1;
  }
  if (next >= order.length) next = 0;
  let t = order[next];
  const wrapped = b.combat.round > roundBefore;
  const extra = engineFor(room).extraTurn?.(room, leaving, t, roundBefore, wrapped);
  if (extra) {
    // the extra turn comes before `next`: in the round that was going on
    b.combat.resumeAfter = from ?? null;
    if (wrapped) b.combat.round = roundBefore;
    t = extra;
  }
  b.combat.afterTurnOf = leaving?.id ?? null; // the turn that just ended: legendary actions go right after it
  b.combat.turnTokenId = t.id;
  resetMovement(room, t.id);
  addLog(room, `▶ ${b.combat.round}. kör – ${seenName(t, partySight(room))} jön.`);
  engineFor(room).turnStarted(room, t);
}

// ---------- per-client views ----------

/**
 * The pictures of the monsters by id, made once per catalog (a view is made for every client on every change, and catalogOf filters
 * anew each time). The whole catalog is asked: a monster's id is unique in it, and the token's entry came from it.
 */
const monsterImages = new WeakMap<object, Map<string, string>>();
function monsterImageOf(monsterId: string): string | undefined {
  const monsters = getCatalog().monsters;
  let byId = monsterImages.get(monsters);
  if (!byId) {
    byId = new Map(monsters.filter((m) => m.image).map((m) => [m.id, m.image!]));
    monsterImages.set(monsters, byId);
  }
  return byId.get(monsterId);
}

function tokenView(t: Token, role: 'dm' | 'player'): TokenView {
  const bloodied = t.hp > 0 && t.hp <= t.maxHp / 2;
  const down = t.hp <= 0;
  if (role === 'dm') return { ...t, bloodied, down };
  // Players never learn which bestiary entry hides behind a token (the DM may have renamed it).
  const { monsterId: _monsterId, ...visible } = t;
  if (t.kind === 'pc') return { ...visible, bloodied, down };
  const {
    hp: _hp,
    maxHp: _maxHp,
    ac: _ac,
    tempHp: _tempHp,
    abilityUsed: _abilityUsed,
    resistArmed: _resistArmed,
    asks: _asks,
    resistUsed: _resistUsed,
    inLair: _inLair,
    ...rest
  } = visible;
  return { ...rest, bloodied, down };
}

/** Players only get shared maps, and on them only revealed pins with their public text (no DM notes, no scene links). */
function worldView(room: Room, dm: boolean) {
  const maps: WorldMapView[] = room.world.maps
    .filter((m) => dm || m.shared)
    .map((m) => {
      const linked = m.atlasId ? atlasMapById(room, m.atlasId) : null;
      // an imported map: the picture and the pins are the atlas's (the pins public: their text is for everybody, only hidden ones are left out)
      const pins = linked
        ? (() => {
            const hidden = new Set(room.atlas.hiddenPins);
            return linked.pins.map((p) => ({
              id: p.id,
              x: p.x,
              y: p.y,
              kind: p.kind,
              title: p.title,
              publicNote: p.note,
              note: '',
              revealed: !hidden.has(pinKey(linked.id, p.id)),
              sceneId: null,
            }));
          })()
        : m.pins.map((p) => ({ ...p }));
      return {
        id: m.id,
        name: m.name,
        shared: m.shared,
        image: mapFileOf(room, m),
        ...(m.atlasId ? { atlasId: m.atlasId, ...(linked ? { atlasKind: linked.kind } : {}) } : {}),
        pins: pins.filter((p) => dm || p.revealed).map((p) => (dm ? p : { id: p.id, x: p.x, y: p.y, kind: p.kind, title: p.title, publicNote: p.publicNote })),
      };
    });
  const focus = room.world.focusMapId;
  return { maps, focusMapId: focus && maps.some((m) => m.id === focus) ? focus : null };
}

const brief = (m: AtlasMap): AtlasMapBrief => ({ id: m.id, name: m.name, parentId: m.parentId, kind: m.kind });

/** The pins of a map as one side sees them: players do not get the hidden ones, the DM gets all (the links too) and which are hidden. */
function pinViews(room: Room, map: AtlasMap, dm: boolean): AtlasPinView[] {
  const hidden = new Set(room.atlas.hiddenPins);
  return map.pins
    .filter((p) => dm || !hidden.has(pinKey(map.id, p.id)))
    .map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      kind: p.kind,
      title: p.title,
      note: p.note,
      ...(dm ? { linkMapId: p.linkMapId, ...(hidden.has(pinKey(map.id, p.id)) ? { hidden: true } : {}) } : {}),
    }));
}

/** DM: the pins of every map a scene is linked to (they come along with the imported map). */
function scenePins(room: Room): Record<string, AtlasPinView[]> {
  const out: Record<string, AtlasPinView[]> = {};
  for (const s of room.adventure.scenes) {
    const m = s.atlasMapId ? atlasMapById(room, s.atlasMapId) : null;
    if (m && !out[m.id]) out[m.id] = pinViews(room, m, true);
  }
  return out;
}

/** The atlas as this adventure sees it: the DM every map, players the maps the party has been to (all pins are public, links DM-only). */
function atlasView(room: Room, dm: boolean): AtlasRoomView {
  const all = atlasMaps(room);
  const loc = atlasMapById(room, room.atlas.locationId);
  const known = (m: AtlasMap) => dm || room.atlas.visited.includes(m.id) || m.id === loc?.id;
  return {
    locationId: loc?.id ?? null,
    location: loc
      ? {
          id: loc.id,
          name: loc.name,
          parentId: loc.parentId,
          kind: loc.kind,
          description: loc.description,
          image: loc.file,
          crop: loc.crop ?? null,
          pins: pinViews(room, loc, dm),
        }
      : null,
    path: loc ? atlasPath({ maps: all }, loc.id).map(brief) : [],
    marks: room.atlas.marks,
    ...(dm ? { scenePins: scenePins(room) } : {}),
    maps: all.filter(known).map(brief),
  };
}

/** The open need / greed rolls; a player only those one of their heroes takes part in. */
function lootRollViews(room: Room, actor: Actor): LootRollView[] {
  const own = new Set(room.attached[actor.playerId ?? ''] ?? []);
  return (room.lootRolls ?? [])
    .filter((r) => actor.role === 'dm' || r.eligible.some((e) => own.has(e.characterId)))
    .map((r) => ({
      id: r.id,
      item: r.item,
      eligible: r.eligible.map((e) => {
        const mine = own.has(e.characterId);
        const answer = r.choices[e.characterId];
        return { ...e, mine, answered: !!answer, ...(mine && answer ? { choice: answer.choice } : {}) };
      }),
    }));
}

/** The public cards of the party: every hero brought into the adventure, with their picture. */
function partyOf(room: Room): PartyMember[] {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const out: PartyMember[] = [];
  for (const [playerId, ids] of Object.entries(room.attached)) {
    for (const id of ids) {
      const c = getCharacterBook().get(id);
      if (!c) continue;
      const token = room.battle.tokens.find((t) => t.characterId === c.id);
      out.push({
        characterId: c.id,
        playerName: room.players[playerId]?.name ?? (isDmCharacter(room, c) ? 'DM' : ''),
        ...(isDmCharacter(room, c) ? { npc: true } : {}),
        name: c.name,
        ...(c.portrait ? { portrait: c.portrait } : {}),
        race: raceLabel(c, cat),
        className: cat.classes.find((k) => k.id === c.classId)?.name ?? '',
        level: c.level,
        ...(token ? { tokenId: token.id } : {}),
      });
    }
  }
  return out;
}

export function buildView(room: Room, actor: Actor, online: Set<string>): RoomView {
  const dm = actor.role === 'dm';
  const b = room.battle;
  // Fog of war: the heroes' own tokens are always shown; enemies only while in sight; unexplored terrain is not sent at all.
  const foggy = fogEnabled(b);
  const visible = foggy ? openCells(room, sightFrom(room, heroCells(room))) : new Set<string>();
  const explored = foggy ? rowsToCells(b.fog?.explored, b.cols, b.rows) : new Set<string>();
  for (const k of visible) explored.add(k);
  const hideFromPlayers = !dm && foggy;
  const shown = b.tokens.filter((t) => dm || !t.hidden).filter((t) => !hideFromPlayers || t.kind === 'pc' || visible.has(hexKey(t.q, t.r)));
  const tokens = shown.map((t) => {
    const v = tokenView(t, actor.role);
    if (!dm && t.ownerId !== actor.playerId) delete v.opportunity; // the offers are for the owner's panel only
    if (!dm && v.follows && !shown.some((x) => x.id === v.follows)) delete v.follows; // nothing about a token they do not see
    const picture = t.monsterId && !t.portrait ? monsterImageOf(t.monsterId) : undefined;
    if (picture) v.monsterImage = picture;
    const own = { ...v, ...engineFor(room).viewToken(room, t) };
    if (!dm && t.ownerId !== actor.playerId) delete own.handItems; // what somebody else carries is on their sheet
    return own;
  });
  let known = b.terrain;
  if (hideFromPlayers) {
    // known cells and the rock right next to them (the walls that bound what the heroes have seen)
    known = {};
    for (const [k, v] of Object.entries(b.terrain)) {
      const [q, r] = k.split(',').map(Number);
      if (explored.has(k) || neighbors({ q, r }).some((n) => explored.has(hexKey(n.q, n.r)))) known[k] = v;
    }
  }
  const { terrain: _full, ...battleRest } = b; // the terrain goes out as text rows, not as an object per cell
  const turn = b.combat.turnTokenId;
  const bgFile = !b.background
    ? null
    : b.background.atlas
      ? atlasImageFile(room, b.background.mapId)
      : (room.world.maps.find((m) => m.id === b.background!.mapId)?.file ?? null);
  const battle: BattleView = {
    ...battleRest,
    chests: (b.chests ?? []).filter((c) => dm || c.revealed).map((c) => (dm ? c : { id: c.id, q: c.q, r: c.r, name: c.name, opened: c.opened })),
    // trailing floor is the default and left out: an empty row costs nothing on the wire (parseTerrainRows reads missing cells as floor)
    terrainRows: terrainToRows(known, b.cols, b.rows).map((l) => l.replace(/\.+$/, '')),
    locks: Object.fromEntries(
      Object.entries(b.locks ?? {})
        .filter(([k]) => known[k] === 'lockeddoor')
        .map(([k, l]) => [k, dm ? l : {}]),
    ),
    fog: foggy
      ? {
          enabled: true,
          visionFt: b.fog?.visionFt ?? FOG_LIMITS.defaultFt,
          arc: visionArc(room),
          rows: fogRows(b.cols, b.rows, explored, visible).map((l) => l.replace(/0+$/, '')),
        } // a missing cell = never seen
      : null,
    backgroundImage: bgFile,
    zones: (b.zones ?? []).flatMap((z) => {
      const caster = b.tokens.find((x) => x.id === z.casterId);
      // a player sees an area only where they can see its caster (a follow-the-caster aura would give the unseen enemy away)
      if (!caster || (!dm && (caster.hidden || !tokens.some((x) => x.id === caster.id)))) return [];
      const at = { q: caster.q, r: caster.r };
      const cells = areaCells(z.area, at, z.aim ?? at, feetPerHex(room), areaBounds(b.terrain, b.cols, b.rows));
      // the spared creatures of a slowing area are told (the movement preview), the caster of an aura is never slowed by it
      const spares = z.difficult ? [...z.exclude, ...(z.area.origin === 'point' ? [] : [z.casterId])].filter((id) => tokens.some((x) => x.id === id)) : [];
      const damageType = z.parts[0]?.type.toLowerCase();
      return [
        {
          id: z.id,
          name: z.name,
          cells,
          ...(damageType ? { damageType } : {}),
          ...(z.aim ? {} : { follows: z.casterId }),
          ...(z.difficult ? { difficult: true, spares } : {}),
        },
      ];
    }),
    tokens,
    combat: {
      ...room.battle.combat,
      turnTokenId: turn && tokens.some((t) => t.id === turn) ? turn : null,
      afterTurnOf: tokens.some((t) => t.id === room.battle.combat.afterTurnOf) ? room.battle.combat.afterTurnOf : null,
    },
  };
  return {
    code: room.code,
    name: room.name,
    rulesetId: room.rulesetId,
    worldId: worldOf(room),
    you: {
      role: actor.role,
      playerId: actor.playerId,
      name: dm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? ''),
    },
    players: Object.values(room.players).map((p) => ({ id: p.id, name: p.name, online: online.has(p.id) })),
    banned: dm ? (room.banned ?? []) : [],
    battle,
    log: room.log.filter((l) => dm || !l.dmOnly).slice(-80),
    rolls: room.rolls.filter((r) => dm || !r.secret || r.playerId === actor.playerId),
    party: partyOf(room),
    characters: (dm ? [...attachedIds(room)] : (room.attached[actor.playerId ?? ''] ?? []))
      .map((id) => getCharacterBook().get(id))
      .filter((c): c is Character => !!c),
    // The adventure never leaves the DM's view; players only get what was shared into the journal.
    adventure: dm ? room.adventure : null,
    journal: room.journal,
    world: worldView(room, dm),
    atlas: atlasView(room, dm),
    lootRolls: lootRollViews(room, actor),
    shop: shopView(room, actor),
  };
}

// ---------- attacks (the list comes from the rules engine) ----------

/** What a token can attack with, by the rules of the room's system (the attack panel's list). */
export const attackOptionsFor = (room: Room, t: Token): AttackOption[] => engineFor(room).attackOptions(room, t);

/** The attack list of one token, for the DM and for the token's owner (the REST endpoint behind the attack panel). */
export function attackOptionsForActor(room: Room, actor: Actor, tokenId: string): AttackOption[] {
  const t = findToken(room, tokenId);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  return attackOptionsFor(room, t);
}

/** Tests (and nothing else) swap the random source of the D&D 5e attack and spell dice. */
export { setAttackRng, monsterOf } from './rules/dnd5e';
export { familiarFormsOf } from './rules/summons5e';
export { formOf, wildFormList } from './rules/wildshape5e';
