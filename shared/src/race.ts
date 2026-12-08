// Subraces and lineages: the race as it is with the chosen one (its bonuses, traits and spells added, the traits it replaces taken out).
import type { Catalog, Character, RaceDef } from './character';

/** The race with the chosen subrace or lineage in it; its name stays the race's (feat prerequisites go by it). */
export function withSubrace(race: RaceDef, subraceId: string | undefined): RaceDef {
  const sub = race.subraces?.find((s) => s.id === subraceId);
  if (!sub) return race;
  const abilityBonus = sub.replacesBonus ? {} : { ...race.abilityBonus };
  for (const [a, v] of Object.entries(sub.abilityBonus))
    abilityBonus[a as keyof typeof abilityBonus] = (abilityBonus[a as keyof typeof abilityBonus] ?? 0) + (v ?? 0);
  const replaced = new Set((sub.replaces ?? []).map((n) => n.toLowerCase()));
  const spells = [...(race.spells ?? []), ...(sub.spells ?? [])];
  const choices = [...(race.spellChoices ?? []), ...(sub.spellChoices ?? [])];
  return {
    ...race,
    abilityBonus,
    ...(sub.speed ? { speed: sub.speed } : {}),
    traits: [...race.traits.filter((t) => !replaced.has(t.name.toLowerCase())), ...sub.traits],
    ...(spells.length ? { spells } : {}),
    ...(choices.length ? { spellChoices: choices } : {}),
  };
}

/** The hero's race, with the subrace or lineage they chose. */
export function raceOf(c: Pick<Character, 'raceId' | 'subraceId'>, catalog: Pick<Catalog, 'races'>): RaceDef | undefined {
  const race = catalog.races.find((r) => r.id === c.raceId);
  return race && withSubrace(race, c.subraceId);
}

/** The subrace of a sheet, kept only if the race has it. */
export const subraceOf = (race: RaceDef | undefined, input: unknown): { subraceId?: string } =>
  race?.subraces?.some((s) => s.id === input) ? { subraceId: input as string } : {};

/** "Elf (Drow)": the race's name with the chosen subrace or lineage. */
export function raceLabel(c: Pick<Character, 'raceId' | 'subraceId'>, catalog: Pick<Catalog, 'races'>): string {
  const race = catalog.races.find((r) => r.id === c.raceId);
  const sub = race?.subraces?.find((s) => s.id === c.subraceId);
  return race ? (sub ? `${race.name} (${sub.name})` : race.name) : '';
}
