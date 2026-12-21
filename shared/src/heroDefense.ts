// What protects a hero by its features (the race's traits, the subclass's, the feats', a chosen option) and its worn magic items: damage
// resistances and immunities, and the saving throws it makes with advantage. Read from the texts, sentence by sentence: only a plain
// statement counts ("You have resistance to fire damage."), a sentence with a condition in it ("while raging", "when you ...") is left
// to its own rule or to the DM.
import type { Ability } from './character';

export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;

/** A saving throw the hero makes with advantage: of these abilities, against these conditions, against magic (spells). */
export interface SaveEdge {
  /** The feature (or item) it comes from, for the log. */
  source: string;
  abilities?: Ability[];
  conditions?: string[];
  /** Only against spells and magical effects (Gnome Cunning, Magic Resistance). */
  magic?: boolean;
  /** Not while the hero is blinded, deafened or incapacitated (Danger Sense). */
  senses?: boolean;
}

export interface HeroDefense {
  resist: string[];
  immune: string[];
  saveAdv: SaveEdge[];
}

const ABILITY_WORDS: Record<string, Ability> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

/** A sentence that only holds sometimes: its rule (Rage, an aura ...) or the DM decides. */
const CONDITIONAL = /\b(?:while|when|whenever|if|until|unless|choose|chosen|can(?!['’]t|not)|could|instead|for \d+ (?:minute|hour|round)s?)\b/i;

const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.;!])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** The words of a text after a position, lower case, without commas ("Necrotic damage and Radiant damage." -> necrotic, damage, and ...). */
const wordsAfter = (text: string, at: number): string[] =>
  text
    .slice(at)
    .toLowerCase()
    .split(/[\s,]+/)
    .map((w) => w.replace(/[.;:!]$/, ''))
    .filter(Boolean);

/**
 * The damage types listed after a phrase ("resistance to" -> "fire damage", "cold and poison damage", "Necrotic damage and Radiant damage"):
 * the types up to the first other word; none unless the list says "damage" ("the damage type associated with ..." names none).
 */
function typesAfter(sentence: string, phrase: RegExp): string[] {
  const out: string[] = [];
  for (const m of sentence.matchAll(phrase)) {
    const types: string[] = [];
    let said = false;
    for (const w of wordsAfter(sentence, m.index + m[0].length)) {
      if ((DAMAGE_TYPES as readonly string[]).includes(w)) types.push(w);
      else if (w === 'damage') said = true;
      else if (w !== 'and') break;
    }
    if (said) out.push(...types);
  }
  return out;
}

/** The resistances and immunities a sentence states plainly. */
function damageIn(sentence: string): { resist: string[]; immune: string[] } {
  if (CONDITIONAL.test(sentence) || /\bor\b/i.test(sentence)) return { resist: [], immune: [] };
  return {
    resist: typesAfter(sentence, /\b(?:have|gain) resistance (?:to|against) /gi),
    immune: typesAfter(sentence, /\b(?:are immune to|have immunity to|gain immunity to) /gi),
  };
}

/** The abilities named before "saving throws" ("all Intelligence, Wisdom, and Charisma saving throws"), and what follows them. */
function abilitiesBeforeSaves(sentence: string): { abilities: Ability[]; rest: string } | null {
  const m = /\badvantage on (?:all )?/i.exec(sentence);
  if (!m) return null;
  const words = wordsAfter(sentence, m.index + m[0].length);
  const abilities: Ability[] = [];
  let i = 0;
  for (; i < words.length; i++) {
    const a = ABILITY_WORDS[words[i]];
    if (a) abilities.push(a);
    else if (words[i] !== 'and' && words[i] !== 'or') break;
  }
  if (!abilities.length || words[i] !== 'saving' || !/^throws?$/.test(words[i + 1] ?? '')) return null;
  return { abilities, rest: words.slice(i + 2).join(' ') };
}

/** The saving throws a sentence gives advantage on. */
function savesIn(sentence: string, source: string): SaveEdge[] {
  if (CONDITIONAL.test(sentence) || !/\badvantage on\b/i.test(sentence)) return [];
  const out: SaveEdge[] = [];
  // "advantage on all Intelligence, Wisdom, and Charisma saving throws against magic" (2014) / "... saving throws." (2024)
  const abil = abilitiesBeforeSaves(sentence);
  if (abil && (abil.rest === '' || /^against (?:magic|spells)$/.test(abil.rest)))
    out.push({ source, abilities: abil.abilities, ...(abil.rest ? { magic: true } : {}) });
  // "against being charmed", "to avoid or end the Frightened condition", "against poison" (the Poisoned condition)
  const cond = /advantage on saving throws (?:you make )?(?:against being (\w+)|to avoid or end the (\w+) condition|against (poison)\b)/i.exec(sentence);
  if (cond) out.push({ source, conditions: [(cond[1] ?? cond[2] ?? 'poisoned').toLowerCase().replace(/^poison$/, 'poisoned')] });
  // Magic Resistance, the 2014 Abjurer's Spell Resistance: "advantage on saving throws against spells (and other magical effects)"
  if (/advantage on saving throws against spells\b/i.test(sentence)) out.push({ source, magic: true });
  return out;
}

/** The defenses of a hero's features (name and text each). */
export function featureDefense(features: { name: string; text?: string }[]): HeroDefense {
  const out: HeroDefense = { resist: [], immune: [], saveAdv: [] };
  for (const f of features) {
    const name = f.name.trim();
    // Danger Sense (barbarian): Dexterity saves with advantage, unless blinded, deafened (2014) or incapacitated
    if (/^danger sense$/i.test(name) && /Dexterity saving throws/i.test(f.text ?? '')) {
      out.saveAdv.push({ source: name, abilities: ['dex'], senses: true });
      continue;
    }
    for (const s of sentences(f.text ?? '')) {
      const d = damageIn(s);
      out.resist.push(...d.resist);
      out.immune.push(...d.immune);
      out.saveAdv.push(...savesIn(s, name));
    }
  }
  out.resist = [...new Set(out.resist)].filter((t) => !out.immune.includes(t));
  out.immune = [...new Set(out.immune)];
  return out;
}

/** The damage-type words of an item's name, in English or Hungarian ("Ring of Resistance (Fire)", "Tűzellenállás gyűrűje"). */
const HUNGARIAN_TYPES: [RegExp, string][] = [
  [/\bsav/i, 'acid'],
  [/hideg|fagy/i, 'cold'],
  [/tűz|tuz/i, 'fire'],
  [/villám|villam/i, 'lightning'],
  [/nekro/i, 'necrotic'],
  [/méreg|mereg/i, 'poison'],
  [/pszich/i, 'psychic'],
  [/sugár|sugar|ragyog/i, 'radiant'],
  [/mennydörg|menydörg/i, 'thunder'],
];

export function damageTypesInName(name: string): string[] {
  const out = DAMAGE_TYPES.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(name)) as string[];
  for (const [re, t] of HUNGARIAN_TYPES) if (re.test(name) && !out.includes(t)) out.push(t);
  return out;
}
