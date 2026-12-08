// 5etools spell files -> SpellDef: the description for reading and the numbers for casting (attack / save / damage / healing / scaling).
import type { Ability, AreaShape, DamagePart, SpellArea, SpellDef, CastingTime } from '@rpg/shared';
import { parseDamageExpr, parseDice } from '@rpg/shared';
import { flattenEntries, stripTags } from './convert';

type J = any;

const ABILITY: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const CONDITIONS = new Set([
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
]);

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const UNIT_HU: Record<string, string> = {
  action: 'akció',
  bonus: 'bónusz cselekvés',
  reaction: 'reakció',
  minute: 'perc',
  hour: 'óra',
  round: 'kör',
  day: 'nap',
};

function castingTime(time: J[] | undefined): { kind: CastingTime; text: string } {
  const t = time?.[0];
  if (!t) return { kind: 'action', text: '1 akció' };
  const unit = String(t.unit ?? 'action');
  const text = `${t.number ?? 1} ${UNIT_HU[unit] ?? unit}${t.condition ? `, ${stripTags(String(t.condition))}` : ''}`;
  const kind: CastingTime = unit === 'action' && (t.number ?? 1) === 1 ? 'action' : unit === 'bonus' ? 'bonus' : unit === 'reaction' ? 'reaction' : 'longer';
  return { kind, text };
}

function rangeText(r: J): string {
  if (!r) return '–';
  const d = r.distance;
  const dist = d?.amount ? `${d.amount} ${d.type === 'feet' ? 'láb' : d.type === 'miles' ? 'mérföld' : d.type}` : '';
  switch (r.type) {
    case 'point':
      return d?.type === 'self' ? 'Önmaga' : d?.type === 'touch' ? 'Érintés' : d?.type === 'sight' ? 'Látótávolság' : dist || 'Különleges';
    case 'radius':
    case 'sphere':
    case 'hemisphere':
      return `Önmaga (${dist} sugarú)`;
    case 'cone':
      return `Önmaga (${dist} kúp)`;
    case 'line':
      return `Önmaga (${dist} vonal)`;
    case 'cube':
      return `Önmaga (${dist} kocka)`;
    case 'special':
      return 'Különleges';
    default:
      return dist || String(r.type);
  }
}

function componentsText(c: J): string {
  if (!c) return '–';
  const out: string[] = [];
  if (c.v) out.push('V');
  if (c.s) out.push('S');
  if (c.m) out.push(`M (${stripTags(typeof c.m === 'string' ? c.m : (c.m.text ?? ''))})`);
  return out.join(', ') || '–';
}

function durationInfo(dur: J[] | undefined): { text: string; concentration: boolean; rounds?: number } {
  const d = dur?.[0];
  if (!d) return { text: 'Azonnali', concentration: false };
  const concentration = !!d.concentration;
  if (d.type === 'instant') return { text: 'Azonnali', concentration };
  if (d.type === 'permanent') return { text: 'Amíg fel nem oldják', concentration };
  if (d.type === 'timed') {
    const amount = d.duration?.amount ?? 1;
    const unit = String(d.duration?.type ?? 'round');
    const rounds = unit === 'round' ? amount : unit === 'minute' ? amount * 10 : undefined;
    return { text: `${concentration ? 'Koncentráció, ' : ''}${amount} ${UNIT_HU[unit] ?? unit}`, concentration, rounds };
  }
  return { text: 'Különleges', concentration };
}

/** Dice in the text: `{@damage 8d6}` and `{@dice 2d8}`, in order of appearance. */
const diceIn = (raw: string, tags: string[] = ['damage', 'dice']): string[] =>
  [...raw.matchAll(new RegExp(`\\{@(?:${tags.join('|')}) ([^}|]+)`, 'g'))]
    .map((m) => m[1].replace(/\s+/g, ''))
    .filter((d) => parseDice(d) || parseDamageExpr(d));

/** Raw (tagged) text of the entries, for finding the numbers before the tags are stripped. */
const rawText = (node: J): string =>
  node == null
    ? ''
    : typeof node === 'string'
      ? node
      : Array.isArray(node)
        ? node.map(rawText).join(' ')
        : rawText(node.entries ?? node.entry ?? node.items ?? '');

const SHAPE_WORDS: Record<string, AreaShape> = {
  sphere: 'sphere',
  cylinder: 'cylinder',
  cube: 'cube',
  square: 'cube',
  cone: 'cone',
  line: 'line',
  emanation: 'emanation',
  radius: 'sphere',
};
const RANGE_SHAPES: Record<string, AreaShape> = {
  cone: 'cone',
  line: 'line',
  cube: 'cube',
  emanation: 'emanation',
  sphere: 'sphere',
  radius: 'sphere',
  hemisphere: 'sphere',
};

/** The area of effect: a self-origin range ("15-foot cone") or a shape named in the text ("20-foot-radius Sphere centered on a point"). */
export function areaOf(range: J, raw: string): SpellArea | undefined {
  const plain = raw.replace(/\{@\w+ ([^}|]*)(?:\|[^}]*)?\}/g, '$1');
  const widthOf = (): number | undefined => {
    const w = /(\d+)-foot-wide/i.exec(plain);
    return w ? Number(w[1]) : undefined;
  };
  const d = range?.distance;
  const feet = d?.type === 'feet' ? Number(d.amount) : NaN;
  const own = RANGE_SHAPES[String(range?.type)];
  if (own && feet > 0) {
    const width = own === 'line' ? (widthOf() ?? 5) : undefined;
    return { shape: own, size: feet, ...(width ? { width } : {}), origin: 'self' };
  }
  // the shape word in the text, with the size just before it
  const m = /(\d+)-foot(?:-radius)?(?:,? (?:\d+-foot-(?:tall|high|wide|long|radius)),?)* (Sphere|Cylinder|Cube|Cone|Line|Emanation|square)\b/i.exec(plain);
  if (!m) return undefined;
  const shape = SHAPE_WORDS[m[2].toLowerCase()];
  const window = plain.slice(Math.max(0, m.index - 40), m.index + m[0].length);
  let size = Number(m[1]);
  if (shape === 'sphere' || shape === 'cylinder') {
    const radius = [...window.matchAll(/(\d+)-foot-radius/gi)].pop();
    if (radius) size = Number(radius[1]);
    else if (shape === 'sphere' && !/-radius/i.test(m[0])) size = Math.max(5, Math.round(size / 2)); // "30-foot sphere" = diameter
  } else if (shape === 'line') {
    const len = /(\d+)-foot-long/i.exec(window);
    if (len) size = Number(len[1]);
  }
  if (!(size > 0)) return undefined;
  const self = d?.type === 'self' || shape === 'emanation' || (d?.type !== 'feet' && d?.type !== 'miles');
  const width = shape === 'line' ? (widthOf() ?? 5) : undefined;
  return { shape, size, ...(width ? { width } : {}), origin: self ? 'self' : 'point' };
}

export function convertSpell(s: J, sources: string[]): SpellDef | null {
  if (!s?.name || typeof s.level !== 'number') return null;
  const raw = rawText(s.entries);
  const higherRaw = rawText(s.entriesHigherLevel);
  const ct = castingTime(s.time);
  const dur = durationInfo(s.duration);
  const text = flattenEntries(s.entries);
  const higher = s.entriesHigherLevel ? flattenEntries(s.entriesHigherLevel) : undefined;

  const out: SpellDef = {
    id: sources[0]?.toLowerCase() === String(s.source).toLowerCase() ? slug(s.name) : `${slug(s.name)}-${String(s.source).toLowerCase()}`,
    name: s.name,
    source: s.source,
    level: s.level,
    school: String(s.school ?? ''),
    castingTime: ct.kind,
    castingText: ct.text,
    range: rangeText(s.range),
    components: componentsText(s.components),
    duration: dur.text,
    concentration: dur.concentration,
    ritual: !!s.meta?.ritual,
    text: text.length > 2500 ? text.slice(0, 2499) + '…' : text,
    ...(higher ? { higher: higher.slice(0, 800) } : {}),
  };

  if (Array.isArray(s.spellAttack) && s.spellAttack.length) out.attack = s.spellAttack[0] === 'M' ? 'melee' : 'ranged';
  const saveName = Array.isArray(s.savingThrow) ? ABILITY[String(s.savingThrow[0]).toLowerCase()] : undefined;
  if (saveName) out.save = { ability: saveName, half: /half as much damage|half the damage|half damage/i.test(text) };

  // damage: the first dice of the text, one per damage type the spell inflicts
  const types: string[] = Array.isArray(s.damageInflict) ? s.damageInflict : [];
  const damageDice = diceIn(raw, ['damage']);
  if (types.length && damageDice.length) {
    const parts: DamagePart[] = [];
    types.slice(0, Math.min(types.length, damageDice.length, 3)).forEach((type, i) => {
      const p = parseDamageExpr(damageDice[i], type);
      if (p) parts.push(p);
    });
    if (parts.length) out.damage = parts;
  }

  // healing: "regains hit points equal to 2d8 + your spellcasting modifier"
  if (!out.damage) {
    const heal = /(?:regain|restore)[^.]{0,80}?(?:hit points)[^.]{0,60}?\{@(?:dice|damage) ([^}|]+)/i.exec(raw);
    if (heal) out.heal = { dice: heal[1].replace(/\s+/g, ''), addMod: /spellcasting (ability )?modifier/i.test(raw) };
  }

  // scaling: a higher slot adds dice ("{@scaledamage 8d6|3-9|1d6}" or "increases by {@damage 1d8}"), a cantrip grows with the level
  const scale = /\{@scaledamage [^|}]+\|[^|}]+\|([^}|]+)/.exec(higherRaw) ?? /\{@scaledice [^|}]+\|[^|}]+\|([^}|]+)/.exec(higherRaw);
  const bump = scale?.[1] ?? diceIn(higherRaw)[0];
  if (s.level > 0 && bump && (out.damage || out.heal)) out.higherDice = bump.replace(/\s+/g, '');
  if (s.level === 0 && s.scalingLevelDice) {
    const table = (Array.isArray(s.scalingLevelDice) ? s.scalingLevelDice[0] : s.scalingLevelDice)?.scaling;
    if (table && typeof table === 'object')
      out.cantripDice = Object.fromEntries(Object.entries<string>(table).map(([lv, d]) => [Number(lv), String(d).replace(/\s+/g, '')]));
  }

  const conditions: string[] = (Array.isArray(s.conditionInflict) ? s.conditionInflict : [])
    .map((c: string) => String(c).toLowerCase())
    .filter((c: string) => CONDITIONS.has(c));
  if (conditions.length) {
    out.conditions = conditions;
    if (dur.rounds) out.conditionRounds = Math.min(99, dur.rounds);
  }
  const area = areaOf(s.range, raw);
  if (area) out.area = area;
  // an area that stays and hurts at the start of a turn / on entering, for a duration measured in rounds or minutes
  if (
    area &&
    out.damage &&
    dur.rounds &&
    /(?:starts?|ends?)\s+(?:its|their|his|her)\s+turn\s+(?:there|in the area|within)|enters\s+the\s+area\s+for\s+the\s+first\s+time\s+on\s+a\s+turn|at the start of each of your turns/i.test(
      text,
    )
  ) {
    out.persistent = true;
    out.zoneRounds = Math.min(99, dur.rounds);
  }
  return out;
}

export function convertSpells(files: J[], sources: string[]): SpellDef[] {
  const wanted = new Set(sources.map((x) => x.toLowerCase()));
  const out: SpellDef[] = [];
  for (const f of files)
    for (const s of f.spell ?? []) {
      if (!wanted.has(String(s.source).toLowerCase())) continue;
      const d = convertSpell(s, sources);
      if (d) out.push(d);
    }
  return out;
}

/**
 * 5e.tools keeps the class lists of the spells apart from the spells, in data/generated/gendata-spell-source-lookup.json: spell source →
 * spell name → class book → class. A book may put a spell of another book on its class's list (the WoW book puts XPHB spells on the Priest
 * list); all of them count. Only the classes proper: the optional expanded lists (classVariant) are left out.
 */
export type SpellClassLookup = Record<string, Record<string, { class?: Record<string, Record<string, unknown>> }>>;

export function spellClasses(lookup: SpellClassLookup, source: string, name: string): string[] | undefined {
  const entry = lookup[source.toLowerCase()]?.[name.toLowerCase()];
  const names = [...new Set(Object.values(entry?.class ?? {}).flatMap((byClass) => Object.keys(byClass)))].sort();
  return names.length ? names : undefined;
}

/** Puts the class lists onto converted spells; a spell the lookup does not know keeps what it had. Returns how many got a list. */
export function addSpellClasses(spells: SpellDef[], lookup: SpellClassLookup): number {
  let n = 0;
  for (const s of spells) {
    const classes = spellClasses(lookup, s.source, s.name);
    if (classes) {
      s.classes = classes;
      n++;
    }
  }
  return n;
}
