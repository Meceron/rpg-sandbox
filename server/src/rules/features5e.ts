// What a hero's class features look like at the table: which of them do something, how many uses are left. The effects themselves are in dnd5e.ts.
import {
  deriveStats,
  featureMax,
  featureRecharge,
  featKey,
  featureRulesFor,
  heroFeats,
  normalizeFeatureName,
  type Character,
  type Derived,
  type FeatureCtx,
  type FeatureRule,
  type FeatureView,
  type HitDiceView,
  type Token,
  usageKey,
} from '@rpg/shared';
import { catalogOf, getCharacterBook, type Room } from '../room-core';

export interface Hero {
  c: Character;
  d: Derived;
  rules: FeatureRule[];
  ctx: FeatureCtx;
}

/** The sheet of a hero token and the features of it that the engine knows; null for anything without a character sheet (a monster, a plain token). */
/** 2014 wording of Great Weapon Master and Sharpshooter: "take a -5 penalty to the attack roll ... add +10 to the attack's damage". */
const POWER_TRADE = /penalty to the attack roll/i;
/** The feats the features table knows, by feat key: the name of the rule for the feat's text (its edition). */
const FEAT_RULE_NAMES: Record<string, (text: string) => string> = {
  lucky: (text) => (/proficiency bonus/i.test(text) ? 'lucky' : 'lucky 2014'),
  greatweaponmaster: (text) => (POWER_TRADE.test(text) ? 'great weapon master 2014' : 'great weapon master'),
  sharpshooter: (text) => (POWER_TRADE.test(text) ? 'sharpshooter 2014' : 'sharpshooter'),
  savageattacker: () => 'savage attacker',
  // 2024: "Guardian. Immediately after a creature within 5 feet of you takes the Disengage action ..."
  sentinel: (text) => (/guardian|takes the disengage action/i.test(text) ? 'sentinel' : 'sentinel 2014'),
  polearmmaster: () => 'polearm master',
  spellsniper: () => 'spell sniper',
  mobile: () => 'mobile',
  speedy: () => 'speedy',
  // 2024: "Guarded Mind. If you fail an Intelligence, a Wisdom, or a Charisma saving throw ..."
  mageslayer: (text) => (/guarded mind/i.test(text) ? 'mage slayer' : 'mage slayer 2014'),
  crossbowexpert: (text) => (/bonus action to attack with a hand crossbow/i.test(text) ? 'crossbow expert 2014' : 'crossbow expert'),
};
/** Their names as a sheet's feature (a fighting-style feat is listed there too): only the feat above counts. */
const FEAT_FEATURES = [
  'lucky',
  'great weapon master',
  'sharpshooter',
  'savage attacker',
  'sentinel',
  'polearm master',
  'spell sniper',
  'crossbow expert',
  'mage slayer',
  'mobile',
  'speedy',
];

export function heroOf(room: Room, t: Token): Hero | null {
  if (t.kind !== 'pc' || !t.characterId) return null;
  const c = getCharacterBook().get(t.characterId);
  if (!c) return null;
  const catalog = catalogOf(c.rulesetId, c.worldId);
  const d = deriveStats(c, catalog);
  // the feats with an effect, by edition: Lucky (2024: as many luck points as the proficiency bonus; 2014: three), Great Weapon Master and
  // Sharpshooter (2014: the -5 / +10 trade), Savage Attacker
  const feats = heroFeats(c, catalog).flatMap((f) => {
    const key = featKey(f.name);
    const name = FEAT_RULE_NAMES[key]?.(f.text ?? '');
    return name ? [{ source: f.name, name, text: f.text }] : [];
  });
  // the sheet's own "Lucky" (the feat's name, a halfling's trait of the same name) is not the luck points: those come from the feat above
  const own = d.features.filter((f) => !FEAT_FEATURES.includes(normalizeFeatureName(f.name)));
  return { c, d, rules: featureRulesFor([...own, ...feats]), ctx: { level: Math.min(20, Math.max(1, c.level)), mods: d.mods } };
}

/** Uses left of a limited feature (null = no limit). */
export function usesLeft(t: Token, rule: FeatureRule, ctx: FeatureCtx): number | null {
  const max = featureMax(rule, ctx);
  return max === null ? null : Math.max(0, max - (t.featureUsed?.[usageKey(rule)] ?? 0));
}

/** How many uses of a feature (a pool) are spent. */
export const featureUsedOf = (t: Token, key: string): number => t.featureUsed?.[key] ?? 0;

/**
 * What pays for a feature with no use left: a spell slot (a 2024 paladin's transformation: 5th level), 2 sorcery points (Innate Sorcery
 * with Sorcery Incarnate). null: nothing does, or there is none of it; `what` is said either way.
 */
export function reviveOf(t: Token, hero: Hero, rule: FeatureRule): { what: string; pay: (() => void) | null } | null {
  const slot = rule.revive?.slot;
  if (slot) {
    const at = hero.d.spellSlots.findIndex((n, i) => i + 1 >= slot && n - (t.slotsUsed?.[i] ?? 0) > 0);
    const pay = () => {
      t.slotsUsed ??= Array(9).fill(0);
      t.slotsUsed[at] += 1;
    };
    return { what: `egy ${at < 0 ? slot : at + 1}. szintű varázshely`, pay: at < 0 ? null : pay };
  }
  const points =
    rule.key === 'innate-sorcery' && hero.rules.some((r) => r.key === 'sorcery-incarnate') ? hero.rules.find((r) => r.pool === 'sorcery') : undefined;
  if (!points) return null;
  return { what: '2 varázslópont', pay: (usesLeft(t, points, hero.ctx) ?? 0) >= 2 ? () => spendUses(t, points, 2) : null };
}

export function spendUses(t: Token, rule: FeatureRule, n: number): void {
  const key = usageKey(rule);
  t.featureUsed = { ...t.featureUsed, [key]: (t.featureUsed?.[key] ?? 0) + n };
}

/** The hit dice of a hero: one per level. */
export function hitDiceOf(t: Token, hero: Hero): HitDiceView {
  const max = hero.ctx.level;
  return { die: hero.d.cls?.hitDie ?? 8, max, left: Math.max(0, max - (t.hitDiceUsed ?? 0)) };
}

/** The features a client lists for a hero (the automatic ones too: the list says what they do). */
export function featureViews(t: Token, hero: Hero): FeatureView[] {
  return hero.rules.map((rule) => {
    const left = usesLeft(t, rule, hero.ctx);
    const revive = left === 0 && !rule.auto ? reviveOf(t, hero, rule) : null;
    const shown = rule.label ?? hero.d.features.find((f) => rule.names.includes(normalizeFeatureName(f.name)))?.name ?? rule.names[0];
    return {
      key: rule.key,
      name: shown,
      summary: rule.summary,
      // the 2014 Circle of the Moon shapes with a bonus action
      cost: rule.key === 'wild-shape-2014' && hero.d.features.some((f) => normalizeFeatureName(f.name) === 'circle forms') ? 'bonus' : rule.cost,
      ...(rule.target ? { target: rule.target } : {}),
      recharge: featureRecharge(rule, hero.ctx),
      max: featureMax(rule, hero.ctx),
      left,
      ...(revive?.pay ? { revive: revive.what } : {}),
      ...(rule.restOnly ? { restOnly: true } : {}),
      ...(rule.auto ? { auto: true } : {}),
      ...(rule.aimed ? { aimed: true } : {}),
      ...(rule.range ? { range: rule.range } : {}),
      ...(rule.choices ? { choices: rule.choices } : {}),
      ...(rule.key === 'portent' ? { choices: (t.portent ?? []).map((n) => ({ value: `${n}`, label: `d20: ${n}` })) } : {}),
      ...((rule.key === 'rage' && t.raging) ||
      (rule.key.startsWith('indomitable') && t.indomitable) ||
      (rule.key.startsWith('wild-shape') && t.wild) ||
      (rule.key === 'destructive-wrath' && t.destructive)
        ? { active: true }
        : {}),
    };
  });
}
