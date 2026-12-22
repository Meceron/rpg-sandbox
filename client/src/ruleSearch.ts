// The rules search: everything a table can look up (conditions, spells, items, feats ...) as one list, and the search over it.
import {
  ABILITIES,
  ABILITY_NAMES,
  ITEM_CATEGORIES,
  SKILLS,
  fmtMod,
  isShadowed,
  type Catalog,
  type ItemDef,
  type MonsterDef,
  type RulesModule,
  type SpellDef,
  type Trait,
} from '@rpg/shared';

export type RuleKind = 'rule' | 'spell' | 'item' | 'feat' | 'feature' | 'race' | 'background' | 'monster';
export const RULE_KINDS: [RuleKind, string][] = [
  ['rule', 'Állapot, szabály'],
  ['spell', 'Varázslat'],
  ['item', 'Tárgy'],
  ['feat', 'Feat'],
  ['feature', 'Osztályképesség'],
  ['race', 'Faj'],
  ['background', 'Háttér'],
  ['monster', 'Szörny'],
];

export interface RuleEntry {
  key: string;
  kind: RuleKind;
  name: string;
  /** What stands under the name in the list. */
  meta: string;
  /** What is read (a spell, an item and a monster have a page of their own, see `of`). */
  text: string;
  of?: { spell: SpellDef } | { item: ItemDef } | { monster: MonsterDef };
  /** The name and the whole text as they are searched. */
  find: { name: string; text: string };
}

/** Lower case, without accents: "kábult" is found by "kabult". */
export const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const traitText = (list: readonly Trait[]): string => list.map((t) => (t.text ? `${t.name}. ${t.text}` : t.name)).join('\n\n');

export interface RuleSources {
  rules: Pick<RulesModule, 'conditions' | 'glossary'> | undefined;
  catalog: Catalog | null;
  spells: SpellDef[] | null;
  items: ItemDef[] | null;
  /** The DM's only. */
  monsters: MonsterDef[] | null;
}

export function ruleEntries({ rules, catalog, spells, items, monsters }: RuleSources): RuleEntry[] {
  const out: RuleEntry[] = [];
  const add = (kind: RuleKind, id: string, name: string, meta: string, text: string, alias = '', of?: RuleEntry['of']) =>
    out.push({ key: `${kind}|${id}`, kind, name, meta, text, ...(of ? { of } : {}), find: { name: plain(`${name} ${alias}`.trim()), text: plain(text) } });
  // a book hidden by a later one of the same world is not the rule the table plays by
  const live = <T extends object>(list: readonly T[] | null | undefined): T[] => (list ?? []).filter((e) => !isShadowed(e));

  // the English id of a condition is a name too: "prone" is what the books call it
  for (const c of rules?.conditions ?? []) add('rule', `c-${c.id}`, `${c.icon} ${c.name}`, `állapot · ${c.id}`, c.text ?? '', c.id);
  for (const g of rules?.glossary ?? []) add('rule', `g-${g.name}`, g.name, g.alias ? `szabály · ${g.alias}` : 'szabály', g.text, g.alias);
  for (const s of live(spells)) add('spell', s.id, s.name, `${s.level ? `${s.level}. szintű varázslat` : 'trükk'} · ${s.source}`, s.text, '', { spell: s });
  for (const i of live(items)) add('item', i.id, i.name, `${ITEM_CATEGORIES[i.category]} · ${i.source}`, i.text, '', { item: i });
  for (const f of live(catalog?.feats))
    add('feat', f.id, f.name, `feat · ${f.source}`, [f.prerequisite && `Előfeltétel: ${f.prerequisite}`, f.text].filter(Boolean).join('\n\n'));
  for (const c of live(catalog?.classes)) {
    c.features.forEach((f, n) => add('feature', `${c.id}-${n}`, f.name, `${c.name} ${f.level}. szint · ${c.source}`, f.text ?? ''));
    for (const s of c.subclasses ?? [])
      s.features.forEach((f, n) => add('feature', `${c.id}-${s.id}-${n}`, f.name, `${s.name} (${c.name}) ${f.level}. szint · ${s.source}`, f.text ?? ''));
  }
  for (const r of live(catalog?.races)) {
    const bonus = ABILITIES.filter((a) => r.abilityBonus[a])
      .map((a) => `${ABILITY_NAMES[a]} ${fmtMod(r.abilityBonus[a]!)}`)
      .join(', ');
    const subs = (r.subraces ?? []).map((s) => `— ${s.name} —\n${traitText(s.traits)}`);
    add(
      'race',
      r.id,
      r.name,
      `faj · ${r.source}`,
      [`Sebesség: ${r.speed} láb${bonus ? ` · ${bonus}` : ''}`, traitText(r.traits), ...subs].filter(Boolean).join('\n\n'),
    );
  }
  for (const b of live(catalog?.backgrounds)) {
    const gives = [
      b.skills.length && `Képzettségek: ${b.skills.map((s) => SKILLS.find((k) => k.id === s)?.name ?? s).join(', ')}`,
      b.tool && `Eszköz: ${b.tool}`,
      b.feat && `Feat: ${b.feat}`,
    ].filter(Boolean);
    add('background', b.id, b.name, `háttér · ${b.source}`, [gives.join('\n'), b.text].filter(Boolean).join('\n\n'));
  }
  for (const m of live(monsters))
    add(
      'monster',
      m.id,
      m.name,
      `CR ${m.cr} · ${m.type} · ${m.source}`,
      traitText([...m.traits, ...m.actions, ...m.bonus, ...m.reactions, ...m.legendary]),
      '',
      {
        monster: m,
      },
    );
  return out;
}

/** The entries every word of the query is in: the name found first (the exact one, then the ones it begins), a match only in the text last. */
export function searchRules(entries: readonly RuleEntry[], query: string, kind: RuleKind | '' = ''): RuleEntry[] {
  const q = plain(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  const hits: { e: RuleEntry; rank: number }[] = [];
  for (const e of entries) {
    if (kind && e.kind !== kind) continue;
    // without a query only the conditions and rules are listed (or the chosen kind)
    if (!words.length) {
      if (kind || e.kind === 'rule') hits.push({ e, rank: 0 });
      continue;
    }
    // the badge of a condition stands before its name
    const name = e.find.name.replace(/^[^\p{L}\p{N}]+/u, '');
    let rank: number;
    if (words.every((w) => name.includes(w))) rank = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(` ${q}`) ? 2 : 3;
    else if (words.every((w) => name.includes(w) || e.find.text.includes(w))) rank = 4;
    else continue;
    hits.push({ e, rank });
  }
  const order = new Map(RULE_KINDS.map(([k], i) => [k, i]));
  return hits
    .sort((a, b) => a.rank - b.rank || (a.rank === 4 ? order.get(a.e.kind)! - order.get(b.e.kind)! : 0) || a.e.name.localeCompare(b.e.name))
    .map((h) => h.e);
}
