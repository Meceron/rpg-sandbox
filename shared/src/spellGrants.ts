// Spells a hero has from somewhere else than the class list: the race, a feat, an invocation, the subclass. Some are fixed ("you know the
// thaumaturgy cantrip"), some are picked ("two cantrips of your choice from the Cleric, Druid, or Wizard spell list"). They are on the sheet
// whatever the class list says.
import type { Catalog, Character, GrantedSpells } from './character';
import { featKey } from './background';
import { featListOf, featListOptions, heroFeats } from './featRules';
import { spellOnClassList, type SpellDef } from './spell';
import { withSubclass } from './subclass';
import { raceOf } from './race';

/** Spells to pick for a grant: how many, of which level, from which class lists or schools. */
export interface SpellChoice {
  key: string;
  count: number;
  level: number;
  /** Class lists the spell may come from (any of them); none: any list. */
  lists?: string[];
  /** Schools (A C D E I N T V); none: any school. */
  schools?: string[];
  /**
   * The feat's class is not picked yet (Magic Initiate): all the picks of the grant must still come from one of the lists. A saved sheet
   * keeps the picks of the list most of them are on.
   */
  oneList?: boolean;
}

export interface SpellGrant {
  /** "race", "subclass", "class" (a class feature's always prepared spell), "feat:<id>". */
  key: string;
  /** Where it comes from, for the sheet. */
  label: string;
  /** The fixed spells (ids) at the hero's level. */
  spells: string[];
  choices: SpellChoice[];
}

type Spell = Pick<SpellDef, 'id' | 'name' | 'source' | 'level' | 'school' | 'classes'>;

/** Spell ids by name, a book's own spell preferred. */
function idsOf(names: string[], spells: readonly Spell[], source?: string): string[] {
  return names.flatMap((name) => {
    const found = spells.filter((s) => s.name.toLowerCase() === name.toLowerCase());
    const hit = found.find((s) => s.source === source) ?? found[0];
    return hit ? [hit.id] : [];
  });
}

const byLevel = (list: GrantedSpells[] | undefined, level: number): string[] => (list ?? []).filter((g) => g.level <= level).flatMap((g) => g.names);

/** The spells a feat's or an invocation's text gives by name: "you learn the Misty Step spell", "cast Mage Armor on yourself at will". */
export function spellsInText(text: string, spells: readonly Spell[]): string[] {
  const names = new Set(spells.map((s) => s.name.toLowerCase()));
  const out: string[] = [];
  for (const m of text.matchAll(
    /\b(?:cast|learn|know)\s+(?:the\s+)?([A-Za-z'’ /]+?)(?=\s+(?:spell|cantrip|at will|on yourself|once|without|and\b)|[,.;:(])/gi,
  )) {
    const name = m[1].replace(/’/g, "'").trim().toLowerCase();
    if (names.has(name) && !out.includes(name)) out.push(name);
  }
  // the 2024 wording: "You always have that spell and the Misty Step spell prepared", "You always have the Detect Thoughts spell prepared"
  for (const m of text.matchAll(/\bhave\s+(?:that spell and\s+)?(?:the\s+)?([A-Za-z'’ /]+?)\s+spells?\s+prepared\b/gi)) {
    const name = m[1].replace(/’/g, "'").trim().toLowerCase();
    if (names.has(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

/** The spells a class feature keeps prepared ("You always have the Hunter's Mark spell prepared": the 2024 Ranger's Favored Enemy). */
export function alwaysPreparedIn(text: string, spells: readonly Spell[]): string[] {
  const names = new Set(spells.map((s) => s.name.toLowerCase()));
  const out: string[] = [];
  // read word by word (no backtracking regex on the book's text): "always have [the] <name …> spell(s) prepared"
  const words = text
    .replace(/’/g, "'")
    .toLowerCase()
    .split(/[^a-z'/-]+/);
  for (let i = 0; i + 1 < words.length; i++) {
    if (words[i] !== 'always' || words[i + 1] !== 'have') continue;
    let j = i + 2;
    if (words[j] === 'the') j++;
    const start = j;
    while (j < words.length && j - start < 8 && words[j] !== 'spell' && words[j] !== 'spells') j++;
    if (j > start && j - start < 8 && words[j + 1] === 'prepared') {
      const name = words.slice(start, j).join(' ');
      if (names.has(name) && !out.includes(name)) out.push(name);
    }
  }
  return out;
}

/** Feats that let the hero pick spells; the rest give only what their text names. */
const FEAT_CHOICES: Record<string, (feat: { name: string; text: string }, list?: string) => SpellChoice[]> = {
  // the 2024 feat names its three lists (whatever the book is called: XPHB, PHB24); the 2014 one names the class lists of six. All the spells
  // come from the one class picked for the feat (or named by the background): until it is picked, any of them.
  magicinitiate: (feat, list) => {
    const lists = list ? [list] : featListOptions(feat);
    const one = list ? {} : { oneList: true };
    return [
      { key: 'cantrips', count: 2, level: 0, lists, ...one },
      { key: 'spell', count: 1, level: 1, lists, ...one },
    ];
  },
  feytouched: () => [{ key: 'spell', count: 1, level: 1, schools: ['D', 'E'] }],
  shadowtouched: () => [{ key: 'spell', count: 1, level: 1, schools: ['I', 'N'] }],
  pactofthetome: () => [{ key: 'cantrips', count: 3, level: 0 }],
};

export function spellGrants(
  c: Pick<Character, 'level' | 'raceId' | 'subraceId' | 'classId' | 'subclassId' | 'feats' | 'backgroundId'> & Partial<Pick<Character, 'featChoices'>>,
  catalog: Catalog,
): SpellGrant[] {
  const spells: Spell[] = catalog.spells ?? [];
  const out: SpellGrant[] = [];
  const race = raceOf(c, catalog);
  if (race?.spells?.length || race?.spellChoices?.length)
    out.push({ key: 'race', label: race.name, spells: idsOf(byLevel(race.spells, c.level), spells, race.source), choices: race.spellChoices ?? [] });
  const plain = catalog.classes.find((k) => k.id === c.classId);
  const cls = plain && withSubclass(plain, c.subclassId);
  if (cls?.grantedSpells?.length) {
    const sub = plain?.subclasses?.find((s) => s.id === c.subclassId);
    out.push({ key: 'subclass', label: sub?.name ?? 'Alosztály', spells: idsOf(byLevel(cls.grantedSpells, c.level), spells, cls.source), choices: [] });
  }
  // the class's own features that keep a spell prepared (the 2024 Ranger's Favored Enemy: Hunter's Mark)
  const always = (plain?.features ?? []).filter((f) => f.level <= c.level).flatMap((f) => alwaysPreparedIn(f.text ?? '', spells));
  if (always.length) out.push({ key: 'class', label: plain!.name, spells: idsOf(always, spells, plain!.source), choices: [] });
  for (const feat of heroFeats(c, catalog)) {
    const choices = FEAT_CHOICES[featKey(feat.name)]?.(feat, featListOf(c, feat, catalog)) ?? [];
    const fixed = idsOf(spellsInText(feat.text, spells), spells, feat.source);
    if (fixed.length || choices.length) out.push({ key: `feat:${feat.id}`, label: feat.name, spells: fixed, choices });
  }
  return out;
}

/** May the spell be picked for the choice? */
export const fitsChoice = (s: Spell, choice: SpellChoice): boolean =>
  s.level === choice.level && (!choice.schools || choice.schools.includes(s.school)) && (!choice.lists || choice.lists.some((l) => spellOnClassList(s, l)));

/** The picks of a sheet, kept only where a grant still asks for them and the spells fit. */
export function sanitizeSpellPicks(input: unknown, grants: SpellGrant[], spells: readonly Spell[]): Record<string, string[]> {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Record<string, string[]> = {};
  for (const g of grants) {
    const picked = g.choices.map((choice) => {
      const key = `${g.key}|${choice.key}`;
      const ids = (Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []).filter((id): id is string => typeof id === 'string');
      const ok = [...new Set(ids)].filter((id) => {
        const s = spells.find((x) => x.id === id);
        return !!s && fitsChoice(s, choice);
      });
      return { key, choice, ok: ok.slice(0, choice.count) };
    });
    // a grant whose spells all come from one class list (Magic Initiate with no class picked): the list most picks are on, the rest go
    const lists = g.choices.find((c) => c.oneList)?.lists ?? [];
    if (lists.length > 1) {
      const on = (l: string) =>
        picked
          .flatMap((p) => p.ok)
          .filter((id) =>
            spellOnClassList(
              spells.find((x) => x.id === id)!,
              l,
            ),
          ).length;
      const best = lists.reduce((a, b) => (on(b) > on(a) ? b : a));
      for (const p of picked)
        if (p.choice.oneList)
          p.ok = p.ok.filter((id) =>
            spellOnClassList(
              spells.find((x) => x.id === id)!,
              best,
            ),
          );
    }
    for (const p of picked) if (p.ok.length) out[p.key] = p.ok;
  }
  return out;
}

/** A feat whose text lets one of its chosen spells be swapped on a new level (2024 Magic Initiate). */
export const swapsPickOnLevelUp = (feat: { text: string }): boolean =>
  /whenever you gain a (?:new )?level, you (?:can|may) replace one of the spells you chose/i.test(feat.text);

/** The picks a level-up may swap: one spell per such feat, for a same-level spell that fits the same choice. */
export interface PickSwap {
  /** The grant ("feat:<id>"): one swap each. */
  grant: string;
  label: string;
  /** The picks of the grant, by "grant|choice" key. */
  choices: { key: string; choice: SpellChoice; picked: string[] }[];
}

export function levelUpPickSwaps(c: Parameters<typeof spellGrants>[0] & Pick<Character, 'spellPicks'>, catalog: Catalog): PickSwap[] {
  const picks = c.spellPicks ?? {};
  return spellGrants(c, catalog).flatMap((g) => {
    const feat = g.key.startsWith('feat:') ? catalog.feats?.find((f) => `feat:${f.id}` === g.key) : undefined;
    if (!feat || !swapsPickOnLevelUp(feat)) return [];
    const choices = g.choices
      .map((choice) => ({ key: `${g.key}|${choice.key}`, choice, picked: picks[`${g.key}|${choice.key}`] ?? [] }))
      .filter((x) => x.picked.length);
    return choices.length ? [{ grant: g.key, label: g.label, choices }] : [];
  });
}
