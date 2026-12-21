// The spells a feat or an invocation gives (Fey Touched, Shadow Touched, Magic Initiate, Armor of Shadows ...): cast without a slot once per
// long rest ("you can cast it once without a spell slot ... until you finish a Long Rest") or at will, with the feat's own spellcasting ability
// ("the ability increased by this feat", "Intelligence, Wisdom, or Charisma ... choose when you select this feat"). A race's spells the same way
// (a Tiefling's Hellish Rebuke "as a 2nd-level spell ... you regain the ability to cast it when you finish a long rest", Charisma).
import { deriveStats, type Ability, type Catalog, type Character, type RaceDef } from './character';
import { MENTAL, featListOf, heroFeats } from './featRules';
import { spellGrants } from './spellGrants';
import { withSubclass } from './subclass';
import { raceOf } from './race';

export interface FeatSpell {
  spellId: string;
  /** The feat's id, or "race" for the race's spells. */
  featId: string;
  /** The feat's (or the race's) name, for the sheet and the log. */
  feat: string;
  /** How it is cast without a slot: once per long rest, at will; none: only with a slot. */
  free?: 'long' | 'atwill';
  /** The level a free cast is cast at, when the text says ("as a 2nd-level spell"); none: the spell's own. */
  level?: number;
  /** The free cast takes this instead of the spell's own casting time (Pact of the Chain: Find Familiar "as a Magic action"). */
  castAs?: 'action' | 'bonus';
  /** Free casts between long rests (absent: one). */
  uses?: number;
  ability: Ability;
}

const ABILITY_WORDS: Record<string, Ability> = { intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does the race let the player choose the ability of its spells ("Intelligence, Wisdom, or Charisma is your spellcasting ability")? */
export const raceAsksCastAbility = (race: Pick<RaceDef, 'traits'> | undefined): boolean =>
  !!race?.traits.some((t) => /Intelligence, Wisdom, or Charisma is your spellcasting ability/i.test(t.text ?? ''));

/** The one ability a race's spells use ("Charisma is your spellcasting ability for ..."), if its text names one. */
export function raceSpellAbility(race: Pick<RaceDef, 'traits'>): Ability | undefined {
  for (const t of race.traits) {
    const m = /(?<!or |, )\b(Intelligence|Wisdom|Charisma) is your spellcasting ability/i.exec(t.text ?? '');
    if (m) return ABILITY_WORDS[m[1].toLowerCase()];
  }
  return undefined;
}

/** How a race's trait lets one of its spells be cast without a slot, and at which level ("as a 2nd-level spell"). */
export function raceFreeCast(race: Pick<RaceDef, 'traits'>, spellName: string): Pick<FeatSpell, 'free' | 'level'> {
  const name = new RegExp(`\\b${escapeRe(spellName)}\\b`, 'i');
  const trait = race.traits.find((t) => name.test(t.text ?? ''));
  if (!trait) return {};
  const text = trait.text ?? '';
  const sentence = text.split(/(?<=[.;])\s+|\n/).find((x) => name.test(x)) ?? '';
  const at = new RegExp(`\\b${escapeRe(spellName)} spell as a (\\d)(?:st|nd|rd|th)-level spell`, 'i').exec(text);
  const level = at ? { level: Number(at[1]) } : {};
  if (/\bat will\b/i.test(sentence)) return { free: 'atwill', ...level };
  const once = /\bonce\b|without (?:expending )?a spell slot|regain the ability to cast/i.test(text);
  return once && /long rest/i.test(text) ? { free: 'long', ...level } : level;
}

/** How a feat's text lets its spells be cast without a slot. */
export function featFreeCast(text: string): FeatSpell['free'] {
  if (/\bat will\b/i.test(text)) return 'atwill';
  const noSlot = /without (?:expending )?a spell slot/i.test(text);
  const once = noSlot || /\bcast (?:it|the spell|that spell|this spell|each of these spells) once\b/i.test(text);
  if (once && /long rest/i.test(text)) return 'long';
  // "can cast it as a Magic action without expending a spell slot" and nothing limits it (Pact of the Chain): as often as wanted
  return noSlot && !/\bonce\b|\brest\b/i.test(text) ? 'atwill' : undefined;
}

/** The casting time a feat's free cast takes, when its text says ("cast it as a Magic action", "as a Bonus Action"). */
export function featCastAs(text: string): FeatSpell['castAs'] {
  const m = /\bcast (?:it|the spell|that spell|this spell) as an? (Magic action|action|Bonus Action)\b/i.exec(text);
  return m ? (/bonus/i.test(m[1]) ? 'bonus' : 'action') : undefined;
}

/** The spellcasting ability of a class list a feat's spells come from (the 2014 Magic Initiate). */
const LIST_ABILITY: Record<string, Ability> = { Bard: 'cha', Cleric: 'wis', Druid: 'wis', Sorcerer: 'cha', Warlock: 'cha', Wizard: 'int' };

/** The 2024 Ranger's free Hunter's Marks a long rest, by the Ranger level. */
export const favoredEnemyUses = (level: number): number => (level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 3 : 2);

/** The free casts of a feat's spell left, by what the token spent (featureUsed); null: at will. */
export function featFreeLeft(fs: Pick<FeatSpell, 'free' | 'uses' | 'spellId'>, used: Record<string, number> | undefined): number | null {
  if (fs.free === 'atwill') return null;
  if (fs.free !== 'long') return 0;
  return Math.max(0, (fs.uses ?? 1) - (used?.[featSpellKey(fs.spellId)] ?? 0));
}

/** The key a once-per-long-rest free cast is counted under (Token.featureUsed). */
export const featSpellKey = (spellId: string): string => `featspell:${spellId}`;

/** The spells the hero's feats and race give, by spell id (the first feat that gives a spell wins, the race comes last). Needs the spells in the catalog. */
export function featSpellsOf(c: Character, catalog: Catalog): Map<string, FeatSpell> {
  const out = new Map<string, FeatSpell>();
  const feats = new Map(heroFeats(c, catalog).map((f) => [f.id, f]));
  const d = deriveStats(c, catalog);
  const plain = catalog.classes.find((k) => k.id === c.classId);
  const classAbility = plain && withSubclass(plain, c.subclassId).spellcasting;
  const best = MENTAL.reduce((a, b) => (d.mods[b] > d.mods[a] ? b : a));
  const grants = spellGrants(c, catalog);
  for (const g of grants) {
    const feat = g.key.startsWith('feat:') ? feats.get(g.key.slice(5)) : undefined;
    if (!feat) continue;
    const choice = c.featChoices?.[feat.id];
    // the ability: the one the feat raised, the one chosen for it, a Warlock's Charisma for an invocation, the class's, the best mental one
    const ability =
      (/ability increased by this feat/i.test(feat.text) && choice?.ability && MENTAL.includes(choice.ability) ? choice.ability : undefined) ??
      (choice?.castWith && MENTAL.includes(choice.castWith) ? choice.castWith : undefined) ??
      LIST_ABILITY[featListOf(c, feat, catalog) ?? ''] ?? // the 2014 Magic Initiate: the ability of the class picked
      (feat.category === 'invocation' ? 'cha' : undefined) ??
      classAbility ??
      best;
    const free = featFreeCast(feat.text);
    const castAs = featCastAs(feat.text);
    const picked = Object.entries(c.spellPicks ?? {})
      .filter(([key]) => key.startsWith(`${g.key}|`))
      .flatMap(([, ids]) => ids);
    for (const spellId of [...g.spells, ...picked])
      if (!out.has(spellId))
        out.set(spellId, { spellId, featId: feat.id, feat: feat.name, ability, ...(free ? { free } : {}), ...(free && castAs ? { castAs } : {}) });
  }
  // the 2024 Ranger's Favored Enemy: Hunter's Mark without a slot, twice a long rest, more with the level (the Favored Enemy column: 2, 3, 4, 5, 6)
  const favored = (plain?.features ?? []).find(
    (f) => f.level <= c.level && /^favored enemy$/i.test(f.name.trim()) && /without expending a spell slot/i.test(f.text ?? ''),
  );
  const classGrant = grants.find((g) => g.key === 'class');
  if (favored && classGrant)
    for (const spellId of classGrant.spells)
      if (!out.has(spellId) && /hunter'?s mark/i.test(catalog.spells?.find((s) => s.id === spellId)?.name ?? ''))
        out.set(spellId, { spellId, featId: 'class', feat: 'Favored Enemy', ability: classAbility ?? 'wis', free: 'long', uses: favoredEnemyUses(c.level) });
  const race = raceOf(c, catalog);
  const raceGrant = grants.find((g) => g.key === 'race');
  if (race && raceGrant) {
    const chosen = raceAsksCastAbility(race) && c.raceCastWith && MENTAL.includes(c.raceCastWith) ? c.raceCastWith : undefined;
    const ability = chosen ?? raceSpellAbility(race) ?? best;
    const picked = Object.entries(c.spellPicks ?? {})
      .filter(([key]) => key.startsWith('race|'))
      .flatMap(([, ids]) => ids);
    for (const spellId of [...raceGrant.spells, ...picked]) {
      if (out.has(spellId)) continue;
      const spell = catalog.spells?.find((s) => s.id === spellId);
      out.set(spellId, { spellId, featId: 'race', feat: race.name, ability, ...(spell ? raceFreeCast(race, spell.name) : {}) });
    }
  }
  return out;
}
