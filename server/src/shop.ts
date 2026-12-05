// The DM's shop: buying is immediate, selling waits for the DM's yes.
import { randomBytes } from 'node:crypto';
import {
  SHOP_LIMITS,
  addCoins,
  coinText,
  emptyShop,
  itemOfEquipment,
  payCoins,
  priceCoins,
  sanitizeShop,
  sellPrice,
  shopStock,
  isMundane,
  type ClientMsg,
  type ShopView,
} from '@rpg/shared';
import { giveItem } from './chests';
import { type Actor, type Room, UserError, addLog, catalogOf, clampInt, getCharacterBook } from './room-core';

const itemsOf = (room: Room) => catalogOf(room.rulesetId, room.worldId).items;
const attached = (room: Room) => new Set(Object.values(room.attached).flat());

/** The hero somebody trades for: of this adventure, and the actor's own (the DM: anybody). */
function trader(room: Room, actor: Actor, id: unknown) {
  const c = getCharacterBook().get(String(id));
  if (!c || !attached(room).has(c.id)) throw new UserError('Nincs ilyen karakter a kalandban.');
  if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  return structuredClone(c);
}

function openShop(room: Room) {
  if (!room.shop?.open) throw new UserError('A bolt zárva van.');
  return room.shop;
}

export function shopMessage(room: Room, actor: Actor, msg: ClientMsg): boolean {
  switch (msg.type) {
    case 'saveShop': {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      const known = new Set(itemsOf(room).map((i) => i.id));
      const old = room.shop ?? emptyShop();
      const next = sanitizeShop(msg.shop, (id) => known.has(id));
      room.shop = { ...next, sales: next.open ? old.sales : [] };
      if (next.open !== old.open) addLog(room, next.open ? `🛒 Kinyitott a bolt: ${next.name}.` : `🛒 Bezárt a bolt: ${next.name}.`);
      return true;
    }
    case 'buy': {
      const shop = openShop(room);
      const c = trader(room, actor, msg.characterId);
      const offer = shopStock(shop, itemsOf(room)).find((x) => x.item.id === msg.itemId);
      if (!offer) throw new UserError('Ez a tárgy nem kapható.');
      const qty = clampInt(msg.qty, 1, SHOP_LIMITS.qty, 1);
      const cost = priceCoins(offer.priceCp * qty);
      const left = payCoins(c.coins, cost);
      if (!left) throw new UserError(`${c.name} erszényében nincs ennyi (${coinText(cost)} kell).`);
      c.coins = left;
      const { item } = offer;
      const found = { id: item.id, name: item.name, qty, kind: item.kind, ac: item.ac ?? 0, dexCap: item.dexCap, note: '', awardedTo: null, itemId: item.id };
      if (!giveItem(c, found)) throw new UserError('A karakter felszerelés-listája megtelt.');
      getCharacterBook().put(c);
      addLog(room, `🛒 ${c.name} vett: ${qty > 1 ? `${qty}× ` : ''}${item.name} (${coinText(cost)})`);
      return true;
    }
    case 'sell': {
      const shop = openShop(room);
      const c = trader(room, actor, msg.characterId);
      const entry = c.equipment.find((e) => e.id === msg.equipmentId);
      if (!entry) throw new UserError('Nincs ilyen tárgy a felszerelésben.');
      if (entry.equipped && entry.kind !== 'item') throw new UserError('Előbb vedd le.');
      const item = itemOfEquipment(entry, itemsOf(room));
      const one = item ? sellPrice(item, shop.sellPct) : 0;
      if (!one) throw new UserError('Ezt a bolt nem veszi meg (nincs ára a katalógusban).');
      const pending = shop.sales.filter((s) => s.characterId === c.id && s.equipmentId === entry.id).reduce((n, s) => n + s.qty, 0);
      const qty = clampInt(msg.qty, 1, SHOP_LIMITS.qty, 1);
      if (pending + qty > entry.qty) throw new UserError('Ennyi nincs belőle (vagy már felajánlottad).');
      if (shop.sales.length >= SHOP_LIMITS.sales) throw new UserError('Túl sok eladás vár a DM-re.');
      shop.sales.push({ id: randomBytes(4).toString('hex'), characterId: c.id, equipmentId: entry.id, name: entry.name, qty, totalCp: one * qty });
      addLog(room, `🛒 ${c.name} eladna: ${qty > 1 ? `${qty}× ` : ''}${entry.name} (${coinText(priceCoins(one * qty))})`);
      return true;
    }
    case 'sellDecision': {
      const shop = openShop(room);
      const sale = shop.sales.find((s) => s.id === msg.saleId);
      if (!sale) throw new UserError('Ez az eladás már lezárult.');
      // the seller may take the offer back; saying yes is the DM's
      if (msg.accept && actor.role !== 'dm') throw new UserError('Az eladást a DM hagyja jóvá.');
      const c = trader(room, actor, sale.characterId);
      shop.sales = shop.sales.filter((s) => s !== sale);
      if (!msg.accept) {
        addLog(room, `🛒 Nem kelt el: ${sale.name} (${c.name}).`);
        return true;
      }
      const entry = c.equipment.find((e) => e.id === sale.equipmentId);
      if (!entry || entry.qty < sale.qty) throw new UserError('A tárgy már nincs meg.');
      entry.qty -= sale.qty;
      if (!entry.qty) c.equipment = c.equipment.filter((e) => e !== entry);
      c.coins = addCoins(c.coins, priceCoins(sale.totalCp));
      getCharacterBook().put(c);
      addLog(room, `🛒 ${c.name} eladta: ${sale.qty > 1 ? `${sale.qty}× ` : ''}${sale.name} (${coinText(priceCoins(sale.totalCp))})`);
      return true;
    }
    default:
      return false;
  }
}

/** The DM always sees the shop; players only an open one, and only the sales of their own heroes. */
export function shopView(room: Room, actor: Actor): ShopView | null {
  const shop = room.shop;
  if (!shop || (actor.role !== 'dm' && !shop.open)) return null;
  const mine = new Set(actor.role === 'dm' ? attached(room) : (room.attached[actor.playerId ?? ''] ?? []));
  const stocked = new Set(shop.stock.map((e) => e.itemId));
  return {
    ...shop,
    sales: shop.sales.filter((s) => mine.has(s.characterId)),
    extra: stocked.size ? itemsOf(room).filter((i) => stocked.has(i.id) && !isMundane(i)) : [],
  };
}
