// Weapon Mastery (2024): a hero uses the mastery property only of the kinds of weapons it chose (Fighter: three, Barbarian, Paladin,
// Ranger, Rogue: two; the Barbarian and the Fighter get more with the levels). The choice is a weapon's name of the catalog ("Longsword"):
// a "+1 Longsword" or "Longsword of Wounding" is the same kind.
import type { ItemDef } from './item';

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** The most kinds a sheet keeps (a DM may go past the class's number up to this). */
export const MASTERY_MAX = 8;

/**
 * How many kinds of weapons the hero's Weapon Mastery covers at its level (0: no Weapon Mastery). The base number is read from the
 * feature's text ("the mastery properties of three kinds of ..."); the Barbarian (4th, 10th) and the Fighter (4th, 10th, 16th) add one.
 */
export function masteryCount(features: readonly { name: string; text?: string }[], classId: string, className: string, level: number): number {
  const f = features.find((x) => /^weapon mastery\b/i.test(x.name.trim()));
  if (!f) return 0;
  const m = /\b(one|two|three|four|five|six|\d)\s+kinds?\b/i.exec(f.text ?? '');
  const base = m ? (WORD_NUMBERS[m[1].toLowerCase()] ?? Number(m[1])) : 2;
  const cls = `${classId} ${className}`.toLowerCase();
  const steps = /fighter|harcos/.test(cls) ? [4, 10, 16] : /barbarian|barbár/.test(cls) ? [4, 10] : [];
  return Math.min(MASTERY_MAX, base + steps.filter((l) => level >= l).length);
}

/** The kind of a weapon by its name: "+1 Longsword" / "Longsword +1" / "Longsword (silvered)" -> "longsword"; "Crossbow, hand" (2014) -> "hand crossbow". */
export function weaponKind(name: string): string {
  // the bracketed parts are cut without a regular expression (a name is data from a book: no slow pattern on it)
  let plain = '';
  let depth = 0;
  for (const ch of name.slice(0, 80)) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (!depth) plain += ch;
  }
  return plain
    .replace(/[+-]\s*\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^(crossbow), ([a-z]+)$/, '$2 $1');
}

/** The kinds the sheet offers: the mundane weapons of the catalog that have a mastery, each name once, by name. */
export function masteryKinds(items: readonly ItemDef[]): { name: string; mastery: string }[] {
  const seen = new Set<string>();
  const out: { name: string; mastery: string }[] = [];
  for (const i of items) {
    const mastery = i.mastery?.[0]?.split('|')[0];
    if (!i.damage || !mastery || i.rarity !== '') continue;
    const kind = weaponKind(i.name);
    if (!kind || seen.has(kind)) continue;
    seen.add(kind);
    out.push({ name: i.name, mastery });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whether the hero's mastery counts for a weapon: its kind is one of the chosen ones (by the catalog item's name or the sheet entry's).
 * No choice on the sheet yet (a hero made before the choice was asked): every weapon, as before.
 */
export function masteryFits(chosen: readonly string[] | undefined, ...names: string[]): boolean {
  if (!chosen?.length) return true;
  const kinds = chosen.map(weaponKind);
  return names.some((n) => {
    const k = weaponKind(n);
    return !!k && kinds.some((c) => c === k || (` ${k} `.includes(` ${c} `) && c.length > 2));
  });
}

/** The chosen kinds of a saved sheet: names, each once, at most MASTERY_MAX. */
export function sanitizeMasteries(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const x of input) {
    if (typeof x !== 'string') continue;
    const name = x.trim().slice(0, 40);
    if (name && !out.some((o) => weaponKind(o) === weaponKind(name))) out.push(name);
  }
  return out.slice(0, MASTERY_MAX);
}
