// A rule system while it is being put together in the rules editor: what a new one starts with, the ids behind the names people give, what is
// still wrong with it, and the trial of an action (how often each outcome comes).
import { GENERIC_ENGINE, ModuleError, validateModule, type RulesModule } from './modules';
import {
  ITEM_RESERVED,
  RESERVED,
  damageDice,
  readDice,
  resolveAction,
  sheetNumbers,
  type DiceSpec,
  type SystemAction,
  type SystemDef,
  type SystemItem,
  type SystemSheet,
} from './system';
import { formulaProblem, namesAt, type FormulaPlace } from './systemText';

/** A rules module of the generic engine. */
export type RuleSystem = RulesModule & { system: SystemDef };

/** What the server tells the rules editor of a system made in it. */
export interface SavedSystem {
  module: RuleSystem;
  /** Goes up with every save: an older copy cannot overwrite a newer one. */
  rev: number;
  by?: string;
  updatedAt: number;
  /** Where it is played: such a system cannot be deleted. */
  uses: { adventures: number; characters: number; worlds: string[] };
}

export const isRuleSystem = (m: { kind: string; engine?: string; system?: SystemDef } | undefined): m is RuleSystem =>
  m?.kind === 'rules' && m.engine === GENERIC_ENGINE && !!m.system;

/** An id made of a name ("Célzó érték" is celzo_ertek), different from the ones in `taken`. */
export function systemId(name: string, taken: Iterable<string>, reserved: Set<string> = RESERVED): string {
  const used = new Set(taken);
  let base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  if (!/^[a-z]/.test(base)) base = base ? `x_${base}` : 'ertek';
  let id = base;
  for (let n = 2; used.has(id) || reserved.has(id); n++) id = `${base}_${n}`;
  return id;
}
/** The id of a column: only its own list counts, and a column of the same name in another list is the same value for the formulas. */
export const columnId = (name: string, taken: Iterable<string>): string => systemId(name, taken, ITEM_RESERVED);

/** Every id of a system that must not come twice. */
export const systemIds = (d: SystemDef): string[] => [
  ...[...d.fields, ...d.lists, ...d.derived, ...d.tracks, ...d.actions].map((x) => x.id),
  ...d.actions.flatMap((a) => a.values.map((v) => v.id)),
];

/** What a new system starts with: small, but it can be played as it is. */
export const starterSystem = (): Omit<RuleSystem, 'id' | 'name' | 'description'> => ({
  kind: 'rules',
  engine: GENERIC_ENGINE,
  hexFeet: 5,
  initiativeDie: 20,
  conditions: [
    { id: 'prone', name: 'Földön fekvő', short: 'Fö', icon: '⬇️' },
    { id: 'stunned', name: 'Kábult', short: 'Kb', icon: '💫' },
  ],
  system: {
    fields: [
      { id: 'foglalkozas', name: 'Foglalkozás', type: 'text', group: 'Karakter', min: 0, max: 999, default: 0 },
      { id: 'ero', name: 'Erő', type: 'number', group: 'Tulajdonságok', min: 0, max: 20, default: 3 },
      { id: 'ugyesseg', name: 'Ügyesség', type: 'number', group: 'Tulajdonságok', min: 0, max: 20, default: 3 },
      { id: 'kitartas', name: 'Kitartás', type: 'number', group: 'Tulajdonságok', min: 0, max: 20, default: 3 },
      { id: 'pancel', name: 'Páncél', type: 'number', group: 'Védelem', min: 0, max: 20, default: 0 },
    ],
    derived: [
      { id: 'tamado_ertek', name: 'Támadó érték', formula: 'ero + item.pontossag' },
      { id: 'vedo_ertek', name: 'Védő érték', formula: '10 + ugyesseg' },
    ],
    tracks: [{ id: 'eletero', name: 'Életerő', short: 'Ép', color: '#5cb85c', max: '10 + kitartas * 2', main: true, deadly: true }],
    lists: [
      {
        id: 'fegyverek',
        name: 'Fegyverek',
        columns: [
          { id: 'pontossag', name: 'Pontosság', type: 'number', default: 0 },
          { id: 'sebzes', name: 'Sebzés', type: 'dice', default: '1d6' },
          { id: 'tav', name: 'Táv (láb)', type: 'number', default: 5 },
        ],
        start: [{ id: 'kard', name: 'Kard', pontossag: 1, sebzes: '1d8', tav: 5 }],
      },
    ],
    actions: [
      {
        id: 'tamadas',
        name: 'Támadás',
        list: 'fegyverek',
        label: 'Támadó érték',
        dice: '1d20',
        bonus: 'tamado_ertek',
        against: 'vedo_ertek',
        damage: 'item.sebzes',
        range: 'item.tav',
        perTurn: '1',
        values: [{ id: 'seb', name: 'Seb', formula: 'max(0, damage + ero - target.pancel)' }],
        outcomes: [
          { name: 'találat', when: 'margin >= 0', hit: true, effects: [{ track: 'eletero', amount: 'seb' }] },
          { name: 'mellé', hit: false, effects: [] },
        ],
      },
    ],
    initiative: { dice: '1d20', bonus: 'ugyesseg' },
    speed: '30',
    summary: ['foglalkozas'],
  },
});

// ---------- what is wrong ----------

export type SystemPage = 'basics' | 'sheet' | 'derived' | 'tracks' | 'lists' | 'actions' | 'states';

export interface SystemProblem {
  page: SystemPage;
  text: string;
}

/** Everything that keeps a system from being saved, each with the page of the editor where it can be mended. */
export function systemProblems(m: RuleSystem): SystemProblem[] {
  const d = m.system;
  const out: SystemProblem[] = [];
  const say = (page: SystemPage, text: string) => void out.push({ page, text });
  const named = (page: SystemPage, what: string, list: { name: string }[]) => {
    if (list.some((x) => !x.name.trim())) say(page, `${what}: hiányzik egy név.`);
  };
  const formula = (page: SystemPage, what: string, src: string, place: FormulaPlace) => {
    const problem = formulaProblem(src, namesAt(d, place));
    if (problem) say(page, `${what}: ${problem}`);
  };
  const dice = (page: SystemPage, what: string, src: unknown) => {
    if (!readDice(src)) say(page, `${what}: ez nem dobható kocka (például 1d20 vagy 2d6+1).`);
  };

  named('basics', 'A rendszer', [m]);
  dice('basics', 'Kezdeményezés', d.initiative.dice);
  formula('basics', 'Kezdeményezés', d.initiative.bonus, { at: 'sheet' });
  formula('basics', 'Mozgás', d.speed, { at: 'sheet' });

  named('sheet', 'Mezők', d.fields);
  if (d.fields.some((f) => !f.group.trim())) say('sheet', 'Mezők: hiányzik egy csoport neve.');
  for (const f of d.fields) if (f.type === 'number' && f.min > f.max) say('sheet', `${f.name}: a legkisebb érték nagyobb a legnagyobbnál.`);

  named('derived', 'Számolt értékek', d.derived);
  d.derived.forEach((x, index) => formula('derived', x.name, x.formula, { at: 'derived', index }));

  named('tracks', 'Sávok', d.tracks);
  if (!d.tracks.length) say('tracks', 'Legalább egy sáv kell: ez az, ami harcban fogy.');
  else if (d.tracks.filter((t) => t.main).length !== 1) say('tracks', 'Pontosan egy sáv legyen a fő sáv (ez látszik a térképen).');
  for (const t of d.tracks) {
    formula('tracks', t.name, t.max, { at: 'sheet' });
    if (!t.short.trim()) say('tracks', `${t.name}: hiányzik a rövid neve.`);
    const seen = new Set<string>();
    let next: string | undefined = t.id;
    while (next && !seen.has(next)) {
      seen.add(next);
      const at: string = next;
      next = d.tracks.find((x) => x.id === at)?.overflow;
      if (next && !d.tracks.some((x) => x.id === next)) {
        say('tracks', `${t.name}: nincs meg a sáv, amelyikre a felesleg átmegy.`);
        next = undefined;
      }
    }
    if (next) say('tracks', `${t.name}: a felesleg körbe-körbe járna a sávok között.`);
  }

  named('lists', 'Felszerelés', d.lists);
  for (const l of d.lists) {
    named('lists', l.name, l.columns);
    for (const c of l.columns) if (c.type === 'dice') dice('lists', `${l.name}, ${c.name}`, c.default);
  }

  named('actions', 'Akciók', d.actions);
  d.actions.forEach((a, action) => {
    dice('actions', `${a.name}, dobás`, a.dice);
    formula('actions', `${a.name}, amit hozzáadsz`, a.bonus, { at: 'mine' });
    formula('actions', `${a.name}, ami ellen dobsz`, a.against, { at: 'theirs' });
    formula('actions', `${a.name}, hatótáv`, a.range, { at: 'mine' });
    formula('actions', `${a.name}, hányszor egy körben`, a.perTurn, { at: 'mine' });
    if (!a.label.trim()) say('actions', `${a.name}: hiányzik a hozzáadott érték neve.`);
    if (a.list && !d.lists.some((l) => l.id === a.list)) say('actions', `${a.name}: nincs meg a lista, amiből a fegyvere jön.`);
    if (a.damage !== undefined) {
      const column = a.damage.startsWith('item.') ? a.damage.slice(5) : null;
      if (column === null) dice('actions', `${a.name}, sebzés`, a.damage);
      else if (!d.lists.find((l) => l.id === a.list)?.columns.some((c) => c.type === 'dice' && c.id === column))
        say('actions', `${a.name}: nincs meg az oszlop, amelyik a sebzés kockáját adja.`);
    }
    named('actions', `${a.name}, részeredmények`, a.values);
    a.values.forEach((v, index) => formula('actions', `${a.name}, ${v.name}`, v.formula, { at: 'value', action, index }));
    if (!a.outcomes.length) say('actions', `${a.name}: legalább egy kimenetel kell.`);
    named('actions', `${a.name}, kimenetelek`, a.outcomes);
    for (const o of a.outcomes) {
      if (o.when !== undefined) formula('actions', `${a.name}, ${o.name} feltétele`, o.when, { at: 'outcome', action });
      for (const e of o.effects) {
        if (!d.tracks.some((t) => t.id === e.track)) say('actions', `${a.name}, ${o.name}: nincs meg a sáv, amelyikből levon.`);
        formula('actions', `${a.name}, ${o.name}, levonás`, e.amount, { at: 'outcome', action });
      }
    }
  });

  named('states', 'Állapotok', m.conditions);
  if (m.conditions.some((c) => !c.short.trim() || !c.icon.trim())) say('states', 'Állapotok: a rövid név és a jel is kell.');
  if (m.glossary?.some((g) => !g.name.trim() || !g.text.trim())) say('states', 'Szabálymagyarázatok: a név és a szöveg is kell.');

  if (!out.length) {
    // the last word is the check that the server makes too
    try {
      validateModule(m);
    } catch (e) {
      if (!(e instanceof ModuleError)) throw e;
      say('basics', e.message);
    }
  }
  return out;
}

// ---------- the trial ----------

export interface TrialResult {
  /** How often each outcome came (0..1), in the order of the action's outcomes; the last one is "nothing of them". */
  shares: { name: string; hit: boolean; share: number }[];
  /** What the target loses of each track in one attempt, on the average. */
  losses: { track: string; amount: number }[];
}

/** Every sum some dice can give, with its chance. */
export function diceOdds(d: DiceSpec): [sum: number, chance: number][] {
  let odds = new Map([[d.plus, 1]]);
  for (let i = 0; i < d.count; i++) {
    const next = new Map<number, number>();
    for (const [sum, p] of odds) for (let k = 1; k <= d.sides; k++) next.set(sum + k, (next.get(sum + k) ?? 0) + p / d.sides);
    odds = next;
  }
  return [...odds];
}
/** The most sums of one throw that are looked at one by one; of more (a handful of d100) every few are taken together. */
const MOST_SUMS = 150;
function thinned(odds: [number, number][]): [number, number][] {
  const step = Math.ceil(odds.length / MOST_SUMS);
  if (step === 1) return odds;
  const out: [number, number][] = [];
  for (let i = 0; i < odds.length; i += step) {
    const part = odds.slice(i, i + step);
    out.push([part[Math.floor(part.length / 2)][0], part.reduce((sum, [, p]) => sum + p, 0)]);
  }
  return out;
}

/** The chances of an action: who does it with what, against whom. The system must be free of problems. */
export function tryAction(
  def: SystemDef,
  action: SystemAction,
  who: { sheet: SystemSheet; item?: SystemItem },
  target: { sheet: SystemSheet; item?: SystemItem },
  mod = 0,
): TrialResult {
  const mine = sheetNumbers(def, who.sheet, who.item);
  const theirs = sheetNumbers(def, target.sheet, target.item);
  const harm = damageDice(action, who.item);
  const damages: [number | undefined, number][] = harm ? thinned(diceOdds(harm)) : [[undefined, 1]];
  const came = new Map<unknown, number>();
  const lost = new Map<string, number>();
  for (const [roll, p] of thinned(diceOdds(readDice(action.dice)!)))
    for (const [damage, q] of damages) {
      const r = resolveAction(action, mine, theirs, { roll, damage, mod });
      came.set(r.outcome, (came.get(r.outcome) ?? 0) + p * q);
      for (const l of r.losses) lost.set(l.track, (lost.get(l.track) ?? 0) + l.amount * p * q);
    }
  const none = came.get(undefined) ?? 0;
  return {
    shares: [
      ...action.outcomes.map((o) => ({ name: o.name, hit: o.hit, share: came.get(o) ?? 0 })),
      ...(none ? [{ name: 'nincs hatása', hit: false, share: none }] : []),
    ],
    losses: [...lost].map(([track, amount]) => ({ track, amount })),
  };
}
