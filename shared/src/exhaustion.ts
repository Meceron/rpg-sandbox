// Exhaustion: a level from 1 to 6 on a creature, by the rules of its edition.
// 2014: 1 disadvantage on ability checks, 2 speed halved, 3 disadvantage on attack rolls and saving throws, 4 hit point maximum halved,
// 5 speed 0, 6 death. 2024: each level -2 to every d20 test and -5 feet of speed; 6 death. A long rest takes one level off.

export type ExhaustionRule = '2014' | '2024';

export interface Exhaustion {
  level: number;
  rule: ExhaustionRule;
  /** 2014, level 4+: the hit point maximum before it was halved (given back when the level drops). */
  fullMaxHp?: number;
}

/** The state an exhausted attacker counts with in attackModifiers (2014, level 3+: disadvantage on attack rolls). */
export const EXHAUSTED_STATE = 'exhausted';

/** The token's speed after its exhaustion. */
export function exhaustedSpeed(speed: number, ex: Exhaustion | undefined): number {
  if (!ex || ex.level <= 0) return speed;
  if (ex.rule === '2024') return Math.max(0, speed - 5 * ex.level);
  return ex.level >= 5 ? 0 : ex.level >= 2 ? Math.floor(speed / 2) : speed;
}

/** What exhaustion adds to a d20 test (2024: -2 a level; 2014: nothing, it gives disadvantage instead). */
export const exhaustionD20 = (ex: Exhaustion | undefined): number => (ex && ex.rule === '2024' && ex.level > 0 ? -2 * ex.level : 0);

/** 2014: disadvantage on ability checks (level 1+), on attack rolls and saving throws (level 3+). */
export function exhaustionDisadvantage(ex: Exhaustion | undefined, roll: 'check' | 'attack' | 'save'): boolean {
  if (!ex || ex.rule !== '2014') return false;
  return roll === 'check' ? ex.level >= 1 : ex.level >= 3;
}

/** The states an attacker adds to its conditions for attackModifiers. */
export const exhaustionStates = (ex: Exhaustion | undefined): string[] => (exhaustionDisadvantage(ex, 'attack') ? [EXHAUSTED_STATE] : []);

/** 2014, level 4+: the hit point maximum is halved. */
export const exhaustedMaxHp = (maxHp: number, ex: Exhaustion | undefined): number =>
  ex && ex.rule === '2014' && ex.level >= 4 ? Math.max(1, Math.floor(maxHp / 2)) : maxHp;

/** What the level does, in words (for the token panel and the log). */
export function exhaustionEffects(ex: Exhaustion): string {
  if (ex.level <= 0) return '';
  if (ex.level >= 6) return 'halál';
  if (ex.rule === '2024') return `${-2 * ex.level} minden d20-próbára, −${5 * ex.level} láb sebesség`;
  const out = ['hátrány a képességpróbákra'];
  if (ex.level >= 2) out.push(ex.level >= 5 ? 'sebesség 0' : 'fele sebesség');
  if (ex.level >= 3) out.push('hátrány a támadásra és a mentőkre');
  if (ex.level >= 4) out.push('fele maximális HP');
  return out.join(', ');
}
