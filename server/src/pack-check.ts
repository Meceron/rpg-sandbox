// A lexicon pack written by hand or by an AI as plain files (pack.json, catalog.json, images/), checked and zipped. The zip is read back with the
// very code the installer uses, so what passes here installs. On top of that it tells the author what the cleaning changed: the installer drops
// every field it does not know without a word, and an AI that invents a field name would never hear of it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { FEATURE_RULES, normalizeFeatureName, type ClassDef, type ConditionDef } from '@rpg/shared';
import { PackError, readPack, type ParsedPack } from './packs';

export interface PackCheck {
  /** The pack as the installer takes it. */
  zip: Buffer;
  /** File name to give the zip: the pack's id. */
  file: string;
  counts: Record<string, number>;
  /** Things the cleaning changed or left out: not errors, but the author meant something else. */
  warnings: string[];
  /** Class features (and subclass features) the engine knows by name: they work in play, the rest are text on the sheet. */
  working: string[];
  /** The class features it does not know, by class. */
  textOnly: string[];
}

const CATEGORIES = ['races', 'classes', 'monsters', 'items', 'spells', 'backgrounds', 'feats', 'languages'] as const;
/** Set by the installer, not by the author. */
const SET_BY_INSTALLER = new Set(['id', 'source']);
/** Names of the class features the engine acts on (see features.ts). */
// (Extra Attack is read from the sheet by the attack code, see extraAttacks in attack.ts, not by a feature rule.)
const ABILITY_NAMES = new Set([...FEATURE_RULES.flatMap((r) => r.names), 'extra attack', 'two extra attacks', 'three extra attacks']);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const short = (v: unknown): string => {
  const s = typeof v === 'string' ? `"${v}"` : JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
};

/** What the cleaning did to one entry: fields it did not keep, values it changed, lists it cut. */
function compareEntry(raw: Record<string, unknown>, clean: Record<string, unknown>): string[] {
  const out: string[] = [];
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (SET_BY_INSTALLER.has(k) || v === undefined || v === null || v === '') continue;
    const c = clean[k];
    if (c === undefined) {
      dropped.push(k);
      continue;
    }
    if (typeof v === 'string' && typeof c === 'string') {
      if (v.trim() === c) continue;
      // a long text cut at its limit is told by length, anything else (a code that was not one) as it was and as it became
      out.push(
        c.length >= 40 && v.trim().startsWith(c) ? `${k}: ${v.trim().length} karakterből ${c.length} maradt (levágva)` : `${k}: ${short(v)} → ${short(c)}`,
      );
    } else if ((typeof v === 'number' || typeof v === 'boolean') && v !== c) {
      out.push(`${k}: ${short(v)} → ${short(c)}`);
    } else if (Array.isArray(v) && Array.isArray(c) && v.length !== c.length) {
      out.push(`${k}: ${v.length} elemből ${c.length} maradt`);
    }
  }
  if (dropped.length) out.unshift(`nem ismert mező, kihagyva: ${dropped.join(', ')}`);
  return out;
}

/** The class features of a pack, split by whether the engine knows them. */
function featureSplit(classes: ClassDef[]): { working: string[]; textOnly: string[] } {
  const working = new Set<string>();
  const textOnly = new Set<string>();
  for (const c of classes) {
    for (const f of [...c.features, ...(c.subclasses ?? []).flatMap((s) => s.features)]) {
      (ABILITY_NAMES.has(normalizeFeatureName(f.name)) ? working : textOnly).add(`${c.name}: ${f.name}`);
    }
  }
  return { working: [...working], textOnly: [...textOnly] };
}

/** Condition ids a spell may inflict, with the ones the rules know; an unknown id is shown nowhere. */
function conditionWarnings(pack: ParsedPack, known: ConditionDef[]): string[] {
  const ids = new Set(known.map((c) => c.id));
  if (!ids.size) return [];
  const out: string[] = [];
  for (const s of pack.catalog.spells ?? [])
    for (const c of s.conditions ?? []) if (!ids.has(c)) out.push(`spells "${s.name}": ismeretlen állapot: ${c} (ismert: ${[...ids].join(', ')})`);
  return out;
}

/**
 * Check a pack folder: `pack.json`, `catalog.json` and `images/`. Throws a PackError with a message to show when the pack is no good.
 * `conditions`: the condition ids of the rules the pack is for (to check the spells that name one).
 */
export function checkPackFolder(dir: string, conditions: ConditionDef[] = []): PackCheck {
  const read = (name: string): Buffer => {
    const f = path.join(dir, name);
    if (!existsSync(f)) throw new PackError(`Hiányzik a ${name} (${dir}).`);
    return readFileSync(f);
  };
  const files: Zippable = { 'pack.json': new Uint8Array(read('pack.json')), 'catalog.json': new Uint8Array(read('catalog.json')) };
  const imageDir = path.join(dir, 'images');
  if (existsSync(imageDir)) for (const f of readdirSync(imageDir)) files[`images/${f}`] = new Uint8Array(readFileSync(path.join(imageDir, f)));
  const zip = Buffer.from(zipSync(files, { level: 6 }));

  const pack = readPack(zip);
  let rawCatalog: Record<string, unknown> = {};
  try {
    rawCatalog = JSON.parse(read('catalog.json').toString('utf8'));
  } catch {
    /* readPack said it already */
  }
  const warnings: string[] = [];
  for (const key of Object.keys(rawCatalog))
    if (!(CATEGORIES as readonly string[]).includes(key)) warnings.push(`catalog.json: ismeretlen lista, kihagyva: ${key} (ismert: ${CATEGORIES.join(', ')})`);
  for (const cat of CATEGORIES) {
    const raws = Array.isArray(rawCatalog[cat]) ? (rawCatalog[cat] as unknown[]) : [];
    const cleans = (pack.catalog[cat] ?? []) as unknown as Record<string, unknown>[];
    raws.forEach((r, i) => {
      if (!isObj(r) || !cleans[i]) return;
      for (const w of compareEntry(r, cleans[i])) warnings.push(`${cat} "${String(r.name)}": ${w}`);
    });
  }
  warnings.push(...conditionWarnings(pack, conditions));
  const { working, textOnly } = featureSplit(pack.catalog.classes ?? []);
  const counts: Record<string, number> = {};
  for (const cat of CATEGORIES) if (pack.catalog[cat]?.length) counts[cat] = pack.catalog[cat]!.length;
  return { zip, file: `${pack.manifest.id}.zip`, counts, warnings, working, textOnly };
}
