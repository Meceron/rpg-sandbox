// What a room picks is a PRESET (rule system + world + lexicons, see modules.ts). The battle engine and the catalog filter
// read it through this thin "ruleset" view: the scale, the initiative die, the conditions and which books are offered.
// The data lives in the module folders (modules/*/module.json), not here.
import { modules, type Ruleset } from './modules';
import { sheetSummary } from './system';

export type { ConditionDef, Ruleset } from './modules';

/** The preset a room or character without (or with an unknown) id falls back to. */
export const DEFAULT_RULESET = 'dnd5e-wow';

const EMPTY: Ruleset = {
  id: DEFAULT_RULESET,
  name: DEFAULT_RULESET,
  description: '',
  hexFeet: 5,
  initiativeDie: 20,
  conditions: [],
  sources: [],
  itemSources: [],
  spellSources: [],
  rulesModule: '',
  engine: '',
  world: null,
  lexicons: [],
};

/**
 * The preset a table starts with when nothing is chosen: the WoW one when the server has it, else the open D&D 5e one of the bare
 * framework (which offers whatever packs are installed), else the first preset there is.
 */
export function defaultRulesetId(): string {
  for (const id of [DEFAULT_RULESET, 'dnd5e-open', 'dnd5e']) if (modules.ruleset(id)) return id;
  return modules.list('preset')[0]?.id ?? DEFAULT_RULESET;
}

/**
 * The view of a preset; an unknown id gives the default preset (and, before any module is loaded, an empty one). With a `worldId` the books
 * of that world are part of it: the world is the setting, made of one or several books.
 */
export function getRuleset(id: string, worldId?: string | null): Ruleset {
  return modules.ruleset(id, worldId) ?? modules.ruleset(defaultRulesetId(), worldId) ?? { ...EMPTY, id: String(id) };
}

export const hasRuleset = (id: string): boolean => modules.ruleset(id) !== null;

/** Every preset a table can start with. */
export function listRulesets(): Ruleset[] {
  return modules
    .list('preset')
    .map((p) => modules.ruleset(p.id))
    .filter((r): r is Ruleset => r !== null);
}

/** What a "new adventure" / "new character" form offers: the world comes first, the rulebook only when the world does not say it. */
export interface WorldChoice {
  /** The chosen world ('' when the server has none). */
  world: string;
  /** The rulebook that will be used. */
  ruleset: string;
  /** The world is made of books of its own: there is no rulebook to choose. */
  composed: boolean;
  /** The rulebooks that can be played in the world (what a choice is made from when it is not composed). */
  rulesets: string[];
}

/**
 * The world and the rulebook for a form. With no (or an unknown) wanted world: a world put together from books if there is one, else the
 * default rulebook's world. A composed world brings its own books, so its rulebook (the engine's preset) is picked here, not by the user.
 */
export function chooseWorld(wantedWorld: string, wantedRuleset: string): WorldChoice {
  const worlds = modules.list('world');
  const world =
    worlds.find((w) => w.id === wantedWorld)?.id ??
    worlds.find((w) => modules.booksOf(w.id).length)?.id ??
    modules.ruleset(defaultRulesetId())?.world ??
    worlds[0]?.id ??
    '';
  const composed = modules.booksOf(world).length > 0;
  // the rule systems the world's own books are written for (none named = any)
  const bookRules = modules.booksOf(world).flatMap((b) => modules.get('lexicon', b.id)?.rules ?? []);
  const fits = listRulesets().filter(
    (r) => modules.worldsFor(r.rulesModule).some((w) => w.id === world) && (!bookRules.length || bookRules.includes(r.rulesModule)),
  );
  const own = fits.find((r) => r.world === world) ?? fits.find((r) => r.id === defaultRulesetId()) ?? fits[0];
  const ruleset = (!composed ? fits.find((r) => r.id === wantedRuleset)?.id : undefined) ?? own?.id ?? defaultRulesetId();
  return { world, ruleset, composed, rulesets: fits.map((r) => r.id) };
}

/**
 * May a character join a table? The same rulebook, or, in a world made of its own books, a character made in that very world (of the same
 * rule system): there the world, not the rulebook, says what it may be made of.
 */
export function canJoinTable(character: { rulesetId: string; worldId?: string }, rulesetId: string, worldId: string | undefined): boolean {
  if (character.rulesetId === rulesetId) return true;
  if (!worldId || character.worldId !== worldId || !modules.booksOf(worldId).length) return false;
  return getRuleset(character.rulesetId).rulesModule === getRuleset(rulesetId).rulesModule;
}

/** What a character of a data-described system is, in a line; null for the systems that have race, class and level (D&D 5e). */
export function systemLine(c: { rulesetId: string; ext?: Record<string, unknown> }): string | null {
  const def = getRuleset(c.rulesetId).system;
  return def ? sheetSummary(def, c.ext) || 'kitöltetlen lap' : null;
}
