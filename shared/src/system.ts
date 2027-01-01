// A rule system described as data (the `system` block of a rules module whose engine is "generic"): what is on the sheet, what is counted
// from it, the tracks that are lost and healed (hit points, mana ...), and what a creature can do. The generic engine
// (server/src/rules/generic.ts) and its panels (client/src/rules/generic) run it; nothing here knows any one game.
import { evalFormula, formulaNames, FormulaError } from './formula';

/** Something typed on the sheet. */
export interface SystemField {
  id: string;
  name: string;
  type: 'number' | 'text';
  /** The heading it stands under on the sheet. */
  group: string;
  min: number;
  max: number;
  default: number;
}

/** Something counted from the fields, the derived values before it and the carried item (`item.<column>`). */
export interface SystemDerived {
  id: string;
  name: string;
  formula: string;
}

/** What is lost and healed. The main track is the token's hit points: the bar on the map; at 0 the creature is down. */
export interface SystemTrack {
  id: string;
  name: string;
  short: string;
  color: string;
  max: string;
  main?: boolean;
  /** What does not fit in this track is lost from that one. */
  overflow?: string;
  /** At 0 the creature is dead. */
  deadly?: boolean;
}

export interface SystemColumn {
  id: string;
  name: string;
  type: 'number' | 'dice';
  default: number | string;
}

/** A list on the sheet (weapons); an action may be done with one of its rows. */
export interface SystemList {
  id: string;
  name: string;
  columns: SystemColumn[];
  /** The rows a new sheet starts with. */
  start: SystemItem[];
}

export interface SystemItem {
  id: string;
  name: string;
  [column: string]: string | number;
}

export interface SystemOutcome {
  name: string;
  /** The first outcome whose condition holds is what happens (`margin`, `roll` and the names of the action are known); absent: always. */
  when?: string;
  hit: boolean;
  /** What the target loses. `spill: false`: what the track cannot take is not passed on to its overflow. */
  effects: { track: string; amount: string; spill?: boolean }[];
}

/** An action against another creature: the dice plus `bonus` against the target's `against`; the difference is the `margin`. */
export interface SystemAction {
  id: string;
  name: string;
  list?: string;
  dice: string;
  bonus: string;
  against: string;
  /** Dice ("1d6"), or the dice column of the item ("item.sebzes"). */
  damage?: string;
  /** In the units of the map's scale. */
  range: string;
  /** How many times in a turn. */
  perTurn: string;
  /** What to call the bonus in the log ("TÉ"). */
  label: string;
  /** Counted after the dice: `damage` is known here, and the outcomes can use them. */
  values: SystemDerived[];
  outcomes: SystemOutcome[];
}

export interface SystemDef {
  fields: SystemField[];
  derived: SystemDerived[];
  tracks: SystemTrack[];
  lists: SystemList[];
  actions: SystemAction[];
  initiative: { dice: string; bonus: string };
  /** Movement in a turn, in the units of the map's scale. */
  speed: string;
  /** The fields that tell in a word who a character is (lists, party cards). */
  summary: string[];
}

export class SystemError extends Error {}

// ---------- dice ----------

export interface DiceSpec {
  count: number;
  sides: number;
  plus: number;
}

const DICE = /^(\d{0,2})d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/i;

/** "2d6+3" taken apart; null when it is not one of the table's dice. */
export function readDice(v: unknown): DiceSpec | null {
  const m = typeof v === 'string' ? DICE.exec(v.replace(/\s+/g, '').replace(/k/gi, 'd')) : null;
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  return count >= 1 && count <= 20 ? { count, sides: Number(m[2]), plus: Number(m[3] ?? 0) } : null;
}

export const diceText = (d: DiceSpec): string => `${d.count}d${d.sides}${d.plus ? (d.plus > 0 ? `+${d.plus}` : d.plus) : ''}`;

// ---------- validation ----------

const ID = /^[a-z_][a-z0-9_]{0,29}$/;
/** Names of the formulas themselves: no field, value or track may take them. */
export const RESERVED = new Set(['item', 'target', 'roll', 'margin', 'damage', 'mod', 'and', 'or', 'not', '__proto__', 'constructor']);
export const ITEM_RESERVED = new Set(['id', 'name', '__proto__', 'constructor']);

const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new SystemError(`${what}: objektum kell`);
  return v as Record<string, unknown>;
};
const arr = (v: unknown, what: string, max: number): unknown[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new SystemError(`${what}: lista kell`);
  if (v.length > max) throw new SystemError(`${what}: legfeljebb ${max} elem lehet`);
  return v;
};
const txt = (v: unknown, what: string, max = 60): string => {
  if (typeof v !== 'string' || !v.trim()) throw new SystemError(`${what}: kötelező szöveg`);
  return v.trim().slice(0, max);
};
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Check the `system` block of a manifest and return it cleaned. Every formula is parsed and may only read what is counted before it. */
export function validateSystem(raw: unknown): SystemDef {
  const r = obj(raw, 'system');
  const taken = new Set<string>();
  const newId = (v: unknown, what: string): string => {
    const id = txt(v, `${what}.id`, 30);
    if (!ID.test(id) || RESERVED.has(id)) throw new SystemError(`${what}: rossz azonosító (${id}): kisbetű, szám és _ lehet`);
    if (taken.has(id)) throw new SystemError(`${what}: kétszer szerepel az azonosító: ${id}`);
    taken.add(id);
    return id;
  };
  const formula = (v: unknown, known: Set<string>, what: string): string => {
    const src = typeof v === 'number' ? String(v) : txt(v, what, 1000);
    try {
      const unknown = formulaNames(src).filter((n) => !known.has(n));
      if (unknown.length) throw new FormulaError(`itt nem ismert név: ${unknown.join(', ')}`);
    } catch (e) {
      if (e instanceof FormulaError) throw new SystemError(`${what}: ${e.message}`);
      throw e;
    }
    return src;
  };

  const fields = arr(r.fields, 'fields', 80).map((f, i): SystemField => {
    const o = obj(f, `fields[${i}]`);
    const type = o.type === 'text' ? 'text' : 'number';
    const min = num(o.min, 0);
    const max = Math.max(min, num(o.max, 999));
    return {
      id: newId(o.id, `fields[${i}]`),
      name: txt(o.name, `fields[${i}].name`),
      type,
      group: txt(o.group ?? 'Adatok', `fields[${i}].group`),
      min,
      max,
      default: Math.min(max, Math.max(min, num(o.default, 0))),
    };
  });

  const lists = arr(r.lists, 'lists', 6).map((l, i): SystemList => {
    const what = `lists[${i}]`;
    const o = obj(l, what);
    const seen = new Set<string>();
    const columns = arr(o.columns, `${what}.columns`, 12).map((c, k): SystemColumn => {
      const co = obj(c, `${what}.columns[${k}]`);
      const id = txt(co.id, `${what}.columns[${k}].id`, 30);
      if (!ID.test(id) || ITEM_RESERVED.has(id) || seen.has(id)) throw new SystemError(`${what}.columns[${k}]: rossz vagy ismétlődő azonosító (${id})`);
      seen.add(id);
      const type = co.type === 'dice' ? 'dice' : 'number';
      if (type === 'dice' && !readDice(co.default)) throw new SystemError(`${what}.columns[${k}]: az alapérték kocka kell legyen (1d6)`);
      return { id, name: txt(co.name, `${what}.columns[${k}].name`), type, default: type === 'dice' ? String(co.default) : num(co.default, 0) };
    });
    const list: SystemList = { id: newId(o.id, what), name: txt(o.name, `${what}.name`), columns, start: [] };
    list.start = cleanItems(list, arr(o.start, `${what}.start`, 10));
    return list;
  });

  const base = new Set(fields.filter((f) => f.type === 'number').map((f) => f.id));
  // the columns of every list can be read: without an item in hand they are 0
  const itemNames = lists.flatMap((l) => l.columns.filter((c) => c.type === 'number').map((c) => `item.${c.id}`));
  const known = new Set([...base, ...itemNames]);
  const derived = arr(r.derived, 'derived', 60).map((d, i): SystemDerived => {
    const o = obj(d, `derived[${i}]`);
    const out = {
      id: newId(o.id, `derived[${i}]`),
      name: txt(o.name, `derived[${i}].name`),
      formula: formula(o.formula, known, `derived[${i}] (${String(o.id)})`),
    };
    known.add(out.id);
    return out;
  });

  const tracks = arr(r.tracks, 'tracks', 8).map((t, i): SystemTrack => {
    const o = obj(t, `tracks[${i}]`);
    const id = newId(o.id, `tracks[${i}]`);
    return {
      id,
      name: txt(o.name, `tracks[${i}].name`),
      short: txt(o.short ?? o.name, `tracks[${i}].short`, 8),
      color: typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : '#5cb85c',
      max: formula(o.max, known, `tracks[${i}] (${id})`),
      ...(o.main === true ? { main: true } : {}),
      ...(o.deadly === true ? { deadly: true } : {}),
      ...(o.overflow !== undefined ? { overflow: txt(o.overflow, `tracks[${i}].overflow`) } : {}),
    };
  });
  if (tracks.filter((t) => t.main).length !== 1) throw new SystemError('tracks: pontosan egy fő sáv kell ("main": true)');
  for (const t of tracks) {
    // the chain of overflows ends somewhere
    const seen = new Set([t.id]);
    for (let next = t.overflow; next; next = tracks.find((x) => x.id === next)!.overflow) {
      if (!tracks.some((x) => x.id === next)) throw new SystemError(`tracks (${t.id}): nincs ilyen sáv: ${next}`);
      if (seen.has(next)) throw new SystemError(`tracks (${t.id}): körbe érő túlcsordulás`);
      seen.add(next);
    }
  }

  const all = [...known];
  const actions = arr(r.actions, 'actions', 20).map((a, i): SystemAction => {
    const what = `actions[${i}]`;
    const o = obj(a, what);
    const list = o.list === undefined ? undefined : lists.find((l) => l.id === o.list);
    if (o.list !== undefined && !list) throw new SystemError(`${what}: nincs ilyen lista: ${String(o.list)}`);
    const mine = new Set([...all, 'mod']);
    const theirs = new Set(all);
    const after = new Set([...mine, ...all.map((n) => `target.${n}`), 'roll', 'margin']);
    let damage: string | undefined;
    if (o.damage !== undefined) {
      damage = txt(o.damage, `${what}.damage`);
      const column = damage.startsWith('item.') ? list?.columns.find((c) => c.type === 'dice' && c.id === damage!.slice(5)) : undefined;
      if (!column && !readDice(damage)) throw new SystemError(`${what}.damage: kocka (1d6) vagy a lista kocka-oszlopa (item.…) kell`);
      after.add('damage');
    }
    if (!readDice(o.dice)) throw new SystemError(`${what}.dice: kocka kell (1d20)`);
    const values = arr(o.values, `${what}.values`, 20).map((v, k): SystemDerived => {
      const vo = obj(v, `${what}.values[${k}]`);
      const id = txt(vo.id, `${what}.values[${k}].id`, 30);
      if (!ID.test(id) || after.has(id) || RESERVED.has(id)) throw new SystemError(`${what}.values[${k}]: rossz vagy foglalt azonosító (${id})`);
      const out = { id, name: txt(vo.name ?? id, `${what}.values[${k}].name`), formula: formula(vo.formula, after, `${what}.values[${k}] (${id})`) };
      after.add(id);
      return out;
    });
    const outcomes = arr(o.outcomes, `${what}.outcomes`, 10).map((x, k): SystemOutcome => {
      const ow = `${what}.outcomes[${k}]`;
      const oo = obj(x, ow);
      return {
        name: txt(oo.name, `${ow}.name`),
        ...(oo.when !== undefined ? { when: formula(oo.when, after, `${ow}.when`) } : {}),
        hit: oo.hit === true,
        effects: arr(oo.effects, `${ow}.effects`, 6).map((e, j) => {
          const eo = obj(e, `${ow}.effects[${j}]`);
          const track = txt(eo.track, `${ow}.effects[${j}].track`);
          if (!tracks.some((t) => t.id === track)) throw new SystemError(`${ow}.effects[${j}]: nincs ilyen sáv: ${track}`);
          return { track, amount: formula(eo.amount, after, `${ow}.effects[${j}].amount`), ...(eo.spill === false ? { spill: false } : {}) };
        }),
      };
    });
    if (!outcomes.length) throw new SystemError(`${what}: legalább egy kimenetel kell`);
    return {
      id: newId(o.id, what),
      name: txt(o.name, `${what}.name`),
      ...(list ? { list: list.id } : {}),
      dice: String(o.dice),
      bonus: formula(o.bonus, mine, `${what}.bonus`),
      against: formula(o.against, theirs, `${what}.against`),
      ...(damage ? { damage } : {}),
      range: formula(o.range ?? 5, mine, `${what}.range`),
      perTurn: formula(o.perTurn ?? 1, mine, `${what}.perTurn`),
      label: txt(o.label ?? 'bónusz', `${what}.label`, 20),
      values,
      outcomes,
    };
  });

  const init = obj(r.initiative, 'initiative');
  if (!readDice(init.dice)) throw new SystemError('initiative.dice: kocka kell (1d10)');
  return {
    fields,
    derived,
    tracks,
    lists,
    actions,
    initiative: { dice: String(init.dice), bonus: formula(init.bonus ?? 0, known, 'initiative.bonus') },
    speed: formula(r.speed ?? 30, known, 'speed'),
    summary: arr(r.summary, 'summary', 5).map((s) => {
      if (!fields.some((f) => f.id === s)) throw new SystemError(`summary: nincs ilyen mező: ${String(s)}`);
      return s as string;
    }),
  };
}

// ---------- the sheet ----------

/** What a creature of such a system is: the `ext` of its character sheet, and `ext.sheet` of its token. */
export interface SystemSheet {
  values: Record<string, number | string>;
  items: Record<string, SystemItem[]>;
}

const MAX_ITEMS = 20;
const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

export function cleanItems(list: SystemList, raw: unknown): SystemItem[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_ITEMS).flatMap((x, i) => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    let id = typeof o.id === 'string' && /^[a-z0-9-]{1,20}$/i.test(o.id) ? o.id : `i${i}`;
    while (seen.has(id)) id = `${id.slice(0, 17)}-${i}`;
    seen.add(id);
    const item: SystemItem = { id, name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : 'Névtelen' };
    for (const c of list.columns) {
      if (c.type === 'dice') {
        const d = readDice(o[c.id]);
        item[c.id] = d ? diceText(d) : c.default;
      } else item[c.id] = clamp(num(o[c.id], c.default as number), -999, 999);
    }
    return [item];
  });
}

/** A sheet as it came over the wire, cleaned: only the system's own fields within their limits; what is missing gets its default. */
export function cleanSheet(def: SystemDef, raw: unknown): SystemSheet {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SystemSheet>;
  const values = (r.values && typeof r.values === 'object' ? r.values : {}) as Record<string, unknown>;
  const items = (r.items && typeof r.items === 'object' ? r.items : {}) as Record<string, unknown>;
  return {
    values: Object.fromEntries(
      def.fields.map((f) => {
        const v = values[f.id];
        if (f.type === 'text') return [f.id, typeof v === 'string' ? v.slice(0, 60) : ''];
        return [f.id, Math.round(clamp(num(v, f.default), f.min, f.max))];
      }),
    ),
    items: Object.fromEntries(def.lists.map((l) => [l.id, Array.isArray(items[l.id]) ? cleanItems(l, items[l.id]) : l.start])),
  };
}

/**
 * A sheet kept where its system is not at hand (an enemy of a saved map): only its shape and size are checked, `cleanSheet` does the rest
 * when a table takes it. Undefined when there is nothing in it.
 */
export function looseSheet(raw: unknown): SystemSheet | undefined {
  const entries = (x: unknown, limit: number) => Object.entries(x && typeof x === 'object' && !Array.isArray(x) ? x : {}).slice(0, limit);
  const plain = (x: unknown): Record<string, number | string> =>
    Object.fromEntries(
      entries(x, 100).flatMap(([k, v]): [string, number | string][] =>
        k.length > 40 ? [] : typeof v === 'string' ? [[k, v.slice(0, 60)]] : Number.isFinite(v) ? [[k, v as number]] : [],
      ),
    );
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SystemSheet>;
  const values = plain(r.values);
  const items = Object.fromEntries(
    entries(r.items, 20).flatMap(([k, v]) => (k.length <= 40 && Array.isArray(v) ? [[k, v.slice(0, MAX_ITEMS).map((i) => plain(i) as SystemItem)]] : [])),
  );
  return Object.keys(values).length || Object.keys(items).length ? { values, items } : undefined;
}

/** Every number of a creature by name: its fields and what is counted from them, with `item` in hand (its columns are `item.<id>`). */
export function sheetNumbers(def: SystemDef, sheet: SystemSheet, item?: SystemItem): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const f of def.fields) if (f.type === 'number') scope[f.id] = num(sheet.values[f.id], f.default);
  if (item) for (const [k, v] of Object.entries(item)) if (typeof v === 'number') scope[`item.${k}`] = v;
  for (const d of def.derived) scope[d.id] = evalFormula(d.formula, scope);
  return scope;
}

export const trackMax = (track: SystemTrack, numbers: Record<string, number>): number => clamp(Math.round(evalFormula(track.max, numbers)), 0, 9999);

export const mainTrack = (def: SystemDef): SystemTrack => def.tracks.find((t) => t.main)!;

/** The item a creature defends with: the one it chose to hold, else the first of the first list. */
export function heldItem(def: SystemDef, sheet: SystemSheet, heldId?: unknown): SystemItem | undefined {
  const all = def.lists.flatMap((l) => sheet.items[l.id] ?? []);
  return all.find((i) => i.id === heldId) ?? all[0];
}

/** What the fields tell of a character in a line ("Elf · Harcos · 3"); empty when nothing is filled in. */
export function sheetSummary(def: SystemDef, ext: unknown): string {
  const sheet = cleanSheet(def, ext);
  return def.summary
    .map((id) => {
      const f = def.fields.find((x) => x.id === id)!;
      const v = sheet.values[id];
      return f.type === 'number' ? `${f.name}: ${v}` : v;
    })
    .filter(Boolean)
    .join(' · ');
}

/** The token's data as the engine keeps it in `ext`: the sheet, what is left of the tracks (the main one is the token's hp), what is held. */
export interface SystemTokenExt {
  sheet?: SystemSheet;
  tracks?: Record<string, number>;
  held?: string;
  used?: Record<string, number>;
}

export interface TrackState {
  track: SystemTrack;
  value: number;
  max: number;
}

/** The tracks of a token as they stand; the main one is its hit points. */
export function tokenTracks(def: SystemDef, t: { hp?: number; maxHp?: number; ext?: Record<string, unknown> }): TrackState[] {
  const ext = (t.ext ?? {}) as SystemTokenExt;
  const numbers = sheetNumbers(def, cleanSheet(def, ext.sheet));
  return def.tracks.map((track) => {
    if (track.main) return { track, value: t.hp ?? 0, max: t.maxHp ?? 0 };
    const max = trackMax(track, numbers);
    return { track, max, value: clamp(num(ext.tracks?.[track.id], max), 0, max) };
  });
}

// ---------- an action ----------

export interface ActionResult {
  /** What was added to the dice (the situation included). */
  bonus: number;
  total: number;
  outcome?: SystemOutcome;
  /** What the target loses, before its tracks are looked at. */
  losses: { track: string; amount: number; spill: boolean }[];
}

/** The dice an action's damage is rolled with (null: it has none): its own, or the ones of the item in hand. */
export const damageDice = (action: SystemAction, item?: SystemItem): DiceSpec | null =>
  readDice(action.damage?.startsWith('item.') ? item?.[action.damage.slice(5)] : action.damage);

/**
 * What comes of an action once the dice are thrown: the table (generic engine) and the trial of the rules editor count it the same way.
 * `mine` and `theirs` are the numbers of the two creatures, `mod` is what the situation gives, `damage` the damage thrown (if any).
 */
export function resolveAction(
  action: SystemAction,
  mine: Record<string, number>,
  theirs: Record<string, number>,
  thrown: { roll: number; damage?: number; mod: number },
): ActionResult {
  const scope: Record<string, number> = { ...mine, mod: thrown.mod, roll: thrown.roll };
  const bonus = evalFormula(action.bonus, scope) + thrown.mod;
  const total = thrown.roll + bonus;
  scope.margin = total - evalFormula(action.against, theirs);
  for (const [k, v] of Object.entries(theirs)) scope[`target.${k}`] = v; // the target's own item is `target.item.x`: not a name of the formulas
  if (thrown.damage !== undefined) scope.damage = thrown.damage;
  for (const v of action.values) scope[v.id] = evalFormula(v.formula, scope);
  const outcome = action.outcomes.find((o) => !o.when || evalFormula(o.when, scope));
  return {
    bonus,
    total,
    ...(outcome ? { outcome } : {}),
    losses: (outcome?.effects ?? []).map((e) => ({
      track: e.track,
      amount: Math.max(0, Math.round(evalFormula(e.amount, scope))),
      spill: e.spill !== false,
    })),
  };
}
