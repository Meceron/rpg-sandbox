// The DM's shop: what is on sale at what price, and the sales the players ask for.
import type { Coins } from './money';
import { fromCopper } from './money';
import { isMundane, type ItemDef } from './item';

export const SHOP_LIMITS = { stock: 200, sales: 50, qty: 99, buyPct: 1000, sellPct: 100 };

export interface ShopEntry {
  itemId: string;
  /** The DM's own price (copper); without it the catalog price times the shop's percentage. */
  priceCp?: number;
}

export interface SaleRequest {
  id: string;
  characterId: string;
  equipmentId: string;
  name: string;
  qty: number;
  /** What the shop pays for all of it, in copper. */
  totalCp: number;
}

export interface ShopSettings {
  name: string;
  open: boolean;
  /** What a player pays, in percent of the catalog price. */
  buyPct: number;
  /** What the shop pays for an item, in percent of the catalog price. */
  sellPct: number;
  /** Empty: every mundane item of the catalog that has a price. */
  stock: ShopEntry[];
}

export interface Shop extends ShopSettings {
  sales: SaleRequest[];
}

export interface ShopView extends Shop {
  /** The stocked items a player's own catalog does not have (magic items). */
  extra: ItemDef[];
}

export const emptyShop = (): Shop => ({ name: 'Bolt', open: false, buyPct: 100, sellPct: 50, stock: [], sales: [] });

export const buyPrice = (item: ItemDef, buyPct: number, entry?: ShopEntry): number => entry?.priceCp ?? Math.round(((item.valueCp ?? 0) * buyPct) / 100);

export const sellPrice = (item: ItemDef, sellPct: number): number => Math.floor(((item.valueCp ?? 0) * sellPct) / 100);

/** What is on sale, with the price of one. An item without any price is not on sale. */
export function shopStock(shop: ShopSettings, items: ItemDef[]): { item: ItemDef; priceCp: number }[] {
  const priced = (item: ItemDef, entry?: ShopEntry) => ({ item, priceCp: buyPrice(item, shop.buyPct, entry) });
  const list = shop.stock.length
    ? shop.stock.flatMap((e) => {
        const item = items.find((i) => i.id === e.itemId);
        return item ? [priced(item, e)] : [];
      })
    : items.filter((i) => isMundane(i) && (i.valueCp ?? 0) > 0).map((i) => priced(i));
  return list.filter((x) => x.priceCp > 0).sort((a, b) => a.item.name.localeCompare(b.item.name));
}

/** The catalog item of an equipment entry: by its id, else by its exact name. */
export function itemOfEquipment(e: { itemId?: string; name: string }, items: ItemDef[]): ItemDef | undefined {
  const name = e.name.trim().toLowerCase();
  return items.find((i) => i.id === e.itemId) ?? items.find((i) => i.name.toLowerCase() === name);
}

export const priceCoins = (cp: number): Coins => fromCopper(cp);

export function sanitizeShop(input: unknown, known: (itemId: string) => boolean): ShopSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const base = emptyShop();
  const num = (v: unknown, max: number, fallback: number) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Math.round(Number(v)))) : fallback);
  const seen = new Set<string>();
  const stock = (Array.isArray(raw.stock) ? raw.stock : []).slice(0, SHOP_LIMITS.stock).flatMap((e: Partial<ShopEntry> | null) => {
    const itemId = String(e?.itemId ?? '');
    if (seen.has(itemId) || !known(itemId)) return [];
    seen.add(itemId);
    const priceCp = num(e?.priceCp, 100_000_000, 0);
    return [{ itemId, ...(priceCp ? { priceCp } : {}) }];
  });
  return {
    name: (typeof raw.name === 'string' && raw.name.trim().slice(0, 60)) || base.name,
    open: !!raw.open,
    buyPct: num(raw.buyPct, SHOP_LIMITS.buyPct, base.buyPct),
    sellPct: num(raw.sellPct, SHOP_LIMITS.sellPct, base.sellPct),
    stock,
  };
}
