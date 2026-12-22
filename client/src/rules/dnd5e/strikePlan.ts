import type { DiceRollEntry } from '@rpg/shared';

/** The result entry of `who`'s attack thrown after `before`, if the server has answered already (`who`: a player's id, null = the DM). */
export const strikeResult = (rolls: DiceRollEntry[], before: number, who: string | null): DiceRollEntry | undefined =>
  rolls.find((r) => r.id > before && r.purpose.startsWith('Támadás') && r.playerId === who);

/** Which choices still go with the next attack of a series: those of the next hit (a smite, what the hit brings), and the maneuver. */
export interface Carried {
  hit: boolean;
  maneuver: boolean;
}

/**
 * What was chosen for "the next hit" is spent by the first hit of a series only; a miss keeps it for the next attack. A maneuver goes along
 * until its superiority die is spent (on a hit, on a miss that Precision Attack mends, or with the feint before the roll).
 */
export const choicesAfter = (now: Carried, text: string, dieSpent: boolean): Carried => ({
  hit: now.hit && / – mellé/.test(text),
  maneuver: now.maneuver && !dieSpent,
});
