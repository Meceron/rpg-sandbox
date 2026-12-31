// The user interface of a rule system. The room screen is the same for every system (map, party, log, dice); what is
// specific to the rules (attack, turn actions, spells, death saves ...) comes from the UI registered for the system's engine.
// A rules module adds its UI by calling registerRulesUi(...) from a file imported in rules/all.ts.
import type { ComponentType, ReactNode } from 'react';
import {
  getRuleset,
  type Catalog,
  type Character,
  type ClientMsg,
  type EncounterEntry,
  type ItemDef,
  type MonsterDef,
  type RoomView,
  type SpellDef,
  type TokenView,
} from '@rpg/shared';
import type { Session } from '../api';
import type { IconName, Plate } from '../icons';
import { BasicSheet, BasicWizard } from './basic';

type Send = (m: ClientMsg) => void;

/** Picking the target of an action on the map: the target ring and "click a token" mode are shared by every system. */
export interface Targeting {
  id: string | null;
  setId: (id: string | null) => void;
  picking: boolean;
  setPicking: (on: boolean) => void;
}

/** What a panel of the drawer gets: the room view, the way to send a message, the selected token. */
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

/** What a character sheet gets: the draft being edited, the lexicon of the system, and the way to change / set the portrait. */
export interface SheetProps {
  /** Edited by the DM. */
  dm?: boolean;
  draft: Character;
  /** The sheet as it is stored: what a player chose for good there is locked in the draft. */
  saved?: Character;
  catalog: Catalog;
  items: ItemDef[] | null;
  onChange: (p: Partial<Character>) => void;
  /** Change and save at once (a finished level-up); absent: the change waits for the save button. */
  onCommit?: (p: Partial<Character>) => void;
  /** Absent when the viewer may not change the picture. */
  onPortrait?: (file: string | null) => void;
  /** The same of the picture in the middle of the sheet. */
  onFigure?: (file: string | null) => void;
  /** The adventure the sheet is opened in (its map shows the hero's active effects); absent outside one. */
  view?: RoomView;
  /** The buttons of the window it stands in (saving ...): the sheet puts them at its bottom. */
  actions?: ReactNode;
  /** What the window can do with the hero's money (handing it over in an adventure): the sheet puts it by the purse. */
  purse?: ReactNode;
}

/** The character creation of a system: it makes the character (via the server) and reports it. The rule system is already chosen. */
export interface WizardProps {
  rulesetId: string;
  /** The world the character is made in (its books). */
  worldId?: string;
  onCreated: (c: Character) => void;
  onCancel: () => void;
  /** A place at the top of the dialog for the wizard's step bar (it stays in sight there); without it the bar is part of the wizard. */
  stepsSlot?: HTMLElement | null;
}

/** What a throw of the dice tray may be for; `mod` is what the chosen hero's sheet adds to it (absent: nothing to add). */
export interface DiceCheck {
  label: string;
  mod?: number;
  /** The d20 goes with advantage / disadvantage by the sheet and the token (exhaustion, armor without training ...), and why. */
  edge?: { mode: 'adv' | 'dis'; why: string };
}

/** What a spell-effects form gets: the spell being edited and a way to change fields of it. */
export interface SpellEffectsProps {
  spell: SpellDef;
  patch: (p: Record<string, unknown>) => void;
}

/** What the difficulty of a fight is counted from: the party (the view) and the monsters by challenge rating. */
export interface EncounterProps {
  view: RoomView;
  foes: { cr: string; count: number }[];
}

/** Suggested fights: the DM picks one, and it goes where the window was opened for. */
export interface EncounterIdeasProps {
  view: RoomView;
  monsters: MonsterDef[];
  /** The enemies who are there already. */
  already: { cr: string; count: number }[];
  /** The landscape of the map the fight is on, where it is known. */
  land?: string;
  /** What the button of a suggestion says. */
  action: string;
  onAccept: (foes: EncounterEntry[]) => void;
}

export interface RulesUi {
  /** The engine id of the rules module (modules/<folder>/module.json "engine"). */
  engine: string;
  /** Panels below the token panel, in order. */
  sidebar: ComponentType<RulesPanelProps>[];
  /** The buttons that open those panels in the DM's console, in the same order (a panel without one gets a numbered button). */
  commands?: { name: string; icon: IconName; plate: Plate }[];
  /** Blocks that wait for an answer (death saves, a concentration save): first in the token panel, and by the map at the DM. */
  tokenAlerts?: ComponentType<TokenExtraProps>[];
  /** Blocks inside the token panel, in order (each decides by itself whether it has anything to show). */
  tokenExtras: ComponentType<TokenExtraProps>[];
  /** The active effects of a creature (buffs, marks, concentration ...): `compact` for the party card. */
  TokenEffects?: ComponentType<{ view: RoomView; token: TokenView; compact?: boolean }>;
  /** What needs an answer now, above the map (an opportunity attack); `onAct` selects a token and its target. */
  Alerts?: ComponentType<{ view: RoomView; send: Send; onAct: (tokenId: string, targetId: string) => void }>;
  /** The actions of the selected creature, under the map. */
  Bar?: ComponentType<RulesPanelProps>;
  /** The form of the spell effects the system understands (the world editor shows it under a spell). */
  SpellEffects?: ComponentType<SpellEffectsProps>;
  /** The DM's: how hard a fight is for the party (scenes and the bestiary show it). */
  Encounter?: ComponentType<EncounterProps>;
  /** The DM's: enemies suggested for the party and the wanted difficulty. */
  EncounterIdeas?: ComponentType<EncounterIdeasProps>;
  /** One such suggestion without a window (the outline of a new adventure); empty when nothing fits. */
  suggestFoes?: (
    rulesetId: string,
    worldId: string | undefined,
    levels: number[],
    difficulty: 'low' | 'moderate' | 'high',
    monsters: MonsterDef[],
    /** The landscape of the map; where nobody fitting lives there, anybody may come. */
    land?: string,
  ) => EncounterEntry[];
  /** The character sheet and the creation wizard; without them the basic ones (name, notes, the system's own data) are used. */
  CharacterSheet?: ComponentType<SheetProps>;
  CharacterWizard?: ComponentType<WizardProps>;
  /** A hook: the system's rolls in the dice tray, with the bonuses of the chosen hero. */
  useDiceChecks?: (view: RoomView, session: Session, hero: Character | null) => DiceCheck[];
}

const NONE: RulesUi = { engine: 'none', sidebar: [], tokenExtras: [] };
const registry = new Map<string, RulesUi>();

export function registerRulesUi(ui: RulesUi): void {
  registry.set(ui.engine, ui);
}

/** The UI registered for an engine id (none when the system has no UI). */
export const rulesUiByEngine = (engine: string): RulesUi | undefined => registry.get(engine);

/** The UI of the rule system a room (preset) plays by; a system without a UI shows only the common panels. */
export const rulesUiFor = (rulesetId: string): RulesUi => registry.get(getRuleset(rulesetId).engine) ?? NONE;

/** The sheet / wizard of the system a character was made for (the basic ones when the system has none). */
export const sheetFor = (rulesetId: string): ComponentType<SheetProps> => rulesUiFor(rulesetId).CharacterSheet ?? BasicSheet;
export const wizardFor = (rulesetId: string): ComponentType<WizardProps> => rulesUiFor(rulesetId).CharacterWizard ?? BasicWizard;
