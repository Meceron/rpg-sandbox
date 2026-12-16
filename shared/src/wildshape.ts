// Wild Shape (a druid): which beasts a druid may turn into at a level, and what the form gives. Pure data and arithmetic: the server
// does the change (server/src/rules/wildshape5e.ts), the client lists the forms.
import type { MonsterDef } from './monster';
import { isSpirit } from './summon';

export type WildEdition = '2014' | '2024';

/** What a druid may turn into now. */
export interface WildLimits {
  maxCr: number;
  swim: boolean;
  fly: boolean;
  /** The 2014 Circle of the Moon from level 10: the four elementals, for two uses. */
  elementals: boolean;
}

/** One form in the druid's list. */
export interface WildForm {
  id: string;
  name: string;
  cr: string;
  size: string;
  hp: number;
  ac: number;
  speedText: string;
  /** Uses of Wild Shape it takes. */
  cost: number;
}

/** The 2024 wording of the feature has the druid learn forms; the 2014 one has no such thing. */
export const wildEdition = (featureText: string): WildEdition => (/\bKnown Forms\b/i.test(featureText) ? '2024' : '2014');

/** The Beast Shapes table, with the Circle of the Moon's higher challenge rating. */
export function wildLimits(edition: WildEdition, level: number, moon: boolean): WildLimits {
  const base = level >= 8 ? 1 : level >= 4 ? 0.5 : 0.25;
  const third = Math.floor(level / 3);
  const maxCr = !moon ? base : edition === '2024' ? Math.max(base, third) : level >= 6 ? Math.max(1, third) : 1;
  return {
    maxCr,
    swim: edition === '2024' || level >= 4,
    fly: level >= 8,
    elementals: edition === '2014' && moon && level >= 10,
  };
}

/** Temporary hit points of a 2024 form (the 2014 one has the beast's own hit points instead). */
export const wildTempHp = (level: number, moon: boolean): number => level * (moon ? 3 : 1);

const ELEMENTAL = /^(air|earth|fire|water) elemental$/i;

type Shape = Pick<MonsterDef, 'name' | 'type' | 'crNum' | 'speedText'>;

/** May this creature be the form, and at what cost in uses? 0 = it may not. */
export function wildCost(m: Shape, limits: WildLimits): number {
  if (limits.elementals && ELEMENTAL.test(m.name)) return 2;
  if (m.type.toLowerCase() !== 'beast' || /^swarm\b/i.test(m.name) || isSpirit(m)) return 0;
  if (m.crNum > limits.maxCr) return 0;
  if (!limits.fly && /\bfly\b/i.test(m.speedText)) return 0;
  if (!limits.swim && /\bswim\b/i.test(m.speedText)) return 0;
  return 1;
}

/** The forms of the bestiary a druid may take now: one entry per name (the first book wins), the weakest first. */
export function wildForms<M extends Shape>(monsters: readonly M[], limits: WildLimits): { monster: M; cost: number }[] {
  const seen = new Set<string>();
  const out: { monster: M; cost: number }[] = [];
  for (const m of monsters) {
    const cost = wildCost(m, limits);
    const key = m.name.toLowerCase();
    if (!cost || seen.has(key)) continue;
    seen.add(key);
    out.push({ monster: m, cost });
  }
  return out.sort((a, b) => a.cost - b.cost || a.monster.crNum - b.monster.crNum || a.monster.name.localeCompare(b.monster.name));
}
