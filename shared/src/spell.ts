// Spells: the catalog entry (imported from 5etools), spell slots of a caster, and how a spell scales (a higher slot, a higher level).
import type { Ability } from './character';
import type { DamagePart } from './attack';
import { parseDice } from './attack';

export type CastingTime = 'action' | 'bonus' | 'reaction' | 'longer';

export type AreaShape = 'sphere' | 'cone' | 'line' | 'cube' | 'cylinder' | 'emanation';

/** The area of effect of a spell: its shape, size in feet (radius / length / side) and where it starts. */
export interface SpellArea {
  shape: AreaShape;
  /** Feet: the radius of a sphere / cylinder / emanation, the length of a cone / line, the side of a cube. */
  size: number;
  /** Feet: the width of a line. */
  width?: number;
  /** 'self': starts at the caster (cone, line, emanation, cube from you); 'point': a point chosen within range. */
  origin: 'self' | 'point';
}

export interface SpellDef {
  id: string;
  name: string;
  source: string;
  level: number; // 0 = cantrip
  school: string; // A C D E I N T V
  castingTime: CastingTime;
  castingText: string; // "1 action", "1 reaction, which you take when ..."
  range: string; // "60 láb", "Önmaga", "Érintés"
  components: string; // "V, S, M (a pinch of salt)"
  duration: string; // "Azonnali", "1 perc", ...
  concentration: boolean;
  ritual: boolean;
  /** The description, tags stripped. */
  text: string;
  higher?: string;
  /** A spell attack roll against the target's AC ('melee' / 'ranged'). */
  attack?: 'melee' | 'ranged';
  /** A saving throw of the target; `half`: a successful save halves the damage. */
  save?: { ability: Ability; half: boolean };
  /** The damage dice of the spell as cast with a slot of its own level. */
  damage?: DamagePart[];
  /** Healing dice ("2d8"); `addMod`: plus the casting ability modifier. */
  heal?: { dice: string; addMod: boolean };
  /** Dice added for every slot level above the spell's own (to the first damage part, or the healing). */
  higherDice?: string;
  /** Cantrips: the dice of the first damage part by character level (1, 5, 11, 17). */
  cantripDice?: Record<number, string>;
  /** Condition ids the spell inflicts (on a failed save, or on a hit). */
  conditions?: string[];
  /** Rounds the condition lasts (when the spell's duration is in rounds / minutes), absent = until removed. */
  conditionRounds?: number;
  /** The area the spell hits (every creature in it); absent = the targets are chosen one by one. */
  area?: SpellArea;
  /**
   * The spell leaves its area on the map for its duration and hurts whoever starts a turn (or enters it) there, instead of
   * hitting everybody once when it is cast (Spirit Guardians, Moonbeam, Hunger of Hadar ...).
   */
  persistent?: boolean;
  /** Rounds the persistent area lasts (a minute is 10 rounds); with concentration it also ends when that is lost. */
  zoneRounds?: number;
  classes?: string[];
  /** The picture of the spell: a file name in the catalog images (uploaded by a world editor). */
  image?: string;
  /** The icon of the spell (an icon pack's file or a Wowhead icon name): used when there is no uploaded picture. */
  icon?: SpellIcon;
  /**
   * The rules the description only tells, by rule system (the engine id: '5e'). Where a system's block is there, the engine reads it
   * and no longer the description's text, so rewording the description cannot change the rule. See docs/SPELL_EDITOR.md.
   */
  effects?: SpellEffects;
}

/** What a spell does beyond its fields, in the 5e engine's words: each part is what a text pattern used to read from the description. */
export interface SpellEffects5e {
  /** Marks a creature: the caster's later hits on it deal extra dice (Hunter's Mark, Hex). */
  mark?: { dice: string; type: string; weaponOnly: boolean };
  /** Makes hits stronger instead of hurting when cast (Divine Favor, Magic Weapon, Shillelagh ...); `riderSteps`: what a higher slot changes. */
  rider?: SpellRider;
  riderSteps?: RiderStep[];
  /** A cantrip's weapon die by caster level (Shillelagh). */
  dieSteps?: { level: number; die: string }[];
  /** Darts that hit without a roll (Magic Missile): how many, and how many more per slot level above the spell's own. */
  darts?: { base: number; perSlot: number };
  /** How many creatures it is cast on, and how many more per slot level above. */
  targets?: { base: number; perSlot: number };
  /** Heroism: immunity to fear and temporary hit points each turn; `drop`: the leftover ones go when it ends. */
  heroism?: { drop: boolean };
  /** Bless: the targets add a d4 to attack rolls and saving throws. */
  bless?: boolean;
  /** A smite: its damage rides on a weapon hit; `waits`: cast first, the next hit carries it; `ranged`: a ranged hit does too. */
  smite?: { waits: boolean; ranged: boolean; push?: { ft: number; prone: boolean } };
  /** Said in words only: shown to the players, nothing is automated. */
  note?: string;
}

export interface RiderStep {
  /** From this slot level up. */
  from: number;
  attackBonus?: number;
  dice?: string;
}

/** The rule systems' blocks: '5e' is the built-in one, others are kept as they came (their own module reads them). */
export type SpellEffects = { '5e'?: SpellEffects5e } & Record<string, unknown>;

/** The 5e block of a spell, if an editor wrote one. */
export const effects5e = (spell: { effects?: SpellEffects }): SpellEffects5e | undefined => spell.effects?.['5e'];
type Fx = { effects?: SpellEffects };

const listName = (s: string): string =>
  s
    .toLowerCase()
    .replace(/s*[[(].*$/, '')
    .replace(/[^a-z0-9]+/g, '');

/**
 * Is the spell on the spell list of the class (by the class name, "Wizard")? A spell that carries no class list (the 5e.tools import has none) is on
 * every list, and so is any spell for a class with no name: the list only narrows what the rulebook itself says. The book decides the list, because
 * the class and the spell are both of the same rulebook (the 2014 and the 2024 Paladin have different lists).
 */
export function spellOnClassList(spell: { classes?: string[] }, className: string | undefined): boolean {
  if (!className || !spell.classes?.length) return true;
  const want = listName(className);
  return spell.classes.some((c) => listName(c) === want);
}

export const SPELL_SCHOOLS: Record<string, string> = {
  A: 'Védelem',
  C: 'Megidézés',
  D: 'Jóslás',
  E: 'Elbűvölés',
  I: 'Illúzió',
  N: 'Halottidézés',
  T: 'Átalakítás',
  V: 'Evokáció',
};

// ---------- spell slots ----------

/** Slots per spell level (1..9) of a full caster by character level. */
const FULL: number[][] = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
].map((a) => a);
/** Half casters (paladin, ranger): from level 2, a full caster of half the level (rounded up), at most 5th level slots. */
const HALF: number[][] = [
  [],
  [2],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2],
];
/** Third casters (Eldritch Knight, Arcane Trickster): spell slots by character level. */
const THIRD: number[][] = [
  [],
  [],
  [2],
  [3],
  [3],
  [3],
  [4, 2],
  [4, 2],
  [4, 2],
  [4, 3],
  [4, 3],
  [4, 3],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 1],
];
/** Pact magic (warlock): [number of slots, their level] by character level. */
const PACT: [number, number][] = [
  [1, 1],
  [2, 1],
  [2, 2],
  [2, 2],
  [2, 3],
  [2, 3],
  [2, 4],
  [2, 4],
  [2, 5],
  [2, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [3, 5],
  [4, 5],
  [4, 5],
  [4, 5],
  [4, 5],
];

export type CasterKind = 'full' | 'half' | 'third' | 'pact' | 'none';

/** How a class casts: the full casters, the half casters, the warlock's pact magic, or not at all. */
export function casterKind(classId: string, spellcasting: Ability | undefined, declared?: Exclude<CasterKind, 'none'>): CasterKind {
  if (!spellcasting) return 'none';
  if (declared) return declared; // a class that says how it casts (a data pack's) is believed
  // the id of a class of a second book carries the book: "warlock-xphb", "paladin-phb" are the warlock and the paladin
  const is = (id: string) => classId === id || classId.startsWith(`${id}-`);
  if (['paladin', 'ranger', 'hunter', 'death-knight', 'deathknight', 'demon-hunter', 'demonhunter'].some(is)) return 'half';
  if (is('warlock')) return 'pact';
  return 'full';
}

/** Spell slots of a caster by spell level: index 0 = 1st level slots ... index 8 = 9th. */
export function spellSlotsFor(kind: CasterKind, level: number): number[] {
  const out = Array<number>(9).fill(0);
  const l = Math.min(20, Math.max(1, Math.round(level)));
  if (kind === 'full') FULL[l - 1].forEach((n, i) => (out[i] = n));
  else if (kind === 'half') HALF[l - 1].forEach((n, i) => (out[i] = n));
  else if (kind === 'third') THIRD[l - 1].forEach((n, i) => (out[i] = n));
  else if (kind === 'pact') {
    const [n, lv] = PACT[l - 1];
    out[lv - 1] = n;
  }
  return out;
}

/** Cantrip damage grows at character levels 5, 11 and 17. */
export const cantripTier = (level: number): number => (level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1);

// ---------- scaling ----------

const add = (dice: string, extra: string, times: number): string => {
  const a = parseDice(dice);
  const b = parseDice(extra);
  if (!a || !b || a.sides !== b.sides) return dice;
  return `${a.count + b.count * times}d${a.sides}`;
};

/**
 * The damage dice of a spell cast with a slot of `slot` level by a caster of `casterLevel`:
 * a higher slot adds `higherDice` per level above the spell's own, a cantrip grows with the caster's level.
 */
export function spellDamage(spell: SpellDef, slot: number, casterLevel: number): DamagePart[] {
  const parts = scaledDamage(spell, slot, casterLevel);
  // Eldritch Blast: the dice are the beams; one beam is one die
  const d = isBeamSpell(spell) && parts.length ? parseDice(parts[0].dice) : null;
  if (d) parts[0].dice = `1d${d.sides}`;
  return parts;
}

/**
 * A cantrip that grows by more beams, not by bigger dice (Eldritch Blast: "a separate attack roll for each beam"): every beam is an attack of
 * its own, at the same target or different ones.
 */
export const isBeamSpell = (spell: Pick<SpellDef, 'name' | 'level' | 'text'>): boolean =>
  spell.level === 0 && (/^eldritch blast\b/i.test(spell.name) || /\bseparate attack roll for each beam\b/i.test(spell.text ?? ''));

/**
 * How many beams a spell fires: a beam cantrip at the caster's level (as many as its grown dice: 2d10 is two beams); a leveled spell of rays
 * with an attack roll for each (Scorching Ray: three, one more for each slot level above) by the slot; null for any other spell.
 */
export function spellBeams(spell: SpellDef, casterLevel: number, slot = spell.level): number | null {
  if (spell.level > 0) {
    const r = spell.attack ? readRays(spell.text ?? '', spell.higher ?? '') : null;
    return r ? Math.min(20, r.base + r.perSlot * Math.max(0, slot - spell.level)) : null;
  }
  if (!isBeamSpell(spell)) return null;
  const d = parseDice(scaledDamage(spell, 0, casterLevel)[0]?.dice ?? '');
  return d ? Math.max(1, Math.min(10, d.count)) : null;
}

/**
 * The rays of a leveled spell as its description says, when each one is an attack roll of its own: "You create three rays of fire" (2014),
 * "You hurl three fiery rays" (2024), "Make a ranged spell attack for each ray"; "one additional ray for each slot level above". Null if not so.
 */
export function readRays(text: string, higher: string): { base: number; perSlot: number } | null {
  if (!/\battack (?:roll )?for each ray\b/i.test(text)) return null;
  const m = /\b(?:create|creates|hurl|hurls|fire|fires|shoot|shoots)\s+(\w+)\s+(?:[\w-]+\s+){0,3}rays\b/i.exec(text);
  const base = m ? (NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1])) : NaN;
  if (!Number.isInteger(base) || base < 1) return null;
  const more = /\b(\w+)\s+(?:more|additional)\s+rays?\b/i.exec(`${higher} ${text}`);
  const per = more ? (NUMBER_WORDS[more[1].toLowerCase()] ?? Number(more[1])) : 0;
  return { base, perSlot: Number.isInteger(per) ? per : 0 };
}

/** The damage dice as the spell grows: a cantrip by the caster's level, a leveled spell by the slot. */
function scaledDamage(spell: SpellDef, slot: number, casterLevel: number): DamagePart[] {
  const parts = (spell.damage ?? []).map((p) => ({ ...p }));
  if (!parts.length) return parts;
  if (spell.level === 0) {
    const tier = cantripTier(casterLevel);
    const fixed = spell.cantripDice
      ? Object.entries(spell.cantripDice)
          .filter(([l]) => Number(l) <= casterLevel)
          .sort((a, b) => Number(b[0]) - Number(a[0]))[0]?.[1]
      : undefined;
    const d = parseDice(parts[0].dice);
    if (fixed) parts[0].dice = fixed;
    else if (d) parts[0].dice = `${d.count * tier}d${d.sides}`;
  } else if (spell.higherDice && slot > spell.level) parts[0].dice = add(parts[0].dice, spell.higherDice, slot - spell.level);
  return parts;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

/**
 * How many creatures a spell is cast on, as its text says: "up to three creatures" (Bless, Bane: one more for each slot level above), or
 * one ("a creature you touch", "one willing creature within range"). null: the text names no creature to choose (a self spell, an area).
 */
export function spellTargetCount(spell: Pick<SpellDef, 'text' | 'higher' | 'level'> & Fx, slot: number): number | null {
  const e = effects5e(spell);
  const t = e ? (e.targets ?? null) : readTargets(spell.text ?? '', spell.higher);
  return t ? Math.min(20, t.base + t.perSlot * Math.max(0, slot - spell.level)) : null;
}

/** The creatures a spell is cast on as its description says; `perSlot`: "one additional creature for each slot level above" (Bless's three, Heroism's one). */
export function readTargets(text: string, higher: string | undefined): { base: number; perSlot: number } | null {
  const perSlot = /\bone additional creature for each (?:spell )?slot level above/i.test(higher ?? text) ? 1 : 0;
  const up = /\bup to (\w+) (?:willing )?creatures?\b/i.exec(text);
  if (up) {
    const n = NUMBER_WORDS[up[1].toLowerCase()] ?? Number(up[1]);
    if (!Number.isFinite(n) || n < 1) return null;
    return { base: n, perSlot };
  }
  // "a creature within range", and the other way round: "you touch a willing creature" (Mage Armor, Guidance, Fly)
  return /\b(?:a|one) (?:willing |friendly )?(?:creature|humanoid|beast|ally)\b[^.]*\b(?:you touch|within range|you can see)\b/i.test(text) ||
    /\btouch(?:es)? (?:a|one) (?:willing |living )?(?:creature|humanoid|beast|ally)\b/i.test(text)
    ? { base: 1, perSlot }
    : null;
}

/** The words with which a spell makes somebody roll a saving throw. */
const ASKS_SAVE =
  /\b(?:must (?:first )?(?:succeed|make)|makes? an? (?:\w+ )?(?:\w+ )?saving throw|succeeds? on an? \w+ saving|fails? (?:an? |the )?(?:\w+ )?saving|on a failed (?:save|saving)|saving throw or|unwilling)/i;

/**
 * The spell as it is cast. The import takes any "... saving throw" in the text for a save the targets roll, so a buff that only gives
 * Advantage on one (Haste, Beacon of Hope) would make its own targets save: a spell with no damage that asks nobody to roll has none.
 */
export function asCast<T extends Pick<SpellDef, 'text' | 'save' | 'damage'> & Fx>(spell: T): T {
  if (effects5e(spell)) return spell; // an editor confirmed the rules: the save field is what it says
  return spell.save && !spell.damage && !ASKS_SAVE.test(spell.text ?? '') ? { ...spell, save: undefined } : spell;
}

const ABILITY_WORDS: Record<string, Ability> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

/**
 * The saving throw a creature held by the spell makes again at the end of each of its turns, a success ending the spell on it (Hold Person:
 * "At the end of each of its turns, the target can make another Wisdom saving throw"; 2024: "repeats the save at the end of each of its
 * turns"). Null: the spell says nothing of it.
 */
export function repeatSaveOf(spell: Pick<SpellDef, 'text' | 'save'>): Ability | null {
  const text = spell.text ?? '';
  const named =
    /at the end of each of its turns,[^.]*?\b(?:the|that|an affected|each) (?:target|creature)[^.]*?\b(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw/i.exec(
      text,
    );
  if (named) return ABILITY_WORDS[named[1].toLowerCase()];
  if (/\brepeats? the sav(?:e|ing throw) at the end of each of its turns/i.test(text)) return spell.save?.ability ?? null;
  return null;
}

const CREATURE_TYPES = 'aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead';

/**
 * The creature type a spell may be cast on, as its text names the target ("Choose a humanoid that you can see within range": Hold Person,
 * Charm Person; "a beast": Animal Friendship, Dominate Beast). Null: any creature (or the text names no target).
 */
export function spellTargetType(text: string): string | null {
  const m = new RegExp(`\\b(?:a|an|one) (?:willing )?(${CREATURE_TYPES})\\b[^.]*?\\b(?:you can see|within range|you touch)\\b`, 'i').exec(text);
  return m ? m[1].toLowerCase() : null;
}

/** Whether a creature of this type (bestiary text: "humanoid (goblinoid)", "celestial or fiend") is of the kind asked for. */
export const isCreatureType = (typeText: string, wanted: string): boolean => new RegExp(`\\b${wanted}\\b`, 'i').test(typeText);

/** How a lasting spell's effect is told on the creature it is on: the start of its text. */
export function effectNote(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= 160) return flat;
  return `${flat.slice(0, 160).replace(/\s+\S*$/, '')} …`;
}

/**
 * A spell of darts (Magic Missile): how many darts a cast with a slot of `slot` level makes, or null for any other spell. The darts are read
 * from the text ("You create three glowing darts"), a higher slot adds the darts its text says ("one more dart for each slot level above 1").
 * Only a spell that hits without a roll or a save counts: every dart deals the spell's damage to the creature it is sent to.
 */
/**
 * A spell that marks a creature (Hunter's Mark, Hex): "you deal an extra 1d6 Force damage to the target whenever you hit it with an attack
 * roll". Casting it deals no damage; the caster's later hits on the marked creature do. null for any other spell.
 */
export function spellMark(spell: Pick<SpellDef, 'text'> & Fx): { dice: string; type: string; weaponOnly: boolean } | null {
  const e = effects5e(spell);
  return e ? (e.mark ?? null) : readMark(spell.text ?? '');
}

/** The mark of a spell as its description says it. */
export function readMark(text: string): { dice: string; type: string; weaponOnly: boolean } | null {
  const m = /\bextra (\d+d\d+)\s+(?:([A-Za-z]+)\s+)?damage to the target whenever you hit it with an? (weapon )?attack/i.exec(text);
  return m ? { dice: m[1], type: (m[2] ?? '').toLowerCase(), weaponOnly: !!m[3] } : null;
}

/** What a buff spell adds to its holder's hits (see spellRider). */
export interface SpellRider {
  /** The extra dice on a hit ('' : none, Magic Weapon) and their type ('' : the attack's own). */
  dice: string;
  type: string;
  /** The damage types the caster chooses from (Elemental Weapon, Spirit Shroud); `type` is then the chosen one. */
  types?: string[];
  /** A bonus to the attack roll, and a flat one to the damage (Magic Weapon: +1 and +1). */
  attackBonus?: number;
  flat?: number;
  weaponOnly: boolean;
  meleeOnly: boolean;
  /** Only against a creature this near (Spirit Shroud: 10 feet). */
  within?: number;
  /** Who holds it: the caster, or the targets (the wielder of a touched weapon, the creatures of Ebon Might). */
  holder: 'self' | 'target';
  /** It lasts until the end of the caster's next turn (Ebon Might). */
  untilNextTurn?: boolean;
  /** A weapon or an Unarmed Strike (Enlarge/Reduce), not only a weapon. */
  strike?: boolean;
  /** The forms the caster chooses from (Enlarge/Reduce: 'enlarge' adds the dice, 'reduce' takes them off). */
  modes?: string[];
  /** Shillelagh: a club's or quarterstaff's die becomes this one, and the spellcasting ability may be used for it. */
  weaponDie?: string;
  /** Shillelagh 2024: the hit may deal Force damage instead of the weapon's type. */
  force?: boolean;
}

const typeList = (text: string): string[] =>
  text
    .split(/,\s*(?:or\s+)?|\s+or\s+/i)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

/**
 * A spell that makes hits stronger instead of hurting anyone when cast. The caster's own hits: Divine Favor ("your attacks with weapons deal
 * an extra 1d4 Radiant damage on a hit"), Fount of Moonlight (melee), Spirit Shroud (within 10 feet, a chosen type). A touched weapon:
 * Elemental Weapon (+1 to hit, 1d4 of a chosen type), Magic Weapon (+1 to hit and damage), Holy Weapon (2d8 radiant). Allies: Ebon Might
 * (1d4 force until the end of the caster's next turn). A higher slot raises the bonus and the dice as the spell's `higher` text says.
 * null for any other spell.
 */
export function spellRider(spell: Pick<SpellDef, 'text'> & Partial<Pick<SpellDef, 'level' | 'higher'>> & Fx, slot = spell.level ?? 0): SpellRider | null {
  const e = effects5e(spell);
  const base = e ? (e.rider ?? null) : readRider(spell.text ?? '');
  if (!base) return null;
  const r: SpellRider = { ...base };
  applyRiderSteps(r, e ? (e.riderSteps ?? []) : readRiderSteps(spell.higher ?? ''), slot, spell.level ?? 0);
  return r;
}

/** The buff of a spell (at its own slot) as its description says it. */
export function readRider(text: string): SpellRider | null {
  let r: SpellRider | null = null;
  let m: RegExpExecArray | null;
  if ((m = /\byour (melee )?(weapon )?attacks( with (?:a )?weapons?)? deal an extra (\d+d\d+)\s+(?:([A-Za-z]+)\s+)?damage on a hit/i.exec(text)))
    r = { dice: m[4], type: (m[5] ?? '').toLowerCase(), weaponOnly: !!(m[2] || m[3]), meleeOnly: !!m[1], holder: 'self' };
  else if (
    (m =
      /\bany attack you make deals (\d+d\d+) extra damage when you hit a creature within (\d+) feet of you\. This damage is ([A-Za-z, ]+?) \(your choice/i.exec(
        text,
      ))
  ) {
    const types = typeList(m[3]);
    r = { dice: m[1], type: types[0] ?? '', types, weaponOnly: false, meleeOnly: false, within: Number(m[2]), holder: 'self' };
  } else if ((m = /\bwhen it hits a target with an attack roll, the attack deals an extra (\d+d\d+) ([A-Za-z]+) damage/i.exec(text)))
    r = {
      dice: m[1],
      type: m[2].toLowerCase(),
      weaponOnly: false,
      meleeOnly: false,
      holder: 'target',
      ...(/until the end of your next turn/i.test(text) ? { untilNextTurn: true } : {}),
    };
  else if (/\bEnlarge\.[\s\S]*\bReduce\./.test(text) && (m = /\bdeal (?:an extra )?(\d+d\d+) (?:extra )?damage/i.exec(text)))
    // Enlarge/Reduce: the size's dice on the target's weapon (and, 2024, unarmed) hits; its Strength saves with advantage / disadvantage
    r = { dice: m[1], type: '', weaponOnly: false, meleeOnly: false, strike: true, holder: 'target', modes: ['enlarge', 'reduce'] };
  else if ((m = /\bdamage rolls of melee attacks using that weapon, and the weapon[’']s damage die becomes an? (d\d+)/i.exec(text)))
    r = {
      dice: '',
      type: '',
      weaponOnly: true,
      meleeOnly: true,
      holder: 'self',
      weaponDie: m[1],
      ...(/\bcan be Force damage\b/i.test(text) ? { force: true } : {}),
    };
  else if ((m = /\bweapon attacks made with it deal an extra (\d+d\d+) ([A-Za-z]+) damage on a hit/i.exec(text)))
    r = { dice: m[1], type: m[2].toLowerCase(), weaponOnly: true, meleeOnly: false, holder: 'target' };
  else {
    const bonus = /\bweapon\b[^.]*?\+(\d) bonus to attack rolls( and damage rolls)?/i.exec(text);
    if (bonus) {
      const extra = /deals an extra (\d+d\d+) damage of the chosen type/i.exec(text);
      const types = extra ? typeList(/Choose one of the following damage types: ([A-Za-z, ]+?)\./i.exec(text)?.[1] ?? '') : [];
      r = {
        dice: extra?.[1] ?? '',
        type: types[0] ?? '',
        ...(types.length ? { types } : {}),
        attackBonus: Number(bonus[1]),
        ...(bonus[2] ? { flat: Number(bonus[1]) } : {}),
        weaponOnly: true,
        meleeOnly: false,
        holder: 'target',
      };
    }
  }
  return r;
}

/** A higher slot, as the `higher` text says: "If you use a level 5–6 spell slot, the bonus ... increases to +2, and the extra damage increases to 2d4". */
export function readRiderSteps(higher: string): RiderStep[] {
  const steps: RiderStep[] = [];
  for (const sentence of higher.split(/(?<=\.)\s+/)) {
    const from = /\blevel (\d)/i.exec(sentence);
    if (!from) continue;
    const plus = /\+(\d)/.exec(sentence);
    const dice = /increases to (\d+d\d+)/i.exec(sentence);
    steps.push({ from: Number(from[1]), ...(plus ? { attackBonus: Number(plus[1]) } : {}), ...(dice ? { dice: dice[1] } : {}) });
  }
  return steps;
}

function applyRiderSteps(r: SpellRider, steps: RiderStep[], slot: number, level: number): void {
  if (slot <= level) return;
  for (const s of steps) {
    if (slot < s.from) continue;
    if (s.attackBonus !== undefined && r.attackBonus) {
      r.attackBonus = s.attackBonus;
      if (r.flat) r.flat = r.attackBonus;
    }
    if (s.dice && r.dice) r.dice = s.dice;
  }
}

/** A cantrip's die at a caster level: "The damage die changes when you reach levels 5 (d10), 11 (d12), and 17 (2d6)" (Shillelagh). */
export function dieAtLevel(spell: Pick<SpellDef, 'higher'> & Fx, base: string, level: number): string {
  const e = effects5e(spell);
  let die = base;
  for (const s of e ? (e.dieSteps ?? []) : readDieSteps(spell.higher ?? '')) if (level >= s.level) die = s.die;
  return die;
}

/** The die steps of a cantrip as its `higher` text says: "levels 5 (d10), 11 (d12), and 17 (2d6)". */
export function readDieSteps(higher: string): { level: number; die: string }[] {
  return [...higher.matchAll(/\b(\d+) \((\d*d\d+)\)/g)].map((m) => ({ level: Number(m[1]), die: m[2] }));
}

/** The rounds of a duration in minutes ("1 perc", "1 minute": 10); null for anything else. */
export function durationRounds(duration: string | undefined): number | null {
  const m = /(\d+)\s*(?:perc|minute)/i.exec(duration ?? '');
  return m ? Number(m[1]) * 10 : null;
}

/**
 * A smite spell: its damage rides on a weapon hit (2024: cast "immediately after hitting a target"; 2014: "the next time you hit a creature
 * with a melee weapon attack"). Searing Smite, Shining Smite, the 2024 Divine Smite ...
 */
export const isSmiteSpell = (spell: Pick<SpellDef, 'name' | 'text' | 'level' | 'damage'> & Fx): boolean => {
  if (spell.level <= 0 || !spell.damage?.length) return false;
  const e = effects5e(spell);
  return e
    ? !!e.smite
    : /\bsmite$/i.test(spell.name.trim()) || /\b(?:next|first) time you hit (?:a creature )?with a (?:melee )?weapon attack/i.test(spell.text ?? '');
};

/** A 2014 smite: cast first (a bonus action, concentration), it lands with "the next time you hit" a creature with a weapon attack. */
export const smiteWaits = (spell: Pick<SpellDef, 'text'> & Fx): boolean => {
  const e = effects5e(spell);
  return e ? !!e.smite?.waits : /\b(?:next|first) time you hit\b/i.test(spell.text ?? '');
};

/** Thunderous Smite: a failed save pushes the target away ("pushed 10 feet away from you") and, as the text says, knocks it prone. */
export function smitePush(spell: Pick<SpellDef, 'text'> & Fx): { ft: number; prone: boolean } | null {
  const e = effects5e(spell);
  if (e) return e.smite?.push ?? null;
  const m = /\bpushed (\d+) feet (?:directly )?away from you\b([^.]*)/i.exec(spell.text ?? '');
  return m ? { ft: Number(m[1]), prone: /\bprone\b/i.test(m[2]) } : null;
}

/** A smite that a ranged weapon hit carries too ("with a weapon attack": 2014 Branding, Banishing Smite); the others want a melee hit. */
export const smiteAllowsRanged = (spell: Pick<SpellDef, 'text'> & Fx): boolean => {
  const e = effects5e(spell);
  return e ? !!e.smite?.ranged : /\bhit (?:a creature )?with a weapon attack/i.test(spell.text ?? '');
};

/** Bless: the targets add a d4 to their attack rolls and saving throws ("adds 1d4 to the attack roll or save", 2014: "roll a d4 and add"). */
export const isBlessSpell = (spell: Pick<SpellDef, 'text'> & Fx): boolean => {
  const e = effects5e(spell);
  return e
    ? !!e.bless
    : /\badds? 1d4 to the attack roll or sav|\broll a d4 and add the number rolled to the attack roll or saving throw/i.test(spell.text ?? '');
};

/**
 * Heroism: "immune to being frightened / the Frightened condition and gains temporary hit points equal to your spellcasting ability
 * modifier at the start of each of its turns". `drop`: the 2014 text takes the leftover temporary hit points away when the spell ends.
 */
export function spellHeroism(spell: Pick<SpellDef, 'text'> & Fx): { drop: boolean } | null {
  const e = effects5e(spell);
  if (e) return e.heroism ?? null;
  const text = spell.text ?? '';
  if (!/\btemporary hit points equal to your spellcasting ability modifier at the start of each of (?:its|your) turns\b/i.test(text)) return null;
  return { drop: /\bloses any remaining temporary hit points\b/i.test(text) };
}

export function spellDarts(spell: Pick<SpellDef, 'text' | 'higher' | 'level' | 'damage' | 'attack' | 'save' | 'area'> & Fx, slot: number): number | null {
  if (!spell.damage?.length || spell.attack || spell.save || spell.area) return null;
  const e = effects5e(spell);
  const d = e ? (e.darts ?? null) : readDarts(spell.text, spell.higher ?? '');
  if (!d) return null;
  return Math.min(20, d.base + d.perSlot * Math.max(0, slot - spell.level));
}

/** The darts of a spell as its description says: "creates three glowing darts", "one more dart for each slot level above". */
export function readDarts(text: string, higher: string): { base: number; perSlot: number } | null {
  const m = /\b(?:create|creates|make|makes)\s+(\w+)\s+(?:[\w-]+\s+){0,3}darts\b/i.exec(text);
  const base = m ? (NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1])) : NaN;
  if (!Number.isInteger(base) || base < 1) return null;
  const more = /\b(\w+)\s+(?:more|additional)\s+darts?\b/i.exec(higher);
  const per = more ? (NUMBER_WORDS[more[1].toLowerCase()] ?? Number(more[1])) : 0;
  return { base, perSlot: Number.isInteger(per) ? per : 0 };
}

/** `darts` darts sent to `targets` creatures as evenly as possible (the first ones get the extra darts); every target gets at least one. */
export function splitDarts(darts: number, targets: number): number[] {
  const n = Math.max(0, Math.min(targets, darts));
  return Array.from({ length: n }, (_, i) => Math.floor(darts / n) + (i < darts % n ? 1 : 0));
}

/** The healing dice of a spell cast with a slot of `slot` level. */
export function spellHealDice(spell: SpellDef, slot: number): string | null {
  if (!spell.heal) return null;
  return spell.higherDice && slot > spell.level ? add(spell.heal.dice, spell.higherDice, slot - spell.level) : spell.heal.dice;
}

// ---------- a spell that came over the wire (a data pack) ----------

const sstr = (v: unknown, max: number, fb = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) || fb : fb);
const sint = (v: unknown, min: number, max: number, fb: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
};
const ABILITY_IDS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const AREA_SHAPES = ['sphere', 'cone', 'line', 'cube', 'cylinder', 'emanation'];

/** Where a spell's icon comes from: the Wowhead icon names (hotlinked, never stored) or the file of an installed icon pack. */
export const WOWHEAD_ICONS = 'wowhead';
export interface SpellIcon {
  /** `wowhead` or the id of an icon pack. */
  pack: string;
  /** Wowhead: the icon name (`spell_fire_fireball02`). A pack: the file name with its extension (`sword.png`). */
  name: string;
}

/** An icon reference from outside cleaned; undefined when it is not a well-formed one. */
export function sanitizeSpellIcon(input: unknown): SpellIcon | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const { pack, name } = input as Record<string, unknown>;
  if (typeof pack !== 'string' || typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,29}$/.test(pack)) return undefined;
  const ok = pack === WOWHEAD_ICONS ? /^[a-z0-9_]{1,80}$/.test(name) : /^[a-z0-9][a-z0-9_-]{0,60}\.(png|jpg|gif|webp)$/.test(name);
  return ok ? { pack, name } : undefined;
}

const dice = (v: unknown): string | null => (typeof v === 'string' && parseDice(v) ? v.toLowerCase() : null);
const typeName = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase().slice(0, 24) : '');

function sanitizeRider(i: Record<string, any>): SpellRider {
  const r: SpellRider = {
    dice: i.dice === '' || i.dice === undefined ? '' : (dice(i.dice) ?? ''),
    type: typeName(i.type),
    weaponOnly: !!i.weaponOnly,
    meleeOnly: !!i.meleeOnly,
    holder: i.holder === 'target' ? 'target' : 'self',
  };
  if (Array.isArray(i.types)) {
    const types = i.types.map(typeName).filter(Boolean).slice(0, 8);
    if (types.length) r.types = types;
  }
  if (i.attackBonus) r.attackBonus = sint(i.attackBonus, 0, 10, 0);
  if (i.flat) r.flat = sint(i.flat, -20, 20, 0);
  if (i.within) r.within = sint(i.within, 5, 120, 10);
  if (i.untilNextTurn) r.untilNextTurn = true;
  if (i.strike) r.strike = true;
  if (Array.isArray(i.modes)) r.modes = i.modes.map(typeName).filter(Boolean).slice(0, 4);
  if (typeof i.weaponDie === 'string' && /^\d*d\d{1,3}$/i.test(i.weaponDie)) r.weaponDie = i.weaponDie.toLowerCase();
  if (i.force) r.force = true;
  return r;
}

/** The effects blocks of a spell from outside cleaned: the 5e one field by field, the other systems' blocks kept (small, plain data) for their own modules. */
export function sanitizeSpellEffects(input: unknown): SpellEffects | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const out: SpellEffects = {};
  let others = 0;
  for (const [engine, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[a-z0-9-]{1,20}$/.test(engine) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (engine !== '5e') {
      if (others < 4 && JSON.stringify(raw).length <= 4000) {
        out[engine] = raw;
        others++;
      }
      continue;
    }
    const i = raw as Record<string, any>;
    const e: SpellEffects5e = {};
    const m = i.mark;
    if (m && typeof m === 'object' && dice(m.dice)) e.mark = { dice: dice(m.dice)!, type: typeName(m.type), weaponOnly: !!m.weaponOnly };
    if (i.rider && typeof i.rider === 'object') e.rider = sanitizeRider(i.rider);
    if (e.rider && Array.isArray(i.riderSteps)) {
      const steps: RiderStep[] = [];
      for (const s of i.riderSteps.slice(0, 10)) {
        if (!s || typeof s !== 'object') continue;
        const step: RiderStep = { from: sint(s.from, 1, 9, 1) };
        if (s.attackBonus !== undefined && s.attackBonus !== null && s.attackBonus !== '') step.attackBonus = sint(s.attackBonus, 0, 10, 0);
        if (dice(s.dice)) step.dice = dice(s.dice)!;
        steps.push(step);
      }
      if (steps.length) e.riderSteps = steps;
    }
    if (Array.isArray(i.dieSteps)) {
      const steps = i.dieSteps
        .slice(0, 8)
        .filter((s: any) => s && typeof s.die === 'string' && /^\d*d\d{1,3}$/i.test(s.die))
        .map((s: any) => ({ level: sint(s.level, 1, 20, 1), die: s.die.toLowerCase() }));
      if (steps.length) e.dieSteps = steps;
    }
    for (const key of ['darts', 'targets'] as const) {
      const c = i[key];
      if (c && typeof c === 'object' && Number(c.base) >= 1) e[key] = { base: sint(c.base, 1, 20, 1), perSlot: sint(c.perSlot, 0, 5, 0) };
    }
    if (i.heroism && typeof i.heroism === 'object') e.heroism = { drop: !!i.heroism.drop };
    if (i.bless) e.bless = true;
    if (i.smite && typeof i.smite === 'object') {
      const p = i.smite.push;
      e.smite = {
        waits: !!i.smite.waits,
        ranged: !!i.smite.ranged,
        ...(p && typeof p === 'object' && Number(p.ft) > 0 ? { push: { ft: sint(p.ft, 5, 120, 10), prone: !!p.prone } } : {}),
      };
    }
    if (typeof i.note === 'string' && i.note.trim()) e.note = sstr(i.note, 300);
    out['5e'] = e;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A spell entry from outside cleaned into a well-formed SpellDef (the source and the id are set by the caller); null when it is not a spell at all. */
export function sanitizeSpellDef(input: unknown, id: string, source: string): SpellDef | null {
  const i = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!i || typeof i.name !== 'string' || !i.name.trim()) return null;
  const castingTime: CastingTime = ['action', 'bonus', 'reaction', 'longer'].includes(i.castingTime) ? i.castingTime : 'action';
  const out: SpellDef = {
    id,
    name: sstr(i.name, 60),
    source,
    level: sint(i.level, 0, 9, 0),
    school: sstr(i.school, 1).toUpperCase() in SPELL_SCHOOLS ? sstr(i.school, 1).toUpperCase() : 'V',
    castingTime,
    castingText: sstr(i.castingText, 120, '1 akció'),
    range: sstr(i.range, 80, '–'),
    components: sstr(i.components, 300, '–'),
    duration: sstr(i.duration, 80, 'Azonnali'),
    concentration: !!i.concentration,
    ritual: !!i.ritual,
    text: sstr(i.text, 6000),
  };
  if (typeof i.higher === 'string' && i.higher.trim()) out.higher = sstr(i.higher, 2000);
  if (i.attack === 'melee' || i.attack === 'ranged') out.attack = i.attack;
  if (i.save && ABILITY_IDS.includes(i.save.ability)) out.save = { ability: i.save.ability, half: !!i.save.half };
  if (Array.isArray(i.damage)) {
    const parts: DamagePart[] = [];
    for (const p of i.damage.slice(0, 4)) {
      if (p && (p.dice === '' || (typeof p.dice === 'string' && parseDice(p.dice))))
        parts.push({ dice: String(p.dice).toLowerCase(), flat: sint(p.flat, -50, 50, 0), type: sstr(p.type, 20) });
    }
    if (parts.length) out.damage = parts;
  }
  if (i.heal && typeof i.heal.dice === 'string' && parseDice(i.heal.dice)) out.heal = { dice: i.heal.dice.toLowerCase(), addMod: !!i.heal.addMod };
  if (typeof i.higherDice === 'string' && parseDice(i.higherDice)) out.higherDice = i.higherDice.toLowerCase();
  if (i.cantripDice && typeof i.cantripDice === 'object') {
    const t: Record<number, string> = {};
    for (const [lv, d] of Object.entries(i.cantripDice))
      if ([1, 5, 11, 17].includes(Number(lv)) && typeof d === 'string' && parseDice(d)) t[Number(lv)] = d.toLowerCase();
    if (Object.keys(t).length) out.cantripDice = t;
  }
  if (Array.isArray(i.conditions))
    out.conditions = i.conditions.filter((c: unknown): c is string => typeof c === 'string' && /^[a-z-]{2,20}$/.test(c)).slice(0, 6);
  if (out.conditions && !out.conditions.length) delete out.conditions;
  if (i.conditionRounds !== undefined) out.conditionRounds = sint(i.conditionRounds, 1, 99, 10);
  if (i.area && AREA_SHAPES.includes(i.area.shape) && Number(i.area.size) > 0) {
    out.area = {
      shape: i.area.shape,
      size: sint(i.area.size, 1, 1000, 5),
      origin: i.area.origin === 'self' ? 'self' : 'point',
      ...(i.area.width ? { width: sint(i.area.width, 1, 100, 5) } : {}),
    };
  }
  if (i.persistent && out.area) {
    out.persistent = true;
    out.zoneRounds = sint(i.zoneRounds, 1, 99, 10);
  }
  const icon = sanitizeSpellIcon(i.icon);
  if (icon) out.icon = icon;
  if (i.effects) {
    const fx = sanitizeSpellEffects(i.effects);
    if (fx) out.effects = fx;
  }
  if (Array.isArray(i.classes))
    out.classes = i.classes
      .filter((c: unknown): c is string => typeof c === 'string')
      .map((c: string) => c.slice(0, 30))
      .slice(0, 20);
  return out;
}

/**
 * The reach of a spell in feet, from its range text: "Önmaga" is the caster alone (0), "Érintés" the caster or a creature next to it (5), "60 láb"
 * anyone within 60 feet, the caster too. Null: no distance to hold to ("Látótávolság", "Különleges", a self-centred area).
 */
export function spellReachFeet(range: string): number | null {
  if (/^(Önmaga|self)$/i.test(range.trim())) return 0;
  if (/^(Érintés|touch)/i.test(range)) return 5;
  const m = /(\d+)\s*(láb|feet|ft)/i.exec(range);
  return m ? Number(m[1]) : null;
}
