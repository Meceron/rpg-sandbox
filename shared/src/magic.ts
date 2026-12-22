// Magic items whose effect is a number, and the magic bonus of a weapon. By NAME, so it works for an item of any catalog and for one typed by
// hand (the sheet's catalog carries no item list): the same trust as the armor class a sheet is typed with.
import type { Ability } from './character';
import { damageTypesInName } from './heroDefense';
import type { ItemDef } from './item';
import { weaponKind } from './mastery';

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
    // a held, attuned staff's resistance (Staff of Fire, Staff of Frost)
    const staff = e.equipped && e.attuned ? chargedItem(e.name)?.resist : undefined;
    if (staff && !total.resist.includes(staff)) total.resist.push(staff);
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

/** Magic weapons whose base weapon is not in their name. */
const BASES: Record<string, string> = { sunblade: 'longsword', dwarventhrower: 'warhammer' };
const wordsOf = (name: string) =>
  ` ${name
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()} `;

/**
 * The weapon an entry of the equipment is, with the numbers of its base: a mundane weapon is itself; a magic weapon of the catalogs has no
 * damage of its own ("Flame Tongue": any sword), its base is the weapon its name holds ("Flame Tongue Longsword", "Dagger of Venom"), the
 * longest one. The id and the rarity stay the magic item's. Undefined: not a weapon, or nothing says which.
 */
export function weaponOf(e: { name: string; itemId?: string }, items: readonly ItemDef[]): ItemDef | undefined {
  const own = e.itemId ? items.find((i) => i.id === e.itemId) : undefined;
  if (!own || own.damage) return own?.damage ? own : undefined;
  if (own.category !== 'weapon' || !own.rarity) return undefined;
  const known = Object.entries(BASES).find(([k]) => keyOf(own.name).includes(k))?.[1];
  const said = wordsOf(`${e.name} | ${own.name} | ${known ?? ''}`);
  const base = items
    .filter((i) => i.category === 'weapon' && !i.rarity && !!i.damage && said.includes(wordsOf(weaponKind(i.name))))
    .sort((a, b) => b.name.length - a.name.length)[0];
  return base && { ...base, id: own.id, rarity: own.rarity, ...(own.bonus ? { bonus: own.bonus } : {}) };
}
/** A magic weapon of the catalog with no base weapon known: no attack can be made with it until its name says one. */
export const lacksBase = (e: { name: string; itemId?: string }, items: readonly ItemDef[]): boolean => {
  const own = e.itemId ? items.find((i) => i.id === e.itemId) : undefined;
  return own?.category === 'weapon' && !!own.rarity && !own.damage && !weaponOf(e, items);
};

/** What the sheet shows of an item by its name: whether it needs attunement, and its note. */
export function itemMagicInfo(name: string): { attune: boolean; note: string } | undefined {
  const m = magicEffect(name) ?? weaponMagic(name) ?? chargedItem(name);
  return m && { attune: m.attune, note: m.note };
}

// ---------- items with charges: wands and staves that cast spells ----------

/** A spell a charged item casts: its name, the charges it costs, and whether more charges raise its level (a wand's Fireball). */
export interface ChargeSpell {
  name: string;
  cost: number;
  /** Each charge over the cost raises the spell's level by one (up to the 9th). */
  perLevel?: boolean;
  /** The highest level the item casts it at (Staff of Healing's Cure Wounds: 4th). */
  maxLevel?: number;
}

export interface ChargedItem {
  attune: boolean;
  max: number;
  /** The charges it regains a day (at dawn; here with a long rest): "1d6+1". */
  regain: string;
  /** The item's own save DC (a wand of fireballs: 15); none: the wielder's. */
  dc?: number;
  /** Resistance while it is held, attuned (a Staff of Fire: fire). */
  resist?: string;
  spells: ChargeSpell[];
  note: string;
}

const wand = (spell: string, dc: number, attune = true): ChargedItem => ({
  attune,
  max: 7,
  regain: '1d6+1',
  dc,
  spells: [{ name: spell, cost: 1, perLevel: true }],
  note: `7 töltet: ${spell} (DC ${dc}, töltetenként egy szinttel magasabb)`,
});

const CHARGED: Record<string, ChargedItem> = {
  wandofmagicmissiles: { ...wand('Magic Missile', 0, false), dc: undefined, note: '7 töltet: Magic Missile (töltetenként egy szinttel magasabb)' },
  wandoffireballs: wand('Fireball', 15),
  wandoflightningbolts: wand('Lightning Bolt', 15),
  wandofweb: { attune: true, max: 7, regain: '1d6+1', dc: 15, spells: [{ name: 'Web', cost: 1 }], note: '7 töltet: Web (DC 15)' },
  wandofbinding: {
    attune: true,
    max: 7,
    regain: '1d6+1',
    dc: 17,
    spells: [
      { name: 'Hold Monster', cost: 5 },
      { name: 'Hold Person', cost: 2 },
    ],
    note: '7 töltet: Hold Monster (5), Hold Person (2), DC 17',
  },
  wandoffear: {
    attune: true,
    max: 7,
    regain: '1d6+1',
    dc: 15,
    spells: [
      { name: 'Command', cost: 1 },
      { name: 'Fear', cost: 2 },
    ],
    note: '7 töltet: Command (1), Fear (2), DC 15',
  },
  wandofpolymorph: { attune: true, max: 7, regain: '1d6+1', dc: 15, spells: [{ name: 'Polymorph', cost: 1 }], note: '7 töltet: Polymorph (DC 15)' },
  wandofsecrets: { attune: false, max: 3, regain: '1d3', spells: [], note: '3 töltet: csapdák és titkos ajtók (a DM mondja meg)' },
  staffofhealing: {
    attune: true,
    max: 10,
    regain: '1d6+4',
    spells: [
      { name: 'Cure Wounds', cost: 1, perLevel: true, maxLevel: 4 },
      { name: 'Lesser Restoration', cost: 2 },
      { name: 'Mass Cure Wounds', cost: 5 },
    ],
    note: '10 töltet: Cure Wounds (szintenként 1), Lesser Restoration (2), Mass Cure Wounds (5)',
  },
  staffoffire: {
    attune: true,
    max: 10,
    regain: '1d6+4',
    spells: [
      { name: 'Burning Hands', cost: 1 },
      { name: 'Fireball', cost: 3 },
      { name: 'Wall of Fire', cost: 4 },
    ],
    resist: 'fire',
    note: '10 töltet: Burning Hands (1), Fireball (3), Wall of Fire (4); ellenállás tűzre',
  },
  staffoffrost: {
    attune: true,
    max: 10,
    regain: '1d6+4',
    spells: [
      { name: 'Cone of Cold', cost: 5 },
      { name: 'Fog Cloud', cost: 1 },
      { name: 'Ice Storm', cost: 4 },
      { name: 'Wall of Ice', cost: 4 },
    ],
    resist: 'cold',
    note: '10 töltet: Cone of Cold (5), Fog Cloud (1), Ice Storm (4), Wall of Ice (4); ellenállás hidegre',
  },
};

/** The charged item a name holds ("Wand of Fireballs", "Bot: Staff of Healing"), if any. */
export function chargedItem(name: string): ChargedItem | undefined {
  const key = keyOf(name);
  const hit = Object.keys(CHARGED).find((k) => key.includes(k));
  return hit ? CHARGED[hit] : undefined;
}

/** The charges a casting of the spell at the level costs from the item; null: the item does not cast it so (that level, that spell). */
export function chargeCost(item: ChargedItem, spell: { name: string; level: number }, level: number): number | null {
  const s = item.spells.find((x) => x.name.toLowerCase() === spell.name.toLowerCase());
  if (!s || level < spell.level) return null;
  if (level > spell.level && !s.perLevel) return null;
  if (s.maxLevel && level > s.maxLevel) return null;
  return s.cost + (level - spell.level);
}

/** The key an item's spent charges are counted under (Token.featureUsed), by its equipment entry. */
export const chargeKey = (equipmentId: string): string => `charges:${equipmentId}`;
