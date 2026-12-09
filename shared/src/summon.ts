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

// ---------- the stat block a summon gets: the bestiary creatures a spell lets the caster pick from ----------

/** What a spell lets its caster call: fixed names (a familiar, a steed) or a type with a challenge rating cap (Conjure Animals). */
interface SummonRule {
  names?: RegExp;
  types?: string[];
  maxCr?: number;
}

const FAMILIARS = /^(bat|cat|crab|frog|hawk|lizard|octopus|owl|poisonous snake|snake|quipper|rat|raven|sea horse|spider|weasel|toad)$/i;
const STEEDS = /^(warhorse|pony|camel|elk|mastiff|draft horse|riding horse)$/i;
const GREATER_STEEDS = /^(griffon|pegasus|peryton|dire wolf|rhinoceros|saber-toothed tiger)$/i;

const RULES: [RegExp, SummonRule][] = [
  [/^find familiar$/i, { names: FAMILIARS }],
  [/^(find steed|phantom steed)$/i, { names: STEEDS }],
  [/^find greater steed$/i, { names: GREATER_STEEDS }],
  [/^(animate dead|create undead)$/i, { names: /^(skeleton|zombie|ghoul|ghast|wight|mummy)$/i }],
  [/^giant insect$/i, { names: /^giant (centipede|spider|wasp|scorpion)$/i }],
  [/^conjure animals$/i, { types: ['beast'], maxCr: 2 }],
  [/^conjure woodland beings$/i, { types: ['fey'], maxCr: 2 }],
  [/^conjure minor elementals$/i, { types: ['elemental'], maxCr: 2 }],
  [/^conjure elemental$/i, { types: ['elemental'], maxCr: 5 }],
  [/^conjure fey$/i, { types: ['fey'], maxCr: 6 }],
  [/^conjure celestial$/i, { types: ['celestial'], maxCr: 4 }],
];

/** The bestiary creatures this spell's caster may pick as the summon (empty when the spell has no stat block to give). One entry per name: the first book wins. */
export function summonChoices<M extends { name: string; type: string; crNum: number }>(spell: Pick<SpellDef, 'name'>, monsters: readonly M[]): M[] {
  const rule = RULES.find(([re]) => re.test(plain(spell.name)))?.[1];
  if (!rule) return [];
  const seen = new Set<string>();
  const out: M[] = [];
  for (const m of monsters) {
    const fits = rule.names ? rule.names.test(m.name) : !!rule.types?.includes(m.type) && m.crNum <= (rule.maxCr ?? 0);
    const key = m.name.toLowerCase();
    if (!fits || seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out.sort((a, b) => a.crNum - b.crNum || a.name.localeCompare(b.name));
}

/** Does casting this spell leave something on the map? */
export function summonOf(spell: Pick<SpellDef, 'name'>): SummonInfo | null {
  const name = plain(spell.name);
  if (NOT.test(name)) return null;
  if (THINGS.test(name)) return { name, creature: false };
  if (CREATURES.test(name)) return { name, creature: true };
  return null;
}
