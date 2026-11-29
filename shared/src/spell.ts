// Spells: the catalog entry (imported from 5etools), spell slots of a caster, and how a spell scales (a higher slot, a higher level).
import type { Ability } from './character';
import type { DamagePart } from './attack';
import { parseDice } from './attack';

export type CastingTime = 'action' | 'bonus' | 'reaction' | 'longer';

export type AreaShape = 'sphere' | 'cone' | 'line' | 'cube' | 'cylinder' | 'emanation';

/** The area of effect of a spell: its shape, size in feet (radius / length / side) and where it starts. */
export interface SpellArea {
  shape: AreaShape;
  /** Feet: the radius of a sphere / cylinder / emanation, the length of a cone / line, the side of a cube. */
  size: number;
  /** Feet: the width of a line. */
  width?: number;
  /** 'self': starts at the caster (cone, line, emanation, cube from you); 'point': a point chosen within range. */
  origin: 'self' | 'point';
}

export interface SpellDef {
  id: string;
  name: string;
  source: string;
  level: number; // 0 = cantrip
  school: string; // A C D E I N T V
  castingTime: CastingTime;
  castingText: string; // "1 action", "1 reaction, which you take when ..."
  range: string; // "60 láb", "Önmaga", "Érintés"
  components: string; // "V, S, M (a pinch of salt)"
  duration: string; // "Azonnali", "1 perc", ...
  concentration: boolean;
  ritual: boolean;
  /** The description, tags stripped. */
  text: string;
  higher?: string;
  /** A spell attack roll against the target's AC ('melee' / 'ranged'). */
  attack?: 'melee' | 'ranged';
  /** A saving throw of the target; `half`: a successful save halves the damage. */
  save?: { ability: Ability; half: boolean };
  /** The damage dice of the spell as cast with a slot of its own level. */
  damage?: DamagePart[];
  /** Healing dice ("2d8"); `addMod`: plus the casting ability modifier. */
  heal?: { dice: string; addMod: boolean };
  /** Dice added for every slot level above the spell's own (to the first damage part, or the healing). */
  higherDice?: string;
  /** Cantrips: the dice of the first damage part by character level (1, 5, 11, 17). */
  cantripDice?: Record<number, string>;
  /** Condition ids the spell inflicts (on a failed save, or on a hit). */
  conditions?: string[];
  /** Rounds the condition lasts (when the spell's duration is in rounds / minutes), absent = until removed. */
  conditionRounds?: number;
  /** The area the spell hits (every creature in it); absent = the targets are chosen one by one. */
  area?: SpellArea;
  /**
   * The spell leaves its area on the map for its duration and hurts whoever starts a turn (or enters it) there, instead of
   * hitting everybody once when it is cast (Spirit Guardians, Moonbeam, Hunger of Hadar ...).
   */
  persistent?: boolean;
  /** Rounds the persistent area lasts (a minute is 10 rounds); with concentration it also ends when that is lost. */
  zoneRounds?: number;
  classes?: string[];
}

export const SPELL_SCHOOLS: Record<string, string> = {
  A: 'Védelem',
  C: 'Megidézés',
  D: 'Jóslás',
  E: 'Elbűvölés',
  I: 'Illúzió',
  N: 'Halottidézés',
  T: 'Átalakítás',
  V: 'Evokáció',
};

// ---------- spell slots ----------

/** Slots per spell level (1..9) of a full caster by character level. */
const FULL: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
].map((a) => a);
/** Half casters (paladin, ranger): from level 2, a full caster of half the level (rounded up), at most 5th level slots. */
const HALF: number[][] = [
  [], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
];
/** Pact magic (warlock): [number of slots, their level] by character level. */
const PACT: [number, number][] = [[1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5]];

export type CasterKind = 'full' | 'half' | 'pact' | 'none';

/** How a class casts: the full casters, the half casters, the warlock's pact magic, or not at all. */
export function casterKind(classId: string, spellcasting: Ability | undefined): CasterKind {
  if (!spellcasting) return 'none';
  if (['paladin', 'ranger', 'hunter', 'death-knight', 'deathknight', 'demon-hunter', 'demonhunter'].includes(classId)) return 'half';
  if (classId === 'warlock') return 'pact';
  return 'full';
}

/** Spell slots of a caster by spell level: index 0 = 1st level slots ... index 8 = 9th. */
export function spellSlotsFor(kind: CasterKind, level: number): number[] {
  const out = Array<number>(9).fill(0);
  const l = Math.min(20, Math.max(1, Math.round(level)));
  if (kind === 'full') FULL[l - 1].forEach((n, i) => (out[i] = n));
  else if (kind === 'half') HALF[l - 1].forEach((n, i) => (out[i] = n));
  else if (kind === 'pact') {
    const [n, lv] = PACT[l - 1];
    out[lv - 1] = n;
  }
  return out;
}

/** Cantrip damage grows at character levels 5, 11 and 17. */
export const cantripTier = (level: number): number => (level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1);

// ---------- scaling ----------

const add = (dice: string, extra: string, times: number): string => {
  const a = parseDice(dice);
  const b = parseDice(extra);
  if (!a || !b || a.sides !== b.sides) return dice;
  return `${a.count + b.count * times}d${a.sides}`;
};

/**
 * The damage dice of a spell cast with a slot of `slot` level by a caster of `casterLevel`:
 * a higher slot adds `higherDice` per level above the spell's own, a cantrip grows with the caster's level.
 */
export function spellDamage(spell: SpellDef, slot: number, casterLevel: number): DamagePart[] {
  const parts = (spell.damage ?? []).map((p) => ({ ...p }));
  if (!parts.length) return parts;
  if (spell.level === 0) {
    const tier = cantripTier(casterLevel);
    const fixed = spell.cantripDice ? Object.entries(spell.cantripDice).filter(([l]) => Number(l) <= casterLevel).sort((a, b) => Number(b[0]) - Number(a[0]))[0]?.[1] : undefined;
    const d = parseDice(parts[0].dice);
    if (fixed) parts[0].dice = fixed;
    else if (d) parts[0].dice = `${d.count * tier}d${d.sides}`;
  } else if (spell.higherDice && slot > spell.level) parts[0].dice = add(parts[0].dice, spell.higherDice, slot - spell.level);
  return parts;
}

/** The healing dice of a spell cast with a slot of `slot` level. */
export function spellHealDice(spell: SpellDef, slot: number): string | null {
  if (!spell.heal) return null;
  return spell.higherDice && slot > spell.level ? add(spell.heal.dice, spell.higherDice, slot - spell.level) : spell.heal.dice;
}
