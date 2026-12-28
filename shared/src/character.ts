// Character model + derived stats (5e rules). Pure functions, shared by server (validation/token sync) and client (live sheet).

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Erő',
  dex: 'Ügyesség',
  con: 'Állóképesség',
  int: 'Intelligencia',
  wis: 'Bölcsesség',
  cha: 'Karizma',
};

export const SKILLS: { id: string; name: string; ability: Ability }[] = [
  { id: 'acrobatics', name: 'Akrobatika', ability: 'dex' },
  { id: 'animal-handling', name: 'Állatkezelés', ability: 'wis' },
  { id: 'arcana', name: 'Arkánum', ability: 'int' },
  { id: 'athletics', name: 'Atlétika', ability: 'str' },
  { id: 'deception', name: 'Megtévesztés', ability: 'cha' },
  { id: 'history', name: 'Történelem', ability: 'int' },
  { id: 'insight', name: 'Megérzés', ability: 'wis' },
  { id: 'intimidation', name: 'Megfélemlítés', ability: 'cha' },
  { id: 'investigation', name: 'Nyomozás', ability: 'int' },
  { id: 'medicine', name: 'Gyógyítás', ability: 'wis' },
  { id: 'nature', name: 'Természet', ability: 'int' },
  { id: 'perception', name: 'Észlelés', ability: 'wis' },
  { id: 'performance', name: 'Előadás', ability: 'cha' },
  { id: 'persuasion', name: 'Meggyőzés', ability: 'cha' },
  { id: 'religion', name: 'Vallás', ability: 'int' },
  { id: 'sleight-of-hand', name: 'Kézügyesség', ability: 'dex' },
  { id: 'stealth', name: 'Settenkedés', ability: 'dex' },
  { id: 'survival', name: 'Túlélés', ability: 'wis' },
];

import { sanitizeMasteries } from './mastery';
import { heroTraining, untrainedArmor, type Training } from './training';
import { CLASS_ORDERS, chosenOrder, orderFeatureOf, sanitizeOrder } from './classOrder';
import { chosenOptions, normalizeOptionFeature, sanitizeOptions } from './featureOptions';
import type { SpellPrep } from './spellPrep';
import type { ClassGearGroup } from './classGear';
import { withSubclass } from './subclass';
import { raceOf, subraceOf } from './race';
import { sanitizeSpellPicks, spellGrants } from './spellGrants';
import { subclassEffects } from './subclassEffects';
import type { MonsterDef } from './monster';
import { casterKind, spellOnClassList, spellSlotsFor, type CasterKind, type SpellDef } from './spell';
import type { ItemDef } from './item';
import { ATTUNE_MAX, magicPlus, magicTotals } from './magic';
import { featureDefense, type HeroDefense } from './heroDefense';
import { sanitizeCoins, type Coins } from './money';
import type { HistoryEntry } from './history';
import { backgroundToolText } from './backgroundChoices';
import { allowedFeats } from './featLimits';
import { featEffects, sanitizeFeatChoices, toolPicks, type FeatChoice } from './featRules';
import { backgroundBonusFor, featKey, type BackgroundDef, type FeatDef } from './background';
import { LANGUAGE_MAX, baseLanguageOf, sanitizeLanguages, type BaseLanguage, type LanguageDef } from './language';

// ---------- catalog (rules data; imported or built-in) ----------

export interface Trait {
  name: string;
  text?: string;
}

export interface RaceDef {
  id: string;
  name: string;
  source: string;
  speed: number;
  size?: string;
  abilityBonus: Partial<Record<Ability, number>>;
  traits: Trait[];
  /** Spells the race gives by character level (a cantrip at the first, a spell at the third ...). */
  spells?: GrantedSpells[];
  /** Spells to pick ("a cantrip of your choice from the Wizard spell list"); kept under "race|<key>" in Character.spellPicks. */
  spellChoices?: RaceSpellChoice[];
  /** The subraces (2014: Hill Dwarf, Wood Elf) or lineages (2024: Drow, Abyssal Legacy; WoW: Blood Elf) to choose from. */
  subraces?: SubraceDef[];
}

export interface RaceSpellChoice {
  key: string;
  count: number;
  level: number;
  /** Class lists the spell may come from; none: any list. */
  lists?: string[];
}

/** A subrace or lineage: what it adds to its race (bonuses, traits, spells), and the race's traits it replaces. */
export interface SubraceDef {
  id: string;
  name: string;
  source: string;
  abilityBonus: Partial<Record<Ability, number>>;
  traits: Trait[];
  /** The race's own ability bonuses do not apply (the 2014 Variant Human: two of your choice instead of +1 to all). */
  replacesBonus?: boolean;
  /** Names of the race's traits the subrace's own take the place of. */
  replaces?: string[];
  speed?: number;
  spells?: GrantedSpells[];
  spellChoices?: RaceSpellChoice[];
}

export interface ClassFeature extends Trait {
  level: number;
}

export interface ClassDef {
  id: string;
  name: string;
  source: string;
  hitDie: number;
  saves: Ability[];
  skillCount: number;
  skillOptions: string[]; // skill ids; empty = any
  spellcasting?: Ability;
  /** How the class casts, when it is not the usual guess from its id (a class of a data pack has its own id): full, half or pact magic. */
  caster?: Exclude<CasterKind, 'none'>;
  features: ClassFeature[];
  /** The subclasses to choose from, each with the features it brings by level. */
  subclasses?: SubclassDef[];
  /** Spells the class (through its subclass) always has ready from a level on; filled in by the chosen subclass. */
  grantedSpells?: GrantedSpells[];
  /** The class whose spell list the hero chooses from, when it is not its own (an Eldritch Knight uses the wizard's). */
  spellList?: string;
  /** How the class gets its spells ready and how many (from the books' class tables); none: no limit is kept. */
  spellPrep?: SpellPrep;
  /** What a new hero of the class starts with. */
  startingEquipment?: ClassGearGroup[];
  /** The armor the class is trained with (light, medium, heavy, shield), from the book; absent: looked up by the class's name. */
  armorTraining?: string[];
  /** The weapons the class is trained with (simple, martial, or a weapon's name), from the book; absent: looked up by name. */
  weaponTraining?: string[];
}

export interface GrantedSpells {
  level: number;
  /** Spell names, lower case. */
  names: string[];
}

export interface SubclassDef {
  id: string;
  name: string;
  source: string;
  /** Spells always ready from a class level on (domain, oath, patron spells). */
  spells?: GrantedSpells[];
  /** A subclass that casts by itself (a third caster): the ability and the class list it chooses from. */
  caster?: { ability: Ability; list: string };
  /** The third caster's own spell table (it replaces the class's, which has none). */
  spellPrep?: SpellPrep;
  features: ClassFeature[];
}

export interface Catalog {
  races: RaceDef[];
  classes: ClassDef[];
  monsters: MonsterDef[];
  items: ItemDef[];
  spells: SpellDef[];
  backgrounds?: BackgroundDef[];
  feats?: FeatDef[];
  /** The languages of the world's books (Common among them, when a book has it). */
  languages?: LanguageDef[];
}

/**
 * Several books in one world: where two of them have an entry of the same name (a Fireball, a Wizard), the one of the later book in
 * `order` (the source codes) wins. Names are compared without case and punctuation. The losers of what a sheet points at (races,
 * classes, backgrounds, feats, spells, languages) stay at the end of the list, marked `shadowed`: a hero who already has one keeps it
 * (the sheet and the server still find it by id), but the pickers do not offer it again (offered()). Monsters and items just go.
 */
export function mergeByName(c: Catalog, order: string[]): Catalog {
  const rank = new Map(order.map((s, i) => [s.toLowerCase(), i]));
  const merge = <T extends { name: string; source: string }>(list: T[], keepLosers: boolean): T[] => {
    const best = new Map<string, T>();
    for (const e of list) {
      const key = e.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      const old = best.get(key);
      if (!old || (rank.get(e.source.toLowerCase()) ?? -1) > (rank.get(old.source.toLowerCase()) ?? -1)) best.set(key, e);
    }
    const kept = new Set(best.values());
    const winners = list.filter((e) => kept.has(e));
    return keepLosers ? [...winners, ...list.filter((e) => !kept.has(e)).map((e) => ({ ...e, shadowed: true }))] : winners;
  };
  return {
    races: merge(c.races, true),
    classes: merge(c.classes, true),
    monsters: merge(c.monsters, false),
    items: merge(c.items, false),
    spells: merge(c.spells, true),
    backgrounds: merge(c.backgrounds ?? [], true),
    feats: merge(c.feats ?? [], true),
    languages: merge(c.languages ?? [], true),
  };
}

/** Was the entry hidden by a later book's of the same name (mergeByName)? */
export const isShadowed = (e: object): boolean => (e as { shadowed?: unknown }).shadowed === true;

/** The entries a picker offers: not the shadowed ones, but those the hero already has (`keep`) stay, so the picker can show them. */
export const offered = <T extends { id: string }>(list: readonly T[], keep: string | readonly (string | undefined)[] = []): T[] => {
  const kept = new Set(typeof keep === 'string' ? [keep] : keep);
  return list.filter((e) => !isShadowed(e) || kept.has(e.id));
};

/** The part of a catalog that belongs to a ruleset's rulebooks ("builtin" fallback entries are always allowed). */
export function catalogFor(c: Catalog, sources: string[], itemSources: string[] = sources, spellSources: string[] = sources): Catalog {
  const allow = (list: string[]) => new Set([...list.map((s) => s.toLowerCase()), 'builtin']);
  const keep = <T extends { source: string }>(list: T[], ok: Set<string>): T[] => list.filter((e) => ok.has(e.source.toLowerCase()));
  const main = allow(sources);
  return {
    races: keep(c.races, main),
    classes: keep(c.classes, main),
    monsters: keep(c.monsters, main),
    items: keep(c.items, allow(itemSources)),
    spells: keep(c.spells ?? [], allow(spellSources)),
    backgrounds: keep(c.backgrounds ?? [], main),
    feats: keep(c.feats ?? [], main),
    languages: keep(c.languages ?? [], main),
  };
}

/** Merge catalogs; later ones override earlier ones by id. */
export function mergeCatalogs(...parts: Partial<Catalog>[]): Catalog {
  const out: Catalog = { races: [], classes: [], monsters: [], items: [], spells: [] };
  for (const key of ['races', 'classes', 'monsters', 'items', 'spells', 'backgrounds', 'feats', 'languages'] as const) {
    const map = new Map<string, { id: string }>();
    for (const p of parts) for (const e of p[key] ?? []) map.set(e.id, e);
    (out as unknown as Record<string, { id: string }[]>)[key] = [...map.values()];
  }
  return out;
}

// ---------- character ----------

export type EquipmentKind = 'item' | 'armor' | 'shield';

export interface EquipmentItem {
  id: string;
  name: string;
  qty: number;
  kind: EquipmentKind;
  equipped: boolean;
  /** Attuned to (a magic item that needs it; at most 3). */
  attuned?: boolean;
  /** armor: base AC (e.g. 14); shield: AC bonus (e.g. 2) */
  ac: number;
  /** armor only: max Dex bonus applied (null = unlimited, 2 = medium, 0 = heavy) */
  dexCap: number | null;
  /** Catalog item this entry was picked from (for the detail view); absent for hand-typed items. */
  itemId?: string;
}

/**
 * A catalog item as a piece of a character's equipment. A new armor or shield is PUT ON at once, unless the character already wears one of
 * that kind: the AC counts only what is worn (the best armor, every shield), so an item that is only carried would leave the AC at
 * 10 + Dex, and a second shield would add up. Everything else is carried.
 */
export function equipmentFromItem(
  item: { id: string; name: string; kind: EquipmentKind; ac?: number | null; dexCap?: number | null; bonus?: string },
  existing: EquipmentItem[],
  id: string,
): EquipmentItem {
  const wornAlready = existing.some((e) => e.kind === item.kind && e.equipped);
  return {
    id,
    name: item.name,
    qty: 1,
    kind: item.kind,
    equipped: (item.kind === 'armor' || item.kind === 'shield') && !wornAlready,
    ac: Math.max(0, (item.ac ?? 0) - acPlusOf(item)), // the base: the "+1" of the name adds the magic bonus (see deriveStats)
    dexCap: item.dexCap ?? null,
    itemId: item.id,
  };
}

/** The magic AC bonus a catalog armor's (shield's) AC already holds ("+1 AC" of a "+1 Plate Armor"), when its name says it too. */
export const acPlusOf = (item: { name: string; bonus?: string }): number => {
  const n = Number(/\+([1-3]) AC\b/.exec(item.bonus ?? '')?.[1] ?? 0);
  return n && magicPlus(item.name) === n ? n : 0;
};

/** An armor's or a shield's AC with the magic bonus of its name ("Plate Armor +1", "+2 Shield"). */
export const wornAc = (e: Pick<EquipmentItem, 'ac' | 'name'>): number => e.ac + magicPlus(e.name);

export interface Character {
  id: string;
  ownerId: string | null; // the account (user id) the character belongs to
  rulesetId: string; // the rulebook it was made for; it can only join adventures of the same rulebook
  /** The world (setting) it was made in: its books (races, classes, spells, items) are the ones the sheet offers. Absent = the rulebook's own world. */
  worldId?: string;
  name: string;
  raceId: string;
  /** The chosen subrace or lineage of the race (RaceDef.subraces). */
  subraceId?: string;
  classId: string;
  subclassId?: string;
  level: number;
  xp: number;
  abilities: Record<Ability, number>; // base scores (before racial bonus)
  skillProf: string[];
  expertise: string[];
  hpBonus: number; // flat bonus to max HP (e.g. Tough feat, rolled differences)
  acBonus: number;
  speedBonus: number;
  equipment: EquipmentItem[];
  notes: string;
  /** The tool chosen where the background offers a kind ("one kind of Gaming Set"). */
  backgroundTool?: string;
  /** The hero's own story, first written when the character is made. */
  backstory?: string;
  /** The character's picture (a stored file name, set by the upload; see portraitUrl). It is also the token's face. */
  portrait?: string;
  /** The picture standing in the middle of the sheet instead of the drawing of the class (a stored file name, set by its own upload). */
  figure?: string;
  /** The purse. */
  coins?: Coins;
  /** Money, XP and ability changes; the server writes it, what a client sends is ignored. */
  history?: HistoryEntry[];
  /** The background (a catalog id), the ability bonuses taken from it (2024), and the feats taken besides the background's own. */
  backgroundId?: string;
  backgroundBonus?: Partial<Record<Ability, number>>;
  feats?: string[];
  /** What was picked for the feats that ask (the ability they raise, skills), by feat id. */
  featChoices?: Record<string, FeatChoice>;
  /** The ability the race's spells are cast with, when the race lets the player choose (Intelligence, Wisdom or Charisma). */
  raceCastWith?: Ability;
  /** Spells picked for a race, feat or invocation that lets the hero choose ("<grant>|<choice>" -> spell ids). */
  spellPicks?: Record<string, string[]>;
  /** Spell ids of the sheet (cantrips and the known / prepared spells). */
  spells?: string[];
  /** The level 1+ class spells prepared now (a class that prepares: list or spellbook); none kept yet: all of them are. */
  prepared?: string[];
  /** The prepared list the player asked for: it takes effect at the next long rest, or when the DM says yes. */
  pendingPrepared?: string[];
  /** Spells copied into a spellbook for gold (over its free size; they do not raise the prepared limit). */
  bookCopies?: string[];
  /** The languages picked besides the base language (catalog ids); no rule effect. */
  languages?: string[];
  /** Weapon Mastery (2024): the kinds of weapons ("Longsword") whose mastery property the hero uses; none chosen yet: every weapon's. */
  masteries?: string[];
  /** The 2024 cleric's Divine Order or druid's Primal Order: protector / thaumaturge, warden / magician (classOrder.ts). */
  order?: string;
  /** The options chosen for a feature that offers some (the Hunter's Prey ...): feature name (lower case) -> option key (featureOptions.ts). */
  options?: Record<string, string>;
  /** The base language of a WoW hero of no side (Pandaren, Dracthyr ...): Common or Orcish; the others have their side's. */
  baseLanguage?: BaseLanguage;
  /** The rule system's own sheet data (a system other than 5e keeps its attributes, skills, gear ... here). Plain JSON, size limited (see cleanExt). */
  ext?: Record<string, unknown>;
}

/** The most text a character's `ext` bag may take once written as JSON. */
export const EXT_LIMIT = 8000;

/** A client-sent `ext` bag cleaned: a plain JSON object of limited size, or undefined (nothing / too big / not an object). */
export function cleanExt(v: unknown): Record<string, unknown> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  try {
    const json = JSON.stringify(v);
    if (json.length > EXT_LIMIT) return undefined;
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** Where a portrait is served (the token goes in the query: <img> cannot send headers). */
export const portraitUrl = (file: string, key: string): string => `/api/portraits/${encodeURIComponent(file)}?k=${encodeURIComponent(key)}`;

export const XP_THRESHOLDS = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];

export const levelForXp = (xp: number): number => {
  let lvl = 1;
  for (let i = 0; i < XP_THRESHOLDS.length; i++) if (xp >= XP_THRESHOLDS[i]) lvl = i + 1;
  return lvl;
};

export const modifier = (score: number): number => Math.floor((score - 10) / 2);
export const proficiencyBonus = (level: number): number => 2 + Math.floor((Math.max(1, level) - 1) / 4);
export const fmtMod = (n: number): string => (n >= 0 ? `+${n}` : `${n}`);

export function emptyCharacter(id: string, ownerId: string | null, rulesetId = 'dnd5e-wow'): Character {
  return {
    id,
    ownerId,
    rulesetId,
    name: 'Új karakter',
    raceId: '',
    classId: '',
    level: 1,
    xp: 0,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skillProf: [],
    expertise: [],
    hpBonus: 0,
    acBonus: 0,
    speedBonus: 0,
    equipment: [],
    notes: '',
  };
}

export interface Derived {
  race?: RaceDef;
  cls?: ClassDef;
  scores: Record<Ability, number>; // final (base + racial)
  mods: Record<Ability, number>;
  proficiency: number;
  saves: Record<Ability, { prof: boolean; total: number }>;
  skills: { id: string; name: string; ability: Ability; prof: boolean; expert: boolean; total: number }[];
  passivePerception: number;
  maxHp: number;
  ac: number;
  speed: number;
  initiative: number;
  spellSaveDc?: number;
  spellAttack?: number;
  /** The lowest d20 that is a critical hit with a weapon (19 for a Champion). */
  critFrom: number;
  /** Spell slots by spell level (index 0 = 1st level): empty (all 0) for a non-caster. */
  spellSlots: number[];
  features: { source: string; name: string; text?: string; level?: number }[];
  /** The weapons and armor the hero is trained with; absent: a class the books do not know, trained with everything. */
  training?: Training;
  /** The worn armor or shield the hero is not trained with: disadvantage on Str/Dex rolls and attacks, no spellcasting. */
  untrainedArmor?: string;
  /** With no armor on: the base the AC is built on (10, or a better natural armor), which Mage Armor's 13 replaces. */
  bareBase?: number;
  /** Resistances, immunities and saves with advantage, from the features (race, subclass, feats) and the worn magic items. */
  defense: HeroDefense;
}

/** The most a level 20 feature lifts this ability to, with its +4 (0: nothing lifts it). */
function capstoneScore(features: readonly { level: number; name: string; text?: string }[], level: number, a: Ability): number {
  const name = a === 'str' || a === 'con' ? 'primal champion' : a === 'dex' || a === 'wis' ? 'body and mind' : '';
  const f = name ? features.find((x) => x.level <= level && x.name.trim().toLowerCase() === name) : undefined;
  return f ? (/\bis now 24\b/i.test(f.text ?? '') ? 24 : 25) : 0;
}

export function deriveStats(c: Character, catalog: Catalog): Derived {
  const race = raceOf(c, catalog);
  const plain = catalog.classes.find((k) => k.id === c.classId);
  const cls = plain && withSubclass(plain, c.subclassId);
  const level = Math.min(20, Math.max(1, c.level));
  const background = catalog.backgrounds?.find((b) => b.id === c.backgroundId);
  const bonus = backgroundBonusFor(background, c.backgroundBonus);
  const fx = featEffects(c, catalog); // the feats whose effect is a number
  const sx = subclassEffects(plain, c.subclassId, level); // and the chosen subclass
  const magic = magicTotals(c.equipment); // worn (and attuned) magic items
  const scores = {} as Record<Ability, number>;
  const mods = {} as Record<Ability, number>;
  for (const a of ABILITIES) {
    scores[a] = c.abilities[a] + (race?.abilityBonus[a] ?? 0) + (bonus[a] ?? 0);
    if (fx.abilities[a]) scores[a] = Math.max(scores[a], Math.min(20, scores[a] + fx.abilities[a]!)); // a feat does not go above 20
    const peak = capstoneScore(cls?.features ?? [], level, a); // Primal Champion, Body and Mind
    if (peak) scores[a] = Math.max(scores[a], Math.min(peak, scores[a] + 4));
    scores[a] = Math.max(scores[a], magic.set[a] ?? 0);
    mods[a] = modifier(scores[a]);
  }
  const prof = proficiencyBonus(level);

  const saves = {} as Derived['saves'];
  for (const a of ABILITIES) {
    const p = !!cls?.saves.includes(a);
    saves[a] = { prof: p, total: mods[a] + (p ? prof : 0) + magic.saves };
  }

  const skills = SKILLS.map((s) => {
    const p = c.skillProf.includes(s.id) || !!background?.skills.includes(s.id) || fx.skills.includes(s.id);
    const e = p && c.expertise.includes(s.id);
    return { ...s, prof: p, expert: e, total: mods[s.ability] + (e ? prof * 2 : p ? prof : 0) + magic.checks };
  });

  const hitDie = cls?.hitDie ?? 8;
  const perLevel = Math.floor(hitDie / 2) + 1 + mods.con;
  const maxHp = Math.max(1, hitDie + mods.con + (level - 1) * Math.max(1, perLevel) + (fx.hpPerLevel + sx.hpPerLevel) * level + c.hpBonus);

  // AC: best equipped armor (or 10 + Dex), + equipped shields, + manual bonus.
  // a magic armor or shield: its "+1" (in its name) on top of its base AC
  const armor = c.equipment.filter((e) => e.kind === 'armor' && e.equipped).sort((a, b) => wornAc(b) - wornAc(a))[0];
  const dexPart = armor ? (armor.dexCap === null ? mods.dex : Math.min(mods.dex, armor.dexCap)) : mods.dex;
  const shield = c.equipment.filter((e) => e.kind === 'shield' && e.equipped).reduce((s, e) => s + wornAc(e), 0);
  // a natural armor (scales, an unarmored defense) counts only with no armor on, and only if it is better than 10
  const natural =
    !armor && sx.naturalAc && !(sx.naturalAc.noShield && shield) ? sx.naturalAc.base + sx.naturalAc.plus.reduce((s, a) => s + mods[a], 0) - 10 : 0;
  const base = armor ? wornAc(armor) : 10 + Math.max(0, natural);
  const ac = base + dexPart + shield + c.acBonus + (armor ? fx.armoredAc : 0) + magic.ac + (!armor && !shield ? magic.bareAc : 0);

  const spellMod = cls?.spellcasting ? mods[cls.spellcasting] : undefined;

  const features: Derived['features'] = [];
  for (const t of race?.traits ?? []) features.push({ source: race!.name, name: t.name, text: t.text });
  for (const f of (cls?.features ?? []).filter((f) => f.level <= level).sort((a, b) => a.level - b.level))
    features.push({ source: cls!.name, name: f.name, text: f.text, level: f.level });
  // the chosen options of a feature (Hunter's Prey: Colossus Slayer ...) join the features under their own names
  for (const o of chosenOptions(features, c.options)) {
    const from = features.find((f) => normalizeOptionFeature(f.name) === o.feature);
    features.push({ source: from?.source ?? cls?.name ?? '', name: o.name, text: o.text });
    for (const s of skills) {
      if (!o.skills?.includes(s.id) || s.expert) continue;
      s.total += prof * (s.prof ? 1 : 2);
      s.prof = s.expert = true;
    }
  }

  if (background) {
    const gives = [
      backgroundToolText(background, c.backgroundTool) && `Szerszám: ${backgroundToolText(background, c.backgroundTool)}`,
      background.text.split(/^Suggested Characteristics$/im)[0].trim(), // the tables of traits are for choosing, not for the sheet
    ]
      .filter(Boolean)
      .join('\n');
    features.push({ source: 'Háttér', name: background.name, text: gives });
    if (background.feat) {
      const feat = catalog.feats?.find((f) => featKey(f.name) === featKey(background.feat!));
      features.push({ source: background.name, name: background.feat, text: feat?.text });
    }
  }
  for (const id of c.feats ?? []) {
    const feat = catalog.feats?.find((f) => f.id === id);
    if (feat)
      features.push({
        source: feat.category === 'invocation' ? 'Invokáció' : feat.category === 'metamagic' ? 'Metamágia' : 'Feat',
        name: feat.name,
        text: feat.text,
      });
  }

  // the class's training, with what the subclass, the race and the feats grant (the class's own features are left out: the 2024
  // Divine Order's choice is not kept, and the class tables already count with it)
  const plainNames = new Set((plain?.features ?? []).map((f) => f.name));
  // the 2024 Divine / Primal Order: the chosen one's training; none chosen yet: the martial order's (no armor taken away)
  const orderFeature = orderFeatureOf(features);
  const order = orderFeature && (chosenOrder(features, c.order) ?? CLASS_ORDERS.find((o) => o.feature === orderFeature && o.armor.length));
  const training = heroTraining(
    plain,
    [
      ...(cls?.features ?? []).filter((f) => f.level <= level && !plainNames.has(f.name)).map((f) => f.text),
      ...(race?.traits ?? []).map((t) => t.text),
      ...features.filter((f) => f.source !== 'Háttér' && f.source !== race?.name && f.source !== cls?.name).map((f) => f.text),
    ],
    order,
  );
  const untrained = untrainedArmor(training, c.equipment);
  // a chosen Thaumaturge / Magician adds its Wisdom (at least +1) to its two skills
  const chosen = orderFeature ? chosenOrder(features, c.order) : undefined;
  if (chosen) for (const sk of skills) if (chosen.wisSkills.includes(sk.id)) sk.total += Math.max(1, mods.wis);

  const tools = Object.values(c.featChoices ?? {}).flatMap((choice) => toolPicks(choice));
  if (tools.length) features.push({ source: 'Feat', name: 'Szerszám-jártasság', text: tools.join(', ') });

  // what protects the hero: its features' plain statements, and the worn magic items
  const defense = featureDefense(features.filter((f) => f.source !== 'Háttér'));
  for (const t of magic.resist) if (!defense.resist.includes(t) && !defense.immune.includes(t)) defense.resist.push(t);
  for (const name of magic.spellSaves) defense.saveAdv.push({ source: name, magic: true });
  // the 2024 Draconic Sorcerer's Elemental Affinity: resistance to the chosen type
  const affinity = features.map((f) => /^(acid|cold|fire|lightning|poison) affinity$/i.exec(f.name.trim())?.[1]?.toLowerCase()).find(Boolean);
  if (affinity && features.some((f) => /^elemental affinity$/i.test(f.name.trim()) && /Resistance to that damage type/i.test(f.text ?? '')))
    if (!defense.resist.includes(affinity)) defense.resist.push(affinity);

  return {
    race,
    cls,
    scores,
    mods,
    proficiency: prof,
    saves,
    skills,
    passivePerception: 10 + (skills.find((s) => s.id === 'perception')?.total ?? 0) + fx.passivePerception,
    maxHp,
    ac,
    speed: Math.max(0, (race?.speed ?? 30) + c.speedBonus + fx.speed + (features.some((f) => /^aura of alacrity$/i.test(f.name.trim())) ? 10 : 0)),
    initiative: mods.dex + fx.initiative + (fx.initiativeProficiency ? prof : 0) + sx.initiative.reduce((n, a) => n + mods[a], 0),
    spellSaveDc: spellMod === undefined ? undefined : 8 + prof + spellMod,
    spellAttack: spellMod === undefined ? undefined : prof + spellMod,
    spellSlots: spellSlotsFor(casterKind(cls?.id ?? '', cls?.spellcasting, cls?.caster), level),
    critFrom: sx.critFrom,
    features,
    ...(training ? { training } : {}),
    ...(untrained ? { untrainedArmor: untrained } : {}),
    ...(armor ? {} : { bareBase: base }),
    defense,
  };
}

// ---------- validation (used by the server on every save) ----------

const clamp = (v: unknown, min: number, max: number, fb: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
};
const str = (v: unknown, max: number, fb = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) : fb);

export function sanitizeCharacter(
  input: unknown,
  catalog: Catalog,
  base: { id: string; ownerId: string | null; rulesetId: string; worldId?: string; portrait?: string; figure?: string; previousFeats?: string[]; dm?: boolean },
  makeId: () => string,
): Character {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const skillIds = new Set(SKILLS.map((s) => s.id));
  const skillProf = [...new Set((Array.isArray(i.skillProf) ? i.skillProf : []).filter((s: unknown) => typeof s === 'string' && skillIds.has(s)))] as string[];
  const expertise = ((Array.isArray(i.expertise) ? i.expertise : []) as unknown[]).filter((s): s is string => typeof s === 'string' && skillProf.includes(s));
  const abilities = {} as Record<Ability, number>;
  for (const a of ABILITIES) abilities[a] = clamp(i.abilities?.[a], 1, 30, 10);
  let attuned = 0;
  const equipment = (Array.isArray(i.equipment) ? i.equipment : []).slice(0, 80).map((e: any): EquipmentItem => {
    const kind: EquipmentKind = e?.kind === 'armor' || e?.kind === 'shield' ? e.kind : 'item';
    // an older sheet's magic armor from the catalog kept the bonus in its AC ("+1 Plate Armor": 19): now the name adds it, so the base stays
    const from = kind !== 'item' && typeof e?.itemId === 'string' ? catalog.items?.find((x) => x.id === e.itemId) : undefined;
    const plusIn = from && from.ac !== undefined && Number(e?.ac) === from.ac ? acPlusOf(from) : 0;
    return {
      id: str(e?.id, 24) || makeId(),
      name: str(e?.name, 60, 'Tárgy'),
      qty: clamp(e?.qty, 0, 9999, 1),
      kind,
      equipped: !!e?.equipped,
      ...(e?.attuned && ++attuned <= ATTUNE_MAX ? { attuned: true } : {}),
      ac: kind === 'item' ? 0 : clamp(Number(e?.ac) - plusIn, 0, 30, kind === 'shield' ? 2 : 11),
      dexCap: kind === 'armor' && e?.dexCap !== null && e?.dexCap !== undefined && e?.dexCap !== '' ? clamp(e.dexCap, 0, 10, 2) : null,
      ...(typeof e?.itemId === 'string' && e.itemId ? { itemId: e.itemId.slice(0, 80) } : {}),
    };
  });
  const level = clamp(i.level, 1, 20, 1);
  const bg = backgroundOf(i, catalog, base);
  return {
    id: base.id,
    ownerId: base.ownerId,
    rulesetId: base.rulesetId,
    ...(base.worldId ? { worldId: base.worldId } : {}),
    name: str(i.name, 40, 'Névtelen'),
    raceId: catalog.races.some((r) => r.id === i.raceId) ? i.raceId : '',
    ...subraceOf(
      catalog.races.find((r) => r.id === i.raceId),
      i.subraceId,
    ),
    ...(['int', 'wis', 'cha'].includes(i.raceCastWith) ? { raceCastWith: i.raceCastWith as Ability } : {}),
    classId: catalog.classes.some((k) => k.id === i.classId) ? i.classId : '',
    ...subclassOf(
      catalog.classes.find((k) => k.id === i.classId),
      i.subclassId,
    ),
    level,
    xp: clamp(i.xp, 0, 10_000_000, 0),
    abilities,
    skillProf,
    expertise,
    hpBonus: clamp(i.hpBonus, -999, 999, 0),
    acBonus: clamp(i.acBonus, -10, 20, 0),
    speedBonus: clamp(i.speedBonus, -30, 120, 0),
    equipment,
    notes: str(i.notes, 4000),
    ...(str(i.backgroundTool, 60) ? { backgroundTool: str(i.backgroundTool, 60) } : {}),
    ...(str(i.backstory, 4000) ? { backstory: str(i.backstory, 4000) } : {}),
    ...bg,
    ...(Object.keys(sanitizeCoins(i.coins)).length ? { coins: sanitizeCoins(i.coins) } : {}),
    ...spellsOf(i, catalog, level, bg.feats, bg.featChoices),
    ...(i.baseLanguage === 'common' || i.baseLanguage === 'orcish' ? { baseLanguage: i.baseLanguage as BaseLanguage } : {}),
    ...(sanitizeLanguages(i.languages, catalog.languages, LANGUAGE_MAX, baseLanguageOf(i, catalog)).length
      ? { languages: sanitizeLanguages(i.languages, catalog.languages, LANGUAGE_MAX, baseLanguageOf(i, catalog)) }
      : {}),
    ...(sanitizeMasteries(i.masteries).length ? { masteries: sanitizeMasteries(i.masteries) } : {}),
    ...(sanitizeOrder(i.order) ? { order: sanitizeOrder(i.order) } : {}),
    ...(Object.keys(sanitizeOptions(i.options)).length ? { options: sanitizeOptions(i.options) } : {}),
    // the pictures are never taken from the client: they come from the upload (the existing character's, passed in `base`)
    ...(base.portrait ? { portrait: base.portrait } : {}),
    ...(base.figure ? { figure: base.figure } : {}),
  };
}

/** A sheet for a rule system with no sheet of its own: a name, notes and the system's `ext` data (the 5e fields stay at their defaults). */
export function sanitizeBasicCharacter(
  input: unknown,
  base: { id: string; ownerId: string | null; rulesetId: string; worldId?: string; portrait?: string; figure?: string },
): Character {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const abilities = {} as Record<Ability, number>;
  for (const a of ABILITIES) abilities[a] = 10;
  const ext = cleanExt(i.ext);
  return {
    id: base.id,
    ownerId: base.ownerId,
    rulesetId: base.rulesetId,
    name: str(i.name, 40, 'Névtelen'),
    raceId: '',
    classId: '',
    level: 1,
    xp: 0,
    abilities,
    skillProf: [],
    expertise: [],
    hpBonus: 0,
    acBonus: 0,
    speedBonus: 0,
    equipment: [],
    notes: str(i.notes, 4000),
    ...(ext ? { ext } : {}),
    ...(base.portrait ? { portrait: base.portrait } : {}),
    ...(base.figure ? { figure: base.figure } : {}),
  };
}

// ---------- ability score generation (character wizard) ----------

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_MIN = 8;
export const POINT_BUY_MAX = 15;

/** 5e point-buy cost of a base score (8..15). */
export function pointBuyCost(score: number): number {
  if (score < POINT_BUY_MIN || score > POINT_BUY_MAX) return Infinity;
  if (score <= 13) return score - 8;
  return score === 14 ? 7 : 9;
}

export const pointBuySpent = (scores: number[]): number => scores.reduce((sum, s) => sum + pointBuyCost(s), 0);

/** Six scores by rolling 4d6 and dropping the lowest die, highest first. */
export function rollAbilityPool(rng: () => number = Math.random): number[] {
  const out: number[] = [];
  for (let i = 0; i < 6; i++) {
    const dice = Array.from({ length: 4 }, () => 1 + Math.floor(rng() * 6)).sort((a, b) => a - b);
    out.push(dice[1] + dice[2] + dice[3]);
  }
  return out.sort((a, b) => b - a);
}

/** The background and feats of a saved sheet: only what the catalog has, the bonuses within the background's rules. */
function backgroundOf(i: any, catalog: Catalog, base: { previousFeats?: string[]; dm?: boolean }): Partial<Character> {
  const background = catalog.backgrounds?.find((b) => b.id === i.backgroundId);
  const bonus = backgroundBonusFor(background, i.backgroundBonus);
  const known = (Array.isArray(i.feats) ? (i.feats as unknown[]) : []).filter((f): f is string => !!catalog.feats?.some((x) => x.id === f)).slice(0, 30);
  // a DM may go past the limits (house rules); anybody else keeps what was there and adds only what the hero may take
  const spellNames = (Array.isArray(i.spells) ? (i.spells as unknown[]) : []).map((id) => catalog.spells?.find((s) => s.id === id)?.name ?? '');
  const sheet = {
    classId: String(i.classId ?? ''),
    subclassId: String(i.subclassId ?? ''),
    raceId: String(i.raceId ?? ''),
    level: Number(i.level) || 1,
    feats: known,
  };
  const feats = base.dm ? known : allowedFeats(sheet, base.previousFeats ?? [], catalog, spellNames);
  const choices = sanitizeFeatChoices({ backgroundId: background?.id, feats }, i.featChoices, catalog);
  return {
    ...(background ? { backgroundId: background.id } : {}),
    ...(Object.keys(bonus).length ? { backgroundBonus: bonus } : {}),
    ...(feats.length ? { feats } : {}),
    ...(Object.keys(choices).length ? { featChoices: choices } : {}),
  };
}

/**
 * The spells of a sheet: the chosen ones of the class's list, and the ones the race, the feats and the subclass give or let pick (those are kept
 * whatever the class list says; the fixed ones cannot be put away).
 */
function spellsOf(
  i: Record<string, any>,
  catalog: Catalog,
  level: number,
  feats: string[] | undefined,
  featChoices: Character['featChoices'],
): Pick<Character, 'spells' | 'spellPicks' | 'prepared' | 'pendingPrepared' | 'bookCopies'> {
  const plain = catalog.classes.find((k) => k.id === i.classId);
  const subclassId = subclassOf(plain, i.subclassId).subclassId;
  const cls = plain && withSubclass(plain, subclassId);
  const grants = spellGrants(
    {
      level,
      raceId: i.raceId,
      subraceId: typeof i.subraceId === 'string' ? i.subraceId : undefined,
      classId: i.classId,
      subclassId,
      feats,
      backgroundId: i.backgroundId,
      featChoices,
    },
    catalog,
  );
  const picks = sanitizeSpellPicks(i.spellPicks, grants, catalog.spells ?? []);
  const chosen = [
    ...new Set((Array.isArray(i.spells) ? i.spells : []).filter((s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 80)),
  ]
    .filter((s) => !catalog.spells?.length || catalog.spells.some((x) => x.id === s))
    // a spellcaster knows only spells of its own class list (of its rulebook); a class with no spellcasting is not narrowed
    .filter((s) => {
      const spell = catalog.spells?.find((x) => x.id === s);
      return !cls?.spellcasting || !spell || spellOnClassList(spell, cls.spellList ?? cls.name);
    });
  const spells = [...new Set([...grants.flatMap((g) => g.spells), ...Object.values(picks).flat(), ...chosen])].slice(0, 120);
  // the prepared ones (a class with a spell table that prepares): spells of the sheet; the limits and the wait for a long rest are lockSpells'
  const of = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string' && spells.includes(s)))] : undefined);
  const prepared = of(i.prepared);
  const pending = of(i.pendingPrepared);
  const copies = of(i.bookCopies);
  return {
    spells,
    ...(Object.keys(picks).length ? { spellPicks: picks } : {}),
    ...(prepared ? { prepared } : {}),
    ...(pending ? { pendingPrepared: pending } : {}),
    ...(copies?.length ? { bookCopies: copies } : {}),
  };
}

/** A real subclass of the class; where the table offers none at all (switched off for the world), the earlier choice is left on the sheet. */
function subclassOf(cls: ClassDef | undefined, id: unknown): { subclassId?: string } {
  if (!cls || typeof id !== 'string' || !id) return {};
  return !cls.subclasses || cls.subclasses.some((s) => s.id === id) ? { subclassId: id.slice(0, 80) } : {};
}
