// Backgrounds and feats of the catalog. Data only: a background gives skills and (2024) the choice of ability bonuses and a feat; a feat is a
// name and a text, with no mechanical effect of its own (like a class feature the engine does not know).
import { ABILITIES, SKILLS, type Ability } from './character';

export interface BackgroundDef {
  id: string;
  name: string;
  source: string;
  /** 2024: the three abilities the background raises (+2 and +1, or +1 each). Empty: it raises none (2014). */
  abilities: Ability[];
  /** Skill ids the background makes the hero proficient in (the fixed ones; a free choice is in the text). */
  skills: string[];
  tool?: string;
  /** 2024: the name of the feat the background gives. */
  feat?: string;
  text: string;
}

/** What kind of feat it is. An origin feat is only given (a background, a trait, an invocation), an invocation is a Warlock's. Absent: a general feat. */
export const FEAT_CATEGORIES = ['origin', 'general', 'fighting-style', 'epic', 'invocation', 'metamagic'] as const;
export type FeatCategory = (typeof FEAT_CATEGORIES)[number];

export interface FeatDef {
  category?: FeatCategory;
  id: string;
  name: string;
  source: string;
  prerequisite?: string;
  text: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A 2014 background page is long (its feature and the tables of traits). */
export const BACKGROUND_TEXT_MAX = 12000;

export function sanitizeBackgroundDef(input: unknown, id: string, source: string): BackgroundDef | null {
  if (!isObj(input) || !str(input.name, 80)) return null;
  const abilities = (Array.isArray(input.abilities) ? input.abilities : []).filter((a): a is Ability => ABILITIES.includes(a as Ability));
  const skills = (Array.isArray(input.skills) ? input.skills : []).filter((s): s is string => SKILLS.some((k) => k.id === s));
  const tool = str(input.tool, 120);
  const feat = str(input.feat, 80);
  return {
    id,
    name: str(input.name, 80),
    source,
    abilities: [...new Set(abilities)].slice(0, 6),
    skills: [...new Set(skills)].slice(0, 6),
    ...(tool ? { tool } : {}),
    ...(feat ? { feat } : {}),
    text: str(input.text, BACKGROUND_TEXT_MAX),
  };
}

export function sanitizeFeatDef(input: unknown, id: string, source: string): FeatDef | null {
  if (!isObj(input) || !str(input.name, 80)) return null;
  const prerequisite = str(input.prerequisite, 200);
  const category = FEAT_CATEGORIES.find((k) => k === input.category);
  return { id, name: str(input.name, 80), source, ...(category ? { category } : {}), ...(prerequisite ? { prerequisite } : {}), text: str(input.text, 2500) };
}

/**
 * The ability bonuses a hero takes from a background, kept within its rules: only its abilities, at most +2 on one and +3 together. What is
 * over the limit is left out.
 */
export function backgroundBonusFor(background: Pick<BackgroundDef, 'abilities'> | undefined, input: unknown): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  if (!background || !isObj(input)) return out;
  let total = 0;
  for (const a of background.abilities) {
    const v = Math.trunc(Number(input[a]));
    if (!(v >= 1)) continue;
    const n = Math.min(v, 2, 3 - total);
    if (n < 1) break;
    out[a] = n;
    total += n;
  }
  return out;
}

/** "Magic Initiate (Cleric)" is the feat "Magic Initiate": names compared without the bracketed choice, case and punctuation. */
export const featKey = (name: string): string => (name.includes('(') ? name.slice(0, name.indexOf('(')) : name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
