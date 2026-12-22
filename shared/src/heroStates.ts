// What the lasting states of a hero (the riders a feature leaves on it) change in what it can do: known to the server and to the panels.
import type { SpellDef } from './spell';
import type { Token } from './types';
import { WILD } from './wildSurge';

export const stateOn = (t: Pick<Token, 'id' | 'riders'>, name: string): boolean => !!t.riders?.some((r) => r.spell === name && r.by === t.id);

/** A spell with a casting time of an action may be cast as a bonus action now (a surge of wild magic). */
export function swiftCast(t: Pick<Token, 'id' | 'riders'>, spell: Pick<SpellDef, 'castingTime'>): boolean {
  return spell.castingTime === 'action' && stateOn(t, WILD.swift);
}
