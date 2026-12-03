// Coins: the purse of a character, money as loot, paying with change, sharing a find. Counted in copper pieces underneath.
export const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
export type Coin = (typeof COINS)[number];
export type Coins = Partial<Record<Coin, number>>;

export const COIN_CP: Record<Coin, number> = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
export const COIN_MAX = 1_000_000;

export const coinValue = (c: Coins | undefined): number => COINS.reduce((s, k) => s + (c?.[k] ?? 0) * COIN_CP[k], 0);

/** Only whole, non-negative amounts of the known coins; a kind there is none of is left out. */
export function sanitizeCoins(input: unknown): Coins {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out: Coins = {};
  for (const k of COINS) {
    const n = Math.min(COIN_MAX, Math.max(0, Math.floor(Number(raw[k]) || 0)));
    if (n) out[k] = n;
  }
  return out;
}

export const addCoins = (a: Coins | undefined, b: Coins): Coins => sanitizeCoins(Object.fromEntries(COINS.map((k) => [k, (a?.[k] ?? 0) + (b[k] ?? 0)])));

/** An amount of copper as gold, silver and copper (the coins everybody uses). */
export function fromCopper(cp: number): Coins {
  const total = Math.max(0, Math.floor(cp));
  return sanitizeCoins({ gp: Math.floor(total / 100), sp: Math.floor((total % 100) / 10), cp: total % 10 });
}

/**
 * Pay `cost` out of a purse. The very coins when there are enough of each; otherwise change is made (platinum is kept as far as it can be).
 * null: the purse is worth less than the cost.
 */
export function payCoins(purse: Coins | undefined, cost: Coins): Coins | null {
  const left = coinValue(purse) - coinValue(cost);
  if (left < 0) return null;
  if (COINS.every((k) => (purse?.[k] ?? 0) >= (cost[k] ?? 0)))
    return sanitizeCoins(Object.fromEntries(COINS.map((k) => [k, (purse?.[k] ?? 0) - (cost[k] ?? 0)])));
  const pp = Math.min(purse?.pp ?? 0, Math.floor(left / COIN_CP.pp));
  return addCoins(fromCopper(left - pp * COIN_CP.pp), { pp });
}

/** Share money equally: what each gets, and what cannot be divided (in copper). */
export function splitCoins(total: Coins, ways: number): { each: Coins; rest: Coins } {
  const cp = coinValue(total);
  const each = Math.floor(cp / Math.max(1, ways));
  return { each: fromCopper(each), rest: fromCopper(cp - each * Math.max(1, ways)) };
}

/** "3 gp 5 sp"; "0 gp" for nothing. */
export const coinText = (c: Coins | undefined): string =>
  COINS.filter((k) => c?.[k])
    .map((k) => `${c![k]} ${k}`)
    .join(' ') || '0 gp';
