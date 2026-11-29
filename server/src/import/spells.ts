// 5etools spell files -> SpellDef: the description for reading and the numbers for casting (attack / save / damage / healing / scaling).
import type { Ability, DamagePart, SpellDef, CastingTime } from '@rpg/shared';
import { parseDamageExpr, parseDice } from '@rpg/shared';
import { flattenEntries, stripTags } from './convert';

type J = any;

const ABILITY: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const CONDITIONS = new Set(['blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious']);

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const UNIT_HU: Record<string, string> = { action: 'akció', bonus: 'bónusz cselekvés', reaction: 'reakció', minute: 'perc', hour: 'óra', round: 'kör', day: 'nap' };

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
  [...raw.matchAll(new RegExp(`\\{@(?:${tags.join('|')}) ([^}|]+)`, 'g'))].map((m) => m[1].replace(/\s+/g, '')).filter((d) => parseDice(d) || parseDamageExpr(d));

/** Raw (tagged) text of the entries, for finding the numbers before the tags are stripped. */
const rawText = (node: J): string =>
  node == null ? '' : typeof node === 'string' ? node : Array.isArray(node) ? node.map(rawText).join(' ') : rawText(node.entries ?? node.entry ?? node.items ?? '');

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
    if (table && typeof table === 'object') out.cantripDice = Object.fromEntries(Object.entries<string>(table).map(([lv, d]) => [Number(lv), String(d).replace(/\s+/g, '')]));
  }

  const conditions: string[] = (Array.isArray(s.conditionInflict) ? s.conditionInflict : []).map((c: string) => String(c).toLowerCase()).filter((c: string) => CONDITIONS.has(c));
  if (conditions.length) {
    out.conditions = conditions;
    if (dur.rounds) out.conditionRounds = Math.min(99, dur.rounds);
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
