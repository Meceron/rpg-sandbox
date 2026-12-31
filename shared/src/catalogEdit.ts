// Validation for items and monsters written by world editors: whatever comes over the wire becomes a well-formed entry.
import {
  ABILITIES,
  SKILLS,
  modifier,
  type Ability,
  type ClassDef,
  type GrantedSpells,
  type RaceDef,
  type RaceSpellChoice,
  type SubraceDef,
  type Trait,
} from './character';
import { sanitizeBackgroundDef, sanitizeFeatDef, type BackgroundDef, type FeatDef } from './background';
import { sanitizeClassGear } from './classGear';
import { sanitizeSpellPrep } from './spellPrep';
import { ITEM_CATEGORIES, type ItemCategory, type ItemDef } from './item';
import { SIZE_NAMES, crToNumber, type MonsterDef } from './monster';
import { sanitizeSpellDef, type SpellDef } from './spell';
import { listRulesets } from './rulesets';

/** The rulebooks an entry can belong to (it decides which rulesets offer it): every source some ruleset uses. */
export const editableSources = (): string[] => [...new Set(listRulesets().flatMap((r) => [...r.sources, ...r.itemSources, ...r.spellSources]))];

/** The rulebooks a race, a background or a feat can belong to: a book some ruleset takes only gear or spells from would never offer it. */
export const heroSources = (): string[] => [...new Set(listRulesets().flatMap((r) => r.sources))];

export const RARITIES = ['', 'common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'] as const;
const EQUIPMENT_KINDS = ['item', 'armor', 'shield'] as const;

const num = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const int = (v: unknown, min: number, max: number, fallback: number): number => Math.round(num(v, min, max, fallback));
const str = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.trim().slice(0, max) || fallback : fallback);
const optNum = (v: unknown, min: number, max: number): number | undefined => (v === undefined || v === null || v === '' ? undefined : int(v, min, max, min));
const strList = (v: unknown, count: number, max: number): string[] =>
  Array.isArray(v)
    ? v
        .map((x) => str(x, max))
        .filter(Boolean)
        .slice(0, count)
    : [];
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

/** URL of an item / monster picture (an <img> cannot send headers, so the image key is in the query). */
export const catalogImageUrl = (file: string, key: string): string => `/api/catalog-images/${encodeURIComponent(file)}?k=${encodeURIComponent(key)}`;

/** Entries made by editors get an id with this prefix, so they never clash with imported ones. */
export const newEntryId = (name: string, rand: () => string): string => `wx-${slug(name) || 'uj'}-${rand()}`;

const sourceOf = (input: unknown, base: { source: string } | null, sources: string[] = editableSources()): string => {
  if (base) return base.source; // editing never moves an entry to another rulebook
  return typeof input === 'string' && sources.includes(input) ? input : (sources[0] ?? 'WoW');
};

export function sanitizeItemDef(input: Partial<ItemDef>, base: ItemDef | null, rand: () => string): ItemDef {
  const name = str(input.name, 60, base?.name ?? 'Új tárgy');
  const category = (input.category as string) in ITEM_CATEGORIES ? (input.category as ItemCategory) : (base?.category ?? 'other');
  const kind = EQUIPMENT_KINDS.includes(input.kind as never) ? input.kind! : (base?.kind ?? 'item');
  // a rarity the list does not know ("unknown (magic)") is still a magic item's: never a mundane one the players may pick
  const said = typeof input.rarity === 'string' && !!input.rarity.trim() && input.rarity !== 'none';
  const rarity = RARITIES.includes(input.rarity as never) ? (input.rarity as string) : (base?.rarity ?? (said ? 'varies' : ''));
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

/** A spell written by a world editor: the fields of the form cleaned, a new one gets an id of its own; the picture only changes through the upload. */
export function sanitizeSpellEdit(input: Partial<SpellDef>, base: SpellDef | null, rand: () => string): SpellDef {
  const name = str(input.name, 60, base?.name ?? 'Új varázslat');
  const out = sanitizeSpellDef({ ...input, name }, base?.id ?? newEntryId(name, rand), sourceOf(input.source, base));
  if (!out) throw new Error('A varázslat nem értelmezhető.');
  if (base?.image) out.image = base.image;
  return out;
}

/** A race, a background or a feat written by a world editor: cleaned like a data pack's, a new one gets an id of its own. */
const heroEdit =
  <T extends { id: string; name: string; source: string }>(clean: (input: unknown, id: string, source: string) => T | null, unnamed: string) =>
  (input: Partial<T>, base: T | null, rand: () => string): T => {
    const name = str(input.name, 60, base?.name ?? unnamed);
    return clean({ ...base, ...input, name }, base?.id ?? newEntryId(name, rand), sourceOf(input.source, base, heroSources()))!; // it has a name: never null
  };
export const sanitizeRaceEdit = heroEdit<RaceDef>((i, id, source) => sanitizeRaceDef(i, id, source), 'Új faj');
export const sanitizeBackgroundEdit = heroEdit<BackgroundDef>(sanitizeBackgroundDef, 'Új háttér');
export const sanitizeFeatEdit = heroEdit<FeatDef>(sanitizeFeatDef, 'Új feat');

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
  const legendaryUses = optNum(input.legendaryUses, 1, 9);
  if (legendaryUses !== undefined && out.legendary.length) out.legendaryUses = legendaryUses;
  // the lair actions (the 5e.tools legendary groups): kept only when there are some
  const lair = traits(input.lair);
  if (lair.length) out.lair = lair;
  const environment = input.environment === undefined ? (base?.environment ?? []) : strList(input.environment, 20, 40);
  if (environment.length) out.environment = environment;
  if (base?.image) out.image = base.image;
  return out;
}

/** A race from outside (a data pack) cleaned into a well-formed RaceDef; id and source are set by the caller. Null when it is not a race. */
export function sanitizeRaceDef(input: unknown, id: string, source: string): RaceDef | null {
  const i = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!i || typeof i.name !== 'string' || !i.name.trim()) return null;
  const out: RaceDef = { id, name: str(i.name, 60), source, speed: int(i.speed, 0, 120, 30), abilityBonus: bonusOf(i.abilityBonus), traits: traits(i.traits) };
  if (typeof i.size === 'string' && i.size.trim()) out.size = str(i.size, 20);
  const spells = grantedOf(i.spells);
  if (spells.length) out.spells = spells;
  const choices = choicesOf(i.spellChoices);
  if (choices.length) out.spellChoices = choices;
  const ids = new Set<string>();
  const subraces = (Array.isArray(i.subraces) ? i.subraces : []).slice(0, 40).flatMap((x: any): SubraceDef[] => {
    if (!x || typeof x !== 'object' || typeof x.name !== 'string' || !x.name.trim()) return [];
    const sid = str(x.id || x.name, 60)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!sid || ids.has(sid)) return [];
    ids.add(sid);
    const sub: SubraceDef = {
      id: sid,
      name: str(x.name, 60),
      source: str(x.source, 20) || source,
      abilityBonus: bonusOf(x.abilityBonus),
      traits: traits(x.traits),
    };
    if (x.replacesBonus === true) sub.replacesBonus = true;
    const replaces = (Array.isArray(x.replaces) ? x.replaces : [])
      .map((n: unknown) => str(n, 60))
      .filter(Boolean)
      .slice(0, 10);
    if (replaces.length) sub.replaces = replaces;
    if (x.speed !== undefined) sub.speed = int(x.speed, 0, 120, 30);
    const subSpells = grantedOf(x.spells);
    if (subSpells.length) sub.spells = subSpells;
    const subChoices = choicesOf(x.spellChoices);
    if (subChoices.length) sub.spellChoices = subChoices;
    return [sub];
  });
  if (subraces.length) out.subraces = subraces;
  return out;
}

function bonusOf(input: any): RaceDef['abilityBonus'] {
  const out: RaceDef['abilityBonus'] = {};
  for (const a of ABILITIES) {
    const n = int(input?.[a], -5, 5, 0);
    if (n) out[a] = n;
  }
  return out;
}

/** Spells by character level, by name (lower case). */
const grantedOf = (input: unknown): GrantedSpells[] =>
  (Array.isArray(input) ? input : []).slice(0, 20).flatMap((g: any) => {
    const names = (Array.isArray(g?.names) ? g.names : [])
      .map((n: unknown) => str(n, 60).toLowerCase())
      .filter(Boolean)
      .slice(0, 12);
    return names.length ? [{ level: int(g.level, 1, 20, 1), names }] : [];
  });

/** Spells to pick: how many, of which level, from which class lists. */
const choicesOf = (input: unknown): RaceSpellChoice[] =>
  (Array.isArray(input) ? input : []).slice(0, 6).flatMap((c: any, n: number): RaceSpellChoice[] => {
    if (!c || typeof c !== 'object') return [];
    const lists = (Array.isArray(c.lists) ? c.lists : [])
      .map((l: unknown) => str(l, 30))
      .filter(Boolean)
      .slice(0, 8);
    return [{ key: str(c.key, 20) || `pick${n + 1}`, count: int(c.count, 1, 4, 1), level: int(c.level, 0, 9, 0), ...(lists.length ? { lists } : {}) }];
  });

/** A class from outside (a data pack) cleaned into a well-formed ClassDef; id and source are set by the caller. Null when it is not a class. */
/** A class's armor or weapon training list (training.ts): short lower-case words, kept when present (an empty list is a real "none"). */
const trainingList = (v: unknown): string[] | undefined =>
  Array.isArray(v)
    ? [
        ...new Set(
          v
            .filter((x): x is string => typeof x === 'string')
            .map((x) => x.trim().toLowerCase().slice(0, 40))
            .filter(Boolean),
        ),
      ].slice(0, 40)
    : undefined;

export function sanitizeClassDef(input: unknown, id: string, source: string): ClassDef | null {
  const i = (input && typeof input === 'object' ? input : null) as Record<string, any> | null;
  if (!i || typeof i.name !== 'string' || !i.name.trim()) return null;
  const abilityList = (v: unknown): Ability[] =>
    Array.isArray(v) ? [...new Set(v.filter((a): a is Ability => (ABILITIES as readonly string[]).includes(a as string)))] : [];
  const skillIds = new Set(SKILLS.map((s) => s.id));
  const featureList = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((f: any) => ({ name: str(f?.name, 80), text: str(f?.text, 3000), level: int(f?.level, 1, 20, 1) }))
      .filter((f) => f.name)
      .slice(0, 200)
      .map((f) => (f.text ? f : { name: f.name, level: f.level }))
      .sort((a, b) => a.level - b.level);
  const granted = (v: unknown) =>
    (Array.isArray(v) ? v : []).slice(0, 20).flatMap((g: any) => {
      const names = (Array.isArray(g?.names) ? g.names : [])
        .map((n: unknown) => str(n, 60).toLowerCase())
        .filter(Boolean)
        .slice(0, 12);
      return names.length ? [{ level: int(g.level, 1, 20, 1), names }] : [];
    });
  const casterOf = (v: any) => {
    const ability = abilityList([v?.ability])[0];
    return ability ? { ability, list: str(v.list, 40) || 'Wizard' } : undefined;
  };
  const subclasses = (Array.isArray(i.subclasses) ? i.subclasses : []).slice(0, 60).flatMap((s: any) => {
    const name = str(s?.name, 60);
    const features = featureList(s?.features);
    return name && features.length
      ? [
          {
            id: str(s.id, 80) || `${id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            name,
            source: str(s.source, 20) || source,
            ...(granted(s?.spells).length ? { spells: granted(s.spells) } : {}),
            ...(casterOf(s?.caster) ? { caster: casterOf(s.caster) } : {}),
            ...(sanitizeSpellPrep(s?.spellPrep) ? { spellPrep: sanitizeSpellPrep(s.spellPrep) } : {}),
            features,
          },
        ]
      : [];
  });
  const startingEquipment = sanitizeClassGear(i.startingEquipment);
  const out: ClassDef = {
    id,
    name: str(i.name, 60),
    ...(startingEquipment.length ? { startingEquipment } : {}),
    source,
    hitDie: int(i.hitDie, 4, 20, 8),
    saves: abilityList(i.saves).slice(0, 6),
    skillCount: int(i.skillCount, 0, 10, 2),
    skillOptions: Array.isArray(i.skillOptions)
      ? [...new Set(i.skillOptions.filter((s: unknown): s is string => typeof s === 'string' && skillIds.has(s)))]
      : [],
    features: featureList(i.features),
    ...(subclasses.length ? { subclasses } : {}),
    ...(sanitizeSpellPrep(i.spellPrep) ? { spellPrep: sanitizeSpellPrep(i.spellPrep) } : {}),
    ...(trainingList(i.armorTraining) ? { armorTraining: trainingList(i.armorTraining) } : {}),
    ...(trainingList(i.weaponTraining) ? { weaponTraining: trainingList(i.weaponTraining) } : {}),
  };
  const casting = abilityList([i.spellcasting])[0];
  if (casting) {
    out.spellcasting = casting;
    if (i.caster === 'full' || i.caster === 'half' || i.caster === 'pact') out.caster = i.caster;
  }
  return out;
}
