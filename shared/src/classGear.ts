// Starting equipment of a class: a list of questions ("(a) chain mail or (b) leather armor and a longbow"), each with its options.
import { ARTISAN_TOOLS, INSTRUMENTS, type GearEntry, type GearOption } from './backgroundChoices';

/** One question; a single option is simply given. */
export type ClassGearGroup = GearOption[];

const SIMPLE_MELEE = ['Club', 'Dagger', 'Greatclub', 'Handaxe', 'Javelin', 'Light Hammer', 'Mace', 'Quarterstaff', 'Sickle', 'Spear'];
const SIMPLE = [...SIMPLE_MELEE, 'Light Crossbow', 'Dart', 'Shortbow', 'Sling'];
const MARTIAL_MELEE = [
  'Battleaxe',
  'Flail',
  'Glaive',
  'Greataxe',
  'Greatsword',
  'Halberd',
  'Lance',
  'Longsword',
  'Maul',
  'Morningstar',
  'Pike',
  'Rapier',
  'Scimitar',
  'Shortsword',
  'Trident',
  'War Pick',
  'Warhammer',
  'Whip',
];
const MARTIAL = [...MARTIAL_MELEE, 'Blowgun', 'Hand Crossbow', 'Heavy Crossbow', 'Longbow', 'Net'];

/** The "any ..." kinds of the class tables: what to call the question and what can be answered. */
export const GEAR_KINDS: Record<string, [string, readonly string[]]> = {
  weaponSimple: ['Simple weapon', SIMPLE],
  weaponSimpleMelee: ['Simple melee weapon', SIMPLE_MELEE],
  weaponMartial: ['Martial weapon', MARTIAL],
  weaponMartialMelee: ['Martial melee weapon', MARTIAL_MELEE],
  instrumentMusical: ['Musical instrument', INSTRUMENTS],
  toolArtisan: ["Artisan's tools", ARTISAN_TOOLS],
  focusSpellcastingArcane: ['Arcane focus', ['Crystal', 'Orb', 'Rod', 'Staff', 'Wand']],
  focusSpellcastingDruidic: ['Druidic focus', ['Sprig of Mistletoe', 'Totem', 'Wooden Staff', 'Yew Wand']],
  focusSpellcastingHoly: ['Holy symbol', ['Amulet', 'Emblem', 'Reliquary']],
};

/** "Chain Mail, 2× Handaxe, 10 GP" */
export const gearText = (items: readonly GearEntry[], gp: number): string =>
  [...items.map((e) => (e.qty > 1 ? `${e.qty}× ${e.name}` : e.name)), ...(gp ? [`${gp} GP`] : [])].join(', ');

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(Number(v)) || min));
const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);

/** What a pack or an editor sends, cut down to a well formed list. */
export function sanitizeClassGear(input: unknown): ClassGearGroup[] {
  return list(input, 12)
    .map((group) =>
      list(group, 6).flatMap((o: any): GearOption[] => {
        const items = list(o?.items, 20).flatMap((e: any): GearEntry[] => {
          const name = text(e?.name, 80);
          const choices = list(e?.choices, 60)
            .map((c) => text(c, 80))
            .filter(Boolean);
          return name ? [{ name, qty: num(e.qty, 1, 999), ...(choices.length ? { choices } : {}) }] : [];
        });
        const gp = num(o?.gp, 0, 100000);
        const key = text(o?.key, 4);
        return key && (items.length || gp) ? [{ key, text: text(o.text, 300) || gearText(items, gp), items, gp }] : [];
      }),
    )
    .filter((group) => group.length);
}
