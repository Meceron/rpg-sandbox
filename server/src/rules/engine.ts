// A rules engine: the code of one game system (D&D 5e, later Shadowrun, Trench Crusade, ...). The room core (tokens, hex map,
// fog, atlas, log, dice) calls it at the points where the rules matter; everything else is the system's own business.
// A rules module names its engine in module.json ("engine": "5e"); the engine registers itself here.
import { sanitizeBasicCharacter, type Hex, type ClientMsg, type AttackOption, type Character, type Token, type TokenView } from '@rpg/shared';
import type { Actor, Room } from '../room-core';

/** Handlers of the typed client messages a system owns (attack, cast, ...). The core routes a message to the engine when its type is listed. */
export type MessageHandlers = { [K in ClientMsg['type']]?: (room: Room, actor: Actor, msg: Extract<ClientMsg, { type: K }>) => void };

export interface RulesEngine {
  /** The id the rules module's "engine" field refers to. */
  id: string;
  /** The messages this system handles itself. */
  messages: MessageHandlers;
  /** `{ type: 'rule', action, payload }` messages: the open channel for a system's own actions (no change to the core's message type needed). */
  actions?: Record<string, (room: Room, actor: Actor, payload: unknown) => void>;

  /** Why a player's token may not walk now (dead, held by a condition ...); null = it may. */
  moveBlock(room: Room, t: Token): string | null;
  /** How many hexes the token may still walk now (Infinity out of combat; the budget of the turn in combat). */
  moveBudget(room: Room, t: Token): number;
  /** Cells that cost the token more to walk now (an area that is difficult terrain for it): the hex keys; absent / empty = none. */
  slowCells?(room: Room, t: Token): Set<string>;
  /** After every message: what the rules end by themselves now (a shape that cannot be held). */
  settle?(room: Room): void;
  /** The sheet is writing its numbers on the token (`sync`): a system that lays other numbers over them keeps its own on top. */
  syncSheet?(room: Room, t: Token, sync: () => void): void;
  /** The token moved (from where, and the cells it walked through): opportunity attacks, reactions ... */
  afterMove(room: Room, t: Token, from: Hex, path?: Hex[]): void;
  /** What a system adds to the price of entering a cell when it picks a player's way: it breaks ties between equally long ways. */
  stepPenalty?(room: Room, t: Token): ((from: Hex, to: Hex) => number) | null;

  /** Combat starts / ends: reset the per-turn state of every token. */
  combatStarted(room: Room): void;
  combatEnded(room: Room): void;
  /** A token's turn ends (timed effects tick) / begins (its per-turn state resets, the table is told what it needs). */
  turnEnded(room: Room, t: Token): void;
  turnStarted(room: Room, t: Token): void;
  /**
   * A turn out of the initiative order, before `next` (Thief's Reflexes: a second turn in the first round). `round` is the round going on;
   * `wrapped`: `next` would begin the next round. When the extra turn ends, the order goes on from the turn before it.
   */
  extraTurn?(room: Room, leaving: Token | undefined, next: Token, round: number, wrapped: boolean): Token | undefined;

  /** Someone set a token's hit points by hand (the DM, or a player on their own token): falling, waking up. */
  hpChanged(room: Room, t: Token, before: number): void;
  /** A character sheet that came over the wire, cleaned for this system (the 5e engine knows the abilities, classes ...; another system keeps its data in `ext`). */
  sanitizeCharacter(
    input: unknown,
    base: {
      id: string;
      ownerId: string | null;
      rulesetId: string;
      worldId?: string;
      portrait?: string;
      figure?: string;
      previousFeats?: string[];
      dm?: boolean;
    },
  ): Character;
  /** The initiative roll of a token, when the system does not use the core's "d<die> + bonus" (a dice pool, a card ...). The core logs `text`. */
  rollInitiative?(room: Room, t: Token): { value: number; text: string } | undefined;
  /** Someone set a token's conditions by hand (the list before is given): a lost concentration, ... */
  conditionsChanged?(room: Room, t: Token, before: string[]): void;
  /** The combat numbers a character sheet gives its token. */
  characterStats(c: Character, room: Room): { maxHp: number; ac: number; speed: number; initBonus: number };
  /** The system's own data a sheet gives its token (the token's `ext`): dice pools, wound tracks ... Merged over what the token already has. */
  tokenExt?(c: Character, room: Room): Record<string, unknown> | undefined;
  /** System specific fields added to a token in the view sent to a client (spell slots ...). */
  viewToken(room: Room, t: Token): Partial<TokenView>;
  /** What a token can attack with (the attack panel's list). */
  attackOptions(room: Room, t: Token): AttackOption[];
}

const engines = new Map<string, RulesEngine>();

export function registerEngine(e: RulesEngine): void {
  engines.set(e.id, e);
}

export const getEngine = (id: string): RulesEngine | undefined => engines.get(id);
export const engineIds = (): string[] => [...engines.keys()];

/** The rules-free engine: a table where nothing but the map matters. Systems start from it and override what they need. */
export const NO_RULES: RulesEngine = {
  id: 'none',
  messages: {},
  moveBlock: (_room, t) => (t.dead ? `${t.name} halott.` : null),
  moveBudget: (_room, t) => (t.speed > 0 ? Infinity : 0),
  afterMove: () => undefined,
  combatStarted: () => undefined,
  combatEnded: () => undefined,
  turnEnded: () => undefined,
  turnStarted: () => undefined,
  hpChanged: () => undefined,
  sanitizeCharacter: (input, base) => sanitizeBasicCharacter(input, base),
  characterStats: () => ({ maxHp: 10, ac: 10, speed: 30, initBonus: 0 }),
  viewToken: () => ({}),
  attackOptions: () => [],
};
