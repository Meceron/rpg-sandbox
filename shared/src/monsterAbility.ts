// What a monster's stat block says beyond its attacks: the limits on its abilities (Recharge 5–6, X/Day, recharges after a rest), the
// abilities that ask for a saving throw (a dragon's breath, Wing Attack, Frightful Presence), and its legendary actions. Pure text reading,
// in the wordings the catalog holds: 2014 ("DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much"),
// 2024 ("Dexterity Saving Throw: DC 21 ... Failure: ... Success: Half damage.") and the 5e.tools importer's Hungarian one ("DEX mentő DC 21").
import type { Ability, Trait } from './character';
import { monsterAttacks, parseDamageExpr, parseMonsterAttack, type DamagePart } from './attack';
import type { MonsterDef } from './monster';
import type { SpellArea, SpellDef } from './spell';
import type { Combat, Token } from './types';

/** The parts of a stat block whose entries a monster uses (the traits are not used: they just are). */
export type AbilitySection = 'actions' | 'bonus' | 'reactions' | 'legendary';
export const ABILITY_SECTIONS: AbilitySection[] = ['actions', 'bonus', 'reactions', 'legendary'];

/** How often an ability can be used: it comes back on a d6 roll at the start of the monster's turn, after a rest, or so many times a day. */
export type AbilityLimit = { kind: 'recharge'; min: number } | { kind: 'rest' } | { kind: 'day'; per: number };

/** The key of an entry on a token (`Token.abilityUsed`): its section and its place in it. */
export const abilityKey = (section: AbilitySection, index: number): string => `${section}:${index}`;

/**
 * The limit an entry's name carries: "Fire Breath (Recharge 5–6)", "(Recharge 6)", "(Recharges after a Short or Long Rest)", "(3/Day)",
 * "(1/Day Each)". An older 5e.tools import lost the word and kept the number ("Fire Breath 5"): a lone 2–6 at the end is read so too.
 */
export function abilityLimit(name: string): AbilityLimit | null {
  const r = /\(\s*recharge\s+(\d)(?:\s*[–—-]\s*6)?\s*\)/i.exec(name);
  if (r) return { kind: 'recharge', min: Math.min(6, Math.max(2, Number(r[1]))) };
  if (/\(\s*recharges?\s+after\s+a\s+(?:short\s+or\s+)?long\s+rest\s*\)/i.test(name)) return { kind: 'rest' };
  const d = /\(\s*(\d+)\s*\/\s*day(?:\s+each)?\s*\)/i.exec(name);
  if (d) return { kind: 'day', per: Math.max(1, Number(d[1])) };
  const legacy = /\s([2-6])$/.exec(name.trim());
  if (legacy) return { kind: 'recharge', min: Number(legacy[1]) };
  return null;
}

/** "Fire Breath (Recharge 5–6)" / "Fire Breath 5" / "Wing Attack (Costs 2 Actions)" -> "Fire Breath" / "Wing Attack". */
export const abilityBaseName = (name: string): string =>
  name
    .replace(/\s*\((?:recharge|recharges|costs|\d+\s*\/\s*day)[^)]*\)/gi, '')
    .replace(/\s[2-6]$/, '')
    .trim();

/** The limit in words, for the DM's panels: "újratöltés 5–6", "pihenőnként", "3/nap". */
export const abilityLimitLabel = (l: AbilityLimit): string =>
  l.kind === 'recharge' ? `újratöltés ${l.min}–6` : l.kind === 'rest' ? 'pihenőnként' : `${l.per}/nap`;

/** Is the entry spent (a recharge / rest ability used, or every daily use gone)? */
export function abilitySpent(limit: AbilityLimit | null, used: number | undefined): boolean {
  if (!limit || !used) return false;
  return limit.kind === 'day' ? used >= limit.per : used >= 1;
}

const ABILITY_WORDS: Record<string, Ability> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
  str: 'str',
  dex: 'dex',
  con: 'con',
  int: 'int',
  wis: 'wis',
  cha: 'cha',
};

/** The conditions a failed save may bring, as the stat blocks name them ("be knocked prone", "has the Poisoned condition"). */
const CONDITION_WORDS = [
  'prone',
  'frightened',
  'poisoned',
  'paralyzed',
  'stunned',
  'restrained',
  'blinded',
  'charmed',
  'deafened',
  'incapacitated',
  'petrified',
  'grappled',
];

/** An ability that asks the creatures it reaches for a saving throw: what it does on a failure (and a success), and where it reaches. */
export interface MonsterSaveEffect {
  dc: number;
  ability: Ability;
  /** A success halves the damage. */
  half: boolean;
  damage: DamagePart[];
  conditions: string[];
  /** Rounds the conditions last ("for 1 minute" = 10); absent: until removed. */
  conditionRounds?: number;
  area?: SpellArea;
  /** How far the creature may be (a point area's range, a single target's distance); absent: no distance given. */
  rangeFt?: number;
}

/** "63 (18d6) fire damage plus 7 (2d6) poison damage" in a piece of text -> the damage parts. */
function damageParts(text: string): DamagePart[] {
  const out: DamagePart[] = [];
  // the type may be missing ("40 (9d8) damage of the type chosen ...")
  for (const m of text.matchAll(/(?<!\d)(\d{1,5}) ?\(([^)]{0,60})\) ?(?:([a-z]+) )?damage/gi)) {
    const p = parseDamageExpr(m[2].replace(/\s+/g, ' '), (m[3] ?? '').toLowerCase());
    if (p) out.push(p);
    if (out.length >= 4) break;
  }
  if (!out.length) {
    // a flat amount: "taking 10 fire damage"
    const flat = /\b(\d+)\s+([a-z]+)\s+damage/i.exec(text);
    if (flat) out.push({ dice: '', flat: Number(flat[1]), type: flat[2].toLowerCase() });
  }
  return out;
}

/** The area the text names around the creature or at a point; null when the creature picks its targets one by one. */
function areaOfText(text: string): { area?: SpellArea; rangeFt?: number } {
  const t = text.replace(/\[Area of Effect\]/gi, '');
  const within = /\bwithin (\d+) (?:feet|ft\.?)/i.exec(t);
  const rangeFt = within ? Number(within[1]) : undefined;
  const line =
    /(\d+)-foot[- ]line that is (\d+) feet wide/i.exec(t) ??
    /(\d+)-foot-long,?\s+(\d+)-foot-wide line/i.exec(t) ??
    /(\d+)-foot[- ]long line that is (\d+) feet wide/i.exec(t);
  if (line) return { area: { shape: 'line', size: Number(line[1]), width: Number(line[2]), origin: 'self' } };
  const bareLine = /(\d+)-foot[- ]line\b/i.exec(t);
  if (bareLine) return { area: { shape: 'line', size: Number(bareLine[1]), width: 5, origin: 'self' } };
  const cone = /(\d+)-foot[- ]cone\b/i.exec(t);
  if (cone) return { area: { shape: 'cone', size: Number(cone[1]), origin: 'self' } };
  const emanation = /(\d+)-foot[- ]emanation\b/i.exec(t);
  if (emanation) return { area: { shape: 'emanation', size: Number(emanation[1]), origin: 'self' } };
  // a sphere / cylinder / cube at a point: "a 20-foot-radius sphere centered on a point within 120 feet"
  const shape = /(\d+)-foot(?:-radius)?[- ](sphere|cylinder|cube)\b/i.exec(t);
  if (shape) {
    const kind = shape[2].toLowerCase() as 'sphere' | 'cylinder' | 'cube';
    const radius = /(\d+)-foot-radius/i.exec(t);
    const size = kind === 'cube' ? Number(shape[1]) : radius ? Number(radius[1]) : Number(shape[1]);
    const point = /centered on|\bpoint\b|within \d+ feet of it/i.test(t) && rangeFt !== undefined;
    return { area: { shape: kind, size, origin: point ? 'point' : 'self' }, ...(point ? { rangeFt } : {}) };
  }
  // "each creature within 10 feet of the dragon" (Wing Attack), "within 120 feet of the dragon and aware of it" (Frightful Presence)
  if (within && /\b(?:each|every|all)\b[^.]{0,60}\bwithin \d+ (?:feet|ft\.?) of (?:the|it|itself|him|her|them)\b/i.test(t))
    return { area: { shape: 'emanation', size: Number(within[1]), origin: 'self' } };
  return rangeFt !== undefined ? { rangeFt } : {};
}

/** The 2024 "Failure:" part of a text, up to the next "Success:" (or the like); null when there is none. Found by index, not one regex. */
function failurePart(text: string): string | null {
  const start = /(?:Failure|Sikertelen):/i.exec(text);
  if (!start) return null;
  const after = text.slice(start.index + start[0].length);
  const stop = /(?:Success|Sikeres|Failure or Success|First Failure|Second Failure):/i.exec(after);
  return (stop ? after.slice(0, stop.index) : after).trim();
}

/** The saving throw an entry asks for, and what a failure costs; null for an entry with no save, or a save that changes nothing we can apply. */
export function monsterSaveEffect(text: string | undefined): MonsterSaveEffect | null {
  if (!text) return null;
  const en14 = /DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/i.exec(text);
  const en24 = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC (\d+)/i.exec(text);
  const hu = /\b(STR|DEX|CON|INT|WIS|CHA) mentő DC (\d+)/i.exec(text);
  const head = en14
    ? { dc: Number(en14[1]), word: en14[2], at: en14.index + en14[0].length }
    : en24
      ? { dc: Number(en24[2]), word: en24[1], at: en24.index + en24[0].length }
      : hu
        ? { dc: Number(hu[2]), word: hu[1], at: hu.index + hu[0].length }
        : null;
  if (!head) return null;
  const ability = ABILITY_WORDS[head.word.toLowerCase()];
  // what a failure does: 2024 has a "Failure:" part (up to "Success:"), 2014 says it after the save (up to the successful one)
  const fail24 = failurePart(text);
  const rest = text.slice(head.at);
  const failText = fail24 !== null ? fail24 : rest.split(/\bon a successful save\b|\bsuccessful one\b|\bOn a success\b/i)[0];
  const damage = damageParts(failText);
  const half = /\bhalf as much damage\b/i.test(rest) || /(?:Success|Sikeres):\s*Half (?:the )?damage/i.test(text) || /\bhalf damage on a success/i.test(text);
  const conditions = CONDITION_WORDS.filter((c) =>
    new RegExp(`\\b(?:be(?:come)?|is|knocked|falls?|has the|have the|gains? the)\\s+(?:\\w+\\s+)?${c}\\b|\\b${c} condition\\b`, 'i').test(failText),
  );
  if (!damage.length && !conditions.length) return null;
  const minute = /\bfor 1 minute\b|\buntil the end of (?:its|the dragon's|the \w+'s) next turn\b/i.exec(failText);
  const conditionRounds = minute ? (/minute/i.test(minute[0]) ? 10 : 1) : undefined;
  return {
    dc: head.dc,
    ability,
    half,
    damage,
    conditions,
    ...(conditions.length && conditionRounds ? { conditionRounds } : {}),
    ...areaOfText(text),
  };
}

/** An attack's head in any of the catalog's wordings (see attack.ts): such an entry is rolled against AC, not saved against. */
const isAttackText = (text: string | undefined): boolean => /\b(?:Weapon|Spell) Attack:|\bAttack Roll:|\btámadás:/i.test(text ?? '');

/** The id a monster ability goes by in place of a spell's: "monster:actions:5". */
export const monsterSpellId = (section: AbilitySection, index: number): string => `monster:${section}:${index}`;

/** "monster:actions:5" -> the section and the place; null for a catalog spell's id. */
export function monsterSpellRef(id: string): { section: AbilitySection; index: number } | null {
  const m = /^monster:(actions|bonus|reactions|legendary):(\d{1,3})$/.exec(id);
  return m ? { section: m[1] as AbilitySection, index: Number(m[2]) } : null;
}

/**
 * A monster's saving-throw ability as a spell, so it is aimed, cast and resolved the way a spell is (the template, everyone in it saves,
 * half damage on a success). Level 0 with its own dice fixed (a cantrip would grow them with the "caster level").
 */
export function monsterAbilitySpell(m: MonsterDef, section: AbilitySection, index: number): (SpellDef & { saveDc: number }) | null {
  const entry: Trait | undefined = m[section]?.[index];
  if (!entry) return null;
  // an attack with a save on a hit (a poisoned bite) is an attack: the attack panel makes it
  if (isAttackText(entry.text)) return null;
  const eff = monsterSaveEffect(entry.text);
  if (!eff) return null;
  const first = eff.damage[0];
  return {
    id: monsterSpellId(section, index),
    name: abilityBaseName(entry.name),
    source: m.source,
    level: 0,
    school: '',
    castingTime: section === 'bonus' ? 'bonus' : section === 'reactions' ? 'reaction' : 'action',
    castingText: '',
    range: eff.area?.origin === 'self' ? 'Önmaga' : `${eff.rangeFt ?? 60} láb`,
    components: '',
    duration: 'Azonnali',
    concentration: false,
    ritual: false,
    text: entry.text ?? '',
    save: { ability: eff.ability, half: eff.half },
    ...(eff.damage.length ? { damage: eff.damage } : {}),
    ...(first?.dice ? { cantripDice: { 1: first.dice } } : {}),
    ...(eff.conditions.length ? { conditions: eff.conditions } : {}),
    ...(eff.conditionRounds ? { conditionRounds: eff.conditionRounds } : {}),
    ...(eff.area ? { area: eff.area } : {}),
    saveDc: eff.dc,
  };
}

/** Every saving-throw ability of a monster as a spell (the legendary ones too: casting one of those spends legendary actions). */
export function monsterAbilitySpells(m: MonsterDef): (SpellDef & { saveDc: number })[] {
  return ABILITY_SECTIONS.flatMap((s) => (m[s] ?? []).map((_, i) => monsterAbilitySpell(m, s, i)).filter((x): x is SpellDef & { saveDc: number } => !!x));
}

// ---------- Legendary Resistance ----------

export interface LegendaryResistance {
  /** Failed saves a day the monster may turn into successes. */
  per: number;
  /** As many in its lair ("3/Day, or 4/Day in Lair"). */
  lair?: number;
}

/** The monster's Legendary Resistance trait; null for a monster without it. A name with no count means three a day. */
export function legendaryResistanceOf(m: Pick<MonsterDef, 'traits'>): LegendaryResistance | null {
  const name = (m.traits ?? []).find((t) => /^\s*legendary resistance\b/i.test(t.name))?.name;
  if (!name) return null;
  const per = Number(/(\d+)\s*\/\s*day/i.exec(name)?.[1] ?? 3);
  const lair = /(\d+)\s*\/\s*day in (?:its )?lair/i.exec(name)?.[1];
  return { per: Math.max(1, Math.min(9, per)), ...(lair ? { lair: Math.max(1, Math.min(9, Number(lair))) } : {}) };
}

/** How many a day this one has: the lair's number while it is in its lair. */
export const resistancePerDay = (r: LegendaryResistance, inLair: boolean | undefined): number => (inLair && r.lair ? r.lair : r.per);

// ---------- legendary actions ----------

export interface LegendaryOption {
  index: number;
  name: string;
  /** Legendary actions it costs ("Costs 2 Actions"; the 2024 options cost one each). */
  cost: number;
  /** The attack of the monster it makes ("The dragon makes a tail attack" -> "Tail"), when it makes one. */
  attack?: string;
  /** The option is an attack itself ("Tail Swipe. Melee Attack Roll: +12 ..."): made from its own text. */
  ownAttack?: boolean;
  /** It asks for a saving throw (cast as a spell, see monsterAbilitySpell). */
  save: boolean;
}

export interface LegendaryInfo {
  /** Legendary actions a round (they come back at the start of the monster's turn). */
  uses: number;
  options: LegendaryOption[];
}

/** The entry that only explains the legendary actions ("The dragon can take 3 legendary actions ..." / "Legendary Action Uses: 3"). */
const isLegendaryIntro = (t: Trait): boolean =>
  /^legendary actions?$/i.test(t.name.trim()) ||
  (/\blegendary actions?\b|Legendary Action Uses/i.test(t.text ?? '') && /can take \d+|Uses:\s*\d+/i.test(t.text ?? ''));

/** A monster's legendary actions: how many a round, and the options with their cost. Null for a monster that has none. */
export function legendaryOf(m: MonsterDef): LegendaryInfo | null {
  const list = m.legendary ?? [];
  if (!list.length) return null;
  let uses = m.legendaryUses ?? 3;
  const attacks = monsterAttacks(m.actions ?? []);
  const options: LegendaryOption[] = [];
  list.forEach((t, index) => {
    if (isLegendaryIntro(t)) {
      const n = /can take (\d+) legendary actions|Legendary Action Uses:\s*(\d+)/i.exec(t.text ?? '');
      if (n && m.legendaryUses === undefined) uses = Number(n[1] ?? n[2]);
      return;
    }
    const cost = Number(/\(costs (\d+) actions?\)/i.exec(t.name)?.[1] ?? 1);
    const said = /\bmakes? (?:one|a|an|two)?\s*([A-Za-z][\w' -]*?) attacks?\b/i
      .exec(t.text ?? '')?.[1]
      ?.trim()
      .toLowerCase();
    const attack = said ? attacks.find((o) => o.name.toLowerCase() === said || o.name.toLowerCase().startsWith(said))?.name : undefined;
    const own = !!parseMonsterAttack(t, index);
    options.push({
      index,
      name: abilityBaseName(t.name),
      cost,
      ...(own ? { ownAttack: true } : attack ? { attack } : {}),
      save: !own && !!monsterSaveEffect(t.text),
    });
  });
  return options.length ? { uses: Math.max(1, Math.min(9, uses)), options } : null;
}

/** The turn end a legendary action belongs to: the turn that comes next, by round and token. */
export const legendaryKey = (combat: Combat): string => `${combat.round}:${combat.turnTokenId}`;

/**
 * Why a monster cannot take a legendary action now ('' = it can). In combat one goes only right after another creature's turn ends:
 * not in its own turn, not right after its own turn, one at a turn end, and before the creature whose turn comes next moves or acts.
 * Out of combat the DM is free.
 */
export function legendaryWindow(
  combat: Combat,
  tokens: Pick<Token, 'id' | 'actionUsed' | 'bonusUsed' | 'movementUsed' | 'attacksLeft'>[],
  t: Pick<Token, 'id' | 'legendaryAt'>,
): string {
  if (!combat.active) return '';
  if (combat.turnTokenId === t.id) return 'Legendás akció más lény körének végén jár, nem a sajátjában.';
  if (!combat.afterTurnOf) return 'Legendás akció csak egy másik lény körének végén jár (a harc első köre előtt nincs ilyen).';
  if (combat.afterTurnOf === t.id) return 'Legendás akció más lény körének végén jár, a saját köre után nem.';
  if (t.legendaryAt === legendaryKey(combat)) return 'Egy kör végén csak egy legendás akció jár.';
  const now = tokens.find((x) => x.id === combat.turnTokenId);
  if (now && (now.actionUsed || now.bonusUsed || now.movementUsed > 0 || now.attacksLeft))
    return 'A legendás akció ideje elmúlt: a soron lévő lény már cselekedett (a kör vége előtt kellett volna).';
  return '';
}

// ---------- what a monster's hit does beyond its damage ----------

/** What a monster's attack does to the creature it hits, besides the damage: a grapple, a condition, a saving throw. */
export interface MonsterHitEffect {
  /** A grapple and its escape DC ("the target is grappled (escape DC 13)"); `restrained` when the grapple restrains too. */
  grapple?: { escape: number; restrained: boolean };
  /** Conditions the hit gives with no saving throw ("it has the Prone condition"). */
  conditions: string[];
  /** The biggest size the effect works on ("If the target is a Medium or smaller creature"), as a size letter. */
  maxSize?: string;
  /** A saving throw the hit asks for: its damage on a failure (half on a success) and its conditions. */
  save?: MonsterSaveEffect;
}

/** "Until this grapple ends, the target is restrained": the sentence after the words, read by index (no backtracking regex). */
function grappleRestrains(hit: string): boolean {
  const at = hit.toLowerCase().indexOf('until this grapple ends');
  if (at < 0) return false;
  const sentence = hit.slice(at).split('.')[0];
  return /\brestrained\b/i.test(sentence);
}

const SIZE_LETTER: Record<string, string> = { tiny: 'T', small: 'S', medium: 'M', large: 'L', huge: 'H', gargantuan: 'G' };

/** The effect of a monster attack's hit, read from its text after "Hit:"; null when it only deals damage. */
export function monsterHitEffect(text: string | undefined): MonsterHitEffect | null {
  const at = /(?:Hit|Találat):\s*/i.exec(text ?? '');
  if (!at) return null;
  const hit = text!.slice(at.index + at[0].length);
  const save = monsterSaveEffect(hit) ?? undefined;
  const escape = /grappled\b[^.]{0,40}?\(escape DC (\d+)\)|Grappled condition \(escape DC (\d+)\)/i.exec(hit);
  const grapple = escape ? { escape: Number(escape[1] ?? escape[2]), restrained: grappleRestrains(hit) } : undefined;
  // a condition with no save: "has the Prone condition", "is knocked prone" outside the save's sentence
  const free = save ? '' : hit;
  const conditions = ['prone', 'poisoned', 'blinded', 'restrained', 'frightened', 'deafened'].filter(
    (c) =>
      c !== 'grappled' &&
      new RegExp(`\\b(?:is knocked|knocked|has the|is)\\s+${c}\\b|\\b${c} condition\\b`, 'i').test(free) &&
      !(grapple?.restrained && c === 'restrained'),
  );
  const size = /\bif the target is (?:a |an )?(Tiny|Small|Medium|Large|Huge)(?: creature)? or smaller\b/i.exec(hit);
  if (!grapple && !conditions.length && !save) return null;
  return { ...(grapple ? { grapple } : {}), conditions, ...(size ? { maxSize: SIZE_LETTER[size[1].toLowerCase()] } : {}), ...(save ? { save } : {}) };
}
