// What a monster's stat block says beyond its attacks: the limits on its abilities (Recharge 5–6, X/Day, recharges after a rest), the
// abilities that ask for a saving throw (a dragon's breath, Wing Attack, Frightful Presence), and its legendary actions. Pure text reading,
// in the wordings the catalog holds: 2014 ("DC 21 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much"),
// 2024 ("Dexterity Saving Throw: DC 21 ... Failure: ... Success: Half damage.") and the 5e.tools importer's Hungarian one ("DEX mentő DC 21").
import type { Ability, Trait } from './character';
import { monsterAttacks, parseDamageExpr, parseMonsterAttack, type DamagePart } from './attack';
import type { MonsterDef } from './monster';
import type { SpellArea, SpellDef } from './spell';
import type { Combat, Token } from './types';

/** The parts of a stat block whose entries a monster uses (the traits are not used: they just are; the lair actions only in its lair). */
export type AbilitySection = 'actions' | 'bonus' | 'reactions' | 'legendary' | 'lair';
export const ABILITY_SECTIONS: AbilitySection[] = ['actions', 'bonus', 'reactions', 'legendary', 'lair'];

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
  const legacy = /^lair action/i.test(name) ? null : /\s([2-6])$/.exec(name.trim());
  if (legacy) return { kind: 'recharge', min: Number(legacy[1]) };
  return null;
}

/** "Fire Breath (Recharge 5–6)" / "Fire Breath 5" / "Wing Attack (Costs 2 Actions)" -> "Fire Breath" / "Wing Attack". */
export const abilityBaseName = (name: string): string =>
  name
    .replace(/\((?:recharge|recharges|costs|\d{1,3} ?\/ ?day)[^()]{0,80}\)/gi, '') // bounded and without nesting: no slow backtracking
    .trim()
    .replace(/ [2-6]$/, '')
    .replace(/ {2,}/g, ' ')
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
  const m = /^monster:(actions|bonus|reactions|legendary|lair):(\d{1,3})$/.exec(id);
  return m ? { section: m[1] as AbilitySection, index: Number(m[2]) } : null;
}

/**
 * A monster's saving-throw ability as a spell, so it is aimed, cast and resolved the way a spell is (the template, everyone in it saves,
 * half damage on a success). Level 0 with its own dice fixed (a cantrip would grow them with the "caster level").
 */
export function monsterAbilitySpell(m: MonsterDef, section: AbilitySection, index: number): (SpellDef & { saveDc: number }) | null {
  const entry: Trait | undefined = m[section]?.[index];
  if (!entry || (section === 'lair' && isLairIntro(entry))) return null;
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
    // a gaze turning to stone restrains first (the petrification comes with the repeat save)
    ...(eff.conditions.length ? { conditions: stoneGaze(entry.text) ? ['restrained'] : eff.conditions } : {}),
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
  /** Legendary actions a round (they come back at the start of the monster's turn); in its lair the lair's number when the book gives one. */
  uses: number;
  /** "Legendary Action Uses: 3 (4 in Lair)": the number in the lair. */
  lairUses?: number;
  options: LegendaryOption[];
}

/** The entry that only explains the legendary actions ("The dragon can take 3 legendary actions ..." / "Legendary Action Uses: 3"). */
const isLegendaryIntro = (t: Trait): boolean =>
  /^legendary actions?$/i.test(t.name.trim()) ||
  (/\blegendary actions?\b|Legendary Action Uses/i.test(t.text ?? '') && /can take \d+|Uses:\s*\d+/i.test(t.text ?? ''));

/** A monster's legendary actions: how many a round (in its lair: the lair's number), and the options with their cost. Null for none. */
export function legendaryOf(m: MonsterDef, inLair?: boolean): LegendaryInfo | null {
  const list = m.legendary ?? [];
  if (!list.length) return null;
  let uses = m.legendaryUses ?? 3;
  let lairUses: number | undefined;
  const attacks = monsterAttacks(m.actions ?? []);
  const options: LegendaryOption[] = [];
  list.forEach((t, index) => {
    if (isLegendaryIntro(t)) {
      const n = /can take (\d+) legendary actions|Legendary Action Uses:\s*(\d+)/i.exec(t.text ?? '');
      if (n && m.legendaryUses === undefined) uses = Number(n[1] ?? n[2]);
      const lair = /\((\d+) in lair\)/i.exec(t.text ?? '');
      if (lair) lairUses = Math.max(1, Math.min(9, Number(lair[1])));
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
  if (!options.length) return null;
  const base = Math.max(1, Math.min(9, uses));
  return { uses: inLair && lairUses ? lairUses : base, ...(lairUses ? { lairUses } : {}), options };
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

// ---------- Spellcasting ----------

/** How often a monster may cast a spell of its Spellcasting block: at will, so many times a day, or with a slot of its spell level. */
export type MonsterSpellUse = { kind: 'will' } | { kind: 'day'; per: number } | { kind: 'slot'; level: number };

export interface MonsterSpell {
  /** The spell's name as the block writes it, without the notes in brackets ("Fireball"). */
  name: string;
  /** The name to look the spell up by (see spellNameKey). */
  key: string;
  use: MonsterSpellUse;
  /** "Fireball (level 5 version)": the level it is cast at (a warlock's slots: the level of those). */
  upcast?: number;
  /** Where the daily uses are counted on the token (`Token.abilityUsed`): a "1/Day Each" spell its own, a shared "2/Day" list one key. */
  useKey?: string;
  /** The words in brackets the block adds ("as an action", "self only", "included in AC"). */
  note?: string;
}

export interface MonsterSpellcasting {
  ability?: Ability;
  saveDc?: number;
  attackBonus?: number;
  /** "The lich is an 18th-level spellcaster": the level the cantrips grow with. */
  casterLevel?: number;
  /** Spell slots by level (index 0 = 1st level). */
  slots: number[];
  spells: MonsterSpell[];
}

/** A spell's name to compare by: lower case, one kind of apostrophe, single spaces. */
export const spellNameKey = (name: string): string => name.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

/** The list of a line: "fireball (level 5 version), Melf's acid arrow*, dream (as an action)" -> the spells (commas in brackets kept). */
function spellList(text: string, use: MonsterSpellUse, useKey: string | undefined, upcastAll?: number): MonsterSpell[] {
  const out: MonsterSpell[] = [];
  let depth = 0;
  let cur = '';
  const push = () => {
    const raw = cur.replace(/\*/g, '').trim();
    cur = '';
    if (!raw) return;
    const notes = [...raw.matchAll(/\(([^()]{0,80})\)/g)].map((x) => x[1].trim());
    const name = raw
      .replace(/\([^()]{0,80}\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name || name.length > 60) return;
    const lv = notes.map((n) => /^level (\d) version$/i.exec(n)).find(Boolean);
    const other = notes.filter((n) => !/^level \d version$/i.test(n));
    out.push({
      name,
      key: spellNameKey(name),
      use,
      ...(lv ? { upcast: Number(lv[1]) } : upcastAll ? { upcast: upcastAll } : {}),
      ...(useKey ? { useKey } : {}),
      ...(other.length ? { note: other.join('; ') } : {}),
    });
  };
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) push();
    else cur += ch;
  }
  push();
  return out;
}

/** Does the entry cast spells from a list (a Spellcasting block, or "Misty Step (3/Day)" with its "3/Day: Misty Step" line)? */
const isSpellBlock = (t: Trait): boolean =>
  /spellcasting/i.test(t.name) || /^(?:tetszés szerint|at will|cantrips|\d+\s*\/\s*(?:nap|day))\b/im.test((t.text ?? '').split('\n').slice(1).join('\n'));

/**
 * A monster's Spellcasting: the DC and attack bonus, the slots and every spell it may cast, read from its Spellcasting blocks (traits in
 * 2014, actions in 2024; the innate one, a 2024 "Misty Step (3/Day)" too). The lines the importers write: "Tetszés szerint:", "At will:",
 * "2/nap (egyenként):", "1/Day Each:", "3. szint (3 hely):", "3rd level (3 slots):", "1st-5th level (3 5th-level slots):". Null for none.
 */
export function monsterSpellcasting(m: Pick<MonsterDef, 'traits' | 'actions' | 'bonus' | 'reactions' | 'legendary'>): MonsterSpellcasting | null {
  const out: MonsterSpellcasting = { slots: Array(9).fill(0), spells: [] };
  const seen = new Set<string>();
  const sections = ['traits', 'actions', 'bonus', 'reactions', 'legendary'] as const;
  for (const section of sections)
    (m[section] ?? []).forEach((entry, index) => {
      if (!isSpellBlock(entry)) return;
      const [head, ...lines] = (entry.text ?? '').split('\n');
      // the entry's own limit ("Protective Magic (3/Day)") counts its uses where the stat block counts them (abilityKey)
      const own = section !== 'traits' && abilityLimit(entry.name)?.kind === 'day' ? abilityKey(section as AbilitySection, index) : undefined;
      if (out.saveDc === undefined) {
        const dc = /spell save DC (\d+)/i.exec(head);
        if (dc) out.saveDc = Number(dc[1]);
      }
      if (out.attackBonus === undefined) {
        const hit = /([+-]\d+) to hit with spell attacks/i.exec(head);
        if (hit) out.attackBonus = Number(hit[1]);
      }
      if (!out.ability) {
        const ab = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\b/i.exec(head);
        if (ab) out.ability = ABILITY_WORDS[ab[1].toLowerCase()];
      }
      if (out.casterLevel === undefined) {
        const lv = /(?<!\d)(\d{1,2})(?:st|nd|rd|th)-level spellcaster/i.exec(head);
        if (lv) out.casterLevel = Number(lv[1]);
      }
      lines.forEach((line, li) => {
        const l = line.trim().replace(/^[A-Z][a-z]+,\s*(?=\d)/, ''); // "Red, 1/day each:" (a dragon's colours)
        const colon = l.indexOf(':');
        if (colon < 0) return;
        const label = l.slice(0, colon).trim();
        const list = l.slice(colon + 1);
        let found: MonsterSpell[] = [];
        let m1: RegExpExecArray | null;
        if (/^(?:tetszés szerint|at will|cantrips(?: \(at will\))?|0\. szint)$/i.test(label) || /\(at will\)$/i.test(label))
          found = spellList(list, { kind: 'will' }, undefined);
        else if ((m1 = /^(\d+)\s*\/\s*(?:nap|day)(\s*\(egyenként\)|\s+each)?$/i.exec(label))) {
          const per = Math.max(1, Number(m1[1]));
          const each = !!m1[2];
          const shared = own ?? `spell:${section}:${index}:${li}`;
          found = spellList(list, { kind: 'day', per }, each ? undefined : shared);
          if (each) for (const s of found) s.useKey = own ?? `spell:${s.key}`;
        } else if (
          (m1 = /^(\d+)\.\s*szint(?:\s*\((\d+)\s*hely\))?$/i.exec(label) ?? /^(\d+)\s*(?:st|nd|rd|th)\s+level(?:\s*\((\d+)\s*slots?\))?$/i.exec(label))
        ) {
          const level = Number(m1[1]);
          if (level === 0) found = spellList(list, { kind: 'will' }, undefined);
          else {
            if (m1[2] && level <= 9) out.slots[level - 1] = Math.max(out.slots[level - 1], Number(m1[2]));
            found = spellList(list, { kind: 'slot', level }, undefined);
          }
        } else if ((m1 = /^\d+\s*(?:st|nd|rd|th)?\s*[-–]\s*(\d+)\s*(?:st|nd|rd|th)\s+level\s*\((\d+)\s+\d+\s*(?:st|nd|rd|th)-level slots?\)$/i.exec(label))) {
          // a warlock's slots: all of the top level, every spell of the line is cast with one of them
          const level = Number(m1[1]);
          if (level >= 1 && level <= 9) out.slots[level - 1] = Math.max(out.slots[level - 1], Number(m1[2]));
          found = spellList(list, { kind: 'slot', level }, undefined, level);
        }
        for (const s of found) {
          if (seen.has(s.key)) continue;
          seen.add(s.key);
          out.spells.push(s);
        }
      });
    });
  return out.spells.length ? out : null;
}

/** The monster's entry for a spell (by its name); undefined when the block does not list it. */
export const monsterSpellEntry = (sc: MonsterSpellcasting | null, spellName: string): MonsterSpell | undefined =>
  sc?.spells.find((s) => s.key === spellNameKey(spellName));

/** The catalog spells of a Spellcasting block: one for each name of the block (the first found), by level, then name. */
export function monsterBlockSpells(sc: MonsterSpellcasting | null, spells: readonly SpellDef[]): SpellDef[] {
  if (!sc) return [];
  const seen = new Set<string>();
  return spells
    .filter((s) => {
      const k = spellNameKey(s.name);
      if (seen.has(k) || !monsterSpellEntry(sc, s.name)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/** The entry's use in words, for the panels: "tetszés szerint", "2/nap", "3. szintű hely". */
export const monsterSpellUseLabel = (s: MonsterSpell): string =>
  s.use.kind === 'will' ? 'tetszés szerint' : s.use.kind === 'day' ? `${s.use.per}/nap` : `${s.use.level}. szintű hely`;

/** The key the daily uses of an entry are counted under. */
export const monsterSpellKey = (s: MonsterSpell): string => s.useKey ?? `spell:${s.key}`;

// ---------- auras ----------

/** When an aura strikes: a creature starts its turn in it, or the monster's own turn starts / ends (everyone in it). */
export type AuraTrigger = 'enter' | 'ownStart' | 'ownEnd';

/** A trait that strikes the creatures around the monster by itself (Fire Aura, Fear Aura, Stench, a Cold Aura ...). */
export interface MonsterAura {
  /** The trait's place in the traits list. */
  index: number;
  name: string;
  trigger: AuraTrigger;
  rangeFt: number;
  /** The damage it deals (on a failed save when it asks for one). */
  damage: DamagePart[];
  save?: { ability: Ability; dc: number; half: boolean };
  /** Conditions on a failed save (no save: always). */
  conditions: string[];
  /** Rounds the conditions last ("until the start of its next turn" = 1, "for 1 minute" = 10); absent: until removed. */
  conditionRounds?: number;
  /** Only the monster's enemies ("any enemy", "hostile to", "of its choice"). */
  enemiesOnly: boolean;
  /** A creature that saves is immune to it for a day. */
  immuneOnSave: boolean;
  /** Creature types it spares ("other than a devil", "isn't a demon", "Undead are immune"). */
  spares: string[];
  /** A gaze (Petrifying Gaze): `eyes` when it needs the eyes to meet (a blinded or averting creature is spared), `stone` when it petrifies. */
  gaze?: { eyes: boolean; stone?: StoneGaze };
}

/** A gaze that turns to stone: restrained first, petrified on the failed repeat save; `byFive`: a save failed by 5 or more petrifies at once. */
export interface StoneGaze {
  byFive: boolean;
}

/** A petrifying gaze ("begins to turn to stone and is restrained", 2024 "Second Failure: ... Petrified"); null for anything else. */
export function stoneGaze(text: string | undefined): StoneGaze | null {
  const t = (text ?? '').replace(/\s+/g, ' ');
  if (!/\bbegins? to turn to stone\b|\bSecond Failure:[^.]*\bPetrified\b/i.test(t)) return null;
  return { byFive: /\bfails? by 5 or more\b[^.]*\bpetrified\b/i.test(t) };
}

/** A gaze that works only on a creature that sees the monster ("can see the medusa's eyes", "the two of them can see each other"). */
export const gazeNeedsEyes = (name: string, text: string | undefined): boolean =>
  /\bgaze\b/i.test(name) &&
  /\b(?:target|creature|two of them) (?:that |is able to |can )?(?:can )?see (?:each other|the|its|her|his)\b|\b(?:able to|and can) see the\b|\bcan see (?:the [\w-]+'s|its|her|his) eyes\b|\bblinded condition\b/i.test(
    (text ?? '').replace(/\s+/g, ' '),
  );

/** The sentence about touching / hitting the monster (and its damage), cut out of the aura's text. */
function touchPart(text: string): { rest: string; touch?: DamagePart[] } {
  const at = /\bA creature that touches\b/i.exec(text);
  if (!at) return { rest: text };
  const end = text.indexOf('.', at.index);
  const sentence = text.slice(at.index, end < 0 ? undefined : end + 1);
  const touch = damageParts(sentence);
  return { rest: text.slice(0, at.index) + (end < 0 ? '' : text.slice(end + 1)), ...(touch.length ? { touch } : {}) };
}

/** The creature types an aura spares, read from its words. */
function sparedTypes(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(?:other than an?|isn't an?|that isn't an?|unless the creature is an?|non-)\s*([a-z]+)(?:\s+or\s+an?\s+([a-z]+))?/gi))
    for (const w of [m[1], m[2]]) if (w && !/^(?:you|the|it|its|creature)$/i.test(w)) out.add(w.toLowerCase().replace(/s$/, ''));
  for (const m of text.matchAll(/\b([A-Z][a-z]+)s? (?:are|is) immune to this aura/g)) out.add(m[1].toLowerCase().replace(/s$/, ''));
  return [...out];
}

/** A monster's auras that the game applies by itself: the ones with damage or a known condition, and a range. */
export function monsterAuras(m: Pick<MonsterDef, 'traits'>): MonsterAura[] {
  const out: MonsterAura[] = [];
  (m.traits ?? []).forEach((t, index) => {
    const full = (t.text ?? '').replace(/\[Area of Effect\]/gi, '').replace(/\s+/g, ' ');
    // an aura the monster turns on with its action / bonus action is not always there
    if (/\buse (?:a|an|its) (?:bonus )?action to\b/i.test(full)) return;
    const gaze = /\bgaze\b/i.test(t.name);
    const stone = gaze ? stoneGaze(full) : null;
    const trigger: AuraTrigger | null = /\bstarts? (?:its|their) turn (?:within|in (?:the|its|that|a))\b/i.test(full)
      ? 'enter'
      : /\bAt the start of each of [^.]{0,60}?turns,? (?:each|every|all|any)\b/i.test(full)
        ? 'ownStart'
        : /\bAt the end of each of [^.]{0,60}?turns,? (?:each|every|all|any)\b/i.test(full)
          ? 'ownEnd'
          : null;
    if (!trigger) return;
    const range =
      /(\d+)-foot Emanation/i.exec(full) ?? /\bwithin (\d+) (?:feet|ft\.?)/i.exec(full) ?? /aura of [^.]{0,40}?(\d+) feet in every direction/i.exec(full);
    if (!range) return;
    // "unless the pit fiend is incapacitated" is about the monster, not a condition the aura gives
    const rest = touchPart(full).rest.replace(/\b(?:unless|provided(?: that)?|while|if|as long as)\b[^.;]{0,60}?\bincapacitated\b(?: condition)?/gi, '');
    const eff = monsterSaveEffect(rest);
    const damage = eff ? eff.damage : damageParts(rest.split(/\bOn a successful save\b|\bSuccess:/i)[0]);
    // turning to stone: restrained first (the petrification comes with the repeat save, see SpellHold.worsen)
    const conditions = stone ? ['restrained'] : eff ? eff.conditions : [];
    if (!damage.length && !conditions.length) return;
    const untilStart = /\buntil the (?:start|end) of (?:its|their|the (?:creature|target|enemy)'s) next turn\b/i.test(rest);
    const conditionRounds = /\bfor 1 minute\b/i.test(rest) ? 10 : untilStart ? 1 : eff?.conditionRounds;
    out.push({
      index,
      name: abilityBaseName(t.name),
      trigger,
      rangeFt: Number(range[1]),
      damage,
      ...(eff ? { save: { ability: eff.ability, dc: eff.dc, half: eff.half } } : {}),
      conditions,
      ...(conditions.length && conditionRounds ? { conditionRounds } : {}),
      enemiesOnly: /\bhostile\b|\benem(?:y|ies)\b|\bof (?:its|the [\w-]+'s|his|her) choice\b|\bcan (?:magically )?force\b/i.test(rest),
      immuneOnSave: /\bimmune to (?:this|the|any|its)\b[^.]{0,60}?(?:for (?:the next )?24 hours|aura|presence)/i.test(rest),
      spares: sparedTypes(rest),
      ...(gaze ? { gaze: { eyes: gazeNeedsEyes(t.name, full), ...(stone ? { stone } : {}) } } : {}),
    });
  });
  return out;
}

/** A trait that helps the monster's allies near it (Aura of Authority, Marshal Undead): advantage on their attacks and / or saves. */
export interface MonsterAllyAura {
  index: number;
  name: string;
  rangeFt: number;
  attacks: boolean;
  saves: boolean;
  /** Only the saves against turning undead ("against features that turn undead"). */
  turningOnly: boolean;
  /** Only allies of this creature type ("undead creatures of its choice"). */
  type?: string;
  /** The monster itself too ("the hobgoblin and its allies"). */
  self: boolean;
}

/** Flyby (an owl), Agile (a 2024 deer): the creature leaves an enemy's reach without an opportunity attack. */
export const leavesFreely = (m: Pick<MonsterDef, 'traits'>): boolean =>
  (m.traits ?? []).some(
    (t) => /^\s*flyby\b/i.test(t.name) || /\bprovokes? (?:an )?opportunity attacks? when (?:it|he|she|they) (?:flies|fly|moves?)\b/i.test(t.text ?? ''),
  );

/** The monster's traits that give its allies near it advantage (its incapacitation suppresses them). */
export function monsterAllyAuras(m: Pick<MonsterDef, 'traits'>): MonsterAllyAura[] {
  const out: MonsterAllyAura[] = [];
  (m.traits ?? []).forEach((t, index) => {
    const text = (t.text ?? '').replace(/\[Area of Effect\]/gi, '').replace(/\s+/g, ' ');
    if (/\bstarts? (?:its|their) turn\b/i.test(text) || !/\ballies\b|\bally\b|\bcreatures of (?:its|his|her) choice\b/i.test(text)) return;
    const range = /(\d+)-foot Emanation/i.exec(text) ?? /\bwithin (\d+) feet of (?:it|him|her|the [\w -]+?)\b/i.exec(text);
    const adv = /\bha(?:ve|s) advantage on ([^.]*)/i.exec(text);
    if (!range || !adv) return;
    const attacks = /\battack rolls\b/i.test(adv[1]);
    const saves = /\bsaving throws\b/i.test(adv[1]);
    if (!attacks && !saves) return;
    const type = /\b(undead|fiend|devil|demon|giant|goblinoid|dragon) (?:ally|allies|creatures)\b/i.exec(text);
    out.push({
      index,
      name: abilityBaseName(t.name),
      rangeFt: Number(range[1]),
      attacks,
      saves,
      turningOnly: /\bturns? undead\b/i.test(adv[1]),
      ...(type ? { type: type[1].toLowerCase() } : {}),
      self: /\b(?:the [\w -]+|it|he|she) and (?:its|his|her|each|undead|the)\b/i.test(text) || /^(?:The [\w -]+|It) and\b/i.test(text),
    });
  });
  return out;
}

/**
 * The traits that hurt whoever touches the monster or hits it in melee ("A creature that touches the balor or hits it with a melee attack
 * while within 5 feet of it takes 10 (3d6) fire damage": a Fire Aura, an azer's Heated Body).
 */
export function monsterTouchAuras(m: Pick<MonsterDef, 'traits'>): { index: number; name: string; touch: DamagePart[] }[] {
  const out: { index: number; name: string; touch: DamagePart[] }[] = [];
  (m.traits ?? []).forEach((t, index) => {
    const { touch } = touchPart((t.text ?? '').replace(/\s+/g, ' '));
    if (touch) out.push({ index, name: abilityBaseName(t.name), touch });
  });
  return out;
}

// ---------- lair actions ----------

/** The entry that only explains the lair actions ("On initiative count 20 (losing initiative ties), the dragon takes a lair action ..."). */
export const isLairIntro = (t: Trait): boolean =>
  /^lair actions?$/i.test(t.name.trim()) || /\binitiative count 20\b[^.]{0,80}\btakes? a lair action\b/i.test(t.text ?? '');

/** For the importers: a paragraph of a lair block that introduces the options (the initiative count 20 rule, or a line ending in a colon). */
export const isLairIntroText = (text: string): boolean => /initiative count 20[^.]{0,80}lair action/i.test(text) || /:\s*$/.test(text);

export interface LairOption {
  index: number;
  name: string;
  /** It asks for a saving throw (cast as a spell, see monsterAbilitySpell with the 'lair' section). */
  save: boolean;
}

/** A monster's lair actions (taken on initiative count 20 while it is in its lair, one a round); null for a monster that has none. */
export function lairActionsOf(m: Pick<MonsterDef, 'lair'>): LairOption[] | null {
  const out: LairOption[] = [];
  (m.lair ?? []).forEach((t, index) => {
    if (isLairIntro(t)) return;
    out.push({ index, name: abilityBaseName(t.name), save: !isAttackText(t.text) && !!monsterSaveEffect(t.text) });
  });
  return out.length ? out : null;
}

/** May the monster take this lair action now? '' = yes. One a round; the same one not two rounds in a row (2014's rule). */
export function lairWindow(combat: Pick<Combat, 'active' | 'round'>, t: Pick<Token, 'inLair' | 'lairLast'>, index: number): string {
  if (!t.inLair) return 'Odú-akció csak az odújában jár (a szörnypanelen jelöld be).';
  if (!combat.active) return '';
  if (t.lairLast?.round === combat.round) return 'Ebben a körben már volt odú-akció.';
  if (t.lairLast && t.lairLast.index === index && t.lairLast.round === combat.round - 1) return 'Ugyanaz az odú-akció két egymást követő körben nem jár.';
  return '';
}

// ---------- swallowing ----------

/** A monster that swallows a creature (a behir, a purple worm, a giant toad ...): what its statblock says about it. */
export interface MonsterSwallow {
  section: AbilitySection;
  index: number;
  name: string;
  /**
   * How the swallowing comes: `attack` – the entry makes another attack first ("makes one bite attack against a target it is grappling. If the
   * attack hits ... swallowed"; `attack` names it); `hit` – the entry is itself an attack, and its hit's failed save swallows (a purple worm's
   * bite); `save` – the entry asks for a save, a failure swallows (2024); `auto` – it simply swallows a grappled target (a 2024 toad).
   */
  kind: 'attack' | 'hit' | 'save' | 'auto';
  attack?: string;
  /** What the swallowed creatures take, at the start (or the end) of the monster's turns. */
  damage: DamagePart[];
  when: 'start' | 'end';
  /** "If the worm takes 30 damage or more on a single turn from a creature inside it ... DC 21 Constitution saving throw ... regurgitate". */
  threshold?: number;
  dc?: number;
  /** The biggest size it swallows, as a size letter. */
  maxSize?: string;
  /** How many it can hold at a time. */
  capacity: number;
  /** "if the worm dies ... can escape from the corpse by using 20 feet of movement". */
  escapeFt?: number;
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** The swallowing entry of a monster, read from its text; null when it swallows nothing. */
export function monsterSwallow(m: Pick<MonsterDef, 'actions' | 'bonus' | 'legendary'>): MonsterSwallow | null {
  for (const section of ['actions', 'bonus', 'legendary'] as const) {
    const list = m[section] ?? [];
    for (let index = 0; index < list.length; index++) {
      const e = list[index];
      const text = (e.text ?? '').replace(/\s+/g, ' ');
      if (!/\bswallowed (?:creature|target)\b|\bwhile swallowed\b|\bis (?:also )?swallowed\b|\bbe swallowed\b|\bswallows (?:a|the|one)\b/i.test(text)) continue;
      const by = /\bmakes one (\w+) attack against\b/i.exec(text);
      const kind: MonsterSwallow['kind'] = by
        ? 'attack'
        : isAttackText(text)
          ? 'hit'
          : /\bsaving throw\b|\bmentő DC\b|\bFailure:|\bSikertelen:/i.test(text)
            ? 'save'
            : 'auto';
      // the damage sentence: "... takes 21 (6d6) acid damage at the start of each of the behir's turns" (2024 toad: "at the end of each")
      const at = /\bat the (start|end) of (?:each of )?(?:the |its )?[\w' -]{0,30}?(?:next )?turns?\b/i.exec(text);
      const sentenceStart = at ? Math.max(text.lastIndexOf('.', at.index) + 1, 0) : -1;
      const sentence = at ? text.slice(sentenceStart, text.indexOf('.', at.index) < 0 ? undefined : text.indexOf('.', at.index) + 1) : '';
      const damage = sentence ? damageParts(sentence) : [];
      const threshold = /\btakes (\d+) damage or more on a single turn\b/i.exec(text);
      const dc = /\bDC (\d+) Constitution saving throw\b/i.exec(text);
      const size = /\b(?:a|an|one) (Tiny|Small|Medium|Large|Huge)(?: or smaller)?\b[^.]{0,40}?(?:target|creature)/i.exec(text);
      const only = /\b(?:can have only one|only one (?:creature|target) swallowed)\b/i.test(text);
      const upTo = /\bup to (\w+) creatures swallowed\b/i.exec(text) ?? /\bcan hold up to (\w+) creatures?\b/i.exec(text);
      const escape = /\busing (\d+) feet of movement\b/i.exec(text);
      return {
        section,
        index,
        name: abilityBaseName(e.name),
        kind,
        ...(by ? { attack: by[1] } : {}),
        damage,
        when: at && at[1].toLowerCase() === 'end' ? 'end' : 'start',
        ...(threshold ? { threshold: Number(threshold[1]) } : {}),
        ...(dc ? { dc: Number(dc[1]) } : {}),
        ...(size ? { maxSize: SIZE_LETTER[size[1].toLowerCase()] } : {}),
        capacity: only ? 1 : upTo ? (COUNT_WORDS[upTo[1].toLowerCase()] ?? (Number(upTo[1]) || 99)) : 99,
        ...(escape ? { escapeFt: Number(escape[1]) } : {}),
      };
    }
  }
  return null;
}

// ---------- shapechangers ----------

/** A shapechanger's forms (a werewolf, a vampire, an imp): the entry that changes it, what it costs, the forms its entries name. */
export interface MonsterShapes {
  section: 'traits' | AbilitySection;
  index: number;
  name: string;
  /** The action economy of the change ("use its action": action; a 2024 Shape-Shift among the bonus actions: bonus). */
  cost: 'action' | 'bonus';
  /** The true form's name ("humanoid", "vampire"); the first of `forms`. */
  trueForm: string;
  /** Every form, lower case: the true one first, then the ones the "(Wolf or Hybrid Form Only)" entries name. */
  forms: string[];
}

/** The forms an entry is limited to ("Bite (Wolf or Hybrid Form Only)" -> ['wolf', 'hybrid']); null: every form. */
export function formsOnly(name: string): string[] | null {
  const m = /\(([^()]{1,60}?) Forms? Only\)/i.exec(name);
  return m
    ? m[1]
        .split(/,|\bor\b/i)
        .map((f) => f.trim().toLowerCase())
        .filter(Boolean)
    : null;
}

/** May an entry be used in this form (undefined: the true form)? */
export function formAllows(name: string, shapes: MonsterShapes | null, form: string | undefined): boolean {
  const only = formsOnly(name);
  if (!only || !shapes) return true;
  return only.includes((form ?? shapes.trueForm).toLowerCase());
}

/** The monster's shapechanging (Shapechanger trait, 2024 Shape-Shift); null for a monster that does not change. */
export function monsterShapes(m: Pick<MonsterDef, 'name' | 'traits' | 'actions' | 'bonus'>): MonsterShapes | null {
  for (const section of ['traits', 'actions', 'bonus'] as const) {
    const list = m[section] ?? [];
    const index = list.findIndex((e) => /^\s*(?:shapechanger|shape-?shift|change shape)\b/i.test(e.name));
    if (index < 0) continue;
    const e = list[index];
    const text = (e.text ?? '').replace(/\s+/g, ' ');
    const tags = [...m.actions, ...(m.bonus ?? [])].flatMap((x) => formsOnly(x.name) ?? []);
    const own = m.name.trim().split(/\s+/).pop()!.toLowerCase();
    const named = /\btrue form, which is (?:a |an )?(\w+)/i.exec(text) ?? /\breturns to its (?:true )?(\w+) form\b/i.exec(text);
    const trueForm = (named?.[1] ?? (tags.includes(own) ? own : 'true')).toLowerCase();
    // forms only the text names: a vampire's mist, an imp's rat / raven / spider
    const told: string[] = /\bcloud of mist\b|\bmist form\b/i.test(text) ? ['mist'] : [];
    const like = /\bresembles? (.+?)(?:,? or (?:back|it returns)|\. )/i.exec(text);
    if (like) for (const w of like[1].matchAll(/\ban? ([a-z]+)/gi)) told.push(w[1].toLowerCase());
    const forms = [trueForm, ...tags, ...told].filter((f, i, all) => all.indexOf(f) === i);
    if (forms.length < 2) forms.push('más alak');
    return { section, index, name: abilityBaseName(e.name), cost: section === 'bonus' ? 'bonus' : 'action', trueForm, forms };
  }
  return null;
}
