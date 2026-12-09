// What the Warlock's invocations do to a cantrip when it is cast: Agonizing Blast adds the Charisma modifier to its damage, Eldritch Spear
// lengthens its range, Repelling Blast pushes what it hits. The 2014 invocations work on Eldritch Blast; the 2024 ones on a cantrip the player chooses (Eldritch Blast until
// one is chosen).

import { featKey, type FeatDef } from './background';
import type { Character } from './character';
import { cantripTier, spellReachFeet, type SpellDef } from './spell';

/** The invocations that work on one chosen cantrip ("Choose one of your known Warlock cantrips ..."). */
export const invocationAsksCantrip = (feat: FeatDef): boolean => feat.category === 'invocation' && /choose one of your known warlock cantrips/i.test(feat.text);

const BOOSTS = new Set(['agonizingblast', 'eldritchspear', 'repellingblast']);

/** The cantrips an invocation that asks for one can be put on: known, dealing damage, and (Eldritch Spear) reaching 10 feet or more. */
export function invocationCantrips(feat: FeatDef, known: SpellDef[]): SpellDef[] {
  const spear = featKey(feat.name) === 'eldritchspear';
  return known.filter((s) => s.level === 0 && !!s.damage?.length && (!spear || (spellReachFeet(s.range) ?? 0) >= 10));
}

/** Does this invocation work on this spell: the cantrip chosen for it, else Eldritch Blast. */
function worksOn(feat: FeatDef, chosen: string | undefined, spell: SpellDef): boolean {
  if (spell.level !== 0) return false;
  if (invocationAsksCantrip(feat) && chosen) return chosen === spell.id;
  return /^eldritch blast$/i.test(spell.name.trim());
}

export interface CastBoost {
  /** Added to the damage of the cast (Agonizing Blast: the Charisma modifier for each beam). */
  flat: number;
  /** The reach of the spell in feet after the invocations (null: no distance to hold to). */
  reachFt: number | null;
  /** Repelling Blast: a creature this spell hits may be pushed this many feet straight away (0: no push). */
  pushFt: number;
  /** The largest size it works on ('L': "Large or smaller"); none: any size. */
  pushMaxSize?: string;
  /** The names of the invocations that changed this cast. */
  by: string[];
}

/**
 * What the hero's invocations add to the casting of `spell`. `feats` are the hero's feats (heroFeats), `chaMod` its Charisma modifier.
 * Eldritch Blast's beams are rolled together (its dice grow with the level), so Agonizing Blast is added once for every beam.
 */
export function invocationBoost(c: Pick<Character, 'level' | 'featChoices' | 'feats'>, feats: FeatDef[], spell: SpellDef, chaMod: number): CastBoost {
  const out: CastBoost = { flat: 0, reachFt: spellReachFeet(spell.range), pushFt: 0, by: [] };
  const beams = /^eldritch blast$/i.test(spell.name.trim()) ? cantripTier(c.level) : 1;
  for (const feat of feats) {
    const key = featKey(feat.name);
    if (feat.category !== 'invocation' || !BOOSTS.has(key)) continue;
    // a repeatable invocation taken more than once works on one cantrip a copy: the first copy's `spell`, then `also` ('' = Eldritch Blast)
    const choice = c.featChoices?.[feat.id];
    const copies = Math.max(1, (c.feats ?? []).filter((id) => id === feat.id).length);
    const chosen = invocationAsksCantrip(feat) ? [choice?.spell, ...(choice?.also ?? []).map((x) => x || undefined)].slice(0, copies) : [undefined];
    if (!chosen.some((x) => worksOn(feat, x, spell))) continue;
    if (key === 'agonizingblast' && spell.damage?.length) out.flat += chaMod * beams;
    else if (key === 'eldritchspear') {
      const m = /range increases by a number of feet equal to (\d+) times/i.exec(feat.text);
      const fixed = /its range is (\d+) feet/i.exec(feat.text);
      if (m) out.reachFt = (out.reachFt ?? 0) + Number(m[1]) * c.level;
      else if (fixed) out.reachFt = Math.max(out.reachFt ?? 0, Number(fixed[1]));
      else continue;
    } else if (key === 'repellingblast' && spell.damage?.length) {
      out.pushFt = Math.max(out.pushFt, Number(/up to (\d+) feet/i.exec(feat.text)?.[1] ?? 10));
      if (/large or smaller/i.test(feat.text)) out.pushMaxSize = 'L';
    } else continue;
    out.by.push(feat.name);
  }
  return out;
}
