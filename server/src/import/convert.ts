// Pure converter: 5etools JSON (races.json, class/class-*.json) -> our Catalog. No I/O here, so it is unit-testable.
import { crProficiency, crToNumber, modifier } from '@rpg/shared';
import type { Ability, Catalog, ClassDef, ClassFeature, MonsterDef, RaceDef, Trait } from '@rpg/shared';

type J = any; // raw 5etools data is loosely typed on purpose

export interface ConvertOptions {
  /** Which sources to export. The first one gets plain ids ("dwarf"), the others "dwarf-xphb". */
  sources: string[];
}

export interface ConvertReport {
  warnings: string[];
}

const ABILITY_IDS = new Set(['str', 'dex', 'con', 'int', 'wis', 'cha']);

// ---------- text ----------

/** "{@variantrule Bonus Action|XPHB}" -> "Bonus Action", "{@dice 1d10}" -> "1d10" */
export function stripTags(s: string): string {
  // Combat shorthand first, otherwise "{@atkr m} {@hit 9}" would degrade to "m 9".
  let out = s
    .replace(/\{@atkr m,r\}/g, 'Közel- vagy távolsági támadás:')
    .replace(/\{@atkr m\}/g, 'Közelharci támadás:')
    .replace(/\{@atkr r\}/g, 'Távolsági támadás:')
    .replace(/\{@hit (-?\d+)\}/g, (_m, n: string) => (Number(n) >= 0 ? `+${n}` : n))
    .replace(/\{@dc (\d+)\}/g, 'DC $1')
    .replace(/\{@actSave (\w+)\}/g, (_m, a: string) => `${a.toUpperCase()} mentő`)
    .replace(/\{@actSaveFail\}/g, 'Sikertelen:')
    .replace(/\{@actSaveSuccessOrFail\}/g, 'Sikeres vagy sikertelen:')
    .replace(/\{@actSaveSuccess\}/g, 'Sikeres:');
  for (let i = 0; i < 4 && /\{@/.test(out); i++) {
    out = out.replace(/\{@h\}/g, 'Találat: ').replace(/\{@(\w+)\s*([^{}]*)\}/g, (_m, _tag: string, body: string) => body.split('|')[0]);
  }
  return out;
}

/** Flatten 5etools "entries" trees into plain text (tables are skipped, lists become bullets). */
export function flattenEntries(node: J, depth = 0): string {
  if (node == null) return '';
  if (typeof node === 'string') return stripTags(node);
  if (Array.isArray(node)) return node.map((n) => flattenEntries(n, depth)).filter(Boolean).join('\n');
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
      const indexOfName = (n: J) => (typeof n === 'number' ? n : arr.findIndex((e) => e && typeof e === 'object' && e.name === n));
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
    for (const block of full.ability ?? []) {
      for (const [k, v] of Object.entries<J>(block)) if (ABILITY_IDS.has(k) && typeof v === 'number') abilityBonus[k as Ability] = v;
    }
    out.push({
      id: makeId(r.name, r.source, opts),
      name: r.name,
      source: r.source,
      speed: speedOf(full.speed),
      size: Array.isArray(full.size) ? full.size[0] : full.size,
      abilityBonus,
      traits,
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

    out.push({
      id: makeId(c.name, c.source, opts),
      name: c.name,
      source: c.source,
      hitDie: faces,
      saves,
      skillCount,
      skillOptions,
      spellcasting: ABILITY_IDS.has(full.spellcastingAbility) ? (full.spellcastingAbility as Ability) : undefined,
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

export function convertMonsters(files: J[], opts: ConvertOptions, report: ConvertReport): MonsterDef[] {
  const all: J[] = files.flatMap((f) => f.monster ?? []);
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
    const crNum = crToNumber(crRaw);
    const firstAc = Array.isArray(m.ac) ? m.ac[0] : m.ac;
    const speedObj = typeof m.speed === 'number' ? { walk: m.speed } : (m.speed ?? {});
    const abilities = { str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha } as Record<Ability, number>;
    const initiative =
      typeof m.initiative === 'number' ? m.initiative : modifier(m.dex) + (m.initiative?.proficiency ?? 0) * crProficiency(crNum);
    out.push({
      id: makeId(raw.name, raw.source, opts),
      name: raw.name,
      source: raw.source,
      size: (Array.isArray(m.size) ? m.size[0] : m.size) ?? 'M',
      type: typeof m.type === 'string' ? m.type : (m.type?.type ?? 'special'),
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
    });
  }
  return out;
}

export function convertCatalog(
  raw: { races: J; classFiles: J[]; monsterFiles?: J[] },
  opts: ConvertOptions,
): { catalog: Catalog; report: ConvertReport } {
  const report: ConvertReport = { warnings: [] };
  return {
    catalog: {
      races: convertRaces(raw.races, opts, report),
      classes: convertClasses(raw.classFiles, opts, report),
      monsters: convertMonsters(raw.monsterFiles ?? [], opts, report),
    },
    report,
  };
}
