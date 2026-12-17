// The feats whose effect is a number on the sheet. A feat of the catalog is only a name and a text (packs are data); this table knows the
// names, and reads from the text which edition it is (the 2014 and the 2024 feats of one name differ) and which ability it raises by 1.
import { ABILITIES, SKILLS, type Ability, type Catalog, type Character } from './character';
import { featKey, type FeatDef } from './background';
import { invocationAsksCantrip } from './invocations';

/** What the player picked for a feat that asks. */
export interface FeatChoice {
  ability?: Ability;
  skills?: string[];
  /** The cantrip an invocation works on (2024 Agonizing Blast, Eldritch Spear: "choose one of your known Warlock cantrips"). */
  spell?: string;
  /**
   * A repeatable invocation taken more than once (2024 Agonizing Blast, Eldritch Spear): the cantrip of each further copy, in order ('' =
   * Eldritch Blast). Every copy works on a different cantrip.
   */
  also?: string[];
  /** The spellcasting ability of the feat's spells, where the feat lets it be chosen (2024 Magic Initiate: Int, Wis or Cha). */
  castWith?: Ability;
  /** The one class list the feat's spells come from, where the feat asks for it (Magic Initiate: "choose a class" / Cleric, Druid or Wizard). */
  list?: string;
}

/**
 * The class lists one of which the feat's spells all come from (empty: the feat asks no such choice). Magic Initiate: the 2024 feat names
 * Cleric, Druid or Wizard, the 2014 one six classes.
 */
export function featListOptions(feat: Pick<FeatDef, 'name' | 'text'>): string[] {
  if (featKey(feat.name) !== 'magicinitiate') return [];
  return /cleric, druid, or wizard/i.test(feat.text) ? ['Cleric', 'Druid', 'Wizard'] : ['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Warlock', 'Wizard'];
}

/** The class a background fixes for its feat ("Magic Initiate (Cleric)" of the 2024 Acolyte), if it is one the feat allows. */
export function backgroundFeatList(c: Pick<Character, 'backgroundId'>, feat: Pick<FeatDef, 'name' | 'text'>, catalog: Catalog): string | undefined {
  const given = catalog.backgrounds?.find((b) => b.id === c.backgroundId)?.feat;
  if (!given || featKey(given) !== featKey(feat.name)) return undefined;
  // the bracketed class, read without a regular expression (the name is data from a book)
  const open = given.indexOf('(');
  const close = open < 0 ? -1 : given.indexOf(')', open + 1);
  const named =
    close > open + 1
      ? given
          .slice(open + 1, close)
          .trim()
          .toLowerCase()
      : undefined;
  return featListOptions(feat).find((l) => l.toLowerCase() === named);
}

/** The class list the hero's feat draws its spells from: the background's, or the one picked; none while not picked. */
export function featListOf(c: Pick<Character, 'backgroundId' | 'featChoices'>, feat: FeatDef, catalog: Catalog): string | undefined {
  const options = featListOptions(feat);
  if (!options.length) return undefined;
  return backgroundFeatList(c, feat, catalog) ?? options.find((l) => l === c.featChoices?.[feat.id]?.list);
}

/** The abilities a feat's spells may be cast with. */
export const MENTAL: readonly Ability[] = ['int', 'wis', 'cha'];

/** Does the feat let the player choose its spellcasting ability (Intelligence, Wisdom, or Charisma)? */
export const featAsksCastAbility = (feat: Pick<FeatDef, 'text'>): boolean => /Intelligence, Wisdom, or Charisma is your spellcasting ability/i.test(feat.text);

const WORDS: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const NAME = '(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)';
const RAISE = new RegExp(`Increase (?:your )?(${NAME}(?:(?:, or |, | or )${NAME})*) (?:score )?by 1\\b`, 'i');

/** The abilities one of which the feat raises by 1 (empty: it raises none this way). */
export function featAbilityOptions(feat: Pick<FeatDef, 'text'>): Ability[] {
  const named = RAISE.exec(feat.text)?.[1];
  if (named) return (named.match(new RegExp(NAME, 'gi')) ?? []).map((w) => WORDS[w.toLowerCase()]);
  return /increase one ability score of your choice by 1\b/i.test(feat.text) ? [...ABILITIES] : [];
}

/** The tools of the rulebooks: Skilled may take any of them instead of a skill. */
export const TOOLS = [
  "Alchemist's Supplies",
  "Brewer's Supplies",
  "Calligrapher's Supplies",
  "Carpenter's Tools",
  "Cartographer's Tools",
  "Cobbler's Tools",
  "Cook's Utensils",
  "Glassblower's Tools",
  "Jeweler's Tools",
  "Leatherworker's Tools",
  "Mason's Tools",
  "Painter's Supplies",
  "Potter's Tools",
  "Smith's Tools",
  "Tinker's Tools",
  "Weaver's Tools",
  "Woodcarver's Tools",
  'Disguise Kit',
  'Forgery Kit',
  'Herbalism Kit',
  "Navigator's Tools",
  "Poisoner's Kit",
  "Thieves' Tools",
  'Gaming Set',
  'Musical Instrument',
];
/** A pick of Skilled: a skill id, or "tool:<name>". */
const isPick = (v: string): boolean => SKILLS.some((k) => k.id === v) || (v.startsWith('tool:') && TOOLS.includes(v.slice(5)));
export const toolPicks = (choice: FeatChoice | undefined): string[] => (choice?.skills ?? []).filter((s) => s.startsWith('tool:')).map((s) => s.slice(5));

/** How many origin feats the hero may pick besides the background's: the Versatile trait (2024 Human) and each "Lessons of the First Ones". */
export function originAllowance(c: Pick<Character, 'feats' | 'raceId'>, catalog: Catalog): number {
  const versatile = catalog.races.find((r) => r.id === c.raceId)?.traits.some((t) => /^versatile$/i.test(t.name.trim())) ? 1 : 0;
  return versatile + (c.feats ?? []).filter((id) => featKey(catalog.feats?.find((f) => f.id === id)?.name ?? '') === 'lessonsofthefirstones').length;
}

/** How many skills (or tools) the player picks for the feat. */
export const featSkillCount = (feat: Pick<FeatDef, 'name'>): number => (featKey(feat.name) === 'skilled' ? 3 : 0);

/** The feats the hero has: the ones taken and the one the background gives, each once. */
export function heroFeats(c: Pick<Character, 'feats' | 'backgroundId'>, catalog: Catalog): FeatDef[] {
  const given = catalog.backgrounds?.find((b) => b.id === c.backgroundId)?.feat;
  const list = (c.feats ?? []).map((id) => catalog.feats?.find((f) => f.id === id));
  if (given) list.unshift(catalog.feats?.find((f) => featKey(f.name) === featKey(given)));
  return [...new Set(list.filter((f): f is FeatDef => !!f))];
}

export interface FeatEffects {
  abilities: Partial<Record<Ability, number>>;
  skills: string[];
  /** Hit points per character level. */
  hpPerLevel: number;
  initiative: number;
  /** Add the proficiency bonus to initiative. */
  initiativeProficiency: boolean;
  speed: number;
  /** Armor class while an armor is worn. */
  armoredAc: number;
  passivePerception: number;
}

export function featEffects(c: Pick<Character, 'feats' | 'backgroundId' | 'featChoices'>, catalog: Catalog): FeatEffects {
  const e: FeatEffects = {
    abilities: {},
    skills: [],
    hpPerLevel: 0,
    initiative: 0,
    initiativeProficiency: false,
    speed: 0,
    armoredAc: 0,
    passivePerception: 0,
  };
  for (const feat of heroFeats(c, catalog)) {
    const choice = c.featChoices?.[feat.id];
    const options = featAbilityOptions(feat);
    // one possible ability needs no picking
    const ability = options.length === 1 ? options[0] : options.find((a) => a === choice?.ability);
    if (ability) e.abilities[ability] = (e.abilities[ability] ?? 0) + 1;
    e.skills.push(...(choice?.skills ?? []).slice(0, featSkillCount(feat)));
    switch (featKey(feat.name)) {
      case 'tough':
        e.hpPerLevel += 2;
        break;
      case 'alert':
        if (/\+\s*5 bonus to initiative/i.test(feat.text)) e.initiative += 5;
        else e.initiativeProficiency = true;
        break;
      case 'mobile':
      case 'speedy':
        if (/speed increases by 10/i.test(feat.text)) e.speed += 10;
        break;
      case 'defense':
        e.armoredAc = 1;
        break;
      case 'observant':
        if (/\+\s*5 bonus to your passive/i.test(feat.text)) e.passivePerception += 5;
        break;
    }
  }
  return e;
}

/** The picks of a saved sheet: only for feats the hero has, and only what the feat allows. */
export function sanitizeFeatChoices(c: Pick<Character, 'feats' | 'backgroundId'>, input: unknown, catalog: Catalog): Record<string, FeatChoice> {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    { ability?: unknown; skills?: unknown; spell?: unknown; also?: unknown; castWith?: unknown; list?: unknown }
  >;
  const out: Record<string, FeatChoice> = {};
  for (const feat of heroFeats(c, catalog)) {
    const ability = featAbilityOptions(feat).find((a) => a === raw[feat.id]?.ability);
    const picked = Array.isArray(raw[feat.id]?.skills) ? (raw[feat.id].skills as unknown[]) : [];
    const skills = [...new Set(picked)].filter((s): s is string => typeof s === 'string' && isPick(s)).slice(0, featSkillCount(feat));
    const spell = invocationAsksCantrip(feat) && typeof raw[feat.id]?.spell === 'string' ? String(raw[feat.id].spell).slice(0, 80) : '';
    const castWith = featAsksCastAbility(feat) ? MENTAL.find((a) => a === raw[feat.id]?.castWith) : undefined;
    // the class of Magic Initiate: not when the background already names it
    const list = backgroundFeatList(c, feat, catalog) ? undefined : featListOptions(feat).find((l) => l === raw[feat.id]?.list);
    // the further copies of a repeatable invocation: one cantrip each, none twice (the first copy's included)
    const copies = (c.feats ?? []).filter((id) => id === feat.id).length;
    const rawAlso = Array.isArray(raw[feat.id]?.also) ? (raw[feat.id].also as unknown[]) : [];
    const also: string[] = [];
    if (invocationAsksCantrip(feat))
      for (const x of rawAlso.slice(0, Math.max(0, copies - 1))) {
        const id = typeof x === 'string' ? x.slice(0, 80) : '';
        if (id !== spell && !also.includes(id)) also.push(id);
      }
    if (ability || skills.length || spell || also.length || castWith || list)
      out[feat.id] = {
        ...(ability ? { ability } : {}),
        ...(skills.length ? { skills } : {}),
        ...(spell ? { spell } : {}),
        ...(also.length ? { also } : {}),
        ...(castWith ? { castWith } : {}),
        ...(list ? { list } : {}),
      };
  }
  return out;
}
