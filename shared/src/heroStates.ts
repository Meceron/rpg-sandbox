// What the lasting states of a hero (the riders a feature leaves on it) change in what it can do: known to the server and to the panels.
import type { SpellDef } from './spell';
import type { Token } from './types';
import { WILD } from './wildSurge';

/** The spells a hero may cast for sorcery points (Psionic Sorcery: those of its Psionic Spells table), by lower case name. */
export function pointSpells(features: readonly { name: string; text?: string }[]): string[] {
  const text = (name: string) => features.find((f) => f.name.trim().toLowerCase() === name)?.text;
  if (text('psionic sorcery') === undefined) return [];
  return [...(text('psionic spells') ?? '').matchAll(/^\s*\d+:\s*(.+)$/gm)].flatMap((m) =>
    m[1]
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const stateOn = (t: Pick<Token, 'id' | 'riders'>, name: string): boolean => !!t.riders?.some((r) => r.spell === name && r.by === t.id);

/** A spell with a casting time of an action may be cast as a bonus action now (a surge of wild magic). */
export function swiftCast(t: Pick<Token, 'id' | 'riders'>, spell: Pick<SpellDef, 'castingTime'>): boolean {
  return spell.castingTime === 'action' && stateOn(t, WILD.swift);
}
