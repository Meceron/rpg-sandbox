// Dying and death saves (5e), and the countdown of timed conditions. Pure functions: the server applies them to tokens.

export interface DeathSaves {
  successes: number;
  failures: number;
}

export const DEATH_SAVE_LIMIT = 3;

export const noDeathSaves = (): DeathSaves => ({ successes: 0, failures: 0 });

export type DeathSaveKind = 'success' | 'failure' | 'nat1' | 'nat20';

export interface DeathSaveResult {
  kind: DeathSaveKind;
  saves: DeathSaves;
  /** Three successes: unconscious at 0 HP, but no more saves. */
  stable: boolean;
  /** Three failures. */
  dead: boolean;
  /** A natural 20: back on their feet with 1 HP. */
  revived: boolean;
}

/** One death save: 10 or more is a success, less a failure, a natural 1 is two failures, a natural 20 gets the hero up with 1 HP. */
export function rollDeathSave(saves: DeathSaves, d20: number): DeathSaveResult {
  if (d20 === 20) return { kind: 'nat20', saves: noDeathSaves(), stable: false, dead: false, revived: true };
  const kind: DeathSaveKind = d20 === 1 ? 'nat1' : d20 >= 10 ? 'success' : 'failure';
  const next: DeathSaves = {
    successes: Math.min(DEATH_SAVE_LIMIT, saves.successes + (kind === 'success' ? 1 : 0)),
    failures: Math.min(DEATH_SAVE_LIMIT, saves.failures + (kind === 'nat1' ? 2 : kind === 'failure' ? 1 : 0)),
  };
  const dead = next.failures >= DEATH_SAVE_LIMIT;
  return { kind, saves: next, stable: !dead && next.successes >= DEATH_SAVE_LIMIT, dead, revived: false };
}

/** Damage taken at 0 HP: one failure (two for a critical hit); damage of at least the maximum HP kills outright. */
export function damageAtZero(saves: DeathSaves, damage: number, maxHp: number, crit: boolean): { saves: DeathSaves; dead: boolean } {
  if (damage >= maxHp) return { saves: { ...saves, failures: DEATH_SAVE_LIMIT }, dead: true };
  const failures = Math.min(DEATH_SAVE_LIMIT, saves.failures + (crit ? 2 : 1));
  return { saves: { successes: 0, failures }, dead: failures >= DEATH_SAVE_LIMIT };
}

/** Dropping to 0 HP: the damage left over after the HP ran out kills outright when it is at least the maximum HP. */
export const massiveDamage = (overflow: number, maxHp: number): boolean => overflow >= maxHp;

// ---------- timed conditions ----------

export const CONDITION_TURNS_MAX = 99;

/**
 * One of the token's own turns is over: every timed condition counts down, and the ones that reach 0 end.
 * `turns` holds the remaining turns per condition id (conditions without an entry last until someone removes them).
 */
export function tickConditions(
  turns: Record<string, number> | undefined,
  conditions: string[],
): { turns: Record<string, number>; conditions: string[]; expired: string[] } {
  const next: Record<string, number> = {};
  const expired: string[] = [];
  for (const [id, n] of Object.entries(turns ?? {})) {
    if (!conditions.includes(id)) continue;
    if (n - 1 <= 0) expired.push(id);
    else next[id] = n - 1;
  }
  return { turns: next, conditions: conditions.filter((c) => !expired.includes(c)), expired };
}

/** The timers a client may set: only for conditions the token has, whole turns from 1 to CONDITION_TURNS_MAX. */
export function cleanConditionTurns(input: unknown, conditions: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!input || typeof input !== 'object') return out;
  for (const [id, n] of Object.entries(input as Record<string, unknown>)) {
    const v = Math.round(Number(n));
    if (conditions.includes(id) && Number.isFinite(v) && v >= 1) out[id] = Math.min(CONDITION_TURNS_MAX, v);
  }
  return out;
}
