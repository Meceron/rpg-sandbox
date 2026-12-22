// Spells that put something on the map (Mage Hand, Find Steed, Summon Beast, Spiritual Weapon ...): the cast leaves a placeholder token next
// to the caster. Its numbers are a starting point only (the DM sets the real ones); its owner moves it in the caster's turn and can dismiss it.

import type { MonsterDef } from './monster';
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
  /** The spell calls a pack: as many creatures as fit in the CR (one of CR 2, two of CR 1, four of CR 1/2, eight of CR 1/4). */
  pack?: boolean;
  /** The spell's own text must say this (when the text is known): the 2014 wording lists the creatures, the 2024 one gives the spell's own stat block instead. */
  needs?: RegExp;
}

const FAMILIARS = /^(bat|cat|crab|frog|hawk|lizard|octopus|owl|poisonous snake|snake|quipper|rat|raven|sea horse|spider|weasel|toad)$/i;
const STEEDS = /^(warhorse|pony|camel|elk|mastiff|draft horse|riding horse)$/i;
const GREATER_STEEDS = /^(griffon|pegasus|peryton|dire wolf|rhinoceros|saber-toothed tiger)$/i;

const RULES: [RegExp, SummonRule][] = [
  [/^find familiar$/i, { names: FAMILIARS }],
  [/^find steed$/i, { names: STEEDS, needs: /warhorse|mastiff|camel/i }],
  [/^find greater steed$/i, { names: GREATER_STEEDS, needs: /griffon|pegasus/i }],
  [/^(animate dead|create undead)$/i, { names: /^(skeleton|zombie|ghoul|ghast|wight|mummy)$/i }],
  [/^summon beast$/i, { names: /^bestial spirit$/i }],
  [/^summon fey$/i, { names: /^fey spirit$/i }],
  [/^summon undead$/i, { names: /^undead spirit$/i }],
  [/^summon celestial$/i, { names: /^celestial spirit$/i }],
  [/^summon construct$/i, { names: /^construct spirit$/i }],
  [/^summon elemental$/i, { names: /^elemental spirit$/i }],
  [/^summon aberration$/i, { names: /^aberrant spirit$/i }],
  [/^summon fiend$/i, { names: /^fiendish spirit$/i }],
  [/^summon dragon$/i, { names: /^draconic spirit$/i }],
  [/^conjure animals$/i, { types: ['beast'], maxCr: 2, pack: true, needs: /challenge rating/i }],
  [/^conjure woodland beings$/i, { types: ['fey'], maxCr: 2, pack: true, needs: /challenge rating/i }],
  [/^conjure minor elementals$/i, { types: ['elemental'], maxCr: 2, pack: true, needs: /challenge rating/i }],
  [/^conjure elemental$/i, { types: ['elemental'], maxCr: 5, needs: /challenge rating/i }],
  [/^conjure fey$/i, { types: ['fey'], maxCr: 6, needs: /challenge rating/i }],
  [/^conjure celestial$/i, { types: ['celestial'], maxCr: 4, needs: /challenge rating/i }],
];

type SummonSpell = Pick<SpellDef, 'name'> & { text?: string };

/** The rule of a spell; none when its text (if known) is not the wording the rule was written for. */
function ruleOf(spell: SummonSpell): SummonRule | undefined {
  const rule = RULES.find(([re]) => re.test(plain(spell.name)))?.[1];
  return rule?.needs && spell.text && !rule.needs.test(spell.text) ? undefined : rule;
}

/**
 * The familiar forms a warlock's pact adds to Find Familiar: Pact of the Chain's "special forms: Imp, Pseudodragon, Quasit ...", the WoW Pact
 * of the Legion's "you summon a Fel Imp familiar".
 */
export function pactFamiliarForms(feats: readonly { text?: string }[]): string[] {
  const out: string[] = [];
  for (const f of feats) {
    const text = f.text ?? '';
    const special = /\bspecial forms?:?\s*([^.(]+)/i.exec(text);
    if (special) for (const n of special[1].split(/,\s*(?:or\s+)?|\s+or\s+/)) if (n.trim()) out.push(n.trim().replace(/^(?:a|an)\s+/i, ''));
    const one = /\byou summon an? ([A-Z][\w' -]*?) familiar\b/.exec(text);
    if (one) out.push(one[1].trim());
  }
  return [...new Set(out.map((n) => n.toLowerCase()))];
}

/** Does a pact fix the familiar to one form (the WoW Pact of the Legion: "you summon a Fel Imp familiar"), in place of the normal ones? */
export const pactFixesFamiliar = (feats: readonly { text?: string }[]): boolean =>
  feats.some((f) => /\byou summon an? [A-Z][\w' -]*? familiar\b/.test(f.text ?? ''));

/**
 * The bestiary creatures this spell's caster may pick as the summon (empty when the spell has no stat block to give). One entry per name: the
 * first book wins. `forms`: the familiar forms of the caster's pact (Find Familiar only), by lower case name; `only`: the pact's forms are
 * the only ones (the Legion's Fel Imp, when the hero has the spell from nothing else). The 2024 spell's "another Beast that has a Challenge
 * Rating of 0" lets any such beast be the familiar.
 */
export function summonChoices<M extends { name: string; type: string; crNum: number }>(
  spell: SummonSpell,
  monsters: readonly M[],
  forms: readonly string[] = [],
  only = false,
): M[] {
  const rule = ruleOf(spell);
  if (!rule) return [];
  const familiar = /^find familiar$/i.test(plain(spell.name));
  const pact = familiar ? new Set(forms) : new Set<string>();
  const fixed = familiar && only && pact.size > 0;
  const anyCr0Beast = familiar && /beast that has a challenge rating of 0/i.test(spell.text ?? '');
  const seen = new Set<string>();
  const out: M[] = [];
  for (const m of monsters) {
    const normal = rule.names
      ? rule.names.test(m.name) || (anyCr0Beast && m.type.toLowerCase() === 'beast' && m.crNum === 0)
      : !!rule.types?.includes(m.type) && m.crNum <= (rule.maxCr ?? 0);
    const fits = pact.has(m.name.toLowerCase()) || (!fixed && normal);
    const key = m.name.toLowerCase();
    if (!fits || seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out.sort((a, b) => a.crNum - b.crNum || a.name.localeCompare(b.name));
}

/** How many of this creature the spell calls: a pack spell fills its CR (CR 2: 1, CR 1: 2, CR 1/2: 4, CR 1/4 or less: 8), any other spell calls one. */
export function summonMaxCount(spell: SummonSpell, monster: { crNum: number }): number {
  const rule = ruleOf(spell);
  if (!rule?.pack || !rule.maxCr) return 1;
  return monster.crNum <= 0 ? 8 : Math.max(1, Math.min(8, Math.floor(rule.maxCr / monster.crNum)));
}

/** Does casting this spell leave something on the map? */
export function summonOf(spell: Pick<SpellDef, 'name'>): SummonInfo | null {
  const name = plain(spell.name);
  if (NOT.test(name)) return null;
  if (THINGS.test(name)) return { name, creature: false };
  if (CREATURES.test(name)) return { name, creature: true };
  return null;
}

// ---------- the 2024 Summon spirits: the stat block grows with the slot the spell was cast with ----------

/** AC = ac + the spell's level; HP = hp + perLevel for each spell level above `above` (the lowest variant's HP where the spirit has several). */
const SPIRITS: Record<string, { ac: number; hp: number; above: number; perLevel: number }> = {
  'aberrant spirit': { ac: 11, hp: 40, above: 4, perLevel: 10 },
  'bestial spirit': { ac: 11, hp: 20, above: 2, perLevel: 5 },
  'celestial spirit': { ac: 11, hp: 40, above: 5, perLevel: 10 },
  'construct spirit': { ac: 13, hp: 40, above: 4, perLevel: 15 },
  'draconic spirit': { ac: 14, hp: 50, above: 5, perLevel: 10 },
  'elemental spirit': { ac: 11, hp: 50, above: 4, perLevel: 10 },
  'fey spirit': { ac: 12, hp: 30, above: 3, perLevel: 10 },
  'fiendish spirit': { ac: 12, hp: 40, above: 6, perLevel: 15 },
  'undead spirit': { ac: 11, hp: 20, above: 3, perLevel: 10 },
};

/** The variants a spirit can be cast as (the "X Only" actions and traits of its stat block), with what a variant changes: its own base HP, extra AC. */
const VARIANTS: Record<string, Record<string, { hp?: number; ac?: number }>> = {
  'aberrant spirit': { Beholderkin: {}, 'Mind Flayer': {}, Slaad: {} },
  'bestial spirit': { Air: { hp: 20 }, Land: { hp: 30 }, Water: { hp: 30 } },
  'celestial spirit': { Avenger: {}, Defender: { ac: 2 } },
  'construct spirit': { Clay: {}, Metal: {}, Stone: {} },
  'elemental spirit': { Air: {}, Earth: {}, Fire: {}, Water: {} },
  'fiendish spirit': { Demon: { hp: 50 }, Devil: { hp: 40 }, Yugoloth: { hp: 60 } },
  'undead spirit': { Ghostly: { hp: 30 }, Putrid: { hp: 30 }, Skeletal: { hp: 20 } },
};

/** The variants a spirit can be cast as (none for a spirit without any, or any other creature). */
export const spiritVariants = (m: Pick<MonsterDef, 'name'>): string[] => Object.keys(VARIANTS[m.name.toLowerCase()] ?? {});

/** Does a stat block entry apply to this variant? An entry named "... (Slaad Only)" / "(Land and Water Only)" only to those; an unmarked one to all. */
function appliesTo(name: string, variant: string): boolean {
  const only = /\(([^)]*?)\s+only\)/i.exec(name);
  if (!only) return true;
  return only[1].split(/,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+/i).some((v) => v.trim().toLowerCase() === variant.toLowerCase());
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Is this bestiary entry one of the Summon spells' spirits (whose numbers depend on the spell)? */
export const isSpirit = (m: Pick<MonsterDef, 'name'>): boolean => m.name.toLowerCase() in SPIRITS;

/**
 * The spirit as it stands for a cast with a slot of `level` by a caster with spell attack bonus `bonus`: HP, AC and the actions with the numbers filled in
 * ("Bonus equals your spell attack modifier" → "+7", "1d8 + 4 + summonSpellLevel" → "13 (1d8 + 7)", "half this spell's level" attacks → a count).
 * Null for any other creature.
 */
export function scaleSpirit(m: MonsterDef, level: number, bonus: number, variant?: string): MonsterDef | null {
  const rule = SPIRITS[m.name.toLowerCase()];
  if (!rule) return null;
  const chosen = variant ? Object.entries(VARIANTS[m.name.toLowerCase()] ?? {}).find(([v]) => v.toLowerCase() === variant.toLowerCase()) : undefined;
  const kept = <T extends { name: string }>(list: T[]): T[] => (chosen ? list.filter((e) => appliesTo(e.name, chosen[0])) : list);
  const attacks = Math.max(1, Math.floor(level / 2));
  const fill = (text: string): string =>
    text
      .replace(/Bonus equals your spell attack modifier/gi, bonus < 0 ? `${bonus}` : `+${bonus}`)
      .replace(/(\d+)d(\d+)\s*\+\s*(\d+)\s*\+\s*summonSpellLevel\s+([A-Za-z]+)/g, (_, n: string, d: string, flat: string, type: string) => {
        const f = Number(flat) + level;
        return `${Math.floor((Number(n) * (Number(d) + 1)) / 2) + f} (${n}d${d} + ${f}) ${type.toLowerCase()}`;
      })
      .replace(
        /a number of (?:([A-Za-z' -]+?) )?attacks equal to half (?:this|the) spell's level \(round down\)/i,
        (_, name?: string) => `${WORDS[Math.min(attacks, 9)]} ${name ? `${name} ` : ''}${attacks === 1 ? 'attack' : 'attacks'}`,
      );
  return {
    ...m,
    hp: (chosen?.[1].hp ?? rule.hp) + rule.perLevel * Math.max(0, level - rule.above),
    ac: rule.ac + level + (chosen?.[1].ac ?? 0),
    ...(chosen ? { name: `${chosen[0]} ${m.name}`, traits: kept(m.traits) } : {}),
    actions: kept(m.actions).map((a) => ({ ...a, text: fill(a.text ?? '') })),
  };
}

// ---------- a Beast Master's Primal Companion: the stat block grows with the ranger ----------

const COMPANIONS: Record<string, { hp: number; perLevel: number }> = {
  land: { hp: 5, perLevel: 5 },
  sea: { hp: 5, perLevel: 5 },
  sky: { hp: 4, perLevel: 4 },
};
/** Which Primal Companion a bestiary entry is (land, sea, sky); undefined for anything else. */
export const companionKind = (m: Pick<MonsterDef, 'name'>): string | undefined => {
  const kind = /^beast of the (land|sea|sky)$/i.exec(m.name.trim())?.[1].toLowerCase();
  return kind;
};
const signed = (n: number): string => (n < 0 ? `${n}` : `+${n}`);
/**
 * The companion of a ranger of `level` with this spell attack bonus and Wisdom modifier: AC 13 + Wisdom, HP by level, the strike's numbers
 * filled in, the proficiency bonus on every save (Primal Bond). The charge of the Beast of the Land is no part of every hit: it becomes a
 * trait of its own. Null for any other creature.
 */
export function scaleCompanion(m: MonsterDef, level: number, bonus: number, wis: number): MonsterDef | null {
  const rule = COMPANIONS[companionKind(m) ?? ''];
  if (!rule) return null;
  const prof = bonus - wis;
  const traits = [...m.traits];
  const actions = m.actions.map((a) => {
    const text = (a.text ?? '')
      .replace(/Bonus equals your spell attack modifier/gi, signed(bonus))
      .replace(
        /(\d+)d(\d+)\s*\+\s*(\d+)\s+plus your Wisdom modifier\s+([A-Za-z]+)(?:,? (?:or )?[A-Za-z]+)*? damage/gi,
        (_, n: string, d: string, flat: string, type: string) => {
          const f = Number(flat) + wis;
          return `${Math.floor((Number(n) * (Number(d) + 1)) / 2) + f} (${n}d${d} ${f < 0 ? '-' : '+'} ${Math.abs(f)}) ${type.toLowerCase()} damage`;
        },
      )
      .replace(/escape DC equals your spell save DC/gi, `escape DC ${8 + bonus}`);
    const at = text.search(/If the beast moved at least/i);
    if (at < 0) return { ...a, text };
    traits.push({ name: 'Charge', text: text.slice(at) });
    return { ...a, text: text.slice(0, at).trim() };
  });
  const saves = (['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map(
    (k) => `${k[0].toUpperCase()}${k.slice(1)} ${signed(Math.floor(((m.abilities?.[k] ?? 10) - 10) / 2) + prof)}`,
  );
  return { ...m, hp: rule.hp + rule.perLevel * level, ac: 13 + wis, saves, traits, actions };
}
