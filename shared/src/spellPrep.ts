// How a class gets its spells ready (5e): from its whole list each long rest, the ones it learned, or from a spellbook; and how many by level.
import { ABILITIES, type Ability } from './character';

/**
 * - list: prepares from the whole class list, changes them on a long rest (Cleric, Druid, Paladin, 2024 Ranger, Artificer).
 * - known: the spells it learned are its prepared ones; one may be swapped on a level up (Bard, Sorcerer, Warlock, 2014 Ranger, EK / AT).
 * - book: a spellbook; prepares from the book on a long rest; the book grows by level and by copying (Wizard).
 */
export type PrepMode = 'list' | 'known' | 'book';

export interface SpellPrep {
  mode: PrepMode;
  /** Cantrips known by class level (index 0 = level 1). */
  cantrips?: number[];
  /** Spells prepared (known for a 'known' caster) by class level. */
  count?: number[];
  /** The 2014 way of counting prepared spells: the level (or half of it, rounded down; up when roundUp) plus the ability modifier, at least 1. */
  formula?: { ability: Ability; half?: boolean; roundUp?: boolean };
  /** Spells written into the book by class level: the first level's, then each new level's (Wizard: 6, then 2). */
  book?: number[];
}

export const PREP_MODES: readonly PrepMode[] = ['list', 'known', 'book'];

const table = (v: unknown): number[] | undefined =>
  Array.isArray(v) && v.length === 20 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 99) ? (v as number[]) : undefined;

/** A SpellPrep from outside (a pack, the importer), cleaned; undefined when it says nothing usable. */
export function sanitizeSpellPrep(input: unknown): SpellPrep | undefined {
  const i = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!i || !PREP_MODES.includes(i.mode)) return undefined;
  const out: SpellPrep = { mode: i.mode };
  const cantrips = table(i.cantrips);
  const count = table(i.count);
  const book = table(i.book);
  if (cantrips) out.cantrips = cantrips;
  if (count) out.count = count;
  if (book) out.book = book;
  const ability = i.formula?.ability;
  if ((ABILITIES as readonly string[]).includes(ability))
    out.formula = { ability, ...(i.formula.half ? { half: true } : {}), ...(i.formula.roundUp ? { roundUp: true } : {}) };
  return out.cantrips || out.count || out.formula || out.book ? out : undefined;
}

/** How many cantrips and spells a hero of the class may have ready at a class level (ability modifiers for the 2014 formula). */
export function prepLimits(prep: SpellPrep | undefined, level: number, mods: Partial<Record<Ability, number>>): { cantrips?: number; spells?: number } {
  if (!prep) return {};
  const at = Math.min(20, Math.max(1, Math.floor(level))) - 1;
  const cantrips = prep.cantrips?.[at];
  let spells = prep.count?.[at];
  if (spells === undefined && prep.formula) {
    const f = prep.formula;
    const base = f.half ? (f.roundUp ? Math.ceil((at + 1) / 2) : Math.floor((at + 1) / 2)) : at + 1;
    spells = Math.max(1, base + (mods[f.ability] ?? 0));
  }
  return { ...(cantrips !== undefined ? { cantrips } : {}), ...(spells !== undefined ? { spells } : {}) };
}

/** How many spells the book holds for free at a class level (the first level's and every new level's). */
export const bookSize = (prep: SpellPrep | undefined, level: number): number | undefined =>
  prep?.book ? prep.book.slice(0, Math.min(20, Math.max(1, Math.floor(level)))).reduce((a, b) => a + b, 0) : undefined;
