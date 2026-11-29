// The user interface of a rule system. The room screen is the same for every system (map, party, log, dice); what is
// specific to the rules (attack, turn actions, spells, death saves ...) comes from the UI registered for the system's engine.
// A rules module adds its UI by calling registerRulesUi(...) from a file imported in rules/all.ts.
import type { ComponentType } from 'react';
import { getRuleset, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';
import type { Session } from '../api';

type Send = (m: ClientMsg) => void;

/** Picking the target of an action on the map: the target ring and "click a token" mode are shared by every system. */
export interface Targeting {
  id: string | null;
  setId: (id: string | null) => void;
  picking: boolean;
  setPicking: (on: boolean) => void;
}

/** What a panel in the sidebar gets: the room view, the way to send a message, the selected token. */
export interface RulesPanelProps {
  view: RoomView;
  send: Send;
  session: Session;
  token: TokenView | null;
  targeting: Targeting;
}

/** What an extra block inside the token panel gets (death saves, a wound track ...). */
export interface TokenExtraProps {
  view: RoomView;
  send: Send;
  token: TokenView;
  /** The viewer may act for this token (the DM, or its owner). */
  canRoll: boolean;
}

export interface RulesUi {
  /** The engine id of the rules module (modules/<folder>/module.json "engine"). */
  engine: string;
  /** Panels below the token panel, in order. */
  sidebar: ComponentType<RulesPanelProps>[];
  /** Blocks inside the token panel, in order (each decides by itself whether it has anything to show). */
  tokenExtras: ComponentType<TokenExtraProps>[];
}

const NONE: RulesUi = { engine: 'none', sidebar: [], tokenExtras: [] };
const registry = new Map<string, RulesUi>();

export function registerRulesUi(ui: RulesUi): void {
  registry.set(ui.engine, ui);
}

/** The UI of the rule system a room (preset) plays by; a system without a UI shows only the common panels. */
export const rulesUiFor = (rulesetId: string): RulesUi => registry.get(getRuleset(rulesetId).engine) ?? NONE;
