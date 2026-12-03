// Treasure on the battle map: a chest the DM puts down, shows and opens; its money is shared, its items are rolled for (need or greed).
import type { LootItem } from './adventure';
import type { Coins } from './money';

export const CHEST_LIMITS = { chests: 30, items: 20 } as const;

export interface Chest {
  id: string;
  q: number;
  r: number;
  name: string;
  coins: Coins;
  items: LootItem[];
  /** The players see it on the map (the DM decides when they have found it). */
  revealed: boolean;
  opened: boolean;
}

/** What goes out to a client: the DM gets the whole chest, a player only where it is, its name and whether it is open. */
export type ChestView = Pick<Chest, 'id' | 'q' | 'r' | 'name' | 'opened'> & Partial<Pick<Chest, 'coins' | 'items' | 'revealed'>>;

export type LootChoice = 'need' | 'greed' | 'pass';

/** An item the heroes are choosing about. */
export interface LootRoll {
  id: string;
  item: LootItem;
  eligible: { characterId: string; name: string }[];
  choices: Record<string, { choice: LootChoice; roll: number }>;
}

/** The roll as a client sees it: who has answered, but not what, and only for their own heroes what they chose. */
export interface LootRollView {
  id: string;
  item: LootItem;
  eligible: { characterId: string; name: string; answered: boolean; mine: boolean; choice?: LootChoice }[];
}

/** Who takes the item: need beats greed, the highest roll of that group wins. Equal rolls are drawn again. Nobody: everyone passed. */
export function lootWinner(
  choices: { characterId: string; choice: LootChoice; roll: number }[],
  reroll: () => number,
): { characterId: string; choice: LootChoice; roll: number } | null {
  const group = choices.some((c) => c.choice === 'need') ? 'need' : 'greed';
  let best = choices.filter((c) => c.choice === group);
  for (let i = 0; best.length > 1 && i < 20; i++) {
    const top = Math.max(...best.map((c) => c.roll));
    best = best.filter((c) => c.roll === top);
    if (best.length > 1) best = best.map((c) => ({ ...c, roll: reroll() }));
  }
  return best[0] ?? null;
}
