// Rule modules. The battle engine only knows this thin interface; everything system specific
// (conditions, hex scale, initiative die, ...) lives in a ruleset. Later: classes, races, items, spells.

export interface ConditionDef {
  id: string;
  name: string;
  short: string; // 1-2 letter badge on the token
  /** The picture of the badge on the token. */
  icon: string;
}

export interface Ruleset {
  id: string;
  name: string;
  description: string;
  hexFeet: number; // how many feet one hex is
  initiativeDie: number;
  conditions: ConditionDef[];
  /** Rulebooks whose races, classes and monsters are offered (everything outside them is not). */
  sources: string[];
  /** Rulebooks whose items are offered; defaults to `sources`. The WoW book builds on the 2024 PHB's basic gear. */
  itemSources?: string[];
  /** Rulebooks whose spells are offered; defaults to `sources`. */
  spellSources?: string[];
}

const DND5E_CONDITIONS: ConditionDef[] = [
  { id: 'blinded', name: 'Vak', short: 'Va', icon: '🕶️' },
  { id: 'charmed', name: 'Elbűvölt', short: 'El', icon: '💘' },
  { id: 'deafened', name: 'Süket', short: 'Sü', icon: '🔇' },
  { id: 'frightened', name: 'Rémült', short: 'Ré', icon: '😱' },
  { id: 'grappled', name: 'Megragadott', short: 'Mr', icon: '🤝' },
  { id: 'incapacitated', name: 'Cselekvésképtelen', short: 'Cs', icon: '💫' },
  { id: 'invisible', name: 'Láthatatlan', short: 'Lá', icon: '👻' },
  { id: 'paralyzed', name: 'Megbénult', short: 'Mb', icon: '⚡' },
  { id: 'petrified', name: 'Kővé vált', short: 'Kő', icon: '🗿' },
  { id: 'poisoned', name: 'Mérgezett', short: 'Mé', icon: '🤢' },
  { id: 'prone', name: 'Földön fekvő', short: 'Fö', icon: '⬇️' },
  { id: 'restrained', name: 'Lefogott', short: 'Lf', icon: '⛓️' },
  { id: 'stunned', name: 'Kábult', short: 'Kb', icon: '😵' },
  { id: 'unconscious', name: 'Eszméletlen', short: 'Es', icon: '💤' },
  { id: 'concentrating', name: 'Koncentrál', short: 'Ko', icon: '🧠' },
];

export const RULESETS: Record<string, Ruleset> = {
  'dnd5e-wow': {
    id: 'dnd5e-wow',
    name: 'D&D 5e – World of Warcraft',
    description:
      'WoW-témájú 5e (5e.tools "wow" homebrew). Egyelőre az alap 5e állapotok; a WoW fajok/osztályok/képességek később kerülnek be.',
    hexFeet: 5,
    initiativeDie: 20,
    conditions: DND5E_CONDITIONS,
    // WoW: the 5etools homebrew book; WC5E: the Warcraft 5E supplement's bestiary (npm run import:wc5e)
    sources: ['WoW', 'WC5E'],
    itemSources: ['WoW', 'XPHB'],
    spellSources: ['WoW', 'XPHB'], // the Warcraft classes cast spells of the WoW book and of the 2024 PHB
  },
  dnd5e: {
    id: 'dnd5e',
    name: 'D&D 5e (alap)',
    description: 'Alap D&D 5e szabályok.',
    hexFeet: 5,
    initiativeDie: 20,
    conditions: DND5E_CONDITIONS,
    sources: ['XPHB', 'PHB'],
  },
};

export const DEFAULT_RULESET = 'dnd5e-wow';

export function getRuleset(id: string): Ruleset {
  return RULESETS[id] ?? RULESETS[DEFAULT_RULESET];
}
