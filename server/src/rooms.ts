import { randomBytes } from 'node:crypto';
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
  type WorldState,
  ADVENTURE_LIMITS,
  type Adventure,
  type JournalEntry,
  emptyAdventure,
  sanitizeAdventure,
  BUILTIN_CATALOG,
  catalogFor,
  type Catalog,
  type Character,
  deriveStats,
  sanitizeCharacter,
  type BattleState,
  type BattleView,
  type ClientMsg,
  type LogEntry,
  type RoomView,
  type Terrain,
  type Token,
  type TokenPatch,
  type TokenView,
  TERRAINS,
  getRuleset,
  hexKey,
  distance,
  inBounds,
  initiativeOrder,
  offsetToAxial,
  FOG_LIMITS,
  GRID_LIMITS,
  terrainToRows,
  atlasPath,
  emptyRoomAtlas,
  pinKey,
  type AtlasPinView,
  type AtlasMap,
  type AtlasMapBrief,
  type AtlasRoomView,
  type RoomAtlas,
  cellsToRows,
  findPath,
  fogEnabled,
  fogRows,
  rowsToCells,
  visibleFrom,
  rollDice,
  summarizeDiceRoll,
  ATTACK_LIMITS,
  abilityMod,
  crProficiency,
  rollDamage,
  spellDamage,
  spellHealDice,
  areaCells,
  describeArea,
  type Ability,
  TURN_STATES,
  heroAttacksPerAction,
  multiattackCount,
  cleanConditionTurns,
  damageAtZero,
  massiveDamage,
  noDeathSaves,
  rollDeathSave,
  tickConditions,
  attackModifiers,
  characterAttacks,
  checkAttackDice,
  combineMode,
  describeDamage,
  describeToHit,
  monsterAttacks,
  parseDamageExpr,
  parseDice,
  resolveAttack,
  type AttackOption,
  type DamagePart,
  type PartyMember,
  type RollMode,
  DICE_ROLL_LIMITS,
  type DiceRollEntry,
  formatRoll,
  terrainAt,
} from '@rpg/shared';

import { DEFAULT_WORLD } from './atlas';
import './modules'; // loads the rule / world / lexicon modules into the registry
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
  /** playerId -> ids of the account characters that player brought into this adventure. */
  attached: Record<string, string[]>;
  adventure: Adventure;
  journal: JournalEntry[];
  world: WorldState;
  /** Where the party is in the global atlas, and where its marker stands on the free maps. */
  atlas: RoomAtlas;
  battle: BattleState;
  log: LogEntry[];
  /** The latest throws of the 3D dice (a ring buffer) and the id of the newest. */
  rolls: DiceRollEntry[];
  rollSeq: number;
  createdAt: number;
}

// The global atlas (swapped for the file-backed one at startup): adventures read the live maps through it.
/** The world (setting) an adventure is played in: its own choice, else the one of its preset. Every world has its own atlas. */
export const worldOf = (room: { worldId?: string; rulesetId: string }): string => room.worldId ?? getRuleset(room.rulesetId).world ?? DEFAULT_WORLD;

let atlasOf: (worldId: string) => AtlasMap[] = () => [];
/** The server tells the rooms where the atlas of a world is (a function of the world id). */
export const setAtlas = (f: (worldId: string) => AtlasMap[]) => (atlasOf = f);
const atlasMaps = (room: Room): AtlasMap[] => atlasOf(worldOf(room));
const atlasMapById = (room: Room, id: string | null | undefined): AtlasMap | undefined => (id ? atlasMaps(room).find((m) => m.id === id) : undefined);

// Rules catalog (races, classes, ...). Replaced at startup with builtin + imported data.
let catalog: Catalog = BUILTIN_CATALOG;
export const setCatalog = (c: Catalog) => (catalog = c);
export const getCatalog = () => catalog;
/** The catalog as a ruleset sees it (only its rulebooks). */
export const catalogOf = (rulesetId: string): Catalog => catalogFor(catalog, getRuleset(rulesetId).sources, getRuleset(rulesetId).itemSources, getRuleset(rulesetId).spellSources);

// The account-level character library (swapped for the file-backed one at startup).
let book: CharacterBook = new MemoryBook();
export const setCharacterBook = (b: CharacterBook) => (book = b);
export const getCharacterBook = () => book;

/** Ids of every character that is part of this adventure. */
export const attachedIds = (room: Room): Set<string> => new Set(Object.values(room.attached).flat());

/** Re-derive the combat stats of a character's tokens in this room (after the sheet changed anywhere). */
export function refreshCharacterTokens(room: Room, c: Character): void {
  for (const t of room.battle.tokens) {
    if (t.characterId !== c.id) continue;
    syncTokenFromCharacter(t, c);
    t.ownerId = c.ownerId;
  }
}

/** Take a character out of an adventure (it leaves the map too). Returns whether it was part of it. */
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
  }
  return was;
}

export interface Actor {
  role: 'dm' | 'player';
  playerId: string | null;
}

/** Error whose message can safely be shown to the user. */
export class UserError extends Error {}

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
export function newCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function createRoom(code: string, name: string, rulesetId: string, ownerUserId: string | null = null): Room {
  return {
    code,
    ownerUserId,
    name: name.trim().slice(0, 60) || 'Új kaland',
    rulesetId: getRuleset(rulesetId).id,
    worldId: getRuleset(rulesetId).world ?? DEFAULT_WORLD,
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

export function addLog(room: Room, text: string, dmOnly = false): void {
  room.log.push({ t: Date.now(), text, ...(dmOnly ? { dmOnly: true } : {}) });
  if (room.log.length > 150) room.log.splice(0, room.log.length - 150);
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

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

const cleanStr = (v: unknown, max: number, fallback = ''): string =>
  typeof v === 'string' ? v.trim().slice(0, max) || fallback : fallback;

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

function findToken(room: Room, id: unknown): Token {
  const t = room.battle.tokens.find((x) => x.id === id);
  if (!t) throw new UserError('Nincs ilyen token.');
  return t;
}

function tokenAt(room: Room, q: number, r: number, exceptId?: string): Token | undefined {
  return room.battle.tokens.find((t) => t.q === q && t.r === r && t.id !== exceptId);
}

const MAX_COLS = GRID_LIMITS.maxCols;
const MAX_ROWS = GRID_LIMITS.maxRows;

/** Feet per hex on this battle map: the map's own scale, else the ruleset's. */
export const feetPerHex = (room: Room): number => room.battle.feetPerHex ?? getRuleset(room.rulesetId).hexFeet;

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
  const b = room.battle;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  if (!heroes.length) return;
  const at = fractionToCell(b.cols, b.rows, fx, fy);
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
    b.background = { mapId: map.id, opacity: b.background?.opacity ?? 1, atlas: true };
    b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: [] };
    b.tokens = b.tokens.filter((t) => t.kind === 'pc');
    b.combat = { active: false, round: 0, turnTokenId: null };
    for (const t of b.tokens) t.initiative = null;
    resetMovement(room);
    gatherHeroes(room, cfg.entrance.x, cfg.entrance.y);
  }
  addLog(room, `🧭 A csapat ide érkezett: ${map.name}${resume ? ' (folytatják)' : ''}.`);
}

// ---------- fog of war ----------

/** Cells the heroes (player tokens) stand on. */
const heroCells = (room: Room): { q: number; r: number }[] => room.battle.tokens.filter((t) => t.kind === 'pc').map((t) => ({ q: t.q, r: t.r }));

/** Everything the heroes at `origins` can see right now (walls included as the edge of the view). */
function sightFrom(room: Room, origins: { q: number; r: number }[]): Set<string> {
  const b = room.battle;
  const radius = Math.min(40, Math.max(1, Math.floor((b.fog?.visionFt ?? FOG_LIMITS.defaultFt) / feetPerHex(room))));
  const opts = {
    inBounds: (q: number, r: number) => inBounds(b.cols, b.rows, q, r),
    opaque: (q: number, r: number) => terrainAt(b.terrain, q, r) === 'wall',
  };
  const seen = new Set<string>();
  for (const o of origins) for (const k of visibleFrom(o, radius, opts)) seen.add(k);
  return seen;
}

/** Walls are never "seen": the unreachable rock stays dark, only the open cells of a view are discovered. */
function openCells(room: Room, cells: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const k of cells) {
    const [q, r] = k.split(',').map(Number);
    if (terrainAt(room.battle.terrain, q, r) !== 'wall') out.add(k);
  }
  return out;
}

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

function publicName(t: Token): string {
  return t.hidden ? 'Valaki' : t.name;
}

function ensureDm(actor: Actor): void {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
}

function resetMovement(room: Room, id?: string): void {
  for (const t of room.battle.tokens) if (!id || t.id === id) t.movementUsed = 0;
}

// ---------- message handling ----------

export function handleMessage(room: Room, actor: Actor, msg: ClientMsg): void {
  applyMessage(room, actor, msg);
  discover(room, heroCells(room)); // whatever changed (a step, a spawn, new terrain), the heroes now see something new
}

function applyMessage(room: Room, actor: Actor, msg: ClientMsg): void {
  const b = room.battle;
  switch (msg.type) {
    case 'moveToken': {
      const t = findToken(room, msg.id);
      if (!inBounds(b.cols, b.rows, msg.q, msg.r)) throw new UserError('A pályán kívül van.');
      if (tokenAt(room, msg.q, msg.r, t.id)) throw new UserError('Ez a mező foglalt.');
      const from = { q: t.q, r: t.r };
      if (actor.role === 'dm') {
        t.q = msg.q;
        t.r = msg.r;
        warnOpportunity(room, t, from);
        return;
      }
      if (t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      if (t.dead) throw new UserError(`${t.name} halott.`);
      const stuckC = t.conditions.find((c) => IMMOBILE.includes(c));
      if (stuckC) throw new UserError(`${t.name} most nem mozoghat (${getRuleset(room.rulesetId).conditions.find((c) => c.id === stuckC)?.name ?? stuckC}).`);
      if (terrainAt(b.terrain, msg.q, msg.r) === 'wall') throw new UserError('Falba nem léphetsz.');
      if (b.combat.active && b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
      // Players walk: the target must be connected to the token by passable cells (walls and enemies block, difficult
      // terrain and water cost double). In combat the turn's remaining movement is the budget; otherwise it is unlimited.
      const budget = b.combat.active ? Math.floor((t.speed * (1 + (t.dashes ?? 0))) / feetPerHex(room)) - t.movementUsed : Infinity; // each Dash adds the base speed
      const walk = findPath({ q: t.q, r: t.r }, { q: msg.q, r: msg.r }, budget, {
        inBounds: (q, r) => inBounds(b.cols, b.rows, q, r),
        cost: (q, r) => {
          const c = TERRAINS[terrainAt(b.terrain, q, r)].cost;
          if (c === null) return null;
          const occ = tokenAt(room, q, r, t.id);
          if (occ && occ.kind !== t.kind) return null; // cannot pass through enemies
          return c;
        },
      });
      if (!walk) throw new UserError(b.combat.active ? 'Nincs elég mozgásod ehhez.' : 'Oda nem vezet út.');
      discover(room, walk.path); // walking reveals what is seen all along the way, not only at the end
      t.q = msg.q;
      t.r = msg.r;
      if (b.combat.active) t.movementUsed += walk.cost;
      warnOpportunity(room, t, from);
      return;
    }

    case 'addToken': {
      ensureDm(actor);
      const spot = freeSpot(room);
      if (!spot) throw new UserError('Nincs szabad hely a pályán.');
      if (b.tokens.length >= 200) throw new UserError('Túl sok token.');
      const input = msg.token;
      const placeOk =
        Number.isInteger(input.q) && Number.isInteger(input.r) && inBounds(b.cols, b.rows, input.q as number, input.r as number) && !tokenAt(room, input.q as number, input.r as number);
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
      ensureDm(actor);
      const t = findToken(room, msg.id);
      b.tokens = b.tokens.filter((x) => x.id !== t.id);
      if (b.combat.turnTokenId === t.id) advanceTurn(room, t.id);
      return;
    }

    case 'paint': {
      ensureDm(actor);
      if (!Array.isArray(msg.cells) || msg.cells.length > 8000) throw new UserError('Érvénytelen festés.');
      for (const c of msg.cells) {
        if (!TERRAIN_IDS.includes(c.terrain) || !inBounds(b.cols, b.rows, c.q, c.r)) continue;
        if (c.terrain === 'floor') delete b.terrain[hexKey(c.q, c.r)];
        else b.terrain[hexKey(c.q, c.r)] = c.terrain;
      }
      return;
    }

    case 'clearTerrain':
      ensureDm(actor);
      b.terrain = {};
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
      return;
    }

    case 'setFog': {
      ensureDm(actor);
      const f = (b.fog ??= { visionFt: FOG_LIMITS.defaultFt, explored: [] });
      if (msg.enabled !== undefined) f.enabled = !!msg.enabled;
      if (msg.visionFt !== undefined) f.visionFt = clampInt(msg.visionFt, FOG_LIMITS.minFt, FOG_LIMITS.maxFt, f.visionFt);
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
      const order = initiativeOrder(b.tokens);
      if (!order.length) throw new UserError('Előbb dobj kezdeményezést legalább egy tokennek.');
      for (const t of b.tokens) resetEconomy(t);
      const first = order.find((t) => !t.dead) ?? order[0];
      b.combat = { active: true, round: 1, turnTokenId: first.id };
      resetMovement(room);
      addLog(room, `⚔ Harc kezdődik! 1. kör – ${publicName(first)} jön.`);
      announceDying(room, first);
      return;
    }

    case 'nextTurn': {
      ensureDm(actor);
      if (!b.combat.active) throw new UserError('Nincs aktív harc.');
      advanceTurn(room, b.combat.turnTokenId);
      return;
    }

    case 'endCombat': {
      ensureDm(actor);
      if (!b.combat.active) return;
      b.combat = { active: false, round: 0, turnTokenId: null };
      for (const t of b.tokens) {
        t.initiative = null;
        resetEconomy(t);
      }
      resetMovement(room);
      addLog(room, '🏁 A harc véget ért.');
      return;
    }

    case 'rollInitiative': {
      const die = getRuleset(room.rulesetId).initiativeDie;
      let targets: Token[];
      if (actor.role === 'dm') {
        targets = msg.ids?.length ? msg.ids.map((id) => findToken(room, id)) : b.tokens.filter((t) => t.initiative === null);
      } else {
        const own = b.tokens.filter((t) => t.ownerId === actor.playerId && (!msg.ids || msg.ids.includes(t.id)));
        if (!own.length) throw new UserError('Nincs karaktered.');
        targets = own;
      }
      for (const t of targets) {
        const r = rollDice(`d${die}`);
        t.initiative = r.total + t.initBonus;
        addLog(
          room,
          `🎲 Kezdeményezés – ${publicName(t)}: ${t.initiative} (d${die}: ${r.total}${t.initBonus >= 0 ? '+' : ''}${t.initBonus})`,
          t.hidden,
        );
      }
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

    case 'attack': {
      doAttack(room, actor, msg);
      return;
    }

    case 'deathSave': {
      doDeathSave(room, actor, msg);
      return;
    }

    case 'turnAction': {
      doTurnAction(room, actor, msg);
      return;
    }

    case 'cast': {
      doCast(room, actor, msg);
      return;
    }

    case 'longRest': {
      const t = findToken(room, msg.id);
      if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      if (b.combat.active && actor.role !== 'dm') throw new UserError('Harc közben nem lehet pihenni.');
      delete t.slotsUsed;
      breakConcentration(room, t, 'pihenő');
      if (t.kind === 'pc') {
        t.hp = t.maxHp;
        wakeUp(room, t);
      }
      addLog(room, `🛏 ${publicName(t)} hosszan pihent: a varázshelyek és az életerő visszatértek.`, t.hidden);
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
      for (const id of fresh) {
        const a = atlasMapById(room, id);
        if (!a) throw new UserError('Nincs ilyen térkép az atlaszban.');
        if (!a.file) throw new UserError(`Ehhez a térképhez nincs kép az atlaszban: ${a.name}`);
      }
      if (room.world.maps.length + fresh.length > WORLD_LIMITS.maps) throw new UserError(`Legfeljebb ${WORLD_LIMITS.maps} térkép lehet egy szobában.`);
      for (const id of fresh) room.world.maps.push({ id: newId(4), name: cleanStr(atlasMapById(room, id)!.name, 60, 'Térkép'), file: null, shared: false, pins: [], atlasId: id });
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
      const missing = scene.encounters.filter((e) => !catalogOf(room.rulesetId).monsters.some((m) => m.id === e.monsterId));
      if (missing.length) throw new UserError(`Hiányzik a bestiaryból: ${missing.map((e) => e.monsterId).join(', ')}`);
      // a scene with its own battle map: the party is taken there first (nothing happens if they already stand on it)
      const sceneMap = scene.atlasMapId ? atlasMapById(room, scene.atlasMapId) : null;
      if (sceneMap?.kind === 'battle' && !(b.background?.atlas && b.background.mapId === sceneMap.id)) travel(room, sceneMap.id, false);
      for (const e of scene.encounters) spawnMonsters(room, e.monsterId, e.count, e.hidden, false, scene.at);
      return;
    }

    case 'awardLoot': {
      ensureDm(actor);
      const scene = room.adventure.scenes.find((s) => s.id === msg.sceneId);
      const loot = scene?.loot.find((l) => l.id === msg.lootId);
      if (!scene || !loot) throw new UserError('Nincs ilyen zsákmány.');
      if (loot.awardedTo) throw new UserError('Ezt a zsákmányt már odaadtad.');
      const c = book.get(msg.characterId);
      if (!c || !attachedIds(room).has(c.id)) throw new UserError('Nincs ilyen karakter a kalandban.');
      const same = c.equipment.find((e) => e.name === loot.name && e.kind === loot.kind && e.ac === loot.ac);
      if (same) same.qty = Math.min(9999, same.qty + loot.qty);
      else if (c.equipment.length >= 80) throw new UserError('A karakter felszerelés-listája megtelt.');
      else {
        c.equipment.push({
          id: newId(3),
          name: loot.name,
          qty: loot.qty,
          kind: loot.kind,
          equipped: false,
          ac: loot.ac,
          dexCap: loot.dexCap,
          ...(loot.itemId ? { itemId: loot.itemId } : {}),
        });
      }
      loot.awardedTo = c.id;
      book.put(c); // the character is shared across adventures: the new item is there everywhere
      // Armor/shield may change AC only once worn, but the sheet stays the source of truth: re-sync the token anyway.
      refreshCharacterTokens(room, c);
      addLog(room, `💰 ${c.name} megkapta: ${loot.qty > 1 ? `${loot.qty}× ` : ''}${loot.name}`);
      return;
    }

    case 'attachCharacter': {
      if (actor.role !== 'player' || !actor.playerId) throw new UserError('Karaktert a játékosok hoznak a kalandba.');
      const c = book.get(String(msg.characterId));
      if (!c || c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      if (c.rulesetId !== room.rulesetId)
        throw new UserError(`Ez a karakter másik szabálykönyvhöz készült (${getRuleset(c.rulesetId).name}).`);
      const list = (room.attached[actor.playerId] ??= []);
      if (list.includes(c.id)) return;
      if (list.length >= 3) throw new UserError('Egy kalandba legfeljebb 3 karaktert hozhatsz.');
      list.push(c.id);
      addLog(room, `📜 ${c.name} csatlakozott a kalandhoz.`);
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
      const c = book.get(String(input.id));
      if (!c) throw new UserError('Új karaktert a fiókodban (Karaktereim) hozhatsz létre.');
      if (!attachedIds(room).has(c.id)) throw new UserError('Ez a karakter nincs a kalandban.');
      if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      // Ownership and rulebook never change here; the sheet is shared with the owner's other adventures.
      const saved = sanitizeCharacter(input, catalogOf(c.rulesetId), { id: c.id, ownerId: c.ownerId, rulesetId: c.rulesetId, portrait: c.portrait }, () => newId(3));
      book.put(saved);
      refreshCharacterTokens(room, saved);
      return;
    }

    case 'spawnCharacter': {
      const c = book.get(String(msg.id));
      if (!c || !attachedIds(room).has(c.id)) throw new UserError('Ez a karakter nincs a kalandban.');
      if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      let token = b.tokens.find((t) => t.characterId === c.id);
      // The starter token created when a player joins is adopted instead of creating a duplicate.
      token ??= c.ownerId
        ? b.tokens.find((t) => t.kind === 'pc' && t.ownerId === c.ownerId && !t.characterId)
        : undefined;
      if (token) {
        token.characterId = c.id;
        syncTokenFromCharacter(token, c);
        addLog(room, `📜 ${c.name} tokenje frissítve a karakterlapból.`);
        return;
      }
      const spot = freeSpot(room);
      if (!spot) throw new UserError('Nincs szabad hely a pályán.');
      const d = deriveStats(c, catalogOf(c.rulesetId));
      b.tokens.push(
        makeToken(room, {
          name: c.name,
          kind: 'pc',
          ownerId: c.ownerId,
          characterId: c.id,
          ...(c.portrait ? { portrait: c.portrait } : {}),
          q: spot.q,
          r: spot.r,
          hp: d.maxHp,
          maxHp: d.maxHp,
          ac: d.ac,
          speed: d.speed,
          initBonus: d.initiative,
          color: PALETTE[b.tokens.filter((t) => t.kind === 'pc').length % PALETTE.length],
        }),
      );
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
export function addMap(room: Room, name: string, file: string): WorldMap {
  if (room.world.maps.length >= WORLD_LIMITS.maps) throw new UserError('Legfeljebb 12 térkép lehet egy szobában.');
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
  const m = catalogOf(room.rulesetId).monsters.find((x) => x.id === monsterId);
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
function syncTokenFromCharacter(t: Token, c: Character): void {
  const d = deriveStats(c, catalogOf(c.rulesetId));
  t.name = c.name;
  if (c.portrait) t.portrait = c.portrait;
  else delete t.portrait;
  t.maxHp = d.maxHp;
  t.hp = Math.min(t.hp, d.maxHp);
  t.ac = d.ac;
  t.speed = d.speed;
  t.initBonus = d.initiative;
}

function applyPatch(room: Room, t: Token, p: TokenPatch, isDm: boolean): void {
  const ruleset = getRuleset(room.rulesetId);
  if (p.hp !== undefined) {
    const before = t.hp;
    t.hp = clampInt(p.hp, 0, 9999, t.hp);
    if (t.hp !== before) {
      const delta = t.hp - before;
      addLog(room, `${delta < 0 ? '💥' : '💚'} ${publicName(t)}: ${delta > 0 ? '+' : ''}${delta} HP`, t.kind === 'npc');
      if (before > 0 && t.hp === 0) fallToZero(room, t, 0);
      else if (before === 0 && t.hp > 0) wakeUp(room, t);
    }
  }
  if (p.maxHp !== undefined) {
    t.maxHp = clampInt(p.maxHp, 1, 9999, t.maxHp);
    if (t.hp > t.maxHp) t.hp = t.maxHp;
  }
  if (p.ac !== undefined) t.ac = clampInt(p.ac, 0, 50, t.ac);
  if (p.initBonus !== undefined) t.initBonus = clampInt(p.initBonus, -10, 30, t.initBonus);
  if (p.initiative !== undefined) t.initiative = p.initiative === null ? null : clampInt(p.initiative, -20, 60, 0);
  if (!isDm) return; // players: only hp/maxHp/ac/initiative of their own token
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
    t.conditions = [...new Set(p.conditions.filter((c): c is string => typeof c === 'string' && valid.has(c)))];
  }
  if (p.conditionTurns !== undefined || Array.isArray(p.conditions)) {
    // timers only for conditions the token has; a condition that was removed loses its timer
    const turns = cleanConditionTurns(p.conditionTurns !== undefined ? p.conditionTurns : t.conditionTurns, t.conditions);
    if (Object.keys(turns).length) t.conditionTurns = turns;
    else delete t.conditionTurns;
  }
}

// ---------- attacks ----------

/** Dice for attacks come from the roller's 3D dice; tests (and nothing else) swap the random source. */
let attackRng: () => number = Math.random;
export const setAttackRng = (f: () => number) => (attackRng = f);

/** What a token can attack with: a bestiary entry's attack actions, a character's weapons; nothing for a plain token (use a hand-typed attack). */
export function attackOptionsFor(room: Room, t: Token): AttackOption[] {
  const cat = catalogOf(room.rulesetId);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) return monsterAttacks(m.actions);
  }
  if (t.characterId) {
    const c = book.get(t.characterId);
    if (c) return characterAttacks(c, deriveStats(c, cat), cat.items);
  }
  return [];
}

/** The attack list of one token, for the DM and for the token's owner (the REST endpoint behind the attack panel). */
export function attackOptionsForActor(room: Room, actor: Actor, tokenId: string): AttackOption[] {
  const t = findToken(room, tokenId);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  return attackOptionsFor(room, t);
}

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

function doAttack(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'attack' }>): void {
  const b = room.battle;
  const att = findToken(room, msg.attackerId);
  const tgt = findToken(room, msg.targetId);
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  if (tgt.dead) throw new UserError(`${tgt.name} már halott.`);
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  // in combat an attack is the Attack action (the first one; Multiattack / Extra Attack give more), or a reaction out of turn
  const ownTurn = b.combat.active && b.combat.turnTokenId === att.id;
  const asReaction = b.combat.active && !ownTurn && !!msg.reaction;
  if (actor.role !== 'dm') {
    if (att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== att.id && !msg.reaction) throw new UserError('Nem a te köröd. (Lehetőségi támadásnál jelöld a reakciót.)');
    const stuck = att.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${att.name} most nem tud támadni (${condName(stuck)}).`);
    if (asReaction && att.reactionUsed) throw new UserError('A reakciód már elhasználtad.');
    if (ownTurn && !att.attacksLeft && att.actionUsed) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    // what a player cannot see, they cannot target: hidden tokens, and (with fog of war) what is out of sight
    if (tgt.hidden || (fogEnabled(b) && !openCells(room, sightFrom(room, heroCells(room))).has(hexKey(tgt.q, tgt.r)))) throw new UserError('Nem látod a célpontot.');
  }

  // the attack: one of the token's own, or a hand-typed one
  let opt: AttackOption;
  if (msg.custom) {
    const c = msg.custom;
    const damage = parseDamageExpr(String(c.damage ?? ''), String(c.type ?? ''));
    if (!damage) throw new UserError('Érvénytelen sebzés (pl. 1d8+3).');
    const bonus = clampInt(c.bonus, -ATTACK_LIMITS.bonus, ATTACK_LIMITS.bonus, 0);
    opt = { id: 'custom', name: cleanStr(c.name, ATTACK_LIMITS.name, 'Támadás'), bonus, damage: [damage], reach: clampInt(c.rangeFt, 5, 600, 5), range: null, source: 'custom' };
  } else {
    const found = attackOptionsFor(room, att).find((o) => o.id === msg.attackId);
    if (!found) throw new UserError('Ennek a tokennek nincs ilyen támadása.');
    opt = found;
  }

  // reach: melee within the reach, else the ranged use (disadvantage beyond its normal range)
  const ft = distance({ q: att.q, r: att.r }, { q: tgt.q, r: tgt.r }) * feetPerHex(room);
  let melee = false;
  let farShot = false;
  if (opt.reach !== null && ft <= opt.reach) melee = true;
  else if (opt.range && ft <= opt.range[1]) farShot = ft > opt.range[0];
  else throw new UserError(`Túl messze van (${ft} láb, a támadás ${opt.range ? `max ${opt.range[1]}` : `hatótávja ${opt.reach ?? 0}`} láb).`);

  const mods = attackModifiers(att.helpedBy ? [...att.conditions, 'helped'] : att.conditions, tgt.dodging ? [...tgt.conditions, 'dodging'] : tgt.conditions, ft, melee);
  const why = (ids: string[]) => ids.map(condName);
  const dis = [...why(mods.dis), ...(farShot ? ['nagy távolság'] : [])];
  const adv = why(mods.adv);
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';
  const mode = combineMode({ ...mods, dis: farShot ? [...mods.dis, 'far'] : mods.dis }, manual);

  // the roller's dice are used when they fit this attack (the right number of dice); values out of range are refused
  const wantD20 = mode === 'normal' ? 1 : 2;
  const d20In = Array.isArray(msg.d20) && msg.d20.length === wantD20 ? msg.d20 : undefined;
  const fits =
    Array.isArray(msg.dmg) &&
    msg.dmg.length === opt.damage.length &&
    opt.damage.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  let dice: { d20?: number[]; dmg?: number[][] };
  try {
    dice = checkAttackDice({ mode, damage: opt.damage, d20: d20In, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  // the turn's economy is spent now that the attack is certain to happen
  if (att.helpedBy) delete att.helpedBy; // the Help is used up by this attack
  if (ownTurn) {
    if (att.attacksLeft) {
      att.attacksLeft -= 1;
      if (att.attacksLeft <= 0) delete att.attacksLeft;
    } else {
      att.actionUsed = true;
      const more = attacksPerAction(room, att) - 1;
      if (more > 0) att.attacksLeft = more;
    }
  } else if (asReaction) att.reactionUsed = true;
  const res = resolveAttack({ bonus: opt.bonus, ac: tgt.ac, mode, damage: opt.damage, ...dice, autoCrit: mods.autoCrit, rng: attackRng });

  // the damage
  const h = res.hit ? hurt(tgt, res.total) : { before: tgt.hp, dropped: false, downHit: false };
  const before = h.before;

  // the log: the table sees what happened (the target's AC only when it is a hero's), the DM also the numbers behind it
  const A = publicName(att);
  const T = publicName(tgt);
  const secret = att.hidden || tgt.hidden;
  const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
  const shown = `⚔ ${A} → ${T} (${opt.name}): ${describeToHit(res)}${tgt.kind === 'pc' ? ` vs AC ${tgt.ac}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`;
  addLog(room, shown, secret);
  const notes = [...(mode === 'adv' || adv.length ? [`előny: ${adv.join(', ') || 'kézi'}`] : []), ...(mode === 'dis' || dis.length ? [`hátrány: ${dis.join(', ') || 'kézi'}`] : [])];
  if (mode === 'normal' && (adv.length || dis.length)) notes.push('előny és hátrány kiolvassa egymást');
  addLog(room, `   ↳ AC ${tgt.ac}${notes.length ? `; ${notes.join('; ')}` : ''}${res.hit ? `; ${T}: ${before} → ${tgt.hp}/${tgt.maxHp} HP` : ''}`, true);
  if (res.hit) afterHurt(room, tgt, h, res.total, res.crit);

  // the DM is told (a notification), like any throw of the table's dice
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Támadás: ${opt.name} → ${T}`,
    text: `${describeToHit(res)} – ${verdict}${res.hit ? `, ${res.total} sebzés` : ''}`,
    total: res.hit ? res.total : 0,
    secret,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

function advanceTurn(room: Room, currentId: string | null): void {
  const b = room.battle;
  // the turn that ends: the token's timed conditions count down
  const leaving = currentId ? b.tokens.find((t) => t.id === currentId) : undefined;
  if (leaving) tickConditionTimers(room, leaving);
  const order = initiativeOrder(b.tokens);
  if (!order.length) {
    b.combat = { active: false, round: 0, turnTokenId: null };
    return;
  }
  const idx = currentId ? order.findIndex((t) => t.id === currentId) : -1;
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
  const t = order[next];
  b.combat.turnTokenId = t.id;
  resetMovement(room, t.id);
  resetEconomy(t);
  for (const o of b.tokens) if (o.helpedBy === t.id) delete o.helpedBy; // the Help lasts until the helper's next turn
  addLog(room, `▶ ${b.combat.round}. kör – ${publicName(t)} jön.`);
  announceDying(room, t);
}

// ---------- damage in general: HP, the dying state, concentration ----------

/** Take HP off a token; says what happened (it dropped to 0, or was hit while already down). */
function hurt(t: Token, total: number): { before: number; dropped: boolean; downHit: boolean } {
  const before = t.hp;
  t.hp = Math.max(0, before - total);
  return { before, dropped: before > 0 && t.hp === 0, downHit: before === 0 };
}

/** What follows damage: falling (or the death saves of a downed hero), and the Constitution save that keeps a spell going. */
function afterHurt(room: Room, t: Token, h: { before: number; dropped: boolean; downHit: boolean }, total: number, crit: boolean): void {
  if (h.dropped) {
    fallToZero(room, t, total - h.before);
    breakConcentration(room, t, 'elesett');
  } else if (h.downHit) damageWhileDown(room, t, total, crit);
  else if (total > 0) concentrationCheck(room, t, total);
}

function breakConcentration(room: Room, t: Token, why: string): void {
  if (!t.conditions.includes('concentrating') && !t.concentration) return;
  const spell = t.concentration;
  t.conditions = t.conditions.filter((c) => c !== 'concentrating');
  if (t.conditionTurns) {
    delete t.conditionTurns.concentrating;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  delete t.concentration;
  addLog(room, `🧠 ${publicName(t)} elvesztette a koncentrációját${spell ? ` (${spell})` : ''}: ${why}.`, t.hidden);
}

/** The saving throw bonus of a token: the sheet's for a hero, the statblock's for a monster, 0 for a plain token. */
function saveBonusOf(room: Room, t: Token, ability: Ability): number {
  const cat = catalogOf(room.rulesetId);
  if (t.characterId) {
    const c = book.get(t.characterId);
    if (c) return deriveStats(c, cat).saves[ability].total;
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const named = m.saves.map((s) => /^(\w+)\s*([+-]\d+)/.exec(s)).find((x) => x && x[1].toLowerCase().startsWith(ability));
      return named ? Number(named[2]) : abilityMod(m, ability);
    }
  }
  return 0;
}

const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);

/** A concentrating token is hurt: a Constitution save (DC 10 or half the damage) keeps the spell going. */
function concentrationCheck(room: Room, t: Token, damage: number): void {
  if (!t.conditions.includes('concentrating')) return;
  const dc = Math.max(10, Math.floor(damage / 2));
  const bonus = saveBonusOf(room, t, 'con');
  const d20 = 1 + Math.floor(attackRng() * 20);
  const text = `Constitution mentő: d20 [${d20}] ${signed(bonus)} = ${d20 + bonus} vs DC ${dc}`;
  if (d20 + bonus >= dc) addLog(room, `🧠 ${publicName(t)} megtartja a koncentrációját (${text}).`, t.hidden);
  else breakConcentration(room, t, text);
}

// ---------- spells ----------

interface CasterInfo {
  kind: 'pc' | 'monster' | 'plain';
  attackBonus: number;
  saveDc: number;
  /** The spellcasting ability modifier (healing adds it). */
  mod: number;
  /** The caster's level (cantrips grow with it). */
  level: number;
  /** Spell slots by spell level; known spells (null = any). */
  slots: number[];
  known: Set<string> | null;
}

function casterInfo(room: Room, t: Token): CasterInfo {
  const cat = catalogOf(room.rulesetId);
  if (t.characterId) {
    const c = book.get(t.characterId);
    if (c) {
      const d = deriveStats(c, cat);
      const best = Math.max(d.mods.int, d.mods.wis, d.mods.cha);
      const mod = d.cls?.spellcasting ? d.mods[d.cls.spellcasting] : best;
      return { kind: 'pc', attackBonus: d.spellAttack ?? d.proficiency + mod, saveDc: d.spellSaveDc ?? 8 + d.proficiency + mod, mod, level: c.level, slots: d.spellSlots, known: new Set(c.spells ?? []) };
    }
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const mod = Math.max(abilityMod(m, 'int'), abilityMod(m, 'wis'), abilityMod(m, 'cha'));
      const prof = crProficiency(m.crNum);
      return { kind: 'monster', attackBonus: prof + mod, saveDc: 8 + prof + mod, mod, level: Math.max(1, Math.round(m.crNum)), slots: Array(9).fill(0), known: null };
    }
  }
  return { kind: 'plain', attackBonus: 5, saveDc: 13, mod: 3, level: 5, slots: Array(9).fill(0), known: null };
}

/** The range of a spell in feet from its text ("60 láb", "Érintés", "Önmaga (30 láb sugarú)"); null when it is not a distance. */
function spellRangeFeet(range: string): number | null {
  if (/^Érintés/i.test(range)) return 5;
  const m = /(\d+)\s*láb/.exec(range);
  return m ? Number(m[1]) : null;
}

function doCast(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'cast' }>): void {
  const b = room.battle;
  const cat = catalogOf(room.rulesetId);
  const caster = findToken(room, msg.casterId);
  const spell = cat.spells.find((s) => s.id === msg.spellId);
  if (!spell) throw new UserError('Nincs ilyen varázslat a katalógusban.');
  const isDm = actor.role === 'dm';
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  if (!isDm) {
    if (caster.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    const stuck = caster.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${caster.name} most nem tud varázsolni (${condName(stuck)}).`);
  }
  const info = casterInfo(room, caster);
  if (!isDm && info.kind !== 'pc') throw new UserError('Karakterlap nélkül csak a DM varázsolhat a nevedben.');
  if (!isDm && !info.known?.has(spell.id)) throw new UserError('Ezt a varázslatot nem ismered (a karakterlapodon felvehetsz újat).');

  // the slot: a cantrip needs none, a spell its own level or higher; monsters and plain tokens cast for free
  const slot = spell.level === 0 ? 0 : clampInt(msg.slot ?? spell.level, spell.level, 9, spell.level);
  const free = info.kind !== 'pc' || spell.level === 0 || (isDm && !!msg.free);
  if (!free && (info.slots[slot - 1] ?? 0) - (caster.slotsUsed?.[slot - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${slot}. szintű varázshelyed.`);

  // the turn: the action, bonus action or reaction the spell takes
  const combat = b.combat.active;
  const ownTurn = combat && b.combat.turnTokenId === caster.id;
  if (combat && !isDm) {
    if (spell.castingTime === 'longer') throw new UserError('Ezt a varázslatot csak harcon kívül lehet elmondani.');
    if (spell.castingTime === 'reaction') {
      if (caster.reactionUsed) throw new UserError('A reakciót már elhasználtad.');
    } else {
      if (!ownTurn) throw new UserError('Nem a te köröd.');
      if (spell.castingTime === 'bonus' ? caster.bonusUsed : caster.actionUsed) throw new UserError(spell.castingTime === 'bonus' ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
    }
  }

  // the targets: one by one (seen, alive, in range) or, for an area spell, whoever stands in the template
  const feet = feetPerHex(room);
  const reachFt = spellRangeFeet(spell.range);
  const needsTarget = !!(spell.attack || spell.save || spell.damage || spell.heal);
  const from = { q: caster.q, r: caster.r };
  let areaHexes: { q: number; r: number }[] | null = null;
  let targets: Token[];
  const area = spell.area;
  // a sphere / aura from yourself needs no aim; every other area wants a cell (otherwise the old way: the targets are picked by hand)
  const aim = area && msg.aim && Number.isFinite(msg.aim.q) && Number.isFinite(msg.aim.r) ? { q: Math.round(msg.aim.q), r: Math.round(msg.aim.r) } : area && area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape) ? from : null;
  if (area && aim) {
    if (!inBounds(b.cols, b.rows, aim.q, aim.r)) throw new UserError('A célpont a pályán kívül van.');
    if (area.origin === 'point') {
      const d = distance(from, aim) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`A célpont túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    } else if (!['sphere', 'emanation', 'cylinder'].includes(area.shape) && aim.q === from.q && aim.r === from.r) throw new UserError('Jelöld ki, merre irányítod (' + describeArea(area) + ').');
    areaHexes = areaCells(area, from, aim, feet, { cols: b.cols, rows: b.rows });
    const covered = new Set(areaHexes.map((h) => hexKey(h.q, h.r)));
    const spared = new Set((msg.exclude ?? []).map(String));
    // everyone in the area is hit, hidden or not, seen or not; the dead are not
    targets = b.tokens.filter((t) => !t.dead && covered.has(hexKey(t.q, t.r)) && !spared.has(t.id) && (t.id !== caster.id || area.origin === 'point')).slice(0, 40);
  } else {
    const ids = [...new Set((msg.targetIds ?? []).map(String))].slice(0, 12);
    targets = ids.map((id) => findToken(room, id));
    if (needsTarget && !targets.length) throw new UserError(area ? `Jelöld ki a területet a térképen (${describeArea(area)}).` : 'Válassz célpontot.');
    const visible = !isDm && fogEnabled(b) ? openCells(room, sightFrom(room, heroCells(room))) : null;
    for (const t of targets) {
      if (t.dead) throw new UserError(`${t.name} már halott.`);
      if (!isDm && t.id !== caster.id && (t.hidden || (visible && !visible.has(hexKey(t.q, t.r))))) throw new UserError('Nem látod a célpontot.');
      const d = distance(from, { q: t.q, r: t.r }) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`${t.name} túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    }
  }

  // the dice: damage (or healing) dice of this cast; the roller's own 3D dice are used when they fit
  const mod = info.mod;
  const healDice = spell.heal ? spellHealDice(spell, slot) : null;
  const parts: DamagePart[] = healDice ? [{ dice: healDice, flat: spell.heal!.addMod ? mod : 0, type: 'gyógyítás' }] : spellDamage(spell, slot, info.level);
  const fits = Array.isArray(msg.dmg) && msg.dmg.length === parts.length && parts.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';

  // the roller's dice are checked before anything is spent (a refused cast changes nothing)
  let firstDice: { d20?: number[]; dmg?: number[][] } = {};
  try {
    if (spell.attack && targets[0]) {
      const t0 = targets[0];
      const ft0 = distance({ q: caster.q, r: caster.r }, { q: t0.q, r: t0.r }) * feet;
      const mode0 = combineMode(attackModifiers(caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions, t0.dodging ? [...t0.conditions, 'dodging'] : t0.conditions, ft0, spell.attack === 'melee'), manual);
      firstDice = checkAttackDice({ mode: mode0, damage: parts, d20: Array.isArray(msg.d20) && msg.d20.length === (mode0 === 'normal' ? 1 : 2) ? msg.d20 : undefined, dmg: fits ? msg.dmg : undefined });
    } else if (parts.length) firstDice = checkAttackDice({ mode: 'normal', damage: parts, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }

  // from here on nothing fails: the economy and the slot are spent
  if (combat) {
    if (spell.castingTime === 'reaction') caster.reactionUsed = true;
    else if (spell.castingTime === 'bonus') caster.bonusUsed = true;
    else if (spell.castingTime === 'action') {
      caster.actionUsed = true;
      delete caster.attacksLeft;
    }
  }
  if (!free) {
    caster.slotsUsed ??= Array(9).fill(0);
    caster.slotsUsed[slot - 1] += 1;
  }
  const A = publicName(caster);
  const secretOf = (t?: Token) => caster.hidden || !!t?.hidden;
  const upcast = slot > spell.level ? ` (${slot}. szintű hellyel)` : '';
  addLog(room, `✨ ${A} varázsol: ${spell.name}${upcast}${areaHexes ? ` (${describeArea(area!)})` : ''}${targets.length ? ` → ${targets.map(publicName).join(', ')}` : areaHexes ? ' – senkit nem ér el' : ''}`, caster.hidden);
  const summary: string[] = [];
  let dealt = 0;

  const inflictOn = (t: Token, total: number, crit: boolean): { before: number } => {
    const h = hurt(t, total);
    afterHurt(room, t, h, total, crit);
    return { before: h.before };
  };
  const applyConditions = (t: Token): void => {
    for (const c of spell.conditions ?? []) {
      if (!ruleset.conditions.some((x) => x.id === c)) continue;
      if (!t.conditions.includes(c)) t.conditions.push(c);
      if (spell.conditionRounds) (t.conditionTurns ??= {})[c] = spell.conditionRounds;
      addLog(room, `   ↳ ${publicName(t)}: ${condName(c)}${spell.conditionRounds ? ` (${spell.conditionRounds} kör)` : ''}`, secretOf(t));
    }
  };

  if (spell.attack) {
    // a spell attack roll against each target's AC (the first with the roller's dice)
    targets.forEach((t, i) => {
      const ft = distance({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }) * feet;
      const mods = attackModifiers(caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions, t.dodging ? [...t.conditions, 'dodging'] : t.conditions, ft, spell.attack === 'melee');
      const mode = combineMode(mods, manual);
      const dice = i === 0 ? firstDice : {};
      const bonus = isDm && Number.isFinite(msg.attackBonus) ? Math.round(Number(msg.attackBonus)) : info.attackBonus;
      const res = resolveAttack({ bonus, ac: t.ac, mode, damage: parts, ...dice, autoCrit: mods.autoCrit, rng: attackRng });
      if (caster.helpedBy && i === 0) delete caster.helpedBy;
      const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
      const h = res.hit ? hurt(t, res.total) : { before: t.hp, dropped: false, downHit: false };
      addLog(room, `⚔ ${A} → ${publicName(t)} (${spell.name}): ${describeToHit(res)}${t.kind === 'pc' ? ` vs AC ${t.ac}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`, secretOf(t));
      addLog(room, `   ↳ AC ${t.ac}${res.hit ? `; ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP` : ''}`, true);
      if (res.hit) {
        afterHurt(room, t, h, res.total, res.crit);
        applyConditions(t);
        dealt += res.total;
      }
      summary.push(`${publicName(t)}: ${verdict}${res.hit ? ` (${res.total})` : ''}`);
    });
  } else if (spell.save) {
    // one damage roll for everybody; every target makes its own saving throw
    const rolled = parts.length ? rollDamage(parts, firstDice.dmg, attackRng) : { damage: [] as ReturnType<typeof rollDamage>['damage'], total: 0 };
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    if (rolled.total) addLog(room, `   ↳ ${describeParts(rolled.damage)} (a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc})`, caster.hidden);
    for (const t of targets) {
      const bonus = saveBonusOf(room, t, spell.save.ability);
      const d20 = 1 + Math.floor(attackRng() * 20);
      const ok = d20 + bonus >= dc;
      const total = ok ? (spell.save.half ? Math.floor(rolled.total / 2) : 0) : rolled.total;
      const line = `✨ ${publicName(t)}: ${spell.save.ability.toUpperCase()} mentő d20 [${d20}] ${signed(bonus)} = ${d20 + bonus} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}`;
      if (total > 0) {
        const h = inflictOn(t, total, false);
        addLog(room, `${line}, ${total} sebzés${ok ? ' (a fele)' : ''}`, secretOf(t));
        addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
        dealt += total;
      } else addLog(room, line, secretOf(t));
      if (!ok) applyConditions(t);
      summary.push(`${publicName(t)}: ${ok ? 'sikeres mentő' : 'sikertelen mentő'}${total ? ` (${total})` : ''}`);
    }
  } else if (spell.heal) {
    const rolled = rollDamage(parts, firstDice.dmg, attackRng);
    for (const t of targets) {
      const before = t.hp;
      t.hp = Math.min(t.maxHp, t.hp + rolled.total);
      if (before === 0 && t.hp > 0) wakeUp(room, t);
      addLog(room, `💚 ${publicName(t)}: +${t.hp - before} HP (${describeParts(rolled.damage)})`, secretOf(t));
      summary.push(`${publicName(t)}: +${t.hp - before} HP`);
      dealt += t.hp - before;
    }
  } else if (spell.damage) {
    // damage without a roll or a save (Magic Missile): it just hits
    for (const t of targets) {
      const rolled = rollDamage(parts, t === targets[0] ? firstDice.dmg : undefined, attackRng);
      const h = inflictOn(t, rolled.total, false);
      addLog(room, `✨ ${publicName(t)}: ${rolled.total} sebzés (${describeParts(rolled.damage)})`, secretOf(t));
      addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
      applyConditions(t);
      dealt += rolled.total;
      summary.push(`${publicName(t)}: ${rolled.total}`);
    }
  } else {
    // a spell with no numbers (a buff, a utility, a condition): the text is the rule; a listed condition lands on the targets
    for (const t of targets) applyConditions(t);
  }

  // concentration: a new spell ends the old one
  if (spell.concentration) {
    if (caster.conditions.includes('concentrating')) breakConcentration(room, caster, `új varázslat: ${spell.name}`);
    if (!caster.conditions.includes('concentrating')) caster.conditions.push('concentrating');
    caster.concentration = spell.name;
    addLog(room, `🧠 ${A} koncentrál: ${spell.name}.`, caster.hidden);
  }

  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: isDm ? null : actor.playerId,
    who: isDm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Varázslat: ${spell.name}${upcast}`,
    text: summary.length ? summary.join('; ') : 'elvarázsolva',
    total: dealt,
    secret: caster.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

/** "8d6 [3, 5, 2, 6, 1, 4, 4, 6] fire" for the log. */
function describeParts(parts: { part: DamagePart; values: number[]; extra: number[] }[]): string {
  return parts.map((d) => `${d.part.dice ? `${d.part.dice} [${d.values.join(', ')}]` : ''}${d.part.flat ? ` ${signed(d.part.flat)}` : ''}${d.part.type ? ` ${d.part.type}` : ''}`.trim()).join(' + ');
}

// ---------- the economy of a turn: action, bonus action, reaction, movement ----------

/** A new turn (or a new combat): the token's action, bonus action, reaction and the turn's states start over. */
function resetEconomy(t: Token): void {
  delete t.actionUsed;
  delete t.bonusUsed;
  delete t.reactionUsed;
  delete t.dashes;
  delete t.attacksLeft;
  delete t.dodging;
  delete t.disengaged;
}

/** Attacks one Attack action gives: a monster's Multiattack, a martial hero's Extra Attack. */
function attacksPerAction(room: Room, t: Token): number {
  const cat = catalogOf(room.rulesetId);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) return multiattackCount(m.actions);
  }
  if (t.characterId) {
    const c = book.get(t.characterId);
    if (c) return heroAttacksPerAction(c.classId, c.level);
  }
  return 1;
}

/** A token leaves the reach of enemies (5 ft) without Disengage: the table is told who may take an opportunity attack (a reaction). */
function warnOpportunity(room: Room, t: Token, from: { q: number; r: number }): void {
  const b = room.battle;
  if (!b.combat.active || b.combat.turnTokenId !== t.id || t.disengaged) return;
  const ft = feetPerHex(room);
  const who = b.tokens.filter(
    (e) =>
      e.kind !== t.kind &&
      !e.dead &&
      e.hp > 0 &&
      !e.reactionUsed &&
      !e.conditions.some((c) => CANNOT_ACT.includes(c)) &&
      distance({ q: e.q, r: e.r }, from) * ft <= 5 &&
      distance({ q: e.q, r: e.r }, { q: t.q, r: t.r }) * ft > 5,
  );
  if (who.length) addLog(room, `⚠ ${publicName(t)} elhagyta ${who.map(publicName).join(', ')} hatókörét: lehetőségi támadás (reakció)!`, t.hidden);
}

const TURN_ACTION_TEXT: Record<string, string> = {
  hide: '🫥 elbújik (Hide)',
  ready: '⏳ vár egy eseményre (Ready)',
  action: '✋ akciót használ',
};

function doTurnAction(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'turnAction' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!b.combat.active) throw new UserError('A cselekvéseket csak harcban követjük.');
  const strict = actor.role !== 'dm'; // the DM may bend the economy; a player may not
  const name = publicName(t);
  const note = cleanStr(msg.note, 80);
  const tail = note ? `: ${note}` : '';
  const ownTurn = b.combat.turnTokenId === t.id;

  if (msg.kind === 'refund') {
    const which = msg.which;
    if (which !== 'action' && which !== 'bonus' && which !== 'reaction') throw new UserError('Mit adjak vissza?');
    if (which === 'action') {
      delete t.actionUsed;
      delete t.attacksLeft;
    } else if (which === 'bonus') delete t.bonusUsed;
    else delete t.reactionUsed;
    addLog(room, `↺ ${name}: a(z) ${which === 'action' ? 'akció' : which === 'bonus' ? 'bónusz cselekvés' : 'reakció'} visszaadva.`, t.hidden);
    return;
  }
  if (msg.kind === 'reaction') {
    if (t.reactionUsed && strict) throw new UserError('A reakciód már elhasználtad.');
    t.reactionUsed = true;
    addLog(room, `↩ ${name} reakciót használt${tail}`, t.hidden);
    return;
  }
  if (strict && !ownTurn) throw new UserError('Nem a te köröd.');
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck) throw new UserError(`${t.name} most nem cselekedhet (${getRuleset(room.rulesetId).conditions.find((c) => c.id === stuck)?.name ?? stuck}).`);
  if (msg.kind === 'bonus') {
    if (t.bonusUsed && strict) throw new UserError('A bónusz cselekvésed már elhasználtad.');
    t.bonusUsed = true;
    addLog(room, `➕ ${name} bónusz cselekvést használt${tail}`, t.hidden);
    return;
  }

  // everything else is the action of the turn
  let ally: Token | undefined;
  if (msg.kind === 'help') {
    ally = b.tokens.find((o) => o.id === msg.targetId && o.id !== t.id && o.kind === t.kind && !o.dead);
    if (!ally) throw new UserError('Válassz egy szövetségest, akit segítesz.');
  }
  if (t.actionUsed && strict) throw new UserError('Az akciód már elhasználtad ebben a körben.');
  t.actionUsed = true;
  delete t.attacksLeft; // a started Attack action is over
  switch (msg.kind) {
    case 'dash':
      t.dashes = (t.dashes ?? 0) + 1;
      addLog(room, `🏃 ${name} rohan: még ${t.speed} láb mozgás.`, t.hidden);
      break;
    case 'disengage':
      t.disengaged = true;
      addLog(room, `🛡 ${name} kitér (Disengage): mozgása nem von lehetőségi támadást.`, t.hidden);
      break;
    case 'dodge':
      t.dodging = true;
      addLog(room, `🌀 ${name} védekezik (Dodge): a támadások ellene hátránnyal mennek a következő köréig.`, t.hidden);
      break;
    case 'help':
      ally!.helpedBy = t.id;
      addLog(room, `🤝 ${name} segít ${publicName(ally!)}-nak: a következő támadása előnnyel megy.`, t.hidden);
      break;
    case 'hide':
    case 'ready':
    case 'action':
      addLog(room, `${name} ${TURN_ACTION_TEXT[msg.kind]}${tail}`, t.hidden);
      break;
    default:
      throw new UserError('Ismeretlen cselekvés.');
  }
}

// ---------- dying, death saves, timed conditions ----------

const IMMOBILE = ['paralyzed', 'petrified', 'stunned', 'unconscious'];

const conditionName = (room: Room, id: string): string => getRuleset(room.rulesetId).conditions.find((c) => c.id === id)?.name ?? id;

function addCondition(t: Token, id: string): void {
  if (!t.conditions.includes(id)) t.conditions.push(id);
}

/** The token's HP just ran out: a monster dies; a hero goes down (unconscious, death saves), or dies at once when the overflow is at least their maximum HP. */
function fallToZero(room: Room, t: Token, overflow: number): void {
  const name = publicName(t);
  if (t.kind === 'npc') {
    killToken(room, t);
    return;
  }
  if (massiveDamage(overflow, t.maxHp)) {
    killToken(room, t, 'a sebzés megölte egy csapásra');
    return;
  }
  addCondition(t, 'unconscious');
  t.deathSaves = noDeathSaves();
  t.stable = false;
  delete t.deathSaveRound;
  addLog(room, `🩸 ${name} elesett: haldoklik (0 HP). Halálmentők jönnek.`, t.hidden);
}

function killToken(room: Room, t: Token, why = ''): void {
  t.hp = 0;
  t.dead = true;
  t.stable = false;
  if (t.kind === 'pc') {
    addCondition(t, 'unconscious');
    t.deathSaves = { successes: t.deathSaves?.successes ?? 0, failures: 3 };
  }
  addLog(room, `${t.kind === 'pc' ? '☠' : '💀'} ${publicName(t)} ${t.kind === 'pc' ? 'meghalt' : 'elesett'}${why ? ` (${why})` : ''}.`, t.hidden);
}

/** Back above 0 HP: the dying state is over (the saves reset, the token is awake). */
function wakeUp(room: Room, t: Token): void {
  if (!t.dead && !t.deathSaves && !t.stable && !t.conditions.includes('unconscious')) return;
  t.dead = false;
  t.stable = false;
  delete t.deathSaves;
  delete t.deathSaveRound;
  t.conditions = t.conditions.filter((c) => c !== 'unconscious');
  if (t.conditionTurns) {
    delete t.conditionTurns.unconscious;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  addLog(room, `💚 ${publicName(t)} magához tért.`, t.hidden);
}

/** A hit on a hero who is already down: a failed death save (two for a critical hit), massive damage kills. */
function damageWhileDown(room: Room, t: Token, damage: number, crit: boolean): void {
  if (t.kind !== 'pc' || t.dead) return;
  const r = damageAtZero(t.stable ? noDeathSaves() : (t.deathSaves ?? noDeathSaves()), damage, t.maxHp, crit);
  t.stable = false;
  t.deathSaves = r.saves;
  if (r.dead) killToken(room, t, damage >= t.maxHp ? 'a sebzés megölte egy csapásra' : 'három kudarc');
  else addLog(room, `🩸 ${publicName(t)}: a földön ért sebzés ${crit ? 'két kudarc' : 'kudarc'} (${r.saves.failures}/3).`, t.hidden);
}

/** The turn of a downed hero (not stable, not dead) comes: remind the table of the death save. */
function announceDying(room: Room, t: Token): void {
  if (t.kind === 'pc' && t.hp <= 0 && !t.dead && !t.stable) addLog(room, `🩸 ${publicName(t)} haldoklik: halálmentő! (${t.deathSaves?.successes ?? 0}/3 siker, ${t.deathSaves?.failures ?? 0}/3 kudarc)`, t.hidden);
}

/** One of the token's turns is over: its timed conditions count down and the finished ones end. */
function tickConditionTimers(room: Room, t: Token): void {
  if (!t.conditionTurns) return;
  const r = tickConditions(t.conditionTurns, t.conditions);
  t.conditions = r.conditions;
  if (Object.keys(r.turns).length) t.conditionTurns = r.turns;
  else delete t.conditionTurns;
  for (const id of r.expired) addLog(room, `⏳ ${publicName(t)}: ${conditionName(room, id)} véget ért.`, t.hidden);
}

function doDeathSave(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'deathSave' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm') {
    if (t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
  }
  if (t.kind !== 'pc' || t.hp > 0 || t.dead) throw new UserError('Ennek a tokennek nincs halálmentője.');
  if (t.stable) throw new UserError(`${t.name} stabil, nem kell halálmentőt dobnia.`);
  if (b.combat.active && t.deathSaveRound === b.combat.round) throw new UserError('Ebben a körben már dobtál halálmentőt.');
  const given = Number(msg.d20);
  const d20 = Number.isInteger(given) && given >= 1 && given <= 20 ? given : 1 + Math.floor(attackRng() * 20);
  const r = rollDeathSave(t.deathSaves ?? noDeathSaves(), d20);
  const name = publicName(t);
  if (b.combat.active) t.deathSaveRound = b.combat.round;
  t.deathSaves = r.saves;
  let text: string;
  if (r.revived) {
    t.hp = 1;
    text = `természetes 20: feláll 1 HP-val`;
    wakeUp(room, t);
  } else if (r.dead) {
    text = `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} – ${r.saves.failures}/3 kudarc: meghalt`;
    killToken(room, t, 'három kudarc');
  } else if (r.stable) {
    t.stable = true;
    text = `siker – ${r.saves.successes}/3 siker: stabilizálódott`;
    addLog(room, `🩹 ${name} stabilizálódott (0 HP, eszméletlen, de nem hal meg).`, t.hidden);
  } else {
    text = r.kind === 'success' ? `siker (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)` : `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)`;
  }
  addLog(room, `🩸 ${name} halálmentője: d20 [${d20}] – ${text}`, t.hidden);
  room.rollSeq += 1;
  room.rolls.push({ id: room.rollSeq, t: Date.now(), playerId: actor.role === 'dm' ? null : actor.playerId, who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'), purpose: `Halálmentő: ${name}`, text: `d20 [${d20}] – ${text}`, total: d20, secret: t.hidden });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

// ---------- per-client views ----------

function tokenView(t: Token, role: 'dm' | 'player'): TokenView {
  const bloodied = t.hp > 0 && t.hp <= t.maxHp / 2;
  const down = t.hp <= 0;
  if (role === 'dm') return { ...t, bloodied, down };
  // Players never learn which bestiary entry hides behind a token (the DM may have renamed it).
  const { monsterId: _monsterId, ...visible } = t;
  if (t.kind === 'pc') return { ...visible, bloodied, down };
  const { hp: _hp, maxHp: _maxHp, ac: _ac, ...rest } = visible;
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
            return linked.pins.map((p) => ({ id: p.id, x: p.x, y: p.y, kind: p.kind, title: p.title, publicNote: p.note, note: '', revealed: !hidden.has(pinKey(linked.id, p.id)), sceneId: null }));
          })()
        : m.pins.map((p) => ({ ...p }));
      return {
        id: m.id,
        name: m.name,
        shared: m.shared,
        image: mapFileOf(room, m),
        ...(m.atlasId ? { atlasId: m.atlasId, ...(linked ? { atlasKind: linked.kind } : {}) } : {}),
        pins: pins
          .filter((p) => dm || p.revealed)
          .map((p) => (dm ? p : { id: p.id, x: p.x, y: p.y, kind: p.kind, title: p.title, publicNote: p.publicNote })),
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

/** The spell slots of a caster hero (null for everything else): the maximum by spell level. */
function maxSlotsOf(room: Room, t: Token): number[] | null {
  if (t.kind !== 'pc' || !t.characterId) return null;
  const c = book.get(t.characterId);
  if (!c) return null;
  const slots = deriveStats(c, catalogOf(c.rulesetId)).spellSlots;
  return slots.some((n) => n > 0) ? slots : null;
}

/** The public cards of the party: every hero brought into the adventure, with their picture. */
function partyOf(room: Room): PartyMember[] {
  const cat = catalogOf(room.rulesetId);
  const out: PartyMember[] = [];
  for (const [playerId, ids] of Object.entries(room.attached)) {
    for (const id of ids) {
      const c = book.get(id);
      if (!c) continue;
      const token = room.battle.tokens.find((t) => t.characterId === c.id);
      out.push({
        characterId: c.id,
        playerName: room.players[playerId]?.name ?? '',
        name: c.name,
        ...(c.portrait ? { portrait: c.portrait } : {}),
        race: cat.races.find((r) => r.id === c.raceId)?.name ?? '',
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
  const tokens = b.tokens
    .filter((t) => dm || !t.hidden)
    .filter((t) => !hideFromPlayers || t.kind === 'pc' || visible.has(hexKey(t.q, t.r)))
    .map((t) => {
      const v = tokenView(t, actor.role);
      const slots = maxSlotsOf(room, t);
      return slots ? { ...v, slotsMax: slots } : v;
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
  const bgFile = !b.background ? null : b.background.atlas ? atlasImageFile(room, b.background.mapId) : (room.world.maps.find((m) => m.id === b.background!.mapId)?.file ?? null);
  const battle: BattleView = {
    ...battleRest,
    // trailing floor is the default and left out: an empty row costs nothing on the wire (parseTerrainRows reads missing cells as floor)
    terrainRows: terrainToRows(known, b.cols, b.rows).map((l) => l.replace(/\.+$/, '')),
    fog: foggy
      ? { enabled: true, visionFt: b.fog?.visionFt ?? FOG_LIMITS.defaultFt, rows: fogRows(b.cols, b.rows, explored, visible).map((l) => l.replace(/0+$/, '')) } // a missing cell = never seen
      : null,
    backgroundImage: bgFile,
    tokens,
    combat: {
      ...room.battle.combat,
      turnTokenId: turn && tokens.some((t) => t.id === turn) ? turn : null,
    },
  };
  return {
    code: room.code,
    name: room.name,
    rulesetId: room.rulesetId,
    you: {
      role: actor.role,
      playerId: actor.playerId,
      name: dm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? ''),
    },
    players: Object.values(room.players).map((p) => ({ id: p.id, name: p.name, online: online.has(p.id) })),
    battle,
    log: room.log.filter((l) => dm || !l.dmOnly).slice(-80),
    rolls: room.rolls.filter((r) => dm || !r.secret || r.playerId === actor.playerId),
    party: partyOf(room),
    characters: (dm ? [...attachedIds(room)] : (room.attached[actor.playerId ?? ''] ?? []))
      .map((id) => book.get(id))
      .filter((c): c is Character => !!c),
    // The adventure never leaves the DM's view; players only get what was shared into the journal.
    adventure: dm ? room.adventure : null,
    journal: room.journal,
    world: worldView(room, dm),
    atlas: atlasView(room, dm),
  };
}
