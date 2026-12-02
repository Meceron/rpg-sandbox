// What a hero may newly take: how many Warlock invocations the level gives, what an invocation asks for, and how many origin feats may be
// picked. Used by the sheet (to offer) and by the server (to accept a save). A DM may go past all of it (house rules).
import type { Catalog, Character } from './character';
import { featKey, type FeatDef } from './background';
import { originAllowance } from './featRules';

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

export const isRepeatable = (feat: Pick<FeatDef, 'text'>): boolean => /\bRepeatable\b/.test(feat.text);

/**
 * What of an invocation's prerequisite the hero does not meet, as texts to show. Only the forms that can be read are checked (a level,
 * another invocation, the Eldritch Blast cantrip); anything else is left to the table.
 */
export function unmetPrerequisites(feat: FeatDef, c: Pick<Character, 'level' | 'feats'>, catalog: Catalog, spellNames: string[]): string[] {
  const text = feat.prerequisite ?? '';
  const out: string[] = [];
  const level = Number(/level\s+(\d+)\+/i.exec(text)?.[1] ?? /(\d+)(?:st|nd|rd|th)[ -]level/i.exec(text)?.[1] ?? 0);
  if (level > c.level) out.push(`${level}. szint`);
  const taken = (c.feats ?? []).map((id) => catalog.feats?.find((f) => f.id === id)?.name.toLowerCase());
  for (const other of catalog.feats ?? []) {
    const name = other.name.toLowerCase();
    if (other.category === 'invocation' && other.id !== feat.id && name.startsWith('pact of') && text.toLowerCase().includes(name) && !taken.includes(name))
      out.push(other.name);
  }
  if (/eldritch blast/i.test(text) && !spellNames.some((n) => /^eldritch blast$/i.test(n))) out.push('Eldritch Blast trükk');
  return [...new Set(out)];
}

/**
 * The feats a save may hold: what the character already had stays; a NEW invocation needs a free place and its prerequisite, a new origin
 * feat a free allowance. Only an invocation that says Repeatable may be there twice.
 */
export function allowedFeats(
  next: Pick<Character, 'classId' | 'level' | 'raceId' | 'feats'>,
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
    else if (feat.category === 'invocation' || feat.category === 'origin') fresh.push(feat);
    else out.push(id);
  }
  for (const feat of fresh) {
    const sheet = { ...next, feats: [...out, ...(featKey(feat.name) === 'lessonsofthefirstones' ? [feat.id] : [])] };
    if (feat.category === 'invocation') {
      const have = out.filter((id) => find(id)?.category === 'invocation').length;
      if (have >= invocationMax(next, catalog) || unmetPrerequisites(feat, { level: next.level, feats: wanted }, catalog, spellNames).length) continue;
    } else if (out.filter((id) => find(id)?.category === 'origin').length >= originAllowance(sheet, catalog)) continue;
    out.push(feat.id);
  }
  return out;
}
