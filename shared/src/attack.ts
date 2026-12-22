// Attacks: what a token can attack with (a bestiary action, a weapon of a character sheet, a hand-typed attack), and how one
// attack resolves (d20 against the target's AC, critical hits, damage). Pure functions: the dice come in as numbers, so the
// server can use the values of the 3D dice (or its own random ones) and the tests can use fixed ones.
import { martialDie, modernMonk } from './features';
import { masteryFits, weaponKind } from './mastery';
import { weaponTrained } from './training';
import type { Ability, Character, Derived, Trait } from './character';
import type { ItemDef } from './item';
import { magicPlus, weaponMagic, weaponOf } from './magic';
import type { TokenRider } from './types';

export interface DamagePart {
  /** "2d6", or "" for a flat amount. */
  dice: string;
  /** Added once (the modifier), may be negative. */
  flat: number;
  /** slashing, fire, ... */
  type: string;
}

export interface AttackOption {
  id: string;
  name: string;
  /** Added to the d20. */
  bonus: number;
  damage: DamagePart[];
  /** Melee reach in feet (null = no melee use). */
  reach: number | null;
  /** Ranged: normal and long range in feet (null = no ranged use). */
  range: [number, number] | null;
  source: 'monster' | 'weapon' | 'unarmed' | 'custom';
  /** A weapon with the finesse property (a Sneak Attack may use it). */
  finesse?: boolean;
  /** The weapon's mastery property (2024), when the hero has Weapon Mastery for this kind of weapon. */
  mastery?: string;
  /** The ability modifier of a weapon's attack (Graze's damage; taken off a Cleave or a Light extra attack). */
  abilityMod?: number;
  /** A whole attack action in one: the ids of the attacks it is made of, in order (the Multiattack of a monster, the Extra Attack of a hero). */
  steps?: string[];
  /** Great Weapon Fighting on a two-handed (or versatile) melee weapon: a 1 or 2 of the weapon's dice counts as 3 (2014 wording: rerolled once). */
  gwf?: 'min3' | 'reroll';
  /** A weapon Polearm Master works with (glaive, halberd, pike, quarterstaff, spear, a heavy reach weapon), held. */
  polearm?: boolean;
  /** An attack made with the bonus action after the Attack action (Polearm Master's strike with the butt end). */
  bonusAction?: boolean;
  /** A weapon with the light property: its extra attack (two-weapon fighting, Nick). */
  light?: boolean;
  /** A weapon with the heavy property (Great Weapon Master). */
  heavy?: boolean;
  /** A versatile melee weapon (Battering Roots). */
  versatile?: boolean;
  /** A ranged weapon (one with ammunition, a dart), not a thrown melee weapon (2014 Sharpshooter). */
  rangedWeapon?: boolean;
  /** A weapon with the loading property: one shot with it per action, bonus action or reaction (Crossbow Expert ignores it). */
  loading?: boolean;
  /** A monster's Swallow: this attack (its bite) swallows the grappled target it hits. */
  swallow?: boolean;
  /** A crossbow (Crossbow Expert): `hand` for the hand crossbow. */
  crossbow?: 'hand' | 'other';
  /** A weapon the hero is not trained with (proficient in): no proficiency bonus to hit, no mastery. */
  untrained?: boolean;
  /** The fighting style that changed this option (Archery, Dueling ...), for the list. */
  style?: string;
  /** A magic weapon (its name says +N, or it is a known magic weapon): its blows count as magical. */
  magical?: boolean;
  /** A magic weapon's extra damage against some creature types (Dragon Slayer, Sun Blade ...): added to a hit on such a creature. */
  slayer?: { dice: string; type: string; vs: string[]; name: string };
  /** A hero's weapon: the equipment entry and the catalog item it is made from (a spell on the weapon, Magic Weapon, goes with these). */
  equipmentId?: string;
  itemId?: string;
}

// ---------- buffs on the hits (Token.riders) ----------

/**
 * Whether a buff on a creature's hits counts for an attack: a weapon / melee one, a touched weapon (Magic Weapon ...) only with that
 * weapon (two of the same weapon are one attack option, so the catalog item counts too). How near the target is (`within`) is the
 * caller's; no `opt` (a spell attack): no touched weapon counts.
 */
export function riderFits(r: TokenRider, source: string, melee: boolean, opt?: Pick<AttackOption, 'equipmentId' | 'itemId'>): boolean {
  const weapon = source === 'weapon';
  return (
    !r.weaponDie && // Shillelagh is in the weapon's own option
    (!r.weaponId || (!!opt && (opt.equipmentId === r.weaponId || (!!r.weaponItemId && opt.itemId === r.weaponItemId)))) &&
    (!r.weaponOnly || weapon) &&
    (!r.strike || weapon || source === 'unarmed') &&
    (!r.meleeOnly || melee)
  );
}

/** The damage parts of the buffs: their dice (of their type, else the attack's `kind`) and a flat bonus. */
export function riderParts(riders: TokenRider[], kind: string): DamagePart[] {
  return riders.flatMap((r) => [
    ...(r.dice ? [{ dice: r.dice, flat: 0, type: r.type || kind }] : []),
    ...(r.flat ? [{ dice: '', flat: r.flat, type: kind }] : []),
  ]);
}

/**
 * An attack option as the attack list shows it: with the buffs that count for it wherever the target stands (Magic Weapon's +1 on its
 * weapon, Divine Favor's 1d4 ...). A buff that hangs on the distance (Spirit Shroud) or takes dice off (Reduce) is left to the attack's log.
 * An Extra Attack (the same weapon again) gets them too. `spells`: the buffs' names. The option the server resolves stays as it is (the buffs are added there).
 */
export function withRiders(o: AttackOption, riders: TokenRider[] | undefined): { bonus: number; damage: DamagePart[]; spells: string[] } {
  const melee = o.reach !== null;
  const counted = (riders ?? []).filter((r) => r.within === undefined && !r.minus && (r.attackBonus || r.dice || r.flat) && riderFits(r, o.source, melee, o));
  // a Multiattack of different attacks: its first one's numbers are no measure of the rest
  if (!counted.length || new Set(o.steps).size > 1) return { bonus: o.bonus, damage: o.damage, spells: [] };
  return {
    bonus: o.bonus + counted.reduce((n, r) => n + (r.attackBonus ?? 0), 0),
    damage: [...o.damage, ...riderParts(counted, o.damage[0]?.type ?? '')],
    spells: [...new Set(counted.map((r) => r.spell))],
  };
}

export const ATTACK_LIMITS = { name: 60, bonus: 30, parts: 4, dice: 30 } as const;

const DICE = /^(\d+)d(\d+)$/i;

/** "2d6" -> { count: 2, sides: 6 }; anything else (or too big) -> null. */
export function parseDice(dice: string): { count: number; sides: number } | null {
  const m = DICE.exec(dice.trim());
  if (!m) return null;
  const count = Number(m[1]);
  const sides = Number(m[2]);
  return count >= 1 && count <= ATTACK_LIMITS.dice && sides >= 2 && sides <= 100 ? { count, sides } : null;
}

/** "1d8 + 3", "2d6-1", "4d8", "5" -> one damage part; null when it is not a damage expression. */
export function parseDamageExpr(expr: string, type = ''): DamagePart | null {
  const e = expr.replace(/\s+/g, ''); // without spaces, the patterns below have one way to match (no slow backtracking)
  const bare = /^(\d+)$/.exec(e); // a flat amount
  if (bare) return { dice: '', flat: Number(bare[1]), type: type.trim().slice(0, 20) };
  const m = /^(\d+d\d+)?(?:([+-])(\d+))?$/i.exec(e);
  if (!m || (!m[1] && !m[3])) return null;
  if (m[1] && !parseDice(m[1])) return null;
  const flat = m[3] ? (m[2] === '-' ? -1 : 1) * Number(m[3]) : 0;
  if (!m[1] && m[2] === '-') return null; // a plain "-3" is no damage
  return { dice: m[1]?.toLowerCase() ?? '', flat, type: type.trim().slice(0, 20) };
}

// ---------- bestiary actions ----------

/** The damage that follows "Hit:" in a statblock action: "5 (1d6 + 2) piercing damage plus 3 (1d6) fire damage". */
function hitDamage(text: string): DamagePart[] {
  const hit = /(?:Hit|Találat):\s*/i.exec(text);
  if (!hit) return [];
  let rest = text.slice(hit.index + hit[0].length);
  const parts: DamagePart[] = [];
  // "12 (2d6 + 5) slashing damage" or a flat "1 piercing damage"
  const one = /^(\d+)\s*(?:\(([^)]*)\)\s*)?([a-z]+)(?:\s+or\s+[a-z]+)?\s+damage/i;
  for (;;) {
    const m = one.exec(rest);
    if (!m) break;
    const expr = m[2] ?? m[1];
    const part = parseDamageExpr(expr.replace(/\s+/g, ' '), m[3]);
    if (part) parts.push(part);
    rest = rest.slice(m[0].length);
    const more = /^\s*(?:,\s*)?(?:plus|and)\s+/i.exec(rest); // only "plus ..." continues: "..., or 6 (1d8 + 2)" is the same attack used otherwise
    if (!more) break;
    rest = rest.slice(more[0].length);
  }
  return parts.slice(0, ATTACK_LIMITS.parts);
}

/**
 * The attack head of a statblock action, in the three wordings the catalog holds: the 2014 one ("Melee Weapon Attack: +4 to hit"), the
 * 2024 one ("Melee or Ranged Attack Roll: +5") and the 5e.tools importer's Hungarian one ("Közel- vagy távolsági támadás: +5").
 */
function attackHead(text: string): { kinds: string[]; bonus: number } | null {
  const en = /(Melee|Ranged)(?:\s+or\s+(Melee|Ranged))?\s+(?:(?:Weapon|Spell)\s+Attack:\s*([+-]\d+)\s+to hit|Attack Roll:\s*([+-]\d+))/i.exec(text);
  if (en) return { kinds: [en[1], en[2]].filter(Boolean).map((k) => k.toLowerCase()), bonus: Number(en[3] ?? en[4]) };
  const hu = /(Közelharci|Távolsági|Közel- vagy távolsági)\s+támadás:\s*([+-]\d+)/i.exec(text);
  if (!hu) return null;
  const w = hu[1].toLowerCase();
  return { kinds: w.startsWith('közel-') ? ['melee', 'ranged'] : [w.startsWith('közel') ? 'melee' : 'ranged'], bonus: Number(hu[2]) };
}

/** A statblock action ("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: ...") as an attack; null for everything else. */
export function parseMonsterAttack(action: Trait, index = 0): AttackOption | null {
  const text = action.text ?? '';
  const head = attackHead(text);
  if (!head) return null;
  const damage = hitDamage(text);
  if (!damage.length) return null;
  const reach = /reach\s+(\d+)\s*ft/i.exec(text);
  const range = /range\s+(\d+)(?:\s*\/\s*(\d+))?\s*ft/i.exec(text);
  const kinds = head.kinds;
  const melee = kinds.includes('melee') || !!reach;
  const ranged = kinds.includes('ranged') || !!range;
  return {
    id: `m${index}`,
    name: action.name.slice(0, ATTACK_LIMITS.name),
    bonus: head.bonus,
    damage,
    reach: melee ? (reach ? Number(reach[1]) : 5) : null,
    range: ranged ? (range ? [Number(range[1]), Number(range[2] ?? range[1])] : [30, 30]) : null,
    source: 'monster',
  };
}

export const monsterAttacks = (actions: Trait[]): AttackOption[] =>
  actions.flatMap((a, i) => {
    const o = parseMonsterAttack(a, i);
    return o ? [o] : [];
  });

// ---------- weapons of a character sheet ----------

const modOf = (d: Derived, a: Ability): number => d.mods[a];

/**
 * Everything a character can hit with: the weapons in the equipment (catalog items with a damage die) and a bare fist, the weapons in hand
 * first. `heldOnly` (in a fight): the carried ones are left out, unless the hero holds no weapon at all (a sheet that never marked one).
 */
/** The weapons of Polearm Master by name (2014: glaive, halberd, pike, quarterstaff, spear; 2024 also any heavy reach weapon). */
const POLEARMS = /\b(glaive|halberd|pike|quarterstaff|spear)\b/i;

export function characterAttacks(c: Character, d: Derived, items: ItemDef[], { heldOnly = false } = {}): AttackOption[] {
  const out: AttackOption[] = [];
  const str = modOf(d, 'str');
  const dex = modOf(d, 'dex');
  const seen = new Set<string>();
  // the fighting styles (2024: Fighting Style feats) that shape the attacks
  const style = (name: string) => d.features.find((f) => f.name.trim().toLowerCase() === name);
  const archery = !!style('archery');
  const dueling = !!style('dueling');
  const thrownStyle = !!style('thrown weapon fighting');
  const gwfText = style('great weapon fighting')?.text ?? (style('great weapon fighting') ? ' ' : undefined);
  const gwf: AttackOption['gwf'] = gwfText === undefined ? undefined : /\breroll\b/i.test(gwfText) ? 'reroll' : 'min3';
  const unarmedStyle = !!style('unarmed fighting');
  const wielded = c.equipment.filter((e) => e.equipped && !!weaponOf(e, items));
  const shielded = c.equipment.some((e) => e.equipped && e.kind === 'shield');
  const weapons = heldOnly && wielded.length ? wielded : [...c.equipment].sort((a, b) => Number(b.equipped) - Number(a.equipped));
  for (const e of weapons) {
    const item = weaponOf(e, items);
    const m = item?.damage ? /^(\d+(?:d\d+)?)\s*(\w+)?/i.exec(item.damage) : null;
    const kind = `${item?.id} ${item?.name}`; // two magic weapons of one catalog entry may have two bases
    if (!item || !m || seen.has(kind)) continue;
    seen.add(kind);
    const props = item.properties.filter((p): p is string => typeof p === 'string').map((p) => p.toLowerCase());
    const has = (p: string) => props.some((x) => x.startsWith(p));
    const sort = weaponKind(item.name);
    // the normal and the long range as the catalog writes it: "Thrown (30/120)", "Ammunition (Range 30/120; Bolt)", "Range (30/120)"
    const feet = props.map((p) => /^(?:thrown|ammunition|range)\b[^\d]{0,12}(\d{1,4})\/(\d{1,4})/.exec(p)).find((x) => !!x);
    const far: [number, number] | undefined = feet ? [Number(feet[1]), Number(feet[2])] : undefined;
    const ammo = has('ammunition');
    const thrown = has('thrown');
    const finesse = has('finesse');
    // a magic weapon by its name (Flame Tongue, Sun Blade ...): its bonus, its extra damage; one that needs attunement only when attuned
    const wm = weaponMagic(e.name, items.find((i) => i.id === item.id)?.name);
    const wmOn = wm && (!wm.attune || !!e.attuned) ? wm : undefined;
    const plus = Math.max(magicPlus(item.bonus, e.name, item.name), wmOn?.plus ?? 0);
    // a weapon the hero is not trained with: no proficiency bonus to hit, and its mastery cannot be used
    const trained = weaponTrained(d.training ?? null, item.name, props);
    // Weapon Mastery: only the kinds of weapons the hero chose (none chosen yet: every weapon)
    const mastery =
      trained && d.features.some((f) => /^weapon mastery\b/i.test(f.name.trim())) && masteryFits(c.masteries, item.name, e.name)
        ? item.mastery?.[0]?.split('|')[0]
        : undefined;
    const make = (suffix: string, mod: number, reach: number | null, range: [number, number] | null): AttackOption => {
      // Archery: +2 to hit with a ranged weapon; Dueling: +2 damage with a one-handed melee weapon and no other weapon; Thrown Weapon
      // Fighting: +2 damage on a throw; Great Weapon Fighting: the weapon's low dice count as 3 with a two-handed (versatile) melee weapon
      const melee = reach !== null;
      const hit = archery && ammo ? 2 : 0;
      const duel = dueling && melee && !has('two-handed') && wielded.length <= 1 ? 2 : 0;
      const toss = thrownStyle && !melee && thrown ? 2 : 0;
      const great = gwf && melee && (has('two-handed') || has('versatile')) ? gwf : undefined;
      const styleName = hit ? 'Archery' : duel ? 'Dueling' : toss ? 'Thrown Weapon Fighting' : great ? 'Great Weapon Fighting' : '';
      return {
        id: `w${out.length}`,
        name: `${e.name}${suffix}`.slice(0, ATTACK_LIMITS.name),
        bonus: mod + (trained ? d.proficiency : 0) + plus + hit,
        damage: [
          // a blowgun's needle is a flat 1
          /d/i.test(m[1])
            ? { dice: m[1].toLowerCase(), flat: mod + plus + duel + toss, type: (m[2] ?? '').toLowerCase() }
            : { dice: '', flat: Math.max(0, Number(m[1]) + mod + plus + duel + toss), type: (m[2] ?? '').toLowerCase() },
          ...(wmOn?.extra ? [{ dice: wmOn.extra.dice, flat: 0, type: wmOn.extra.type }] : []),
        ],
        reach,
        range,
        source: 'weapon',
        equipmentId: e.id,
        itemId: item.id,
        ...(finesse ? { finesse: true } : {}),
        ...(plus > 0 || wmOn || item.rarity ? { magical: true } : {}),
        ...(wmOn?.slayer ? { slayer: { dice: wmOn.slayer.dice, type: wmOn.slayer.type ?? (m[2] ?? '').toLowerCase(), vs: wmOn.slayer.vs, name: e.name } } : {}),
        ...(has('heavy') ? { heavy: true } : {}),
        ...(melee && has('versatile') ? { versatile: true } : {}),
        ...(has('light') ? { light: true } : {}),
        ...(melee && e.equipped && (POLEARMS.test(item.name) || (has('heavy') && has('reach'))) ? { polearm: true } : {}),
        ...(!melee && (ammo || /\bdarts?\b/i.test(item.name)) ? { rangedWeapon: true } : {}),
        ...(!melee && has('loading') ? { loading: true } : {}),
        ...(/crossbow/.test(sort) ? { crossbow: /hand crossbow/.test(sort) ? ('hand' as const) : ('other' as const) } : {}),
        abilityMod: mod,
        ...(mastery ? { mastery } : {}),
        ...(trained ? {} : { untrained: true }),
        ...(great ? { gwf: great } : {}),
        ...(styleName ? { style: styleName } : {}),
      };
    };
    if (ammo)
      out.push(
        make(
          '',
          dex,
          null,
          far ?? (/longbow/.test(sort) ? [150, 600] : /heavy crossbow/.test(sort) ? [100, 400] : /hand crossbow/.test(sort) ? [30, 120] : [80, 320]),
        ),
      );
    else {
      out.push(make('', finesse ? Math.max(str, dex) : str, has('reach') ? 10 : 5, null));
      if (thrown) out.push(make(' (hajítva)', finesse ? Math.max(str, dex) : str, null, far ?? [20, 60]));
    }
  }
  // Polearm Master: a bonus-action strike with the other end of the polearm in hand (1d4 bludgeoning, the weapon's modifiers)
  const pole = d.features.some((f) => /^polearm master\b/i.test(f.name.trim())) ? out.find((o) => o.polearm) : undefined;
  if (pole)
    out.push({
      ...pole,
      id: 'pole',
      name: `${pole.name} – nyél vége`.slice(0, ATTACK_LIMITS.name),
      damage: [{ dice: '1d4', flat: pole.damage[0]?.flat ?? 0, type: 'bludgeoning' }],
      bonusAction: true,
      mastery: undefined,
      style: 'Polearm Master',
    });
  // a monk's Martial Arts: the Dexterity or Strength modifier, and a die that grows with the level instead of a flat 1
  const martial = d.features.some((f) => /^martial arts\b/i.test(f.name.trim()));
  const fist = martial ? Math.max(str, dex) : str;
  // Unarmed Fighting: a d6 (a d8 with no weapon and no shield in hand) + Strength; a monk keeps the bigger die
  const monkDie = martial ? martialDie(c.level, modernMonk(d.features)) : 0;
  const styleDie = unarmedStyle ? (!wielded.length && !shielded ? 8 : 6) : 0;
  const fistDie = Math.max(monkDie, styleDie);
  out.push({
    id: 'unarmed',
    name: 'Ütés (fegyvertelen)',
    bonus: fist + d.proficiency,
    damage: [fistDie ? { dice: `1d${fistDie}`, flat: fist, type: 'bludgeoning' } : { dice: '', flat: Math.max(1, 1 + str), type: 'bludgeoning' }],
    ...(styleDie > monkDie ? { style: 'Unarmed Fighting' } : {}),
    reach: 5,
    range: null,
    source: 'unarmed',
  });
  return out;
}

// ---------- how many attacks one Attack action gives ----------

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** "The brute makes two attacks" / "makes three Rend attacks" / "one Bite attack and one Tentacle attack": how many attacks the Multiattack action gives (1 when there is none). */
export function multiattackCount(actions: Trait[]): number {
  const m = actions.find((a) => /^multiattack/i.test(a.name));
  if (!m) return 1;
  const text = (m.text ?? '').replace(/\s+/g, ' ');
  // "one Bite attack and one Grappling Tentacles attack": the counts of the named attacks add up (alternatives after "or" are left out)
  const named = [...text.split(/,?\s+or\s+/i)[0].matchAll(/\b(one|two|three|four|five|six)\s+[A-Za-z'’ -]+?\s+attacks?\b/gi)];
  if (named.length >= 2)
    return Math.min(
      6,
      named.reduce((s, e) => s + NUMBER_WORDS[e[1].toLowerCase()], 0),
    );
  const found = /(?:makes?|make)\s+(?:the following\s+)?(\w+)\s+(?:[A-Za-z'’ -]+?\s+)?attacks?/i.exec(text);
  const n = found ? (NUMBER_WORDS[found[1].toLowerCase()] ?? Number(found[1])) : NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(6, n) : 2;
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '');
const GENERIC = /^(?:melee|ranged|weapon|melee weapon|ranged weapon|melee or ranged|)$/i;

/**
 * The attacks of a Multiattack in order, as ids of `options`: "one with its bite and two with its claws" -> bite, claws, claws;
 * "makes three Rend attacks" -> Rend x3; "Shalamayne or Holy Fire in any combination" -> the first one x N. What the text does not
 * name is filled from the attacks not used yet, then from the first attack. Empty when there is no Multiattack or nothing to repeat.
 */
export function multiattackPlan(actions: Trait[], options: AttackOption[]): string[] {
  const m = actions.find((a) => /^multiattack/i.test(a.name));
  if (!m || !options.length) return [];
  const total = multiattackCount(actions);
  if (total < 2) return [];
  const text = (m.text ?? '').replace(/\s+/g, ' ');
  const find = (name: string): AttackOption | undefined => {
    const w = norm(name);
    if (!w) return undefined;
    return options.find((o) => norm(o.name) === w) ?? options.find((o) => norm(o.name).includes(w) || w.includes(norm(o.name)));
  };
  const steps: string[] = [];
  const add = (count: number, name: string) => {
    const o = GENERIC.test(name.trim()) ? undefined : find(name);
    if (o) for (let i = 0; i < count; i++) steps.push(o.id);
  };

  const combo = /using\s+(.+?)\s+or\s+(.+?)\s+in any combination/i.exec(text);
  if (combo) {
    const o = find(combo[1]);
    if (o) for (let i = 0; i < total; i++) steps.push(o.id);
  } else {
    const main = text.split(/,?\s+or\s+/i)[0]; // alternatives ("..., or two with its longbow") are not part of the plan
    const withIts =
      /\b(one|two|three|four|five|six)\s+(?:attacks?\s+)?with\s+(?:its|his|her|their|a|an|the|another)?\s*([A-Za-z'’ -]+?)(?=\s+and\b|[,.;:]|$)/gi;
    let any = false;
    for (const e of main.matchAll(withIts)) {
      any = true;
      add(NUMBER_WORDS[e[1].toLowerCase()], e[2]);
    }
    if (!any) {
      for (const e of main.matchAll(/\b(one|two|three|four|five|six)\s+([A-Za-z'’ -]+?)\s+attacks?\b/gi)) add(NUMBER_WORDS[e[1].toLowerCase()], e[2]);
    }
  }
  const plan = steps.slice(0, total);
  // the rest: attacks not used yet, then the first attack again
  const unused = plan.length ? options.filter((o) => !plan.includes(o.id)) : []; // nothing named at all: the first attack, repeated
  while (plan.length < total) plan.push((unused.shift() ?? options[0]).id);
  return plan;
}

/**
 * The attacks one Attack action gives a hero, read from the features of the sheet (the class's and the subclass's, up to the hero's level):
 * Extra Attack two, "Two Extra Attacks" / "Extra Attack (2)" three, "Three Extra Attacks" / "Extra Attack (3)" four. They do not add up.
 * The plain martial class ids count too: the built-in catalog names no features for them.
 */
export function heroAttacksPerAction(features: readonly { name: string }[], classId = '', level = 0): number {
  const martial = ['warrior', 'fighter', 'paladin', 'hunter', 'ranger', 'barbarian', 'monk'];
  let n = !martial.includes(classId) || level < 5 ? 1 : !['warrior', 'fighter'].includes(classId) ? 2 : level >= 20 ? 4 : level >= 11 ? 3 : 2;
  for (const f of features) {
    const name = f.name.trim().toLowerCase();
    if (name === 'three extra attacks' || name === 'extra attack (3)') n = Math.max(n, 4);
    else if (name === 'two extra attacks' || name === 'extra attack (2)') n = Math.max(n, 3);
    else if (name === 'extra attack') n = Math.max(n, 2);
  }
  return n;
}

/**
 * War Magic (the 2024 Eldritch Knight): a spell may take the place of attacks of the Attack action. The highest spell level that may (0: the
 * cantrips only; Improved War Magic: 2), null without the feature. The 2014 War Magic is a different thing (a bonus action attack).
 */
export function warMagicUpTo(features: readonly { name: string; text?: string }[]): number | null {
  const says = (what: RegExp) => features.some((f) => what.test(f.text ?? ''));
  if (says(/replace two of the attacks with a casting of one of your level 1 or (?:level )?2/i)) return 2;
  // (the 2024 College of Valor's Extra Attack: a cantrip in place of one of the attacks)
  return says(/replace one of the attacks with a casting of one of your (?:\w+ ){0,4}cantrips/i) ||
    says(/cast one of your cantrips .{0,60}in place of one of those attacks/i)
    ? 0
    : null;
}

/** How many attacks such a spell takes the place of: a cantrip one, a spell of level 1-2 two (Improved War Magic); 0: it cannot. */
export const warMagicCost = (upTo: number | null | undefined, spellLevel: number): number =>
  upTo === null || upTo === undefined || spellLevel > upTo ? 0 : spellLevel === 0 ? 1 : 2;

// ---------- advantage and disadvantage from conditions ----------

/** States that come from a turn's actions, not from a condition: they work like conditions in attackModifiers. */
export const TURN_STATES: Record<string, string> = {
  dodging: 'Védekezés (Dodge)',
  helped: 'Segítség (Help)',
  vex: 'Vex fegyver-mesterség',
  sap: 'Sap fegyver-mesterség',
  exhausted: 'Kimerültség',
};

export interface AttackModifiers {
  /** Condition ids that give advantage / disadvantage (shown to the table as the reason). */
  adv: string[];
  dis: string[];
  /** A hit counts as a critical hit (a paralyzed or unconscious target within 5 ft). */
  autoCrit: boolean;
}

/** The 5e rules for who has advantage or disadvantage, from the two creatures' conditions. `ft` = distance between them. */
export function attackModifiers(attacker: string[], target: string[], ft: number, melee: boolean): AttackModifiers {
  const adv: string[] = [];
  const dis: string[] = [];
  for (const c of attacker) {
    if (['blinded', 'frightened', 'poisoned', 'prone', 'restrained'].includes(c)) dis.push(c);
    if (c === 'invisible' || c === 'helped') adv.push(c); // helped: an ally used the Help action for this attack
    if (c === 'exhausted') dis.push(c); // 2014 exhaustion, level 3+
  }
  for (const c of target) {
    if (['blinded', 'paralyzed', 'restrained', 'stunned', 'unconscious', 'petrified'].includes(c)) adv.push(c);
    if (c === 'invisible' || c === 'dodging') dis.push(c); // dodging: the target took the Dodge action

    if (c === 'prone') (melee && ft <= 5 ? adv : dis).push(c);
  }
  return { adv, dis, autoCrit: melee && ft <= 5 && target.some((c) => c === 'paralyzed' || c === 'unconscious') };
}

export type RollMode = 'normal' | 'adv' | 'dis';

/** Advantage and disadvantage cancel out; `manual` is what the roller picked on top of the conditions. */
export function combineMode(m: AttackModifiers, manual: RollMode = 'normal'): RollMode {
  const adv = m.adv.length > 0 || manual === 'adv';
  const dis = m.dis.length > 0 || manual === 'dis';
  return adv && !dis ? 'adv' : dis && !adv ? 'dis' : 'normal';
}

// ---------- one attack ----------

export interface DamageRoll {
  part: DamagePart;
  /** The dice of the part (what the 3D dice or the server rolled). */
  values: number[];
  /** Extra dice of a critical hit. */
  extra: number[];
  total: number;
}

export interface AttackResult {
  mode: RollMode;
  d20: number[];
  kept: number;
  bonus: number;
  toHit: number;
  ac: number;
  crit: boolean;
  fumble: boolean;
  hit: boolean;
  damage: DamageRoll[];
  total: number;
}

export interface AttackInput {
  bonus: number;
  ac: number;
  mode: RollMode;
  damage: DamagePart[];
  /** The d20s (one, or two with advantage / disadvantage); missing = rolled with `rng`. */
  d20?: number[];
  /** The damage dice per part (as many values as the part has dice); missing parts are rolled with `rng`. */
  dmg?: number[][];
  autoCrit?: boolean;
  /** The lowest d20 that is a critical hit (default 20). */
  critFrom?: number;
  rng?: () => number;
}

const die = (sides: number, rng: () => number): number => 1 + Math.floor(rng() * sides);

/** Check what the roller's dice reported against what this attack needs; Error with a message for the user when it is wrong. */
export function checkAttackDice(input: { mode: RollMode; damage: DamagePart[]; d20?: unknown; dmg?: unknown }): { d20?: number[]; dmg?: number[][] } {
  const out: { d20?: number[]; dmg?: number[][] } = {};
  if (input.d20 !== undefined) {
    const want = input.mode === 'normal' ? 1 : 2;
    const v = Array.isArray(input.d20) ? input.d20.map(Number) : [];
    if (v.length !== want || v.some((x) => !Number.isInteger(x) || x < 1 || x > 20)) throw new Error('Érvénytelen d20 érték');
    out.d20 = v;
  }
  if (input.dmg !== undefined) {
    if (!Array.isArray(input.dmg) || input.dmg.length !== input.damage.length) throw new Error('Érvénytelen sebzés-kockák');
    out.dmg = input.damage.map((p, i) => {
      const spec = p.dice ? parseDice(p.dice) : null;
      const given = (input.dmg as unknown[])[i];
      const v = Array.isArray(given) ? given.map(Number) : [];
      if (v.length !== (spec?.count ?? 0) || v.some((x) => !Number.isInteger(x) || x < 1 || x > (spec?.sides ?? 0)))
        throw new Error('Érvénytelen sebzés-kockák');
      return v;
    });
  }
  return out;
}

/** Roll the dice of damage parts (a critical hit rolls the dice again); `given` are the dice the roller's 3D dice showed, per part. */
export function rollDamage(parts: DamagePart[], given: number[][] | undefined, rng: () => number, crit = false): { damage: DamageRoll[]; total: number } {
  const damage = parts.map((part, i): DamageRoll => {
    const spec = part.dice ? parseDice(part.dice) : null;
    const values = given?.[i] ?? (spec ? Array.from({ length: spec.count }, () => die(spec.sides, rng)) : []);
    const extra = crit && spec ? Array.from({ length: spec.count }, () => die(spec.sides, rng)) : [];
    return { part, values, extra, total: Math.max(0, values.reduce((a, b) => a + b, 0) + extra.reduce((a, b) => a + b, 0) + part.flat) };
  });
  return { damage, total: damage.reduce((s, d) => s + d.total, 0) };
}

export function resolveAttack(input: AttackInput): AttackResult {
  const rng = input.rng ?? Math.random;
  const d20 = input.d20 ?? Array.from({ length: input.mode === 'normal' ? 1 : 2 }, () => die(20, rng));
  const kept = input.mode === 'adv' ? Math.max(...d20) : input.mode === 'dis' ? Math.min(...d20) : d20[0];
  const toHit = kept + input.bonus;
  const fumble = kept === 1;
  const hit = kept === 20 || (!fumble && toHit >= input.ac);
  // a wider critical range (Champion) only makes a hit critical: a 19 still has to reach the armor class
  const crit = hit && (kept >= (input.critFrom ?? 20) || !!input.autoCrit);
  const rolled = hit ? rollDamage(input.damage, input.dmg, rng, crit) : { damage: [] as DamageRoll[], total: 0 };
  return { mode: input.mode, d20, kept, bonus: input.bonus, toHit, ac: input.ac, crit, fumble, hit, damage: rolled.damage, total: rolled.total };
}

const sign = (n: number) => (n < 0 ? `-${-n}` : `+${n}`);

/** "d20 [14] +5 = 19" / "2d20 [3, 17] → 17 +5 = 22" */
export function describeToHit(r: AttackResult, terms?: ToHitTerm[]): string {
  const dice = r.d20.length > 1 ? `2d20 [${r.d20.join(', ')}] → ${r.kept}` : `d20 [${r.kept}]`;
  // the dice first (as the d20 they are rolled with), then the numbers
  const named = (terms ?? []).filter((t) => t.value !== 0 || !t.die).sort((a, b) => Number(!a.die) - Number(!b.die));
  // the parts of the bonus by name when something besides the plain bonus went in (#20): "d20 [18] + 1d4 [2] + SAB [4] = 24"; whatever
  // they do not explain is shown as a plain number. One part alone stays the short "d20 [18] +6 = 24".
  if (named.length > 1) {
    const rest = r.bonus - named.reduce((n, t) => n + t.value, 0);
    const shown = [
      ...named.map((t) => `${t.value < 0 ? '-' : '+'} ${t.die ?? t.name} [${Math.abs(t.value)}]`),
      ...(rest ? [`${rest < 0 ? '-' : '+'} ${Math.abs(rest)}`] : []),
    ];
    return `${dice} ${shown.join(' ')} = ${r.toHit}`;
  }
  return `${dice} ${sign(r.bonus)} = ${r.toHit}`;
}

/**
 * A part of an attack roll's bonus, for the log: a die a buff adds (`die`: "1d4" of Bless, with what it rolled) or a named number ("AB": the
 * attack bonus of a weapon, "SAB": the spell attack bonus; a buff's flat bonus by its spell's name).
 */
export interface ToHitTerm {
  name: string;
  value: number;
  die?: string;
}

/** "8 (d8 [5] +3 slashing)" / "23 (crit: 2d8 [3, 6 + 4, 5] +3)" */
export function describeDamage(r: AttackResult): string {
  if (!r.damage.length) return '';
  const parts = r.damage.map((d, i) => {
    const dice = d.part.dice ? `${d.part.dice} [${d.values.join(', ')}${d.extra.length ? ` + ${d.extra.join(', ')}` : ''}]` : '';
    // a part with no dice after another (Rage's +2): "… + 2 slashing", not "… + +2 slashing"
    const flat = d.part.flat ? (dice || !i ? ` ${sign(d.part.flat)}` : ` ${d.part.flat}`) : '';
    return `${dice}${flat}${d.part.type ? ` ${d.part.type}` : ''}`.trim();
  });
  return `${r.total}${r.crit ? ' (kritikus!)' : ''} sebzés: ${parts.join(' + ').replace(/ \+ -/g, ' − ')}`;
}
