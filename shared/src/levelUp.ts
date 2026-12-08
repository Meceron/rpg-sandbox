// Guided level-up: what the next level brings, and the sheet after the player's choices. One level at a time.
import { deriveStats, levelForXp, type Ability, type Catalog, type Character, type ClassFeature } from './character';
import { casterKind } from './spell';
import { subclassDue } from './subclass';

export const canLevelUp = (c: Pick<Character, 'level' | 'xp'>): boolean => c.level < 20 && levelForXp(c.xp) > c.level;

export interface LevelUpPlan {
  level: number;
  features: ClassFeature[];
  /** A subclass is to be chosen: due by the new level and not chosen yet. */
  subclass: boolean;
  /** An ability score improvement (or a feat instead of it). */
  improvement: boolean;
  /** 2024, level 19: a boon feat (or the improvement). */
  epic: boolean;
  expertise: number;
  hitDie: number;
  /** The fixed hit die value: half of it plus one. */
  average: number;
  conMod: number;
  /** Spell slots by spell level, before and after; all zero for a non-caster. */
  slotsBefore: number[];
  slots: number[];
  caster: boolean;
  /** The highest spell level the hero can cast after the level-up (0: cantrips only). */
  maxSpellLevel: number;
}

export function levelUpPlan(c: Character, catalog: Catalog): LevelUpPlan {
  const level = Math.min(20, c.level + 1);
  const before = deriveStats(c, catalog);
  const after = deriveStats({ ...c, level }, catalog);
  const cls = before.cls;
  const features = (cls?.features ?? []).filter((f) => f.level === level);
  const named = (pattern: RegExp) => features.some((f) => pattern.test(f.name.trim()));
  const hitDie = cls?.hitDie ?? 8;
  return {
    level,
    features,
    subclass: !c.subclassId && subclassDue(cls, level),
    improvement: named(/^ability score improvement/i),
    epic: named(/^epic boon/i),
    expertise: named(/^expertise$/i) ? 2 : 0,
    hitDie,
    average: Math.floor(hitDie / 2) + 1,
    conMod: after.mods.con,
    slotsBefore: before.spellSlots,
    slots: after.spellSlots,
    caster: casterKind(cls?.id ?? '', cls?.spellcasting, cls?.caster) !== 'none',
    maxSpellLevel: after.spellSlots.reduce((max, n, i) => (n > 0 ? i + 1 : max), 0),
  };
}

export interface LevelUpChoice {
  /** What the hit die gave (the average when not rolled). */
  hp: number;
  subclassId?: string;
  abilities?: Partial<Record<Ability, number>>;
  feat?: string;
  expertise?: string[];
  spells?: string[];
  /** A learned spell given up for a new one (a caster that knows its spells may swap one on a level up). */
  replace?: string;
}

/** The fields of the sheet that change by the level-up. */
export function applyLevelUp(c: Character, catalog: Catalog, choice: LevelUpChoice): Partial<Character> {
  const plan = levelUpPlan(c, catalog);
  const abilities = { ...c.abilities };
  for (const [a, n] of Object.entries(choice.abilities ?? {})) abilities[a as Ability] += n;
  return {
    level: plan.level,
    ...(choice.subclassId ? { subclassId: choice.subclassId } : {}),
    // the sheet counts the average for every level; a roll is the difference
    hpBonus: c.hpBonus + (choice.hp - plan.average),
    abilities,
    ...(choice.feat ? { feats: [...(c.feats ?? []), choice.feat] } : {}),
    ...(choice.expertise?.length ? { expertise: [...new Set([...c.expertise, ...choice.expertise])] } : {}),
    ...(choice.spells?.length || choice.replace
      ? { spells: [...new Set([...(c.spells ?? []).filter((id) => id !== choice.replace), ...(choice.spells ?? [])])] }
      : {}),
  };
}
