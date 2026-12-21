// Magic items whose effect is a number, and the magic bonus of a weapon. By NAME, so it works for an item of any catalog and for one typed by
// hand (the sheet's catalog carries no item list): the same trust as the armor class a sheet is typed with.
import type { Ability } from './character';
import { damageTypesInName } from './heroDefense';

export const ATTUNE_MAX = 3;

export interface MagicEffect {
  /** Needs attunement: counts only when the entry is attuned. */
  attune: boolean;
  ac?: number;
  /** AC only with no armor worn and no shield carried. */
  bareAc?: number;
  saves?: number;
  checks?: number;
  /** The ability becomes this, if it is lower. */
  set?: [Ability, number];
  /** Resistance to the damage types its name gives ("Ring of Resistance (Fire)"). */
  resist?: boolean;
  /** Advantage on saving throws against spells (Mantle of Spell Resistance). */
  spellSaves?: boolean;
  /** Found inside a longer name too ("Plate Armor of Resistance (Cold)"), not only as the whole name. */
  inName?: boolean;
  /** What the sheet says about it. */
  note: string;
}

const protection: MagicEffect = { attune: true, ac: 1, saves: 1, note: '+1 AC és mentő' };
const luck: MagicEffect = { attune: true, saves: 1, checks: 1, note: '+1 mentő és képességpróba' };
const sets = (ability: Ability, value: number, label: string): MagicEffect => ({ attune: true, set: [ability, value], note: `${label} ${value}` });

const resistance: MagicEffect = { attune: true, resist: true, inName: true, note: 'ellenállás a nevében álló sebzéstípusra (pl. „(Fire)”)' };

const ITEMS: Record<string, MagicEffect> = {
  ringofresistance: resistance,
  armorofresistance: resistance,
  mantleofspellresistance: { attune: true, spellSaves: true, note: 'előny a varázslatok elleni mentőkre' },
  ringofprotection: protection,
  cloakofprotection: protection,
  stoneofgoodluck: luck,
  stoneofgoodluckluckstone: luck,
  luckstone: luck,
  bracersofdefense: { attune: true, bareAc: 2, note: '+2 AC páncél és pajzs nélkül' },
  gauntletsofogrepower: sets('str', 19, 'Erő'),
  headbandofintellect: sets('int', 19, 'Intelligencia'),
  amuletofhealth: sets('con', 19, 'Állóképesség'),
  beltofhillgiantstrength: sets('str', 21, 'Erő'),
  beltofstonegiantstrength: sets('str', 23, 'Erő'),
  beltoffrostgiantstrength: sets('str', 23, 'Erő'),
  beltoffiregiantstrength: sets('str', 25, 'Erő'),
  beltofcloudgiantstrength: sets('str', 27, 'Erő'),
  beltofstormgiantstrength: sets('str', 29, 'Erő'),
};

const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');

export const magicEffect = (name: string): MagicEffect | undefined => {
  const key = keyOf(name);
  if (Object.hasOwn(ITEMS, key)) return ITEMS[key];
  const inside = Object.entries(ITEMS).find(([k, m]) => m.inName && key.includes(k));
  return inside?.[1];
};

/** The "+1" of a magic weapon: from any of the texts that name it ("Longsword +1", "+2 fegyver"), at most 3. */
export function magicPlus(...texts: (string | undefined)[]): number {
  return Math.max(0, ...texts.map((t) => Number(/(?:^|[\s,(])\+([1-3])\b/.exec(t ?? '')?.[1] ?? 0)));
}

export interface MagicTotals {
  ac: number;
  bareAc: number;
  saves: number;
  checks: number;
  set: Partial<Record<Ability, number>>;
  /** Damage types resisted (by the items' names). */
  resist: string[];
  /** The items that give advantage on saves against spells (their names). */
  spellSaves: string[];
}

/** What the worn (and, where needed, attuned) items add up to. Two of the same item count once. */
export function magicTotals(equipment: { name: string; equipped: boolean; attuned?: boolean }[]): MagicTotals {
  const total: MagicTotals = { ac: 0, bareAc: 0, saves: 0, checks: 0, set: {}, resist: [], spellSaves: [] };
  const seen = new Set<string>();
  let attuned = 0;
  for (const e of equipment) {
    const m = magicEffect(e.name);
    const key = e.name.toLowerCase();
    if (!m || !e.equipped || seen.has(key) || (m.attune && (!e.attuned || ++attuned > ATTUNE_MAX))) continue;
    seen.add(key);
    total.ac += m.ac ?? 0;
    total.bareAc += m.bareAc ?? 0;
    total.saves += m.saves ?? 0;
    total.checks += m.checks ?? 0;
    if (m.set) total.set[m.set[0]] = Math.max(total.set[m.set[0]] ?? 0, m.set[1]);
    if (m.resist) for (const t of damageTypesInName(e.name)) if (!total.resist.includes(t)) total.resist.push(t);
    if (m.spellSaves) total.spellSaves.push(e.name);
  }
  return total;
}

// ---------- magic weapons: the extra damage of a weapon by its name ----------

/** What a magic weapon adds to its attacks: a bonus, a die of damage on every hit, dice against some kinds of creatures. */
export interface WeaponMagic {
  attune: boolean;
  /** The weapon's own +N (a Sun Blade is +2); the "+1" of the name counts too, the bigger one. */
  plus?: number;
  /** Extra damage on every hit (Flame Tongue: 2d6 fire). */
  extra?: { dice: string; type: string };
  /** Extra damage against these creature types (Dragon Slayer: 3d6 to a dragon); no type: the weapon's own. */
  slayer?: { dice: string; type?: string; vs: string[] };
  note: string;
}

const WEAPONS: Record<string, WeaponMagic> = {
  flametongue: { attune: true, extra: { dice: '2d6', type: 'fire' }, note: '+2d6 tűz sebzés (lángra lobbantva)' },
  frostbrand: { attune: true, extra: { dice: '1d6', type: 'cold' }, note: '+1d6 hideg sebzés' },
  sunblade: { attune: true, plus: 2, slayer: { dice: '1d8', type: 'radiant', vs: ['undead'] }, note: '+2, élőholtnak +1d8 sugárzó' },
  holyavenger: { attune: true, plus: 3, slayer: { dice: '2d10', type: 'radiant', vs: ['fiend', 'undead'] }, note: '+3, ördögnek és élőholtnak +2d10 sugárzó' },
  maceofdisruption: { attune: true, slayer: { dice: '2d6', type: 'radiant', vs: ['fiend', 'undead'] }, note: 'ördögnek és élőholtnak +2d6 sugárzó' },
  dragonslayer: { attune: false, plus: 1, slayer: { dice: '3d6', vs: ['dragon'] }, note: '+1, sárkánynak +3d6' },
  giantslayer: { attune: false, plus: 1, slayer: { dice: '2d6', vs: ['giant'] }, note: '+1, óriásnak +2d6' },
  dwarventhrower: { attune: true, plus: 3, note: '+3 fegyver' },
  defender: { attune: true, plus: 3, note: '+3 fegyver' },
  vorpalsword: { attune: true, plus: 3, note: '+3 fegyver' },
  luckblade: { attune: true, plus: 1, note: '+1 fegyver' },
  ninelivesstealer: { attune: true, plus: 2, note: '+2 fegyver' },
  scimitarofspeed: { attune: true, plus: 2, note: '+2 fegyver' },
  berserkeraxe: { attune: true, plus: 1, note: '+1 fegyver' },
  daggerofvenom: { attune: false, plus: 1, note: '+1 fegyver' },
};

/** The magic weapon a name holds ("Flame Tongue Longsword", "Longsword (Frost Brand)"), if any. */
export function weaponMagic(...names: (string | undefined)[]): WeaponMagic | undefined {
  for (const n of names) {
    const key = keyOf(n ?? '');
    const hit = Object.keys(WEAPONS).find((k) => key.includes(k));
    if (hit) return WEAPONS[hit];
  }
  return undefined;
}

/** What the sheet shows of an item by its name: whether it needs attunement, and its note. */
export function itemMagicInfo(name: string): { attune: boolean; note: string } | undefined {
  const m = magicEffect(name) ?? weaponMagic(name);
  return m && { attune: m.attune, note: m.note };
}
