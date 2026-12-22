// Item catalog entries (weapons, armor, gear, magic items) imported from 5etools.
import type { EquipmentKind } from './character';

export type ItemCategory =
  | 'weapon'
  | 'armor'
  | 'shield'
  | 'ammo'
  | 'gear'
  | 'tool'
  | 'potion'
  | 'scroll'
  | 'ring'
  | 'rod'
  | 'wand'
  | 'staff'
  | 'wondrous'
  | 'mount'
  | 'vehicle'
  | 'other';

export const ITEM_CATEGORIES: Record<ItemCategory, string> = {
  weapon: 'Fegyver',
  armor: 'Páncél',
  shield: 'Pajzs',
  ammo: 'Lőszer',
  gear: 'Felszerelés',
  tool: 'Szerszám',
  potion: 'Bájital',
  scroll: 'Tekercs',
  ring: 'Gyűrű',
  rod: 'Rúd',
  wand: 'Pálca',
  staff: 'Bot',
  wondrous: 'Csodatárgy',
  mount: 'Hátas',
  vehicle: 'Jármű',
  other: 'Egyéb',
};

export interface ItemDef {
  id: string;
  name: string;
  source: string;
  category: ItemCategory;
  /** How the item is represented on a character sheet: plain item, armor (base AC) or shield (AC bonus). */
  kind: EquipmentKind;
  rarity: string; // "" = mundane, else common..artifact, or "varies" (a Belt of Giant Strength)
  weight?: number; // lb
  valueCp?: number; // price in copper pieces
  ac?: number; // armor: total base AC (incl. magic bonus); shield: AC bonus
  dexCap: number | null; // armor only: max Dex bonus (null = unlimited, 2 = medium, 0 = heavy)
  strength?: number; // minimum Strength for heavy armor
  damage?: string; // "1d8 slashing"
  properties: string[]; // "Finesse", "Versatile (1d10)"
  mastery: string[];
  attune?: string; // "" = attunement required, otherwise the requirement text
  bonus?: string; // "+1 attack/damage", "+2 AC"
  text: string; // description, tags stripped
  /** A picture / icon uploaded by a world editor (stored file name, see catalogImageUrl). */
  image?: string;
}

/** Copper -> "75 gp", "5 sp", "3 cp". */
export function formatValue(cp: number | undefined): string {
  if (cp === undefined || cp <= 0) return '–';
  if (cp >= 100) return `${Number((cp / 100).toFixed(2))} gp`.replace('.', ',');
  if (cp >= 10) return `${Number((cp / 10).toFixed(1))} sp`.replace('.', ',');
  return `${cp} cp`;
}

/** What only magic items are, unless somebody gave them a price (a healing potion on the shelf of a shop). */
const MAGIC_KINDS: ItemCategory[] = ['wondrous', 'ring', 'wand', 'staff', 'rod', 'potion', 'scroll'];
/**
 * Items a player may pick for their own sheet: mundane gear only, so magic items stay a DM reward. The packs installed earlier have lost the
 * rarity of the items that "vary" (Belt of Giant Strength): these are known by their kind or their attunement.
 */
export const isMundane = (i: ItemDef): boolean => i.rarity === '' && i.attune === undefined && (!!i.valueCp || !MAGIC_KINDS.includes(i.category));
