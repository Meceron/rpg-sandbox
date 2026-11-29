// Validation for items and monsters written by world editors: whatever comes over the wire becomes a well-formed entry.
import { ABILITIES, modifier, type Trait } from './character';
import { ITEM_CATEGORIES, type ItemCategory, type ItemDef } from './item';
import { SIZE_NAMES, crToNumber, type MonsterDef } from './monster';
import { listRulesets } from './rulesets';

/** The rulebooks an entry can belong to (it decides which rulesets offer it): every source some ruleset uses. */
export const editableSources = (): string[] => [...new Set(listRulesets().flatMap((r) => [...r.sources, ...r.itemSources, ...r.spellSources]))];

export const RARITIES = ['', 'common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'] as const;
const EQUIPMENT_KINDS = ['item', 'armor', 'shield'] as const;

const num = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const int = (v: unknown, min: number, max: number, fallback: number): number => Math.round(num(v, min, max, fallback));
const str = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) || fallback : fallback);
const optNum = (v: unknown, min: number, max: number): number | undefined =>
  v === undefined || v === null || v === '' ? undefined : int(v, min, max, min);
const strList = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, count) : [];
const traits = (v: unknown): Trait[] =>
  Array.isArray(v)
    ? v
        .map((t) => ({ name: str((t as Trait)?.name, 80), text: str((t as Trait)?.text, 3000) }))
        .filter((t) => t.name)
        .slice(0, 30)
        .map((t) => (t.text ? t : { name: t.name }))
    : [];

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);

/** URL of an item / monster picture (an <img> cannot send headers, so the session token is in the query). */
export const catalogImageUrl = (file: string, token: string): string => `/api/catalog-images/${encodeURIComponent(file)}?t=${encodeURIComponent(token)}`;

/** Entries made by editors get an id with this prefix, so they never clash with imported ones. */
export const newEntryId = (name: string, rand: () => string): string => `wx-${slug(name) || 'uj'}-${rand()}`;

const sourceOf = (input: unknown, base: { source: string } | null): string => {
  if (base) return base.source; // editing never moves an entry to another rulebook
  const sources = editableSources();
  return typeof input === 'string' && sources.includes(input) ? input : (sources[0] ?? 'WoW');
};

export function sanitizeItemDef(input: Partial<ItemDef>, base: ItemDef | null, rand: () => string): ItemDef {
  const name = str(input.name, 60, base?.name ?? 'Új tárgy');
  const category = (input.category as string) in ITEM_CATEGORIES ? (input.category as ItemCategory) : (base?.category ?? 'other');
  const kind = EQUIPMENT_KINDS.includes(input.kind as never) ? input.kind! : (base?.kind ?? 'item');
  const rarity = RARITIES.includes(input.rarity as never) ? (input.rarity as string) : (base?.rarity ?? '');
  const out: ItemDef = {
    id: base?.id ?? newEntryId(name, rand),
    name,
    source: sourceOf(input.source, base),
    category,
    kind,
    rarity,
    dexCap: input.dexCap === null || input.dexCap === undefined ? null : int(input.dexCap, 0, 10, 0),
    properties: strList(input.properties, 20, 40),
    mastery: strList(input.mastery, 10, 30),
    text: str(input.text, 4000),
  };
  const weight = optNum(input.weight, 0, 100000);
  const valueCp = optNum(input.valueCp, 0, 1_000_000_000);
  const ac = optNum(input.ac, 0, 40);
  const strength = optNum(input.strength, 0, 30);
  if (weight !== undefined) out.weight = weight;
  if (valueCp !== undefined) out.valueCp = valueCp;
  if (ac !== undefined && (kind === 'armor' || kind === 'shield')) out.ac = ac;
  if (strength !== undefined && kind === 'armor') out.strength = strength;
  if (str(input.damage, 60)) out.damage = str(input.damage, 60);
  if (typeof input.attune === 'string') out.attune = str(input.attune, 100);
  if (str(input.bonus, 60)) out.bonus = str(input.bonus, 60);
  if (base?.image) out.image = base.image; // pictures only change through the upload, never through a form save
  return out;
}

export function sanitizeMonsterDef(input: Partial<MonsterDef>, base: MonsterDef | null, rand: () => string): MonsterDef {
  const name = str(input.name, 60, base?.name ?? 'Új szörny');
  const abilities = {} as MonsterDef['abilities'];
  for (const a of ABILITIES) abilities[a] = int(input.abilities?.[a], 1, 30, base?.abilities[a] ?? 10);
  const cr = typeof input.cr === 'string' && /^\d{1,2}(\/[2348])?$/.test(input.cr.trim()) ? input.cr.trim() : (base?.cr ?? '0');
  const speed = int(input.speed, 0, 400, base?.speed ?? 30);
  const out: MonsterDef = {
    id: base?.id ?? newEntryId(name, rand),
    name,
    source: sourceOf(input.source, base),
    size: (input.size as string) in SIZE_NAMES ? (input.size as string) : (base?.size ?? 'M'),
    type: str(input.type, 30, base?.type ?? 'humanoid').toLowerCase(),
    cr,
    crNum: crToNumber(cr),
    ac: int(input.ac, 0, 40, base?.ac ?? 10),
    hp: int(input.hp, 1, 9999, base?.hp ?? 10),
    speed,
    speedText: str(input.speedText, 80, `${speed} ft.`),
    abilities,
    initBonus: int(input.initBonus, -10, 30, base?.initBonus ?? modifier(abilities.dex)),
    saves: strList(input.saves, 12, 40),
    skills: strList(input.skills, 20, 40),
    senses: strList(input.senses, 12, 60),
    languages: strList(input.languages, 20, 40),
    resist: strList(input.resist, 20, 40),
    immune: strList(input.immune, 20, 40),
    vulnerable: strList(input.vulnerable, 20, 40),
    conditionImmune: strList(input.conditionImmune, 20, 40),
    traits: traits(input.traits),
    actions: traits(input.actions),
    bonus: traits(input.bonus),
    reactions: traits(input.reactions),
    legendary: traits(input.legendary),
  };
  if (str(input.acNote, 60)) out.acNote = str(input.acNote, 60);
  if (str(input.hpFormula, 30)) out.hpFormula = str(input.hpFormula, 30);
  const passive = optNum(input.passive, 0, 40);
  if (passive !== undefined) out.passive = passive;
  if (base?.image) out.image = base.image;
  return out;
}
