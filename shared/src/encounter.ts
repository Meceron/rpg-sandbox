// How hard a fight is for the party: the XP budgets of the Dungeon Master's Guide, by its edition.
// 2014: the monsters' XP, multiplied by how many there are (and by a small or a big party), against four thresholds a hero adds to.
// 2024: the plain sum of the monsters' XP against three budgets; there is no multiplier.
import { livesIn, type Dweller } from './habitat';
import { crToNumber } from './monster';
import type { Ruleset } from './modules';

export type EncounterRule = '2014' | '2024';

const CR_XP: Record<string, number> = { '0': 10, '0.125': 25, '0.25': 50, '0.5': 100 };
const CR_XP_FROM_1 = [
  200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000, 11500, 13000, 15000, 18000, 20000, 22000, 25000, 33000, 41000, 50000, 62000,
  75000, 90000, 105000, 120000, 135000, 155000,
];

/** The XP a monster of this challenge rating is worth ("1/4", 0.25, "12"). */
export function crXp(cr: string | number): number {
  const n = crToNumber(cr);
  if (n < 1) return CR_XP[String(n)] ?? 0;
  return CR_XP_FROM_1[Math.min(30, Math.floor(n)) - 1];
}

/** XP by hero level (the first row is level 1): easy, medium, hard, deadly. */
const THRESHOLDS_2014 = [
  [25, 50, 75, 100],
  [50, 100, 150, 200],
  [75, 150, 225, 400],
  [125, 250, 375, 500],
  [250, 500, 750, 1100],
  [300, 600, 900, 1400],
  [350, 750, 1100, 1700],
  [450, 900, 1400, 2100],
  [550, 1100, 1600, 2400],
  [600, 1200, 1900, 2800],
  [800, 1600, 2400, 3600],
  [1000, 2000, 3000, 4500],
  [1100, 2200, 3400, 5100],
  [1250, 2500, 3800, 5700],
  [1400, 2800, 4300, 6400],
  [1600, 3200, 4800, 7200],
  [2000, 3900, 5900, 8800],
  [2100, 4200, 6300, 9500],
  [2400, 4900, 7300, 10900],
  [2800, 5700, 8500, 12700],
];
/** XP by hero level: low, moderate, high. */
const BUDGETS_2024 = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000],
];

const MULTIPLIERS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/** 2014: what the number of monsters multiplies their XP by; a party under three heroes takes the next higher step, one of six or more the next lower. */
export function encounterMultiplier(monsters: number, heroes: number): number {
  if (monsters <= 0) return 1;
  const step = monsters === 1 ? 1 : monsters === 2 ? 2 : monsters <= 6 ? 3 : monsters <= 10 ? 4 : monsters <= 14 ? 5 : 6;
  return MULTIPLIERS[step + (heroes < 3 ? 1 : heroes >= 6 ? -1 : 0)];
}

/** How a fight comes out, the same scale for both editions (`trivial` only in 2014, `low` = 2014 easy, `over` = above the last 2024 budget). */
export type EncounterDifficulty = 'trivial' | 'low' | 'moderate' | 'high' | 'deadly' | 'over';

export interface EncounterRating {
  rule: EncounterRule;
  /** The monsters' XP as it is given out. */
  xp: number;
  /** What it counts as (2014: multiplied). */
  adjusted: number;
  multiplier: number;
  monsters: number;
  /** The party's thresholds (2014: four, 2024: three). */
  limits: number[];
  /** Null while there is nobody to fight, or no hero to fight them. */
  difficulty: EncounterDifficulty | null;
}

export function rateEncounter(rule: EncounterRule, levels: number[], foes: { cr: string | number; count: number }[]): EncounterRating {
  const table = rule === '2014' ? THRESHOLDS_2014 : BUDGETS_2024;
  const limits = table[0].map((_, i) => levels.reduce((sum, l) => sum + table[Math.min(20, Math.max(1, Math.floor(l) || 1)) - 1][i], 0));
  const monsters = foes.reduce((n, f) => n + f.count, 0);
  const xp = foes.reduce((n, f) => n + f.count * crXp(f.cr), 0);
  const multiplier = rule === '2014' ? encounterMultiplier(monsters, levels.length) : 1;
  const adjusted = Math.round(xp * multiplier);
  let difficulty: EncounterDifficulty | null = null;
  if (levels.length && monsters) {
    if (rule === '2014') {
      // a threshold is where the difficulty begins
      const reached = limits.filter((l) => adjusted >= l).length;
      difficulty = (['trivial', 'low', 'moderate', 'high', 'deadly'] as const)[reached];
    } else {
      // a budget is what the difficulty may spend at most
      const within = limits.findIndex((l) => adjusted <= l);
      difficulty = within < 0 ? 'over' : (['low', 'moderate', 'high'] as const)[within];
    }
  }
  return { rule, xp, adjusted, multiplier, monsters, limits, difficulty };
}

/** Which edition's budget a table starts with: by its rulebook, else by its books; mixed or unknown books count as 2024. */
export function encounterRuleOf(ruleset: Pick<Ruleset, 'id' | 'lexicons'>): EncounterRule {
  if (/2014/.test(ruleset.id)) return '2014';
  if (/2024/.test(ruleset.id)) return '2024';
  const has = (year: RegExp) => ruleset.lexicons.some((l) => year.test(l));
  return has(/2014|^phb$/) && !has(/2024|^xphb$/) ? '2014' : '2024';
}

/** What the DM wants from a suggested fight. */
export interface EncounterWish {
  rule: EncounterRule;
  /** The levels of the heroes who take part. */
  levels: number[];
  /** `deadly` only exists in the 2014 rules. */
  difficulty: 'low' | 'moderate' | 'high' | 'deadly';
  /** Who stands there already: the suggestion fills the fight up to the difficulty. */
  already?: { cr: string | number; count: number }[];
  /** Only creatures of this type. */
  type?: string;
  /** Only creatures that live in this landscape (a biome of the map generator, or TOWN). */
  land?: string;
  /** How many suggestions (default 3). */
  ideas?: number;
  random?: () => number;
}

export interface EncounterIdea {
  foes: { monsterId: string; name: string; count: number }[];
  /** With the ones who stand there already. */
  rating: EncounterRating;
}

const MAX_GROUP = 8;

/** Fights of the wanted difficulty from the bestiary: a lone monster, a pair, a group, a leader with followers of the same type. Empty when nothing fits. */
export function suggestEncounters(monsters: (Dweller & { id: string; cr: string; crNum: number })[], wish: EncounterWish): EncounterIdea[] {
  const { rule, levels, difficulty, already = [], ideas = 3, random = Math.random } = wish;
  if (!levels.length) return [];
  const shuffled = <T>(list: T[]): T[] => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  // a monster far above the party can kill a hero with one blow, even where its XP would fit
  const top = Math.max(...levels) + 3;
  const pool = shuffled(monsters.filter((m) => (!wish.type || m.type === wish.type) && m.crNum <= top && (!wish.land || livesIn(m, wish.land))));
  const most = Math.max(2, Math.min(MAX_GROUP, levels.length * 2)); // more would make every round long
  type Foe = { m: (typeof pool)[number]; count: number };

  const rate = (foes: Foe[]): EncounterRating | null => {
    const r = rateEncounter(rule, levels, [...already, ...foes.map((f) => ({ cr: f.m.cr, count: f.count }))]);
    if (r.difficulty !== difficulty) return null;
    if (rule === '2024' && difficulty === 'low' && r.adjusted * 2 < r.limits[0]) return null; // a rat is no fight
    if (difficulty === 'deadly' && r.adjusted > r.limits[3] * 1.5) return null;
    return r;
  };
  const range = (from: number, to: number) => shuffled(Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i));
  const same = (from: number, to: number) =>
    function* () {
      for (const m of pool) for (const count of range(from, to)) yield [{ m, count }];
    };
  const byType = new Map<string, typeof pool>();
  for (const m of pool) byType.set(m.type, [...(byType.get(m.type) ?? []), m]);
  function* led(): Generator<Foe[]> {
    for (const m of pool.slice(0, 300)) {
      const followers = byType.get(m.type)!.filter((f) => crXp(f.cr) * 2 <= crXp(m.cr));
      for (const f of followers.slice(0, 20))
        for (const count of range(2, most - 1))
          yield [
            { m, count: 1 },
            { m: f, count },
          ];
    }
  }
  // each shape goes on where it stopped, so the same one never comes twice
  const shapes = shuffled<Generator<Foe[]>>([same(1, 1)(), same(2, 2)(), same(3, most)(), led()]);
  const used = new Set<string>();
  const out: EncounterIdea[] = [];
  while (shapes.length && out.length < ideas) {
    const shape = shapes.shift()!;
    for (let next = shape.next(); !next.done; next = shape.next()) {
      const foes = next.value;
      if (foes.some((f) => used.has(f.m.name))) continue;
      const rating = rate(foes);
      if (!rating) continue;
      for (const f of foes) used.add(f.m.name);
      out.push({ foes: foes.map((f) => ({ monsterId: f.m.id, name: f.m.name, count: f.count })), rating });
      shapes.push(shape); // the other shapes come first
      break;
    }
  }
  return out;
}
