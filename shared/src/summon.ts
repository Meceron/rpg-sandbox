// Spells that put something on the map (Mage Hand, Find Steed, Summon Beast, Spiritual Weapon ...): the cast leaves a placeholder token next
// to the caster. Its numbers are a starting point only (the DM sets the real ones); its owner moves it in the caster's turn and can dismiss it.

import type { SpellDef } from './spell';

/** What a summoning spell leaves on the map. */
export interface SummonInfo {
  /** The name of the placeholder token. */
  name: string;
  /** A creature (a steed, a familiar, a summoned spirit) or a thing (a spectral hand, a weapon, a sphere). */
  creature: boolean;
}

// the things: they have no real hit points, the placeholder has one
const THINGS =
  /^(mage hand|spiritual weapon|unseen servant|dancing lights|flaming sphere|bigby's hand|arcane hand|mordenkainen's sword|arcane sword|guardian of faith|animate objects|tiny servant)$/i;
// the creatures, by name: the "Find ..." and "Summon ..." / "Conjure ..." families and a few others
const CREATURES =
  /^(find familiar|find steed|find greater steed|phantom steed|animate dead|create undead|giant insect|summon .+|conjure .+|infernal calling|gate)$/i;
// "wall of ..." is not a summon (a wall stays on the map as an area)
const NOT = /^(wall of |conjure barrage|conjure volley)/i;

/** The spell's name without its book suffix ("Summon Beast (UA)" → "Summon Beast"). */
const plain = (name: string): string => name.replace(/\s*\(.*\)\s*$/, '').trim();

/** Does casting this spell leave something on the map? */
export function summonOf(spell: Pick<SpellDef, 'name'>): SummonInfo | null {
  const name = plain(spell.name);
  if (NOT.test(name)) return null;
  if (THINGS.test(name)) return { name, creature: false };
  if (CREATURES.test(name)) return { name, creature: true };
  return null;
}
