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
