// The gear around the figure of the sheet. Nothing new is stored: the slots are a view of the equipment list's "worn / in hand" and "attuned" marks.
import { ATTUNE_MAX, handItems, itemMagicInfo, magicPlus, takeInHand, wornAc, type EquipmentItem, type ItemDef } from '@rpg/shared';
import type { IconName, Plate } from '../../icons';

export type GearSlot = 'armor' | 'main' | 'off' | 'attuned';

export interface Gear {
  armor?: EquipmentItem;
  main?: EquipmentItem;
  /** The shield or the second weapon; the main one again when that takes both hands. */
  off?: EquipmentItem;
  twoHanded: boolean;
  attuned: EquipmentItem[];
}

const defOf = (e: EquipmentItem, items: readonly ItemDef[]) => (e.itemId ? items.find((i) => i.id === e.itemId) : undefined);

/** Does it ask for attunement: a magic item the game knows by name, or one its book says it of. */
export const asksAttunement = (e: EquipmentItem, items: readonly ItemDef[]): boolean =>
  !!itemMagicInfo(e.name)?.attune || defOf(e, items)?.attune !== undefined;

export function gearOf(equipment: readonly EquipmentItem[], items: readonly ItemDef[]): Gear {
  const held = handItems(equipment, items).filter((h) => h.held);
  const entry = (id?: string) => equipment.find((e) => e.id === id);
  const main = held.find((h) => !h.shield);
  const off = main?.hands === 2 ? main : held.find((h) => h.id !== main?.id);
  return {
    // the best of the worn ones, as the AC counts it
    armor: equipment.filter((e) => e.kind === 'armor' && e.equipped).sort((a, b) => wornAc(b) - wornAc(a))[0],
    main: entry(main?.id),
    off: entry(off?.id),
    twoHanded: main?.hands === 2,
    attuned: equipment.filter((e) => e.attuned).slice(0, ATTUNE_MAX),
  };
}

/** What could go into a slot instead of what is there now. */
export function fitsSlot(slot: GearSlot, equipment: readonly EquipmentItem[], items: readonly ItemDef[]): EquipmentItem[] {
  const gear = gearOf(equipment, items);
  if (slot === 'armor') return equipment.filter((e) => e.kind === 'armor' && e.id !== gear.armor?.id);
  if (slot === 'attuned') return equipment.filter((e) => !e.attuned && asksAttunement(e, items));
  const ids = new Set(
    handItems(equipment, items)
      .filter((h) => (slot === 'main' ? !h.shield : h.hands === 1) && h.id !== gear.main?.id && (slot === 'main' || h.id !== gear.off?.id))
      .map((h) => h.id),
  );
  return equipment.filter((e) => ids.has(e.id));
}

/** The equipment after `id` went into a slot in the place of `now`; `id` null: the slot is only emptied. */
export function fillSlot(
  slot: GearSlot,
  equipment: readonly EquipmentItem[],
  items: readonly ItemDef[],
  now: string | undefined,
  id: string | null,
): EquipmentItem[] {
  if (slot === 'armor') return equipment.map((e) => (e.kind === 'armor' ? { ...e, equipped: e.id === id } : e));
  if (slot === 'attuned') {
    // a ring is put on and taken off with it; an armor or a weapon has a slot of its own
    const own = new Set(handItems(equipment, items).map((h) => h.id));
    const wear = (e: EquipmentItem, on: boolean) => ({ ...e, attuned: on, equipped: e.kind === 'item' && !own.has(e.id) ? on : e.equipped });
    return equipment.map((e) => (e.id === id ? wear(e, true) : e.id === now ? wear(e, false) : e));
  }
  const freed = equipment.map((e) => (e.id === now ? { ...e, equipped: false } : e));
  if (id === null) return freed;
  const taken = takeInHand(freed, id, true, items);
  // of two weapons in hand the first of the list is the main one: the new one goes to the place its slot means
  const held = handItems(taken, items).filter((h) => h.held && !h.shield);
  if (held.length < 2 || (slot === 'main') === (held[0].id === id)) return taken;
  const moved = taken.find((e) => e.id === id)!;
  const rest = taken.filter((e) => e.id !== id);
  const other = rest.findIndex((e) => e.id === held.find((h) => h.id !== id)!.id);
  return [...rest.slice(0, slot === 'main' ? other : other + 1), moved, ...rest.slice(slot === 'main' ? other : other + 1)];
}

/** The drawing of an item: by its name where that says more than its kind, else by the kind the book gives. */
const BY_NAME: [RegExp, IconName, Plate][] = [
  [/potion|elixir|ital\b|bájital|\boil\b|flask|vial|waterskin|kulacs|acid|poison|méreg/i, 'flask', 'blood'],
  [/scroll|tekercs|\bmap\b|térkép|letter|levél/i, 'scroll', 'wood'],
  [/book|könyv|tome|manual/i, 'book', 'arcane'],
  [/torch|fáklya|lantern|lámpa|lamp|candle|gyertya|tinder/i, 'flame', 'fire'],
  [/\bkeys?\b|kulcs/i, 'key', 'gold'],
  [/\bring\b|gyűrű/i, 'ring', 'gold'],
  [/staff|\bbot\b|wand|pálca|\brod\b/i, 'staff', 'frost'],
  [/bow\b|bows\b|íj|arrow|nyíl|bolts?\b/i, 'bow', 'wood'],
  [/robe|köpeny|cloak|clothes|ruha/i, 'robe', 'arcane'],
  [/sword|kard|dagger|tőr|axe|balta|mace|buzogány|hammer|kalapács|spear|lándzsa/i, 'sword', 'steel'],
  [/pack|táska|\bbag\b|zsák|pouch|erszény|case/i, 'sack', 'wood'],
];
const BY_KIND: Partial<Record<ItemDef['category'], [IconName, Plate]>> = {
  weapon: ['sword', 'steel'],
  ammo: ['bow', 'wood'],
  tool: ['key', 'steel'],
  potion: ['flask', 'blood'],
  scroll: ['scroll', 'wood'],
  ring: ['ring', 'gold'],
  rod: ['staff', 'gold'],
  wand: ['staff', 'arcane'],
  staff: ['staff', 'frost'],
  wondrous: ['star', 'arcane'],
  mount: ['claw', 'wood'],
  vehicle: ['cart', 'wood'],
};

export interface ItemLook {
  icon: IconName;
  plate: Plate;
  /** The picture a world editor gave it. */
  image?: string;
  /** The colour of its frame, as a class name's end: "" for a mundane one. */
  rarity: string;
}

export function itemLook(e: EquipmentItem, items: readonly ItemDef[]): ItemLook {
  const def = defOf(e, items);
  const named = BY_NAME.find(([re]) => re.test(e.name));
  const [icon, plate]: [IconName, Plate] =
    e.kind === 'shield'
      ? ['shield', 'steel']
      : e.kind === 'armor'
        ? ['robe', /robe|köpeny|leather|bőr|hide/i.test(e.name) ? 'wood' : 'steel']
        : named
          ? [named[1], named[2]]
          : ((def && BY_KIND[def.category]) ?? ['sack', 'stone']);
  // hand-written magic ("Longsword +1") has no book to say its rarity
  const rarity = def?.rarity || (magicPlus(e.name) || itemMagicInfo(e.name) ? 'uncommon' : '');
  return { icon, plate, ...(def?.image ? { image: def.image } : {}), rarity: rarity.replace(/\s+/g, '-') };
}
