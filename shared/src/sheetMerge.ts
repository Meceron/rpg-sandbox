// A sheet is edited on a copy while the table goes on (a sale, loot, a reward). Saving it keeps both: what the editor changed since the
// copy was taken (`base`), on top of what the sheet has become (`theirs`).
import type { Character, EquipmentItem } from './character';
import { COINS, sanitizeCoins, type Coins } from './money';

/** Equality of plain data, whatever the order of the keys; a false or missing flag is the same. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([, value]) => value !== false && value !== undefined)
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : x,
  );

function mergeEquipment(base: EquipmentItem[], mine: EquipmentItem[], theirs: EquipmentItem[]): EquipmentItem[] {
  const was = new Map(base.map((e) => [e.id, e]));
  const now = new Map(theirs.map((e) => [e.id, e]));
  const kept = new Set(mine.map((e) => e.id));
  const out: EquipmentItem[] = [];
  for (const m of mine) {
    const b = was.get(m.id);
    const t = now.get(m.id);
    if (!b)
      out.push(m); // added on this copy
    else if (stable(m) === stable(b)) {
      if (t) out.push(t); // untouched here: as it is now, or gone
    } else if (!t)
      continue; // edited here, but sold or handed over meanwhile: it stays gone
    else if (stable(t) === stable(b)) out.push(m);
    else {
      const qty = Math.max(0, t.qty + m.qty - b.qty);
      if (qty) out.push({ ...m, qty });
    }
  }
  for (const t of theirs) {
    if (kept.has(t.id)) continue;
    const b = was.get(t.id);
    if (!b)
      out.push(t); // arrived meanwhile
    else if (t.qty > b.qty) out.push({ ...t, qty: t.qty - b.qty }); // thrown away here, more of it arrived since
  }
  return out;
}

const mergeCoins = (base: Coins | undefined, mine: Coins | undefined, theirs: Coins | undefined): Coins =>
  sanitizeCoins(Object.fromEntries(COINS.map((k) => [k, (theirs?.[k] ?? 0) + (Number(mine?.[k]) || 0) - (base?.[k] ?? 0)])));

const list = (v: unknown): EquipmentItem[] => (Array.isArray(v) ? v.filter((e) => e && typeof e === 'object') : []);

/** `mine` with the equipment, the purse and the XP merged; without a usable `base` it is returned as it came. */
export function mergeSheet<T extends Partial<Character>>(base: Partial<Character> | undefined, mine: T, theirs: Character): T {
  if (!base || typeof base !== 'object') return mine;
  return {
    ...mine,
    equipment: mergeEquipment(list(base.equipment), list(mine.equipment), theirs.equipment),
    coins: mergeCoins(base.coins, mine.coins, theirs.coins),
    xp: Math.max(0, theirs.xp + (Number(mine.xp) || 0) - (Number(base.xp) || 0)),
  };
}

/** What a save has to send along of the copy the edits started from (the rest of the sheet is not merged). */
export const mergeBase = ({ equipment, coins, xp }: Character): Partial<Character> => ({ equipment, coins, xp });
