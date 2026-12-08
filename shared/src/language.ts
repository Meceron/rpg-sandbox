// The languages of a world: its books bring them (a WoW book its own: Darnassian, Orcish, Zandali ...; the PHB the usual 5e ones). A hero
// speaks Common and picks a few more; they have no rule effect, the sheet shows them.

/** standard: anybody may learn it; rare / exotic: the language of a far people or power; secret: a class's own (Druidic, Thieves' Cant). */
export const LANGUAGE_TYPES = ['standard', 'rare', 'exotic', 'secret'] as const;
export type LanguageType = (typeof LANGUAGE_TYPES)[number];

export interface LanguageDef {
  id: string;
  name: string;
  source: string;
  type: LanguageType;
  /** Who speaks it, as the book says ("Night elves", "Orcs"): the sheet offers it first to a hero of that people. */
  origin?: string;
}

/** How many languages a player picks besides Common (the DM may set more). */
export const LANGUAGE_PICKS = 2;
/** The most a sheet holds, whoever sets them. */
export const LANGUAGE_MAX = 12;

export const LANGUAGE_TYPE_NAMES: Record<LanguageType, string> = { standard: 'általános', rare: 'ritka', exotic: 'egzotikus', secret: 'titkos' };

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function sanitizeLanguageDef(input: unknown, id: string, source: string): LanguageDef | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const name = str(o.name, 60);
  if (!name) return null;
  const type = LANGUAGE_TYPES.find((t) => t === o.type) ?? 'standard';
  const origin = str(o.origin, 80);
  return { id, name, source, type, ...(origin ? { origin } : {}) };
}

/** Common is everybody's: it is not picked. */
export const isCommon = (l: Pick<LanguageDef, 'name'>): boolean => /^common$/i.test(l.name.trim());

// "Night elves" -> night, elf; "Dwarves" -> dwarf; "Humans" -> human
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z']+/)
    .filter((w) => w.length > 2)
    .map((w) => w.replace(/ves$/, 'f').replace(/(?<=[a-z]{3})s$/, ''));

/** Does a language belong to the hero's people (its origin names the race)? */
export function languageFits(l: Pick<LanguageDef, 'origin' | 'name'>, raceName: string | undefined): boolean {
  if (!raceName) return false;
  const race = new Set(words(raceName));
  return [...words(l.origin ?? ''), ...words(l.name)].some((w) => race.has(w));
}

/** The languages a sheet may name: the catalog's, without Common, each once; at most `max`. */
export function sanitizeLanguages(input: unknown, languages: LanguageDef[] | undefined, max: number): string[] {
  const known = new Set((languages ?? []).filter((l) => !isCommon(l)).map((l) => l.id));
  const picked = (Array.isArray(input) ? input : []).filter((x): x is string => typeof x === 'string' && known.has(x));
  return [...new Set(picked)].slice(0, max);
}
