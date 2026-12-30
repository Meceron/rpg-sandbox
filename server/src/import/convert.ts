// Pure converter: 5etools JSON (races.json, class/class-*.json) -> our Catalog. No I/O here, so it is unit-testable.
import {
  creatureTypeText,
  crProficiency,
  isLairIntroText,
  crToNumber,
  modifier,
  GEAR_KINDS,
  gearText,
  sanitizeLanguageDef,
  sanitizeSpellPrep,
} from '@rpg/shared';
import type { ClassGearGroup, GearEntry, GrantedSpells, RaceSpellChoice, SpellPrep, SubraceDef } from '@rpg/shared';
import type {
  Ability,
  Catalog,
  FeatDef,
  LanguageDef,
  ClassDef,
  ClassFeature,
  SubclassDef,
  ItemCategory,
  ItemDef,
  MonsterDef,
  RaceDef,
  Trait,
} from '@rpg/shared';
import { convertSpells } from './spells';

type J = any; // raw 5etools data is loosely typed on purpose

export interface ConvertOptions {
  /** The books subclasses are taken from; the class books when not given. */
  subclassSources?: string[];
  /** Which sources to export. The first one gets plain ids ("dwarf"), the others "dwarf-xphb". */
  sources: string[];
}

export interface ConvertReport {
  warnings: string[];
}

const ABILITY_IDS = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha']);

// ---------- text ----------

/**
 * A class's armor and weapon training from its starting proficiencies: ["light", "{@item shield|phb|shields}"], ["simple",
 * "{@item rapier|phb|rapiers}"], 2024: { proficiency: "martial", full: "Martial weapons that have the Finesse or Light property" }.
 */
export function convertTraining(p: J | undefined): { armorTraining: string[]; weaponTraining: string[] } | undefined {
  if (!p || (!Array.isArray(p.armor) && !Array.isArray(p.weapons))) return undefined;
  const words = (list: unknown): string[] =>
    (Array.isArray(list) ? list : []).map((x: J) => {
      if (typeof x === 'string') return x;
      const full = typeof x?.full === 'string' ? x.full : '';
      if (/finesse or light/i.test(full)) return 'martial-finesse-light';
      if (/light property/i.test(full)) return 'martial-light';
      return String(x?.proficiency ?? full ?? '');
    });
  // "{@item shield|phb|shields}" -> "shield"; "hand crossbows" -> "hand crossbow"
  const name = (w: string) => {
    const tag = /^\{@\w+ ([^|}]+)/.exec(w.trim());
    return (tag ? tag[1] : stripTags(w))
      .trim()
      .toLowerCase()
      .replace(/ (armor|weapons?)$/, '')
      .replace(/s$/, '');
  };
  const armor = words(p.armor)
    .map(name)
    .filter((a) => ['light', 'medium', 'heavy', 'shield'].includes(a));
  const weapons = words(p.weapons).map((w) => (w.startsWith('martial-') ? w : name(w)));
  return { armorTraining: [...new Set(armor)], weaponTraining: [...new Set(weapons.filter(Boolean))] };
}

/** "{@variantrule Bonus Action|XPHB}" -> "Bonus Action", "{@dice 1d10}" -> "1d10" */
export function stripTags(s: string): string {
  // Combat shorthand first, otherwise "{@atkr m} {@hit 9}" would degrade to "m 9".
  let out = s
    .replace(/\{@atkr m,r\}/g, 'Közel- vagy távolsági támadás:')
    .replace(/\{@atkr m\}/g, 'Közelharci támadás:')
    .replace(/\{@atkr r\}/g, 'Távolsági támadás:')
    // the 2014 books: "{@atk mw} {@hit 5} to hit" -> "Melee Weapon Attack: +5 to hit" (the wording the attack parser reads)
    .replace(/\{@atk ([mrsw,]+)\}/g, (_m, k: string) => {
      const kinds = k.split(',');
      const where = [...new Set(kinds.map((x) => (x[0] === 'm' ? 'Melee' : 'Ranged')))].join(' or ');
      return `${where} ${kinds.some((x) => x.endsWith('s')) ? 'Spell' : 'Weapon'} Attack:`;
    })
    .replace(/\{@hit (-?\d+)\}/g, (_m, n: string) => (Number(n) >= 0 ? `+${n}` : n))
    .replace(/\{@dc (\d+)\}/g, 'DC $1')
    .replace(/\{@actSave (\w+)\}/g, (_m, a: string) => `${a.toUpperCase()} mentő`)
    .replace(/\{@actSaveFail\}/g, 'Sikertelen:')
    .replace(/\{@actSaveSuccessOrFail\}/g, 'Sikeres vagy sikertelen:')
    .replace(/\{@actSaveSuccess\}/g, 'Sikeres:')
    // "Fire Breath {@recharge 5}" -> "Fire Breath (Recharge 5–6)"; a bare {@recharge} is a 6 (the limit reader, monsterAbility.ts, needs the word)
    .replace(/\{@recharge(?:\s+(\d))?\}/g, (_m, n?: string) => (n && n !== '6' ? `(Recharge ${n}–6)` : '(Recharge 6)'));
  for (let i = 0; i < 4 && /\{@/.test(out); i++) {
    out = out.replace(/\{@h\}/g, 'Találat: ').replace(/\{@(\w+)\s*([^{}]*)\}/g, (_m, _tag: string, body: string) => body.split('|')[0]);
  }
  return out;
}

/** Flatten 5etools "entries" trees into plain text (tables are skipped, lists become bullets). */
export function flattenEntries(node: J, depth = 0): string {
  if (node == null) return '';
  if (typeof node === 'string') return stripTags(node);
  if (Array.isArray(node))
    return node
      .map((n) => flattenEntries(n, depth))
      .filter(Boolean)
      .join('\n');
  switch (node.type) {
    case 'list':
      return (node.items ?? []).map((it: J) => `• ${flattenEntries(it, depth + 1).replace(/\n/g, ' ')}`).join('\n');
    case 'table':
      return node.caption ? `[táblázat: ${stripTags(node.caption)}]` : '';
    case 'item':
    case 'itemSub':
    case 'entries':
    case 'section':
    case 'inset':
    case 'insetReadaloud': {
      const body = flattenEntries(node.entries ?? node.entry, depth + 1);
      return node.name ? `${stripTags(node.name)}. ${body}`.trim() : body;
    }
    default:
      return flattenEntries(node.entries ?? node.entry ?? '', depth + 1);
  }
}

const clip = (s: string, max = 1500) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

// ---------- _copy / _mod resolution ----------

const keyOf = (name: string, source: string) => `${name}|${source}`.toLowerCase();

/** Apply the subset of 5etools "_mod" operations that affect `entries`. Other props are ignored (with a warning). */
function applyMods(target: J, mod: J, report: ConvertReport, who: string): void {
  for (const [prop, ops] of Object.entries<J>(mod ?? {})) {
    if (prop !== 'entries') {
      report.warnings.push(`${who}: _mod on "${prop}" ignored`);
      continue;
    }
    let arr: J[] = Array.isArray(target.entries) ? [...target.entries] : [];
    for (const op of Array.isArray(ops) ? ops : [ops]) {
      const items: J[] = op.items === undefined ? [] : Array.isArray(op.items) ? op.items : [op.items];
      const indexOfName = (n: J) =>
        typeof n === 'number'
          ? n
          : typeof n?.index === 'number' // { index: 3 }: by position
            ? n.index < arr.length
              ? n.index
              : -1
            : arr.findIndex((e) => e && typeof e === 'object' && e.name === n);
      switch (op.mode) {
        case 'replaceArr': {
          const i = indexOfName(op.replace);
          if (i >= 0) arr.splice(i, 1, ...items);
          else {
            arr.push(...items);
            report.warnings.push(`${who}: replaceArr target "${op.replace}" not found, appended`);
          }
          break;
        }
        case 'appendArr':
          arr.push(...items);
          break;
        case 'prependArr':
          arr.unshift(...items);
          break;
        case 'insertArr':
          arr.splice(typeof op.index === 'number' ? op.index : arr.length, 0, ...items);
          break;
        case 'removeArr': {
          const names: J[] = Array.isArray(op.names) ? op.names : op.names ? [op.names] : [];
          arr = arr.filter((e) => !(e && typeof e === 'object' && names.includes(e.name)));
          break;
        }
        default:
          report.warnings.push(`${who}: _mod mode "${op.mode}" ignored`);
      }
    }
    target.entries = arr;
  }
}

function resolveCopy(item: J, index: Map<string, J>, report: ConvertReport, seen = new Set<string>()): J {
  if (!item._copy) return item;
  const who = `${item.name}|${item.source}`;
  const { name, source, _mod } = item._copy;
  const baseKey = keyOf(name, source);
  const rawBase = index.get(baseKey);
  if (!rawBase || seen.has(baseKey)) {
    report.warnings.push(`${who}: copy base ${name}|${source} not found`);
    const { _copy, ...rest } = item;
    return rest;
  }
  const base = resolveCopy(rawBase, index, report, new Set([...seen, baseKey]));
  const { _copy, ...own } = item;
  const merged = { ...structuredClone(base), ...own };
  if (_mod) applyMods(merged, _mod, report, who);
  return merged;
}

// ---------- races ----------

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** 5etools' casterProgression as the sheet's caster kind (the artificer's half rounds up, near enough for the slots). */
const CASTER_PROGRESSION: Record<string, 'full' | 'half' | 'third' | 'pact'> = { full: 'full', '1/2': 'half', artificer: 'half', '1/3': 'third', pact: 'pact' };

const makeId = (name: string, source: string, opts: ConvertOptions) =>
  opts.sources[0].toLowerCase() === source.toLowerCase() ? slug(name) : `${slug(name)}-${source.toLowerCase()}`;

function speedOf(sp: J): number {
  if (typeof sp === 'number') return sp;
  if (sp && typeof sp === 'object') return typeof sp.walk === 'number' ? sp.walk : (sp.walk?.number ?? 30);
  return 30;
}

export function convertRaces(raw: J, opts: ConvertOptions, report: ConvertReport): RaceDef[] {
  const all: J[] = raw.race ?? [];
  const index = new Map(all.map((r) => [keyOf(r.name, r.source), r]));
  const wanted = new Set(opts.sources.map((s) => s.toLowerCase()));
  const out: RaceDef[] = [];
  for (const r of all.filter((x) => wanted.has(String(x.source).toLowerCase()))) {
    const full = resolveCopy(r, index, report);
    const traits: Trait[] = (full.entries ?? [])
      .filter((e: J) => e && typeof e === 'object' && e.name)
      .map((e: J) => ({ name: stripTags(e.name), text: clip(flattenEntries(e.entries ?? e.entry)) }));
    const abilityBonus: RaceDef['abilityBonus'] = {};
    // Old-style (pre-2024) races carry fixed ability bonuses; 2024-style species do not (the background grants them).
    // (the 2014 Human has its +1 to everything in the unnamed subrace of the race, not on the race itself)
    const own: J[] =
      full.ability ??
      (raw.subrace ?? []).find((s: J) => !s.name && s.ability && keyOf(String(s.raceName), String(s.raceSource)) === keyOf(r.name, r.source))?.ability ??
      [];
    for (const block of own) {
      for (const [k, v] of Object.entries<J>(block)) if (ABILITY_IDS.has(k) && typeof v === 'number') abilityBonus[k as Ability] = v;
    }
    const subraces = convertSubraces(raw, r, full, wanted);
    out.push({
      id: makeId(r.name, r.source, opts),
      name: r.name,
      source: r.source,
      speed: speedOf(full.speed),
      size: Array.isArray(full.size) ? full.size[0] : full.size,
      abilityBonus,
      traits,
      ...(raceSpells(full).length ? { spells: raceSpells(full) } : {}),
      ...(subraces.length ? { subraces } : {}),
    });
  }
  return out;
}

/** The spells a race gives by level (a lineage to choose, an Elf's or a Tiefling's of 2024, is a subrace: convertSubraces). */
const raceSpells = (r: J): GrantedSpells[] => subclassSpells({ additionalSpells: r.additionalSpells });

const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Fixed ability bonuses of a 5etools "ability" list ({ "wis": 1 }); a choice ("choose") is left to the player. */
function fixedBonus(list: J): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  for (const block of (Array.isArray(list) ? list : []) as J[])
    for (const [k, v] of Object.entries<J>(block ?? {})) if (ABILITY_KEYS.includes(k) && typeof v === 'number') out[k as Ability] = v;
  return out;
}

/** The spells to pick of an additionalSpells block: { "_": [{ "choose": "level=0|class=Wizard" }] } -> a cantrip of the Wizard list. */
function spellChoicesOf(blocks: J[]): RaceSpellChoice[] {
  const out: RaceSpellChoice[] = [];
  const walk = (node: J) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.choose === 'string') {
      const f = Object.fromEntries(node.choose.split('|').map((p: string) => p.split('=')));
      const level = Number(f.level);
      if (Number.isInteger(level)) {
        const lists = f.class
          ? String(f.class)
              .split(';')
              .map((x: string) => x.trim())
          : undefined;
        out.push({ key: `pick${out.length + 1}`, count: Number(node.count) || 1, level, ...(lists ? { lists } : {}) });
      }
      return;
    }
    Object.values(node).forEach(walk);
  };
  for (const b of blocks) for (const kind of ['known', 'prepared', 'innate']) walk(b?.[kind]);
  return out;
}

/** A named lineage's text: its row of the race's lineage table (or its item of the lineage list), with the rules said for all lineages. */
function lineageTrait(full: J, name: string): Trait | null {
  const same = (x: unknown) =>
    stripTags(String(x ?? ''))
      .replace(/\.$/, '')
      .trim()
      .toLowerCase() === name.toLowerCase();
  for (const e of (full.entries ?? []) as J[]) {
    if (!e || typeof e !== 'object' || !e.name) continue;
    const general = ((e.entries ?? []) as J[]).filter((x) => typeof x === 'string').map((x) => stripTags(x));
    let found: string | null = null;
    const walk = (node: J) => {
      if (found || !node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.type === 'table' && Array.isArray(node.rows)) {
        const row = (node.rows as J[]).find((r) => Array.isArray(r) && same(flattenEntries(r[0])));
        if (row) {
          const labels: string[] = node.colLabels ?? [];
          found = row
            .slice(1)
            .map((cell: J, i: number) => (i === 0 ? flattenEntries(cell) : `${stripTags(labels[i + 1] ?? '')}: ${flattenEntries(cell)}`))
            .join('\n');
        }
        return;
      }
      if (node.name && same(node.name) && node !== e) {
        found = flattenEntries(node.entries ?? node.entry);
        return;
      }
      walk(node.entries ?? node.items);
    };
    walk(e.entries);
    if (found) return { name: `${name} (${stripTags(e.name)})`, text: clip([found, ...general].join('\n')) };
  }
  return null;
}

/**
 * The subraces of a race: the 2014 ones of the books asked for (Hill Dwarf, Drow; the unnamed "subrace" that only holds the race's own
 * bonuses is not one), and the named lineages of a 2024-style species (its additionalSpells blocks with a name: Drow, Abyssal, Blood Elf).
 */
export function convertSubraces(raw: J, r: J, full: J, wanted: Set<string>): SubraceDef[] {
  const out: SubraceDef[] = [];
  const taken = new Set<string>();
  const add = (s: SubraceDef) => {
    if (taken.has(s.id)) return;
    taken.add(s.id);
    out.push(s);
  };
  for (const s of (raw.subrace ?? []) as J[]) {
    if (!s.name || s.raceName !== r.name || s.raceSource !== r.source || !wanted.has(String(s.source).toLowerCase())) continue;
    const entries = ((s.entries ?? []) as J[]).filter((e) => e && typeof e === 'object' && e.name);
    const spells = subclassSpells({ additionalSpells: s.additionalSpells });
    const choices = spellChoicesOf(s.additionalSpells ?? []);
    const replaces = entries.map((e) => e.data?.overwrite).filter((x): x is string => typeof x === 'string');
    // a choice of abilities instead of the race's fixed ones (the Variant Human's "two different scores of your choice")
    const choose = ((s.ability ?? []) as J[]).find((b) => b?.choose)?.choose;
    const chooseText = choose
      ? `${choose.count ?? 1} different ability score${(choose.count ?? 1) > 1 ? 's' : ''} of your choice increase by ${choose.amount ?? 1}.`
      : '';
    add({
      id: slug(s.name),
      name: stripTags(s.name),
      source: s.source,
      abilityBonus: fixedBonus(s.ability),
      traits: [
        ...(chooseText ? [{ name: 'Ability Score Increase', text: chooseText }] : []),
        ...entries.map((e) => ({ name: stripTags(e.name), text: clip(flattenEntries(e.entries ?? e.entry)) })),
      ],
      ...(choose && !full.ability ? { replacesBonus: true } : {}),
      ...(replaces.length ? { replaces } : {}),
      ...(s.speed ? { speed: speedOf(s.speed) } : {}),
      ...(spells.length ? { spells } : {}),
      ...(choices.length ? { spellChoices: choices } : {}),
    });
  }
  for (const block of (full.additionalSpells ?? []) as J[]) {
    if (!block?.name) continue;
    const name = stripTags(String(block.name));
    const spells = subclassSpells({ additionalSpells: [{ ...block, name: undefined }] });
    const choices = spellChoicesOf([block]);
    const trait = lineageTrait(full, name);
    add({
      id: slug(name),
      name,
      source: r.source,
      abilityBonus: {},
      traits: trait ? [trait] : [],
      ...(spells.length ? { spells } : {}),
      ...(choices.length ? { spellChoices: choices } : {}),
    });
  }
  return out;
}

// ---------- classes ----------

const skillId = (s: string) => s.toLowerCase().replace(/\s+/g, '-');

/** "Spellcasting|Paladin|XPHB|1" or "Name|Class||1|TCE" -> normalized lookup key. */
function featureKey(ref: string): string | null {
  const [name, cls, clsSrc, level, featSrc] = ref.split('|');
  if (!name || !cls || !level) return null;
  const cs = clsSrc || 'PHB';
  return `${name}|${cls}|${cs}|${level}|${featSrc || cs}`.toLowerCase();
}

/** A table of a subclass (domain spells and the like) as lines; other entries as everywhere. */
const subclassText = (entries: J[]): string =>
  entries
    .filter((e) => !(e && typeof e === 'object' && String(e.type).startsWith('ref')))
    .map((e) =>
      e?.type === 'table'
        ? [e.caption, ...(e.rows ?? []).map((r: J) => (Array.isArray(r) ? r.map((x) => flattenEntries(x)).join(': ') : ''))]
            .filter(Boolean)
            .map((x) => stripTags(String(x)))
            .join('\n')
        : flattenEntries(e),
    )
    .filter(Boolean)
    .join('\n');

/**
 * The subclasses of one class from the books asked for. A feature may only point at further features ("refSubclassFeature"): those are
 * followed. A copy (_copy) made by the class's own book is resolved (the WoW classes take most of theirs from the 2024 PHB); reprints
 * of an older subclass for a newer class are left out.
 */
const titled = (s: string) => s.replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/ (Of|And) /g, (m) => m.toLowerCase());

/** The "defaultData" of a class's starting equipment: groups of lettered options ("_" = no choice). */
export function convertClassGear(cls: J): ClassGearGroup[] {
  return ((cls.startingEquipment?.defaultData ?? []) as J[]).map((group) =>
    Object.entries(group).map(([key, entries]) => {
      const items: GearEntry[] = [];
      let gp = 0;
      for (const e of entries as J[]) {
        if (typeof e !== 'string' && e.value !== undefined) {
          gp += Math.round(e.value / 100);
          continue;
        }
        const qty: number = (typeof e !== 'string' && e.quantity) || 1;
        const types: string[] = typeof e === 'string' ? [] : (e.equipmentTypes ?? (e.equipmentType ? [e.equipmentType] : []));
        if (types.length) {
          const kinds = types.flatMap((t) => (GEAR_KINDS[t] ? [GEAR_KINDS[t]] : []));
          const name = kinds.map((k) => k[0]).join(' / ') || types.join(' / ');
          const choices = kinds.flatMap((k) => [...k[1]]);
          // two "any martial weapon" are two questions, they may differ
          for (let n = 0; n < qty; n++) items.push({ name, qty: 1, ...(choices.length ? { choices } : {}) });
          continue;
        }
        const raw = String(typeof e === 'string' ? e : (e.item ?? e.special)).split('|')[0];
        const counted = /^(.+?)\s*\((\d+)\)$/.exec(raw); // "arrows (20)"
        items.push({ name: titled(counted ? counted[1] : raw), qty: counted ? Number(counted[2]) * qty : qty });
      }
      return { key: key === '_' ? 'A' : key.toUpperCase(), text: gearText(items, gp), items, gp };
    }),
  );
}

/** "mage hand|xphb#c" is the spell "mage hand". */
const subSpellName = (s: string) => s.split('|')[0].split('#')[0].trim().toLowerCase();

/** The spells a subclass always has ready, by class level (a terrain or a choice to make is left to the player). */
function subclassSpells(s: J): GrantedSpells[] {
  const byLevel = new Map<number, string[]>();
  for (const block of (s.additionalSpells ?? []) as J[]) {
    if (block.name) continue; // one of several (a druid's terrain)
    for (const [kind, levels] of Object.entries(block)) {
      if (kind !== 'prepared' && kind !== 'known' && kind !== 'innate') continue;
      for (const [level, value] of Object.entries(levels as J)) {
        const v = value as J;
        const daily = v && typeof v === 'object' && v.daily ? Object.values(v.daily).flat() : [];
        const list: unknown[] = Array.isArray(value) ? value : Array.isArray(v.ritual) ? v.ritual : daily;
        const names = list.filter((n): n is string => typeof n === 'string').map(subSpellName);
        if (Number(level) && names.length) byLevel.set(Number(level), [...(byLevel.get(Number(level)) ?? []), ...names]);
      }
    }
  }
  return [...byLevel].sort(([a], [b]) => a - b).map(([level, names]) => ({ level, names: [...new Set(names)] }));
}

/** A third caster (Eldritch Knight, Arcane Trickster): its ability, and the class list it draws on. */
function subclassCaster(s: J): SubclassDef['caster'] {
  if (s.casterProgression !== '1/3' || !ABILITY_IDS.has(s.spellcastingAbility)) return undefined;
  const text = JSON.stringify(s.additionalSpells ?? []);
  return { ability: s.spellcastingAbility as Ability, list: /class=(\w+)/.exec(text)?.[1] ?? 'Wizard' };
}

/**
 * How a class (or a third-caster subclass) of 5etools gets its spells ready, from its tables: a spellbook (spellsKnownProgressionFixed),
 * learned spells (spellsKnownProgression, or a 2024 class that swaps on a level up), or the whole list prepared on a long rest (the 2024
 * preparedSpellsProgression, the 2014 "level + modifier" formula).
 */
export function convertSpellPrep(c: J): SpellPrep | undefined {
  const formula = /<\$level\$>\s*(\/\s*2)?\s*\+\s*<\$(\w{3})_mod\$>/.exec(String(c.preparedSpells ?? ''));
  const book = c.spellsKnownProgressionFixed;
  const known = c.spellsKnownProgression;
  const prepared = c.preparedSpellsProgression;
  const mode = book
    ? 'book'
    : known || c.preparedSpellsChange === 'level'
      ? 'known'
      : prepared || formula
        ? 'list'
        : c.cantripProgression
          ? 'known'
          : undefined;
  if (!mode) return undefined;
  return sanitizeSpellPrep({
    mode,
    cantrips: c.cantripProgression,
    count: prepared ?? known,
    book,
    formula: formula && ABILITY_IDS.has(formula[2]) ? { ability: formula[2], half: !!formula[1], roundUp: /artificer/i.test(String(c.name)) } : undefined,
  });
}

function convertSubclasses(files: J[], cls: J, opts: ConvertOptions, report: ConvertReport): SubclassDef[] {
  const wanted = new Set((opts.subclassSources ?? opts.sources).map((s) => s.toLowerCase()));
  const featureKey = (f: J) => [f.name, f.className, f.classSource, f.subclassShortName, f.subclassSource, f.level, f.source].join('|').toLowerCase();
  const features = new Map<string, J>();
  for (const file of files) for (const f of file.subclassFeature ?? []) features.set(featureKey(f), f);
  // a copied feature (the WoW Evoker's Draconic Sorcery from the Sorcerer's, one entry swapped by _mod): the base with its own fields on top
  const resolveFeature = (f: J | undefined, depth = 0): J | undefined => {
    if (!f?._copy) return f;
    const base = depth < 5 ? resolveFeature(features.get(featureKey(f._copy)), depth + 1) : undefined;
    if (!base) return void report.warnings.push(`${f.name}|${f.className}|${f.source}: the feature it copies is not found`);
    const { _copy: _, ...own } = f;
    const merged = { ...structuredClone(base), ...own };
    if (f._copy._mod) applyMods(merged, f._copy._mod, report, `${f.name}|${f.className}|${f.source}`);
    return merged;
  };
  const lookup = (ref: string) => {
    const [name, className, classSource, short, subSource, level, source] = ref.split('|');
    const sub = subSource || 'PHB';
    return resolveFeature(features.get([name, className, classSource || 'PHB', short, sub, level, source || sub].join('|').toLowerCase()));
  };

  const all: J[] = files.flatMap((f) => f.subclass ?? []);
  const key = (x: J) => [x.name, x.source, x.className, x.classSource].join('|').toLowerCase();
  const byKey = new Map(all.filter((x) => !x._copy).map((x) => [key(x), x]));
  // a copy brings everything of the subclass it names, its own fields on top (_preserve "*": nothing is dropped)
  const resolve = (x: J, depth = 0): J | undefined => {
    if (!x._copy) return x;
    const base = depth < 5 ? (byKey.get(key(x._copy)) ?? all.find((y) => y !== x && key(y) === key(x._copy))) : undefined;
    const from = base && resolve(base, depth + 1);
    if (!from) return undefined;
    const { _copy: _, ...own } = x;
    return { ...from, ...own };
  };

  const out: SubclassDef[] = [];
  for (const raw of all) {
    if (raw.className !== cls.name || raw.classSource !== cls.source || !wanted.has(String(raw.source).toLowerCase())) continue;
    // A copy is taken when the book of the class makes it its own (the WoW Priest's Life Domain from the 2024 Cleric). A reprint of an
    // older subclass for a newer class (a 2014 one on the 2024 Fighter) is not: its book is not the class's.
    if (raw._copy && raw.source !== cls.source) continue;
    const s = resolve(raw);
    if (!s) {
      report.warnings.push(`${raw.name}|${raw.source}: the subclass it copies is not found`);
      continue;
    }
    const list: ClassFeature[] = [];
    const seen = new Set<string>();
    const walk = (ref: string) => {
      if (!ref || seen.has(ref)) return;
      seen.add(ref);
      const found = lookup(ref);
      if (!found) return void report.warnings.push(`${s.name}|${s.source}: feature "${ref}" not found`);
      const entries: J[] = found.entries ?? [];
      const text = subclassText(entries);
      if (text) list.push({ level: found.level, name: stripTags(found.name), text: clip(text) });
      for (const e of entries) if (e?.type === 'refSubclassFeature') walk(e.subclassFeature);
    };
    for (const entry of s.subclassFeatures ?? []) walk(typeof entry === 'string' ? entry : entry.subclassFeature);
    const spells = subclassSpells(s);
    const caster = subclassCaster(s);
    if (list.length)
      out.push({
        id: makeId(`${cls.name} ${s.name}`, s.source, opts),
        name: s.name,
        source: s.source,
        ...(spells.length ? { spells } : {}),
        ...(caster ? { caster } : {}),
        ...(caster && convertSpellPrep(s) ? { spellPrep: convertSpellPrep(s) } : {}),
        features: list.sort((a, b) => a.level - b.level),
      });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function convertClasses(files: J[], opts: ConvertOptions, report: ConvertReport): ClassDef[] {
  const classes: J[] = files.flatMap((f) => f.class ?? []);
  const index = new Map(classes.map((c) => [keyOf(c.name, c.source), c]));
  const features = new Map<string, J>();
  for (const f of files)
    for (const cf of f.classFeature ?? []) features.set(`${cf.name}|${cf.className}|${cf.classSource}|${cf.level}|${cf.source}`.toLowerCase(), cf);

  const wanted = new Set(opts.sources.map((s) => s.toLowerCase()));
  const out: ClassDef[] = [];
  for (const c of classes.filter((x) => wanted.has(String(x.source).toLowerCase()))) {
    const full = resolveCopy(c, index, report);
    const who = `${c.name}|${c.source}`;
    const faces = full.hd?.faces;
    if (!faces) {
      report.warnings.push(`${who}: no hit die, skipped`);
      continue;
    }
    const saves = (full.proficiency ?? []).filter((a: string) => ABILITY_IDS.has(a)) as Ability[];

    let skillCount = 2;
    let skillOptions: string[] = [];
    const choose = full.startingProficiencies?.skills?.find((s: J) => s.choose || s.any)?.choose ?? full.startingProficiencies?.skills?.find((s: J) => s.any);
    if (choose) {
      skillCount = choose.count ?? choose.any ?? 2;
      skillOptions = (choose.from ?? []).map(skillId);
    }

    const feats: ClassFeature[] = [];
    for (const entry of full.classFeatures ?? []) {
      const ref = typeof entry === 'string' ? entry : entry.classFeature;
      const key = featureKey(ref);
      const level = Number(ref.split('|')[3]);
      if (!key || !level) continue;
      const found = features.get(key);
      if (!found) {
        report.warnings.push(`${who}: feature "${ref}" not found`);
        feats.push({ level, name: ref.split('|')[0] });
        continue;
      }
      feats.push({ level, name: stripTags(found.name), text: clip(flattenEntries(found.entries)) });
    }

    const subclasses = convertSubclasses(files, c, opts, report);
    const startingEquipment = convertClassGear(full);
    const training = convertTraining(full.startingProficiencies);
    out.push({
      id: makeId(c.name, c.source, opts),
      name: c.name,
      source: c.source,
      ...(startingEquipment.length ? { startingEquipment } : {}),
      ...(training ?? {}),
      ...(subclasses.length ? { subclasses } : {}),
      hitDie: faces,
      saves,
      skillCount,
      skillOptions,
      spellcasting: ABILITY_IDS.has(full.spellcastingAbility) ? (full.spellcastingAbility as Ability) : undefined,
      ...(ABILITY_IDS.has(full.spellcastingAbility) && convertSpellPrep(full) ? { spellPrep: convertSpellPrep(full) } : {}),
      // how the class casts, as the book says (pact magic, half caster ...): the id alone does not tell for a second book's class
      ...(CASTER_PROGRESSION[full.casterProgression] ? { caster: CASTER_PROGRESSION[full.casterProgression] } : {}),
      features: feats.sort((a, b) => a.level - b.level),
    });
  }
  return out;
}

// ---------- monsters ----------

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Damage/condition lists contain plain strings or objects like { immune: [...], note, cond }. */
function flattenList(list: J[] | undefined): string[] {
  const out: string[] = [];
  for (const e of list ?? []) {
    if (typeof e === 'string') out.push(e);
    else if (e && typeof e === 'object') {
      const inner: J[] = e.immune ?? e.resist ?? e.vulnerable ?? e.conditionImmune ?? [];
      const text = flattenList(inner).join(', ');
      out.push([text, e.note].filter(Boolean).join(' ') || e.special || '');
    }
  }
  return out.filter(Boolean).map((x) => stripTags(x));
}

function traitList(list: J[] | undefined): Trait[] {
  return (list ?? [])
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({ name: stripTags(e.name ?? ''), text: clip(flattenEntries(e.entries ?? e.entry)) }));
}

const spellName = (x: J): string => stripTags(typeof x === 'string' ? x : (x?.entry ?? ''));

/** Spellcasting blocks: header text + at-will / per-day / per-level spell lists as plain text. */
function spellcastingTraits(list: J[] | undefined): Trait[] {
  return (list ?? []).map((sc) => {
    const lines: string[] = [flattenEntries(sc.headerEntries)];
    if (sc.will?.length) lines.push('Tetszés szerint: ' + sc.will.map(spellName).join(', '));
    for (const [k, v] of Object.entries<J>(sc.daily ?? {}))
      lines.push(`${k.replace('e', '')}/nap${k.endsWith('e') ? ' (egyenként)' : ''}: ${v.map(spellName).join(', ')}`);
    for (const [lvl, v] of Object.entries<J>(sc.spells ?? {}))
      lines.push(`${lvl}. szint${v.slots ? ` (${v.slots} hely)` : ''}: ${(v.spells ?? []).map((x: J) => stripTags(String(x))).join(', ')}`);
    return { name: stripTags(sc.name ?? 'Varázslás'), text: clip(lines.filter(Boolean).join('\n')) };
  });
}

const speedPart = (k: string, v: J): string => {
  const n = typeof v === 'number' ? v : v?.number;
  const cond = typeof v === 'object' && v?.condition ? ` ${v.condition}` : '';
  return `${k === 'walk' ? '' : k + ' '}${n} ft.${cond}`;
};

/**
 * A legendary group's lair actions (5e.tools `legendarygroups.json`) as entries: the intro ("On initiative count 20 ...") and one entry per
 * option of its list, named "Lair Action 1", "Lair Action 2" ... (or by the option's own name).
 */
export function lairEntries(group: J | undefined): Trait[] {
  const out: Trait[] = [];
  const option = () => `Lair Action #${out.filter((t) => t.name !== 'Lair Actions').length + 1}`;
  const walk = (node: J) => {
    if (node == null) return;
    if (typeof node === 'string') {
      const text = stripTags(node);
      if (text) out.push({ name: isLairIntroText(text) ? 'Lair Actions' : option(), text: clip(text) });
      return;
    }
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 'list') {
      for (const it of node.items ?? []) {
        const text = clip(flattenEntries(typeof it === 'object' && it?.name ? (it.entries ?? it.entry) : it).replace(/\n/g, ' '));
        if (text) out.push({ name: typeof it === 'object' && it?.name ? stripTags(it.name) : option(), text });
      }
      return;
    }
    if (node.entries) walk(node.entries);
  };
  walk(group?.lairActions);
  return out;
}

export function convertMonsters(files: J[], opts: ConvertOptions, report: ConvertReport, legendaryGroups: J[] = []): MonsterDef[] {
  const all: J[] = files.flatMap((f) => f.monster ?? []);
  const groups = new Map(legendaryGroups.map((g) => [keyOf(g.name, g.source), g]));
  const index = new Map(all.map((m) => [keyOf(m.name, m.source), m]));
  const wanted = new Set(opts.sources.map((x) => x.toLowerCase()));
  const out: MonsterDef[] = [];
  for (const raw of all.filter((m) => wanted.has(String(m.source).toLowerCase()))) {
    const m = resolveCopy(raw, index, report);
    const who = `${raw.name}|${raw.source}`;
    if (!m.hp || m.str === undefined) {
      report.warnings.push(`${who}: no stats, skipped`);
      continue;
    }
    const crRaw = typeof m.cr === 'object' ? m.cr?.cr : m.cr;
    const lair = m.legendaryGroup ? lairEntries(groups.get(keyOf(m.legendaryGroup.name, m.legendaryGroup.source))) : [];
    const crNum = crToNumber(crRaw);
    const firstAc = Array.isArray(m.ac) ? m.ac[0] : m.ac;
    const speedObj = typeof m.speed === 'number' ? { walk: m.speed } : (m.speed ?? {});
    const abilities = { str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha } as Record<Ability, number>;
    const initiative = typeof m.initiative === 'number' ? m.initiative : modifier(m.dex) + (m.initiative?.proficiency ?? 0) * crProficiency(crNum);
    out.push({
      id: makeId(raw.name, raw.source, opts),
      name: raw.name,
      source: raw.source,
      size: (Array.isArray(m.size) ? m.size[0] : m.size) ?? 'M',
      type: creatureTypeText(m.type),
      cr: crRaw === undefined ? '–' : String(crRaw),
      crNum,
      ac: typeof firstAc === 'number' ? firstAc : (firstAc?.ac ?? 10),
      acNote: typeof firstAc === 'object' && firstAc?.from ? stripTags(firstAc.from.join(', ')) : undefined,
      hp: m.hp.average ?? 1,
      hpFormula: m.hp.formula,
      speed: typeof speedObj.walk === 'number' ? speedObj.walk : (speedObj.walk?.number ?? 0),
      speedText: Object.entries<J>(speedObj)
        .filter(([k]) => k !== 'canHover' && k !== 'alternate')
        .map(([k, v]) => speedPart(k, v))
        .join(', '),
      abilities,
      initBonus: initiative,
      saves: Object.entries<J>(m.save ?? {}).map(([k, v]) => `${cap(k)} ${v}`),
      skills: Object.entries<J>(m.skill ?? {}).map(([k, v]) => `${cap(k)} ${v}`),
      senses: (m.senses ?? []).map((x: string) => stripTags(x)),
      passive: m.passive,
      languages: (m.languages ?? []).map((x: string) => stripTags(x)),
      resist: flattenList(m.resist),
      immune: flattenList(m.immune),
      vulnerable: flattenList(m.vulnerable),
      conditionImmune: flattenList(m.conditionImmune),
      traits: [...traitList(m.trait), ...spellcastingTraits(m.spellcasting)],
      actions: traitList(m.action),
      bonus: traitList(m.bonus),
      reactions: traitList(m.reaction),
      legendary: traitList(m.legendary),
      ...(lair.length ? { lair } : {}),
      ...(m.environment?.length ? { environment: m.environment.map(String) } : {}),
      ...(typeof m.legendaryActions === 'number' && m.legendaryActions !== 3 && m.legendary?.length ? { legendaryUses: m.legendaryActions } : {}),
    });
  }
  return out;
}

// ---------- items ----------

const PROPERTY_NAMES: Record<string, string> = {
  F: 'Finesse',
  L: 'Light',
  H: 'Heavy',
  R: 'Reach',
  T: 'Thrown',
  V: 'Versatile',
  '2H': 'Two-Handed',
  A: 'Ammunition',
  LD: 'Loading',
  S: 'Special',
  RLD: 'Reload',
  BF: 'Burst Fire',
  AF: 'Ammunition',
};
const DAMAGE_TYPES: Record<string, string> = {
  A: 'acid',
  B: 'bludgeoning',
  C: 'cold',
  F: 'fire',
  O: 'force',
  L: 'lightning',
  N: 'necrotic',
  P: 'piercing',
  I: 'poison',
  Y: 'psychic',
  R: 'radiant',
  S: 'slashing',
  T: 'thunder',
};

/** 5etools item type code -> our category. */
function itemCategory(code: string, full: J): ItemCategory {
  switch (code) {
    case 'M':
    case 'R':
      return 'weapon';
    case 'LA':
    case 'MA':
    case 'HA':
      return 'armor';
    case 'S':
      return 'shield';
    case 'A':
    case 'AF':
      return 'ammo';
    case 'G':
    case 'FD':
    case 'EXP':
    case 'TG':
    case 'SCF':
      return 'gear';
    case 'AT':
    case 'T':
    case 'GS':
    case 'INS':
      return 'tool';
    case 'P':
      return 'potion';
    case 'SC':
      return 'scroll';
    case 'RG':
      return 'ring';
    case 'RD':
      return 'rod';
    case 'WD':
      return 'wand';
    case 'ST':
      return 'staff';
    case 'MNT':
      return 'mount';
    case 'VEH':
    case 'SHP':
    case 'AIR':
    case 'SPC':
    case 'INS_VEH':
      return 'vehicle';
    default:
      return full.wondrous ? 'wondrous' : 'other';
  }
}

const signed = (v: unknown): number => {
  const n = parseInt(String(v ?? '0').replace('+', ''), 10);
  return Number.isFinite(n) ? n : 0;
};

/** Fields a magic variant (e.g. "+1 Plate Armor", "Ashbringer") inherits from its baseItem when it does not set them. */
const INHERITED = ['type', 'weight', 'value', 'ac', 'strength', 'dmg1', 'dmg2', 'dmgType', 'weaponCategory', 'property', 'mastery'];

export function convertItems(raw: { items: J; base: J }, sources: string[], report: ConvertReport): ItemDef[] {
  const all: J[] = [...(raw.base?.baseitem ?? []), ...(raw.items?.item ?? [])];
  const index = new Map(all.map((i) => [keyOf(i.name, i.source), i]));
  const wanted = new Set(sources.map((s) => s.toLowerCase()));
  const out: ItemDef[] = [];
  const seen = new Set<string>();
  for (const it of all.filter((x) => wanted.has(String(x.source).toLowerCase()))) {
    const full = resolveCopy(it, index, report);
    const who = `${it.name}|${it.source}`;
    if (full.baseItem) {
      const [bn, bs] = String(full.baseItem).split('|');
      const base = index.get(keyOf(bn, bs || 'PHB'));
      if (base) {
        for (const k of INHERITED) if (full[k] === undefined && base[k] !== undefined) full[k] = base[k];
      } else {
        report.warnings.push(`${who}: baseItem ${full.baseItem} not found`);
      }
    }
    const id = makeId(it.name, it.source, { sources });
    if (seen.has(id)) continue; // reprints of the same name inside one source
    seen.add(id);

    const code = String(full.type ?? '').split('|')[0];
    const category = itemCategory(code, full);
    const kind: ItemDef['kind'] = category === 'armor' ? 'armor' : category === 'shield' ? 'shield' : 'item';
    const bonusAc = signed(full.bonusAc);
    const props: string[] = (full.property ?? []).map((p: string) => {
      const c = String(p).split('|')[0];
      const name = PROPERTY_NAMES[c] ?? c;
      return c === 'V' && full.dmg2 ? `${name} (${full.dmg2})` : name;
    });
    const bonuses = [
      full.bonusWeapon && `${full.bonusWeapon} fegyver`,
      full.bonusAc && `${full.bonusAc} AC`,
      full.bonusSavingThrow && `${full.bonusSavingThrow} mentő`,
      full.bonusSpellAttack && `${full.bonusSpellAttack} varázstámadás`,
    ].filter(Boolean);

    out.push({
      id,
      name: it.name,
      source: it.source,
      category,
      kind,
      rarity: !full.rarity || full.rarity === 'none' ? '' : String(full.rarity),
      weight: typeof full.weight === 'number' ? full.weight : undefined,
      valueCp: typeof full.value === 'number' ? full.value : undefined,
      ac: kind === 'item' ? undefined : (typeof full.ac === 'number' ? full.ac : kind === 'shield' ? 2 : 10) + bonusAc,
      dexCap: kind === 'armor' ? (code === 'LA' ? null : code === 'MA' ? 2 : 0) : null,
      strength: full.strength ? Number(full.strength) || undefined : undefined,
      damage: full.dmg1 ? `${full.dmg1}${full.dmgType ? ' ' + (DAMAGE_TYPES[full.dmgType] ?? full.dmgType) : ''}` : undefined,
      properties: props,
      mastery: (full.mastery ?? []).map((m: string) => String(m).split('|')[0]),
      attune: full.reqAttune === undefined || full.reqAttune === false ? undefined : full.reqAttune === true ? '' : stripTags(String(full.reqAttune)),
      bonus: bonuses.length ? bonuses.join(', ') : undefined,
      text: clip(flattenEntries(full.entries), 2500),
    });
  }
  return out;
}

export function convertCatalog(
  raw: { races: J; classFiles: J[]; monsterFiles?: J[]; legendaryGroups?: J[]; itemFiles?: { items: J; base: J }; spellFiles?: J[] },
  opts: ConvertOptions & { itemSources?: string[]; spellSources?: string[] },
): { catalog: Catalog; report: ConvertReport } {
  const report: ConvertReport = { warnings: [] };
  return {
    catalog: {
      races: convertRaces(raw.races, opts, report),
      classes: convertClasses(raw.classFiles, opts, report),
      monsters: convertMonsters(raw.monsterFiles ?? [], opts, report, raw.legendaryGroups ?? []),
      items: raw.itemFiles ? convertItems(raw.itemFiles, opts.itemSources ?? opts.sources, report) : [],
      spells: convertSpells(raw.spellFiles ?? [], opts.spellSources ?? opts.sources),
    },
    report,
  };
}

// ---------- Warlock invocations and Sorcerer Metamagic (optionalfeatures.json, feature types "EI" and "MM") ----------

const title = (s: string): string => s.replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Of|The)\b/g, (w) => w.toLowerCase());

/**
 * The prerequisite of an optional feature as the text the sheet reads ("Level 5+ Warlock, Pact of the Legion, Eldritch Blast cantrip"); the
 * alternatives (rare) joined with "or". `names` turns a "pact of the legion|wow" reference into the feature's own name.
 */
export function prerequisiteText(list: J[] | undefined, names: Map<string, string>): string {
  const one = (p: J): string => {
    const out: string[] = [];
    if (p.level !== undefined) {
      const level = typeof p.level === 'number' ? p.level : p.level.level;
      const cls = typeof p.level === 'object' ? p.level.class?.name : '';
      out.push(`Level ${level}+${cls ? ` ${cls}` : ''}`);
    }
    if (p.pact) out.push(`Pact of the ${p.pact}`);
    for (const ref of p.optionalfeature ?? []) {
      const key = String(ref).split('|')[0].toLowerCase();
      out.push(names.get(key) ?? title(key));
    }
    for (const s of p.spell ?? []) {
      if (typeof s === 'string') {
        const [name, kind] = s.split('|')[0].split('#');
        out.push(`${title(name)}${kind === 'c' ? ' cantrip' : ''}`);
      } else if (s?.entry) out.push(stripTags(String(s.entry)));
    }
    if (p.otherSummary?.entry) out.push(stripTags(String(p.otherSummary.entry)));
    else if (typeof p.other === 'string') out.push(stripTags(p.other));
    return out.join(', ');
  };
  return (list ?? []).map(one).filter(Boolean).join(' or ');
}

/**
 * The Eldritch Invocations of the given books as feats of the catalog (category "invocation"). They are filed under the catalog's own
 * source (`ownSource`: a WoW catalog offers the 2024 invocations its Warlock is made of as its own), with an id that names both books so
 * they never clash with the same invocation of another catalog. The first book of `sources` wins a name found in more than one.
 */
export function convertInvocations(raw: J, sources: string[], ownSource: string): FeatDef[] {
  const all: J[] = (raw?.optionalfeature ?? []).filter((o: J) => (o.featureType ?? []).includes('EI'));
  const names = new Map<string, string>(all.map((o) => [String(o.name).toLowerCase(), String(o.name)]));
  const wanted = sources.map((s) => s.toLowerCase());
  const out = new Map<string, FeatDef>();
  for (const src of wanted)
    for (const o of all.filter((x) => String(x.source).toLowerCase() === src)) {
      const key = String(o.name).toLowerCase();
      if (out.has(key)) continue;
      const prerequisite = prerequisiteText(o.prerequisite, names);
      out.set(key, {
        id: `invocation-${slug(o.name)}-${ownSource.toLowerCase()}${src === ownSource.toLowerCase() ? '' : `-${src}`}`,
        name: stripTags(String(o.name)),
        source: ownSource,
        category: 'invocation',
        ...(prerequisite ? { prerequisite } : {}),
        text: clip(flattenEntries(o.entries), 3000),
      });
    }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Sorcerer's Metamagic options of the given books as feats (category "metamagic"). With `ownSource` (a WoW catalog: its Evoker is the
 * 2024 Sorcerer) they are filed under it, the first book winning a name; without it every book's option stays under its own book (a catalog
 * of the 2014 and the 2024 rules has both Twinned Spells, each for its own rules).
 */
export function convertMetamagic(raw: J, sources: string[], ownSource?: string): FeatDef[] {
  const all: J[] = (raw?.optionalfeature ?? []).filter((o: J) => (o.featureType ?? []).includes('MM'));
  const out = new Map<string, FeatDef>();
  for (const src of sources.map((s) => s.toLowerCase()))
    for (const o of all.filter((x) => String(x.source).toLowerCase() === src)) {
      const key = ownSource ? String(o.name).toLowerCase() : `${String(o.name).toLowerCase()}|${src}`;
      if (out.has(key)) continue;
      const own = ownSource?.toLowerCase();
      out.set(key, {
        id: `metamagic-${slug(o.name)}-${own ?? src}${own && src !== own ? `-${src}` : ''}`,
        name: stripTags(String(o.name)),
        source: ownSource ?? String(o.source),
        category: 'metamagic',
        text: clip(flattenEntries(o.entries), 3000),
      });
    }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}

// ---------- languages (languages.json) ----------

/** The languages of the given books, each under its own book; the first book of `sources` wins a name found in more than one. */
export function convertLanguages(raw: J, sources: string[]): LanguageDef[] {
  const out = new Map<string, LanguageDef>();
  for (const src of sources.map((s) => s.toLowerCase()))
    for (const l of (raw?.language ?? []).filter((x: J) => String(x.source).toLowerCase() === src)) {
      const key = `${String(l.name).toLowerCase()}|${src}`;
      if (out.has(key)) continue;
      const def = sanitizeLanguageDef(
        { name: stripTags(String(l.name)), type: l.type, origin: l.origin ? stripTags(String(l.origin)) : undefined },
        `language-${slug(l.name)}-${src}`,
        String(l.source),
      );
      if (def) out.set(key, def);
    }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
