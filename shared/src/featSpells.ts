// The spells a feat or an invocation gives (Fey Touched, Shadow Touched, Magic Initiate, Armor of Shadows ...): cast without a slot once per
// long rest ("you can cast it once without a spell slot ... until you finish a Long Rest") or at will, with the feat's own spellcasting ability
// ("the ability increased by this feat", "Intelligence, Wisdom, or Charisma ... choose when you select this feat").
import { deriveStats, type Ability, type Catalog, type Character } from './character';
import { MENTAL, heroFeats } from './featRules';
import { spellGrants } from './spellGrants';
import { withSubclass } from './subclass';

export interface FeatSpell {
  spellId: string;
  featId: string;
  /** The feat's name, for the sheet and the log. */
  feat: string;
  /** How it is cast without a slot: once per long rest, at will; none: only with a slot. */
  free?: 'long' | 'atwill';
  ability: Ability;
}

/** How a feat's text lets its spells be cast without a slot. */
export function featFreeCast(text: string): FeatSpell['free'] {
  if (/\bat will\b/i.test(text)) return 'atwill';
  const once = /without (?:expending )?a spell slot/i.test(text) || /\bcast (?:it|the spell|that spell|this spell|each of these spells) once\b/i.test(text);
  return once && /long rest/i.test(text) ? 'long' : undefined;
}

/** The key a once-per-long-rest free cast is counted under (Token.featureUsed). */
export const featSpellKey = (spellId: string): string => `featspell:${spellId}`;

/** The spells the hero's feats give, by spell id (the first feat that gives a spell wins). Needs the spells in the catalog. */
export function featSpellsOf(c: Character, catalog: Catalog): Map<string, FeatSpell> {
  const out = new Map<string, FeatSpell>();
  const feats = new Map(heroFeats(c, catalog).map((f) => [f.id, f]));
  const d = deriveStats(c, catalog);
  const plain = catalog.classes.find((k) => k.id === c.classId);
  const classAbility = plain && withSubclass(plain, c.subclassId).spellcasting;
  const best = MENTAL.reduce((a, b) => (d.mods[b] > d.mods[a] ? b : a));
  for (const g of spellGrants(c, catalog)) {
    const feat = g.key.startsWith('feat:') ? feats.get(g.key.slice(5)) : undefined;
    if (!feat) continue;
    const choice = c.featChoices?.[feat.id];
    // the ability: the one the feat raised, the one chosen for it, a Warlock's Charisma for an invocation, the class's, the best mental one
    const ability =
      (/ability increased by this feat/i.test(feat.text) && choice?.ability && MENTAL.includes(choice.ability) ? choice.ability : undefined) ??
      (choice?.castWith && MENTAL.includes(choice.castWith) ? choice.castWith : undefined) ??
      (feat.category === 'invocation' ? 'cha' : undefined) ??
      classAbility ??
      best;
    const free = featFreeCast(feat.text);
    const picked = Object.entries(c.spellPicks ?? {})
      .filter(([key]) => key.startsWith(`${g.key}|`))
      .flatMap(([, ids]) => ids);
    for (const spellId of [...g.spells, ...picked])
      if (!out.has(spellId)) out.set(spellId, { spellId, featId: feat.id, feat: feat.name, ability, ...(free ? { free } : {}) });
  }
  return out;
}
