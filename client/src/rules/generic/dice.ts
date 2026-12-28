// The 3D dice of an action: what to throw, and what each roll of the action gets of it. A d100 is thrown as a tens die and a d10.
import type { DiceSpec } from '@rpg/shared';
import type { Group } from '../../diceTable';

export function diceOf(...specs: (DiceSpec | null)[]): { sides: number; qty: number }[] {
  const out = new Map<number, number>();
  const add = (sides: number, n: number) => out.set(sides, (out.get(sides) ?? 0) + n);
  for (const s of specs) {
    if (!s) continue;
    add(s.sides, s.count);
    if (s.sides === 100) add(10, s.count);
  }
  return [...out].map(([sides, qty]) => ({ sides, qty }));
}

/** The dice shared out again: the roll takes its own first, the damage the rest. */
export function thrownFor(groups: Group[], roll: DiceSpec, damage: DiceSpec | null): { roll: number[]; damage?: number[] } {
  const left = new Map(groups.map((g) => [g.sides, [...g.values]]));
  const take = (s: DiceSpec): number[] => {
    const main = left.get(s.sides)?.splice(0, s.count) ?? [];
    if (s.sides !== 100) return main;
    const ones = left.get(10)?.splice(0, s.count) ?? [];
    return main.map((tens, i) => (tens % 100) + ((ones[i] ?? 10) % 10) || 100); // 00 and 0: a hundred
  };
  return { roll: take(roll), ...(damage ? { damage: take(damage) } : {}) };
}
