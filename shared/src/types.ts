import { hexKey } from './hex';
import type { Character } from './character';
import type { Adventure, JournalEntry } from './adventure';
import type { PinPatch, WorldView } from './world';

export type Terrain = 'floor' | 'wall' | 'difficult' | 'water';

export const TERRAINS: Record<Terrain, { label: string; cost: number | null; color: string }> = {
  floor: { label: 'Padló', cost: 1, color: '#2b2f3a' },
  difficult: { label: 'Nehéz terep', cost: 2, color: '#5a4a2e' },
  water: { label: 'Víz', cost: 2, color: '#254a6b' },
  wall: { label: 'Fal', cost: null, color: '#0e0f14' },
};

export type TokenKind = 'pc' | 'npc';

/** Server-side token (full information). */
export interface Token {
  id: string;
  name: string;
  kind: TokenKind;
  ownerId: string | null; // playerId
  characterId?: string | null; // linked character sheet (stats are synced from it)
  monsterId?: string | null; // bestiary entry this token was spawned from (DM-only information)
  q: number;
  r: number;
  color: string;
  hp: number;
  maxHp: number;
  ac: number;
  speed: number; // feet
  initBonus: number;
  initiative: number | null;
  conditions: string[];
  hidden: boolean;
  movementUsed: number; // in movement cost units (hexes), this turn
}

/** What a client may see. NPC stats are hidden from players. */
export interface TokenView extends Omit<Token, 'hp' | 'maxHp' | 'ac'> {
  hp?: number;
  maxHp?: number;
  ac?: number;
  bloodied?: boolean;
  down?: boolean;
}

export interface Combat {
  active: boolean;
  round: number;
  turnTokenId: string | null;
}

export interface BattleState {
  cols: number;
  rows: number;
  terrain: Record<string, Terrain>; // "q,r" -> terrain (absent = floor)
  tokens: Token[];
  combat: Combat;
}

export interface BattleView extends Omit<BattleState, 'tokens'> {
  tokens: TokenView[];
}

export interface LogEntry {
  t: number;
  text: string;
  dmOnly?: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  online: boolean;
}

export interface RoomView {
  code: string;
  name: string;
  rulesetId: string;
  you: { role: 'dm' | 'player'; playerId: string | null; name: string };
  players: PlayerInfo[];
  battle: BattleView;
  log: LogEntry[];
  /** The characters brought into this adventure. DM: all of them; player: only their own. */
  characters: Character[];
  /** DM only (null for players). */
  adventure: Adventure | null;
  /** What the DM shared with the table; visible to everyone. */
  journal: JournalEntry[];
  /** Maps: the DM sees everything, players only shared maps with revealed pins. */
  world: WorldView;
}

export type TokenPatch = Partial<
  Pick<
    Token,
    'name' | 'kind' | 'ownerId' | 'color' | 'hp' | 'maxHp' | 'ac' | 'speed' | 'initBonus' | 'initiative' | 'conditions' | 'hidden'
  >
>;

export type ClientMsg =
  | { type: 'moveToken'; id: string; q: number; r: number }
  | { type: 'addToken'; token: Partial<Token> & { name: string } }
  | { type: 'updateToken'; id: string; patch: TokenPatch }
  | { type: 'removeToken'; id: string }
  | { type: 'paint'; cells: { q: number; r: number; terrain: Terrain }[] }
  | { type: 'clearTerrain' }
  | { type: 'resizeGrid'; cols: number; rows: number }
  | { type: 'startCombat' }
  | { type: 'nextTurn' }
  | { type: 'endCombat' }
  | { type: 'rollInitiative'; ids?: string[] }
  | { type: 'roll'; expr: string }
  /** Edit a character that is part of this adventure (the owner, or the DM). New characters are made in the account. */
  | { type: 'saveCharacter'; character: Partial<Character> & { id: string } }
  /** Bring one of the player's account characters into this adventure / take it out again (DM may remove any). */
  | { type: 'attachCharacter'; characterId: string }
  | { type: 'detachCharacter'; characterId: string }
  /** DM: rename / share a map (images are uploaded over HTTP). */
  | { type: 'updateMap'; id: string; patch: { name?: string; shared?: boolean } }
  | { type: 'deleteMap'; id: string }
  | { type: 'addPin'; mapId: string; x: number; y: number; kind?: string }
  | { type: 'updatePin'; mapId: string; pinId: string; patch: PinPatch }
  | { type: 'deletePin'; mapId: string; pinId: string }
  /** DM: show a map to the whole table (shares it and flags it for the players). */
  | { type: 'focusMap'; mapId: string | null }
  /** DM: replace the whole adventure (the editor saves as one document). */
  | { type: 'saveAdventure'; adventure: Adventure }
  /** DM: add a journal entry for the players; hintId marks that hint as revealed. */
  | { type: 'shareJournal'; title: string; text: string; hintId?: string }
  | { type: 'deleteJournal'; id: string }
  /** DM: spawn every monster of a scene's encounter list. */
  | { type: 'spawnEncounter'; sceneId: string }
  /** DM: give a scene's loot item to a character (added to their equipment). */
  | { type: 'awardLoot'; sceneId: string; lootId: string; characterId: string }
  /** DM: put 1..20 bestiary monsters on the map as NPC tokens. */
  | { type: 'spawnMonster'; monsterId: string; count?: number; hidden?: boolean; rollHp?: boolean }
  /** Create (or re-sync) the battle token of a character. */
  | { type: 'spawnCharacter'; id: string };

export type ServerMsg = { type: 'state'; view: RoomView } | { type: 'error'; message: string };

/** Initiative order: highest first; ties broken by bonus, then name. Only tokens with an initiative value take part. */
export function initiativeOrder<T extends { id: string; name: string; initiative: number | null; initBonus: number }>(
  tokens: T[],
): T[] {
  return tokens
    .filter((t) => t.initiative !== null)
    .sort(
      (a, b) =>
        (b.initiative as number) - (a.initiative as number) ||
        b.initBonus - a.initBonus ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}

export function terrainAt(terrain: Record<string, Terrain>, q: number, r: number): Terrain {
  return terrain[hexKey(q, r)] ?? 'floor';
}
