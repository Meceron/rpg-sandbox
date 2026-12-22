// A whole Attack action (Extra Attack ×N): what was chosen for the next hit is spent by the first hit, not by every attack of the series.
import { expect, test } from 'vitest';
import type { DiceRollEntry } from '@rpg/shared';
import { choicesAfter, strikeResult } from '../src/rules/dnd5e/strikePlan';

const HIT = 'd20 [14] +8 = 22 – találat, 31 sebzés';
const CRIT = 'd20 [20] +8 = 28 – KRITIKUS TALÁLAT, 60 sebzés';
const MISS = 'd20 [2] +8 = 10 – mellé';
const FUMBLE = 'd20 [1] +8 = 9 – mellé (1-es)';
const all = { hit: true, maneuver: true };

test('a smite goes with the attacks until one of them hits', () => {
  expect(choicesAfter(all, MISS, false).hit).toBe(true);
  expect(choicesAfter(all, FUMBLE, false).hit).toBe(true);
  expect(choicesAfter(all, HIT, false).hit).toBe(false);
  expect(choicesAfter(all, CRIT, false).hit).toBe(false);
  expect(choicesAfter({ hit: false, maneuver: false }, MISS, false)).toEqual({ hit: false, maneuver: false });
});

test('a maneuver goes with the attacks until its superiority die is spent', () => {
  expect(choicesAfter(all, MISS, false).maneuver).toBe(true);
  expect(choicesAfter(all, HIT, false).maneuver).toBe(true); // Precision Attack: a hit by itself keeps the die
  expect(choicesAfter(all, HIT, true).maneuver).toBe(false);
});

test("the result of an attack is the attacker's own first one after the throw", () => {
  const roll = (id: number, playerId: string | null, purpose = 'Támadás: Longsword → Ogre') => ({ id, playerId, purpose, text: HIT }) as DiceRollEntry;
  const rolls = [roll(1, 'p1'), roll(2, null), roll(3, 'p1', 'Kezdeményezés'), roll(4, 'p1')];
  expect(strikeResult(rolls, 1, 'p1')?.id).toBe(4);
  expect(strikeResult(rolls, 1, null)?.id).toBe(2);
  expect(strikeResult(rolls, 4, 'p1')).toBeUndefined();
});
