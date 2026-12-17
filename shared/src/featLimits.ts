// What a hero may newly take: how many Warlock invocations the level gives, what an invocation asks for, and how many origin feats may be
// picked. Used by the sheet (to offer) and by the server (to accept a save). A DM may go past all of it (house rules).
import { isShadowed, ABILITY_NAMES, type Ability, type Catalog, type Character } from './character';
import { featKey, type FeatDef } from './background';
import { originAllowance } from './featRules';
import { withSubclass } from './subclass';

const AT_2024 = [
  [1, 1],
  [2, 3],
  [5, 5],
  [7, 6],
  [9, 7],
  [12, 8],
  [15, 9],
  [18, 10],
];
const AT_2014 = [
  [2, 2],
  [5, 3],
  [7, 4],
  [9, 5],
  [12, 6],
  [15, 7],
  [18, 8],
];

/** How many invocations the hero's class and level give (0: the class has none). The 2024 Warlock is told by its Magical Cunning. */
export function invocationMax(c: Pick<Character, 'classId' | 'level'>, catalog: Catalog): number {
  const features = catalog.classes.find((k) => k.id === c.classId)?.features ?? [];
  if (!features.some((f) => /^eldritch invocations/i.test(f.name.trim()))) return 0;
  const table = features.some((f) => /^magical cunning/i.test(f.name.trim())) ? AT_2024 : AT_2014;
  return table.reduce((n, [level, count]) => (c.level >= level ? count : n), 0);
}

/**
 * How many invocations a level up lets the hero pick: the places of the new level less the invocations it holds (2024 Warlock level 2: from 1
 * to 3, so two; a place left empty before is offered again).
 */
export function newInvocationPlaces(c: Pick<Character, 'classId' | 'feats'>, level: number, catalog: Catalog): number {
  const held = (c.feats ?? []).filter((id) => catalog.feats?.find((f) => f.id === id)?.category === 'invocation').length;
  return Math.max(0, invocationMax({ classId: c.classId, level }, catalog) - held);
}

/**
 * How many Metamagic options the hero's class and level give (0: the class has none). The class's Metamagic features say when: the 2024
 * Sorcerer (its first at level 2) gets two at each (2/4/6), the 2014 one (first at level 3) two and then one more (2/3/4).
 */
export function metamagicMax(c: Pick<Character, 'classId' | 'level'>, catalog: Catalog): number {
  const at = (catalog.classes.find((k) => k.id === c.classId)?.features ?? [])
    .filter((f) => /^metamagic$/i.test(f.name.trim()))
    .map((f) => f.level)
    .sort((a, b) => a - b);
  if (!at.length) return 0;
  const later = at[0] <= 2 ? 2 : 1;
  return at.reduce((n, level, i) => (c.level >= level ? (i === 0 ? 2 : n + later) : n), 0);
}

/** A Fighting Style feat (2024) or option (2014): by its category, or by the "Fighting Style Feature" its prerequisite asks for. */
export const isFightingStyle = (feat: Pick<FeatDef, 'category' | 'prerequisite'>): boolean =>
  feat.category === 'fighting-style' || /fighting style feature/i.test(feat.prerequisite ?? '');

/**
 * How many Fighting Styles the hero's class (and subclass) features give by its level: one for each "Fighting Style" feature (Fighter, Warrior,
 * Paladin, Ranger), one more for an "Additional Fighting Style" (Champion).
 */
export function fightingStyleMax(c: Pick<Character, 'classId' | 'level'> & Partial<Pick<Character, 'subclassId'>>, catalog: Catalog): number {
  const plain = catalog.classes.find((k) => k.id === c.classId);
  if (!plain) return 0;
  const levels = withSubclass(plain, c.subclassId)
    .features.filter((f) => /^(?:additional )?fighting style\b/i.test(f.name.trim()) && f.level <= c.level)
    .map((f) => `${f.level}|${/^additional/i.test(f.name.trim()) ? 'a' : ''}`);
  return new Set(levels).size;
}

export const isRepeatable = (feat: Pick<FeatDef, 'text'>): boolean => /\bRepeatable\b/.test(feat.text);

// The armor training of the classes (by name; a class of a data pack is not checked). Light: everybody but these; shields like medium.
const NO_ARMOR = ['sorcerer', 'wizard', 'monk'];
const MEDIUM = ['barbarian', 'cleric', 'druid', 'fighter', 'paladin', 'ranger', 'artificer'];
const HEAVY = ['fighter', 'paladin'];
const KNOWN = [...NO_ARMOR, ...MEDIUM, 'bard', 'rogue', 'warlock'];
const ABILITY_WORDS: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/**
 * What of a feat's prerequisite the hero does not meet, as texts to show. Only the forms that can be read are checked: a level (an epic boon
 * wants the 19th), ability scores (only when `scores` is given), spellcasting, a Fighting Style, armor training, a race, another invocation,
 * the Eldritch Blast cantrip. Anything else (another feat, an alignment, a campaign) is left to the table.
 */
export function unmetPrerequisites(
  feat: FeatDef,
  c: Pick<Character, 'level' | 'feats'> & Partial<Pick<Character, 'classId' | 'subclassId' | 'raceId'>>,
  catalog: Catalog,
  spellNames: string[],
  scores?: Record<Ability, number>,
): string[] {
  const text = feat.prerequisite ?? '';
  const out: string[] = [];
  const level = Number(/level\s+(\d+)\+/i.exec(text)?.[1] ?? /(\d+)(?:st|nd|rd|th)[ -]level/i.exec(text)?.[1] ?? (feat.category === 'epic' ? 19 : 0));
  if (level > c.level) out.push(`${level}. szint`);
  // another invocation named in the prerequisite: a Pact anywhere in it, any other as an item of its own ("Level 12+ Warlock, Thirsting Blade")
  const parts = text.split(/[,;]/).map((p) => p.trim().toLowerCase());
  const taken = (c.feats ?? []).map((id) => catalog.feats?.find((f) => f.id === id)?.name.toLowerCase());
  for (const other of catalog.feats ?? []) {
    const name = other.name.toLowerCase();
    if (
      other.category === 'invocation' &&
      !isShadowed(other) &&
      other.id !== feat.id &&
      (name.startsWith('pact of') ? text.toLowerCase().includes(name) : parts.includes(name)) &&
      !taken.includes(name)
    )
      out.push(other.name);
  }
  if (/eldritch blast/i.test(text) && !spellNames.some((n) => /^eldritch blast$/i.test(n))) out.push('Eldritch Blast trükk');

  const cls = catalog.classes.find((k) => k.id === c.classId);
  const sub = cls?.subclasses?.find((x) => x.id === c.subclassId);
  const clsKey = cls ? featKey(cls.name) : '';
  for (const part of text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    // "Strength or Dexterity 13+", "Intelligence 13 or higher": any of the named abilities will do
    const min = /\b(\d+)\s*(?:\+|or higher)/i.exec(part);
    const named = (part.toLowerCase().match(/strength|dexterity|constitution|intelligence|wisdom|charisma/g) ?? []).map((w) => ABILITY_WORDS[w]);
    if (min && named.length && !/level/i.test(part)) {
      if (scores && !named.some((a) => scores[a] >= Number(min[1]))) out.push(`${named.map((a) => ABILITY_NAMES[a]).join(' vagy ')} ${min[1]}+`);
      continue;
    }
    if (/spellcasting|pact magic|ability to cast at least one spell/i.test(part)) {
      if (cls && !cls.spellcasting && !cls.caster && !sub?.caster && !spellNames.length) out.push('varázslás');
      continue;
    }
    if (/fighting style feature/i.test(part)) {
      if (cls && !cls.features.some((x) => /^fighting style/i.test(x.name.trim()) && x.level <= c.level)) out.push('Fighting Style');
      continue;
    }
    const armor = /(light|medium|heavy) armor training|proficiency with (light|medium|heavy) armor|shield training/i.exec(part);
    if (armor) {
      const kind = (armor[1] ?? armor[2] ?? 'shield').toLowerCase();
      const has = kind === 'light' ? !NO_ARMOR.includes(clsKey) : kind === 'heavy' ? HEAVY.includes(clsKey) : MEDIUM.includes(clsKey);
      if (KNOWN.includes(clsKey) && !has) out.push(part);
      continue;
    }
    // a race of the 2014 books ("Elf", "Half-orc", "Dwarf"): the hero's race must be it
    const raceKey = featKey(part);
    const race = catalog.races.find((x) => x.id === c.raceId);
    if (c.raceId !== undefined && catalog.races.some((x) => featKey(x.name) === raceKey) && (!race || featKey(race.name) !== raceKey)) out.push(part);
  }
  return [...new Set(out)];
}

/**
 * The feats a save may hold: what the character already had stays; a NEW invocation needs a free place and its prerequisite, a new origin
 * feat a free allowance, any other new feat its prerequisite (the ability scores are left to the sheet). Only an invocation that says Repeatable may be there twice.
 */
export function allowedFeats(
  next: Pick<Character, 'classId' | 'level' | 'raceId' | 'feats'> & Partial<Pick<Character, 'subclassId'>>,
  before: string[],
  catalog: Catalog,
  spellNames: string[],
): string[] {
  const find = (id: string) => catalog.feats?.find((f) => f.id === id);
  const old = [...before];
  const wasThere = (id: string) => {
    const i = old.indexOf(id);
    if (i >= 0) old.splice(i, 1);
    return i >= 0;
  };
  const wanted = next.feats ?? [];
  const out: string[] = [];
  const fresh: FeatDef[] = [];
  for (const id of wanted) {
    const feat = find(id);
    if (!feat || (out.includes(id) && !(feat.category === 'invocation' && isRepeatable(feat)))) continue;
    if (wasThere(id)) out.push(id);
    else fresh.push(feat);
  }
  for (const feat of fresh) {
    if (out.includes(feat.id) && !(feat.category === 'invocation' && isRepeatable(feat))) continue; // the same feat twice
    const sheet = { ...next, feats: [...out, ...(featKey(feat.name) === 'lessonsofthefirstones' ? [feat.id] : [])] };
    if (feat.category === 'invocation') {
      const have = out.filter((id) => find(id)?.category === 'invocation').length;
      if (have >= invocationMax(next, catalog) || unmetPrerequisites(feat, { ...next, feats: wanted }, catalog, spellNames).length) continue;
    } else if (feat.category === 'metamagic') {
      if (out.filter((id) => find(id)?.category === 'metamagic').length >= metamagicMax(next, catalog)) continue;
    } else if (isFightingStyle(feat)) {
      // a Fighting Style: as many as the class's Fighting Style features give (#26), and its prerequisite
      if (out.filter((id) => isFightingStyle(find(id) ?? { category: undefined })).length >= fightingStyleMax(next, catalog)) continue;
      if (unmetPrerequisites(feat, { ...next, feats: wanted }, catalog, spellNames).length) continue;
    } else if (feat.category === 'origin') {
      if (out.filter((id) => find(id)?.category === 'origin').length >= originAllowance(sheet, catalog)) continue;
    } else if (unmetPrerequisites(feat, { ...next, feats: wanted }, catalog, spellNames).length) continue; // a level, spellcasting, a Fighting Style ...
    out.push(feat.id);
  }
  return out;
}

/** The invocations a level-up may give up (a Warlock swaps one on a level up): a held one no other held invocation needs. */
export function droppableInvocations(c: Character, catalog: Catalog, spellNames: string[]): FeatDef[] {
  const held = (c.feats ?? []).map((id) => catalog.feats?.find((f) => f.id === id)).filter((f): f is FeatDef => f?.category === 'invocation');
  return held.filter((drop) => {
    const without = { ...c, feats: (c.feats ?? []).filter((id) => id !== drop.id) };
    return held.every((other) => other.id === drop.id || !unmetPrerequisites(other, without, catalog, spellNames).length);
  });
}
