// What the lasting states of a hero (the riders a feature leaves on it) change in what it can do: known to the server and to the panels.
import type { SpellDef } from './spell';
import type { Combat, Token } from './types';
import { WILD } from './wildSurge';

/** The spells a hero may cast for sorcery points (Psionic Sorcery: those of its Psionic Spells table), by lower case name. */
export function pointSpells(features: readonly { name: string; text?: string }[]): string[] {
  const text = (name: string) => features.find((f) => f.name.trim().toLowerCase() === name)?.text;
  if (text('psionic sorcery') === undefined) return [];
  return (text('psionic spells') ?? '').split('\n').flatMap((line) => {
    const colon = line.indexOf(':');
    if (colon < 0 || !/^\d+$/.test(line.slice(0, colon).trim())) return []; // a row of the table: "3: Arms of Hadar, ..."
    return line
      .slice(colon + 1)
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  });
}

/** The names of the lasting states of the high level features, as the riders on the hero carry them. */
export const CAPSTONE = {
  empty: 'Empty Body',
  defense: 'Superior Defense',
  nimbus: 'Holy Nimbus',
  champion: 'Elder Champion',
  angel: 'Avenging Angel',
  legend: 'Living Legend',
  innate: 'Innate Sorcery',
  trickster: 'Blessing of the Trickster',
  abjured: 'Abjure Enemy',
} as const;

export const stateOn = (t: Pick<Token, 'id' | 'riders'>, name: string): boolean => !!t.riders?.some((r) => r.spell === name && r.by === t.id);

/** A spell with a casting time of an action may be cast as a bonus action now (a surge of wild magic, an Elder Champion). */
export function swiftCast(t: Pick<Token, 'id' | 'riders'>, spell: Pick<SpellDef, 'castingTime'>): boolean {
  return spell.castingTime === 'action' && (stateOn(t, WILD.swift) || stateOn(t, CAPSTONE.champion));
}

/** Arcane Apotheosis: one Metamagic on each of the sorcerer's turns costs nothing while its Innate Sorcery lasts. `known`: it has the feature. */
export function metamagicGift(
  t: Pick<Token, 'id' | 'riders' | 'apotheosisOn'>,
  known: boolean,
  combat: Pick<Combat, 'active' | 'round' | 'turnTokenId'>,
): boolean {
  return known && stateOn(t, CAPSTONE.innate) && combat.active && combat.turnTokenId === t.id && t.apotheosisOn !== `${combat.round}:${t.id}`;
}

/** The states of the hero that give its ability checks advantage: a skill's (Stealth), an ability's (Charisma). The reason, or ''. */
export function checkEdge(t: Partial<Pick<Token, 'id' | 'riders'>> | undefined, ability: string, skill?: string): string {
  if (!t?.id) return '';
  if (skill === 'stealth' && t.riders?.some((r) => r.spell === CAPSTONE.trickster)) return CAPSTONE.trickster;
  return ability === 'cha' && stateOn({ id: t.id, riders: t.riders }, CAPSTONE.legend) ? CAPSTONE.legend : '';
}
