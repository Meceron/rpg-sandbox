// What a room picks is a PRESET (rule system + world + lexicons, see modules.ts). The battle engine and the catalog filter
// read it through this thin "ruleset" view: the scale, the initiative die, the conditions and which books are offered.
// The data lives in the module folders (modules/*/module.json), not here.
import { modules, type Ruleset } from './modules';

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

/** The view of a preset; an unknown id gives the default preset (and, before any module is loaded, an empty one). */
export function getRuleset(id: string): Ruleset {
  return modules.ruleset(id) ?? modules.ruleset(DEFAULT_RULESET) ?? { ...EMPTY, id: String(id) };
}

export const hasRuleset = (id: string): boolean => modules.ruleset(id) !== null;

/** Every preset a table can start with. */
export function listRulesets(): Ruleset[] {
  return modules
    .list('preset')
    .map((p) => modules.ruleset(p.id))
    .filter((r): r is Ruleset => r !== null);
}
