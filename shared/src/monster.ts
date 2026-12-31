// Bestiary entries (imported from 5etools) + helpers. Display-oriented: most fields are ready-to-show text.
import type { Ability, Trait } from './character';
import { modifier } from './character';

/**
 * A creature type as text. 5etools writes it as a string ("beast"), as `{ type: "fiend", tags: [...] }`, or, for a creature that is one of
 * several, as `{ type: { choose: ["celestial", "fiend"] } }`; an older import kept such an object in the catalog, and the bestiary shows
 * the type as text.
 */
export function creatureTypeText(t: unknown): string {
  if (typeof t === 'string') return t;
  if (!t || typeof t !== 'object') return 'special';
  const o = t as { type?: unknown; choose?: unknown };
  if (Array.isArray(o.choose)) return o.choose.filter((x) => typeof x === 'string').join(' or ') || 'special';
  return o.type === undefined ? 'special' : creatureTypeText(o.type);
}

export interface MonsterDef {
  id: string;
  name: string;
  source: string;
  size: string; // T S M L H G
  type: string; // beast, undead, ...
  cr: string; // "1/4", "12"
  crNum: number; // numeric CR for sorting/filtering
  ac: number;
  acNote?: string; // "natural armor", "plate armor"
  hp: number; // average
  hpFormula?: string; // "16d12 + 64"
  speed: number; // walking speed in feet (movement on the battle map)
  speedText: string; // "40 ft., swim 40 ft."
  abilities: Record<Ability, number>;
  initBonus: number;
  saves: string[]; // "Con +6"
  skills: string[]; // "Stealth +4"
  senses: string[];
  passive?: number;
  languages: string[];
  resist: string[];
  immune: string[];
  vulnerable: string[];
  conditionImmune: string[];
  traits: Trait[];
  actions: Trait[];
  bonus: Trait[];
  reactions: Trait[];
  legendary: Trait[];
  /** Lair actions (initiative count 20 in the monster's lair): an intro entry and the options. Absent in older imports. */
  lair?: Trait[];
  /** Legendary actions a round, when the book says another number than 3 (see legendaryOf). */
  legendaryUses?: number;
  /** Where it lives, as the books list it ("forest", "underdark" ...). Absent in older imports and where the book has no list (see habitat.ts). */
  environment?: string[];
  /** A picture uploaded by a world editor (stored file name, see catalogImageUrl). */
  image?: string;
}

export const SIZE_NAMES: Record<string, string> = { T: 'Apró', S: 'Kicsi', M: 'Közepes', L: 'Nagy', H: 'Hatalmas', G: 'Óriási' };

export function crToNumber(cr: string | number | undefined): number {
  if (cr === undefined || cr === null) return 0;
  if (typeof cr === 'number') return cr;
  if (cr.includes('/')) {
    const [a, b] = cr.split('/').map(Number);
    return b ? a / b : 0;
  }
  const n = Number(cr);
  return Number.isFinite(n) ? n : 0;
}

/** Proficiency bonus by challenge rating (used for the 2024 "initiative: proficiency" notation). */
export function crProficiency(cr: number): number {
  return cr < 5 ? 2 : cr < 9 ? 3 : cr < 13 ? 4 : cr < 17 ? 5 : cr < 21 ? 6 : cr < 25 ? 7 : cr < 29 ? 8 : 9;
}

export const abilityMod = (m: MonsterDef, a: Ability): number => modifier(m.abilities[a]);
