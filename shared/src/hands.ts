// What a character holds. A weapon on the sheet is "in hand" (`equipped`) or carried; there are two hands: a shield and a one-handed weapon
// take one, a two-handed weapon both. So: one two-handed weapon, or a one-handed one with a shield, or two one-handed ones.
import type { EquipmentItem } from './character';
import type { ItemDef } from './item';

/** An entry of the equipment the hands rule is about, with what the picker of a weapon set shows. */
export interface HandItem {
  id: string;
  name: string;
  hands: 1 | 2;
  shield: boolean;
  held: boolean;
}

const HANDS = 2;

/** The weapons (catalog items with a damage) and the shields of the equipment, in the sheet's order. */
export function handItems(equipment: readonly EquipmentItem[], items: readonly ItemDef[]): HandItem[] {
  return equipment.flatMap((e): HandItem[] => {
    const shield = e.kind === 'shield';
    const item = e.itemId ? items.find((i) => i.id === e.itemId) : undefined;
    if (!shield && !item?.damage) return [];
    const two = !shield && item!.properties.some((p) => typeof p === 'string' && /^two-handed/i.test(p));
    return [{ id: e.id, name: e.name, hands: two ? 2 : 1, shield, held: e.equipped }];
  });
}

export const handsUsed = (held: readonly Pick<HandItem, 'hands'>[]): number => held.reduce((s, h) => s + h.hands, 0);

/** Can these be held at once? */
export const fitHands = (held: readonly Pick<HandItem, 'hands'>[]): boolean => handsUsed(held) <= HANDS;

/**
 * One weapon or shield taken in hand or put away on the sheet. Taking one puts away what no longer fits beside it: first the other shield
 * (one arm carries one), then the others in the sheet's order. An entry the rule is not about (armor, a ring) just gets the flag.
 */
export function takeInHand(equipment: readonly EquipmentItem[], id: string, on: boolean, items: readonly ItemDef[]): EquipmentItem[] {
  const all = handItems(equipment, items);
  const taken = all.find((h) => h.id === id);
  const away = new Set<string>();
  if (on && taken) {
    let held = all.filter((h) => h.held && h.id !== id);
    if (taken.shield) for (const s of held.filter((h) => h.shield)) away.add(s.id);
    held = held.filter((h) => !away.has(h.id));
    while (held.length && !fitHands([...held, taken])) away.add(held.shift()!.id);
  }
  return equipment.map((e) => (e.id === id ? { ...e, equipped: on } : away.has(e.id) ? { ...e, equipped: false } : e));
}

/** A sheet saved in a fight keeps what the hero holds: changing it there is an action of its own (the weapon switch). */
export function keepHands(before: readonly EquipmentItem[], after: readonly EquipmentItem[], items: readonly ItemDef[]): EquipmentItem[] {
  const hand = new Set([...handItems(before, items), ...handItems(after, items)].map((h) => h.id));
  return after.map((e) => (hand.has(e.id) ? { ...e, equipped: !!before.find((b) => b.id === e.id)?.equipped } : e));
}
