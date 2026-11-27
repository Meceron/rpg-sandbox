// Pure converter: 5etools JSON (races.json, class/class-*.json) -> our Catalog. No I/O here, so it is unit-testable.
import type { Ability, Catalog, ClassDef, ClassFeature, RaceDef, Trait } from '@rpg/shared';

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
  let out = s;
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

export function convertCatalog(raw: { races: J; classFiles: J[] }, opts: ConvertOptions): { catalog: Catalog; report: ConvertReport } {
  const report: ConvertReport = { warnings: [] };
  return {
    catalog: { races: convertRaces(raw.races, opts, report), classes: convertClasses(raw.classFiles, opts, report) },
    report,
  };
}
