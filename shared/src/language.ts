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

/** The languages a sheet may name: the catalog's, without the base language (Common, or Orcish for the Horde), each once; at most `max`. */
export function sanitizeLanguages(input: unknown, languages: LanguageDef[] | undefined, max: number, base = 'Common'): string[] {
  const known = new Set((languages ?? []).filter((l) => l.name.trim().toLowerCase() !== base.toLowerCase()).map((l) => l.id));
  const picked = (Array.isArray(input) ? input : []).filter((x): x is string => typeof x === 'string' && known.has(x));
  return [...new Set(picked)].slice(0, max);
}

// ---------- WoW: the two sides ----------
// A WoW hero speaks the base language of their side: Common (Alliance) or Orcish (Horde); a hero of a people of no side (Pandaren,
// Dracthyr, Earthen, Haranir; an elf with no lineage chosen) picks one of the two. The general (standard) languages are the side's own,
// the rare ones everybody's. A world without Orcish (the plain 5e books) keeps the old rule: Common for everybody.

export type Faction = 'alliance' | 'horde' | 'neutral';
export type BaseLanguage = 'common' | 'orcish';
export const FACTION_NAMES: Record<Faction, string> = { alliance: 'Szövetség', horde: 'Horda', neutral: 'semleges' };

// by race, and by lineage where the lineage decides (the elves)
const RACE_FACTION: Record<string, Faction> = {
  human: 'alliance',
  dwarf: 'alliance',
  gnome: 'alliance',
  mechagnome: 'alliance',
  draenei: 'alliance',
  worgen: 'alliance',
  'night elf': 'alliance',
  'void elf': 'alliance',
  'high elf': 'alliance',
  orc: 'horde',
  troll: 'horde',
  tauren: 'horde',
  forsaken: 'horde',
  goblin: 'horde',
  vulpera: 'horde',
  'blood elf': 'horde',
  nightborne: 'horde',
  pandaren: 'neutral',
  dracthyr: 'neutral',
  earthen: 'neutral',
  haranir: 'neutral',
  elf: 'neutral',
};

const LANGUAGE_FACTION: Record<string, Faction> = {
  common: 'alliance',
  'common sign language': 'alliance',
  darnassian: 'alliance',
  draenei: 'alliance',
  dwarven: 'alliance',
  gnomish: 'alliance',
  orcish: 'horde',
  'orcish sign language': 'horde',
  forsaken: 'horde',
  goblin: 'horde',
  'taur-ahe': 'horde',
  thalassian: 'horde',
  zandali: 'horde',
  shalassian: 'horde',
  vulpera: 'horde',
};

/** Does the world split its languages by side (a WoW world: it has Orcish)? */
export const sidedLanguages = (languages: readonly Pick<LanguageDef, 'name'>[] | undefined): boolean =>
  !!languages?.some((l) => /^orcish$/i.test(l.name.trim()));

/** The side of a WoW people: the lineage's if it has one (Blood Elf, Night Elf), else the race's; none for a people it does not know. */
export function factionOf(raceName: string | undefined, subraceName?: string): Faction | undefined {
  return RACE_FACTION[(subraceName ?? '').trim().toLowerCase()] ?? RACE_FACTION[(raceName ?? '').trim().toLowerCase()];
}

/** The side a general language belongs to (none: a language of no side, e.g. Pandaren, Draconic). */
export const languageFaction = (name: string): Faction | undefined => LANGUAGE_FACTION[name.trim().toLowerCase()];

/** The base language's name: Common, or Orcish for the Horde (a hero of no side as chosen, Common by default). */
export function baseLanguageName(faction: Faction | undefined, choice: BaseLanguage | undefined): 'Common' | 'Orcish' {
  if (faction === 'horde') return 'Orcish';
  if (faction === 'neutral' && choice === 'orcish') return 'Orcish';
  return 'Common';
}

/** May a hero of this side pick the language? The base language is given, not picked; the people's own (`own`) is open whatever its side. */
export function languageOpen(l: Pick<LanguageDef, 'name' | 'type'>, faction: Faction | undefined, base: string, own = false): boolean {
  if (l.name.trim().toLowerCase() === base.toLowerCase()) return false;
  if (own || !faction || l.type !== 'standard') return true;
  // a people of no side learns the general languages of the side whose base language they chose
  const mine = faction === 'neutral' ? (/^orcish$/i.test(base) ? 'horde' : 'alliance') : faction;
  const side = languageFaction(l.name);
  return !side || side === mine;
}

/** The hero's base language: Common, or in a WoW world the side's (Orcish for the Horde, the chosen one for a hero of no side). */
export function baseLanguageOf(
  c: { raceId?: unknown; subraceId?: unknown; baseLanguage?: unknown },
  catalog: { races: readonly { id: string; name: string; subraces?: readonly { id: string; name: string }[] }[]; languages?: readonly LanguageDef[] },
): 'Common' | 'Orcish' {
  if (!sidedLanguages(catalog.languages)) return 'Common';
  const race = catalog.races.find((r) => r.id === c.raceId);
  const sub = race?.subraces?.find((s) => s.id === c.subraceId);
  const choice = c.baseLanguage === 'orcish' || c.baseLanguage === 'common' ? c.baseLanguage : undefined;
  return baseLanguageName(factionOf(race?.name, sub?.name), choice);
}
