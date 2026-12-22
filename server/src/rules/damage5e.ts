import {
  CAPSTONE,
  type Token,
  type Maneuver,
  pushableSize,
  distance,
  heroFeats,
  featKey,
  RAGE_RESISTED,
  DAMAGE_TYPES,
  type SaveEdge,
  type DamagePart,
  type AttackOption,
  type TokenRider,
  type Ability,
  monsterHitEffect,
  rollDamage,
  WILD,
} from '@rpg/shared';
import { fxMove, fxDamage } from '../fx';
import { type Room, publicName, addLog, catalogOf } from '../room-core';
import { saveThen, concentrationCheck } from './decisions5e';
import { hurtFromInside, swallowOnFailedSave } from './swallow5e';
import { allyAuraEdge } from './auras5e';
import { CANNOT_ACT, monsterOf, attackRng, addHold, releaseHolds } from './dnd5e';
import { addCondition, conditionName, fallToZero, damageWhileDown } from './dying5e';
import { type Hero, heroOf } from './features5e';
import { auraSpellWarding, auraWarding } from './heroauras5e';
import { describeParts } from './spells5e';
import { inState } from './subclass5e';
import { dismissSummons } from './summons5e';
import { shedForm } from './wildshape5e';
import { sizeOf, blessDie, saveD20, saveBonusOf, immuneTo, repel, creatureTypeOf, dropRiders, endHeroism, dropZones } from './zones5e';

// ---------- damage in general: HP, the dying state, concentration ----------
/** The effect of a Battle Master's maneuver on a hit: a save against the maneuver DC (8 + proficiency + Strength or Dexterity). */
export function applyManeuver(room: Room, att: Token, tgt: Token, m: Maneuver, hero: Hero, secret: boolean): void {
  const A = publicName(att);
  const T = publicName(tgt);
  const say = (text: string) => addLog(room, `   ⚔ ${m.name}: ${text}`, secret);
  if (tgt.dead) return;
  if (m.key === 'distracting') {
    tgt.distracted = att.id;
    return say(`a következő támadás ${T} ellen (nem ${A} részéről, ${A} következő köréig) előnnyel megy.`);
  }
  if (!m.save) return;
  if (m.maxSize && !pushableSize(sizeOf(room, tgt), m.maxSize)) return say(`${T} túl nagy ehhez.`);
  const ability = m.save;
  const dc = 8 + hero.d.proficiency + Math.max(hero.d.mods.str, hero.d.mods.dex);
  const blessed = blessDie(tgt);
  const { d20, note } = saveD20(
    tgt,
    ability,
    false,
    saveEdge(room, tgt, ability, { conditions: m.key === 'menacing' ? ['frightened'] : m.key === 'trip' ? ['prone'] : [] }),
  );
  saveThen(room, tgt, ability, dc, d20 + saveBonusOf(room, tgt, ability) + blessed.add, (total) => {
    const fail = total < dc;
    let what = 'ellenáll';
    if (fail && m.key === 'trip') {
      if (!tgt.conditions.includes('prone')) addCondition(room, tgt, 'prone');
      what = 'a földre kerül';
    } else if (fail && m.key === 'pushing') what = '15 lábbal hátrébb lökik';
    else if (fail && m.key === 'menacing') {
      if (immuneTo(room, tgt, 'frightened')) what = 'nem rémíthető meg';
      else {
        addCondition(room, tgt, 'frightened');
        (tgt.conditionTurns ??= {}).frightened = 1;
        what = `megrémül (${A} elől) a következő köre végéig`;
      }
    } else if (fail && m.key === 'disarming') what = 'elejti, amit a kezében tart (a DM teszi le a lába elé)';
    else if (fail && m.key === 'goading') what = `hátránnyal támad mindenkit, aki nem ${A}, ${A} következő körének végéig (a DM tartja számon)`;
    say(`${T} ${ability.toUpperCase()}-mentője ${d20}${note} → ${total}${blessed.note} (DC ${dc}): ${what}.`);
    if (fail && m.key === 'pushing') repel(room, att, tgt, { pushFt: 15, pushMaxSize: 'L' }, m.name);
  });
}
/** Sentinel's Halt: the creature's Speed is 0 for the rest of the turn; it stands where the opportunity attack struck it (if that cell is free). */
export function halt(room: Room, att: Token, t: Token, at: { q: number; r: number }, secret: boolean): void {
  t.halted = true;
  if ((t.q !== at.q || t.r !== at.r) && !room.battle.tokens.some((o) => o.id !== t.id && o.q === at.q && o.r === at.r)) {
    fxMove(t, 'push', [{ q: t.q, r: t.r }, at]);
    t.q = at.q;
    t.r = at.r;
  }
  addLog(room, `   🛑 Sentinel: ${publicName(t)} megáll ${publicName(att)} mellett, ebben a körben már nem mozoghat.`, secret);
}
/** Whether a token can take a reaction now (alive, able to act, its reaction free). */
export const canReact = (t: Token): boolean =>
  !t.dead && t.hp > 0 && !t.reactionUsed && !t.riders?.some((r) => r.noReact === 'all') && !t.conditions.some((c) => CANNOT_ACT.includes(c));
/**
 * Sentinel: after a creature within 5 ft of a sentinel attacks a target other than it (2014; not a target with Sentinel) or hits one
 * (2024), the sentinel is offered an attack at it with its reaction.
 */
export function sentinelWatch(room: Room, att: Token, tgt: Token, hit: boolean): void {
  if (att.hidden) return;
  const guarded = heroOf(room, tgt)?.rules.some((r) => r.key === 'sentinel' || r.key === 'sentinel-2014');
  for (const e of room.battle.tokens) {
    if (e.id === att.id || e.id === tgt.id || e.kind === att.kind || !canReact(e) || distance(e, att) > 1) continue;
    const rules = heroOf(room, e)?.rules ?? [];
    const old = rules.some((r) => r.key === 'sentinel-2014') && !guarded;
    if (!old && !(hit && rules.some((r) => r.key === 'sentinel'))) continue;
    offerOpportunity(room, e, att, `${publicName(att)} ${hit ? 'eltalálta' : 'megtámadta'} ${publicName(tgt)} lényt ${publicName(e)} mellett: Sentinel`);
  }
}
/** Mage Slayer (2014): a creature casts a spell next to the hero: the hero may attack it in melee with its reaction. */
export function mageSlayerWatch(room: Room, caster: Token): void {
  if (caster.hidden || !room.battle.combat.active) return;
  for (const e of room.battle.tokens)
    if (e.kind !== caster.kind && canReact(e) && distance(e, caster) <= 1 && heroOf(room, e)?.rules.some((r) => r.key === 'mage-slayer-2014'))
      offerOpportunity(room, e, caster, `${publicName(caster)} varázsol ${publicName(e)} mellett: Mage Slayer`, true);
}
/** Sentinel (2024): a creature next to the sentinel takes the Disengage action: the sentinel is offered an opportunity attack at it. */

export function sentinelDisengage(room: Room, t: Token): void {
  if (t.hidden || !room.battle.combat.active) return;
  for (const e of room.battle.tokens)
    if (e.kind !== t.kind && canReact(e) && distance(e, t) <= 1 && heroOf(room, e)?.rules.some((r) => r.key === 'sentinel'))
      offerOpportunity(room, e, t, `${publicName(t)} kitér ${publicName(e)} mellett: Sentinel`);
}
/** An offer of a reaction attack, struck where the creature stands now (it lasts until the turn ends). */
export function offerOpportunity(room: Room, e: Token, t: Token, why: string, react = false): void {
  e.opportunity = [...(e.opportunity ?? []).filter((o) => o.id !== t.id), { id: t.id, q: t.q, r: t.r, ...(react ? { react } : {}) }];
  addLog(room, `⚠ ${why}, támadás reakcióval!`, t.hidden);
}
/** Savage Attacker of the 2014 book: "a melee weapon attack" (the 2024 one: any weapon hit). */
export function savageMeleeOnly(hero: Hero): boolean {
  const feat = heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).find((f) => featKey(f.name) === 'savageattacker');
  return /melee weapon attack/i.test(feat?.text ?? '');
}
/** Take HP off a token; says what happened (it dropped to 0, or was hit while already down). */

export function hurt(t: Token, total: number): { before: number; dropped: boolean; downHit: boolean; shed?: string; bastion?: number[] } {
  fxDamage(t, total);
  if (t.raging && total > 0) t.rageFed = true; // damage taken keeps the rage going
  let before = t.hp;
  // an Abjurer's Arcane Ward takes the damage first (what is left of it goes on), then the temporary hit points
  const warded = Math.min(t.ward?.hp ?? 0, Math.max(0, total));
  if (warded) {
    t.ward!.hp -= warded;
    total -= warded;
  }
  // Bastion of Law: as many of its d8s as the damage needs
  const bastion: number[] = [];
  while (t.bastion && total > 0) {
    const d8 = 1 + Math.floor(attackRng() * 8);
    bastion.push(d8);
    total = Math.max(0, total - d8);
    if (--t.bastion.dice <= 0) delete t.bastion;
  }
  const law = bastion.length ? { bastion } : {};
  const soak = Math.min(t.tempHp ?? 0, Math.max(0, total));
  if (soak) {
    t.tempHp! -= soak;
    if (!t.tempHp) delete t.tempHp;
  }
  const through = total - soak;
  // a 2014 Wild Shape: the beast's hit points run out, the hero is back and takes what is left over
  if (t.wild?.own.maxHp !== undefined && through >= before && before > 0) {
    const shed = shedForm(t)!;
    before += t.hp;
    t.hp = Math.max(0, before - through);
    return { before, dropped: t.hp === 0, downHit: false, shed, ...law };
  }
  t.hp = Math.max(0, before - through);
  return { before, dropped: before > 0 && t.hp === 0, downHit: before === 0, ...law };
}
// ---------- damage resistance, immunity, vulnerability ----------
/** What may follow the types of a statblock entry that only holds against mundane blows ("from nonmagical attacks that aren't silvered"). */
const MUNDANE_ONLY =
  /^(?:from )?non-?magical attacks?(?: that aren't (?:silvered|adamantine)| not made with silvered weapons)?$|^that (?:is|are) non-?magical$/;
/** The damage types of one statblock entry, and whether it only holds against nonmagical blows; null: a condition the game does not judge. */

export function readDamageEntry(entry: string): { types: string[]; mundane: boolean } | null {
  const text = entry.toLowerCase().replace(/[;,]/g, ' ').replace(/\s+/g, ' ').trim();
  const types = DAMAGE_TYPES.filter((d) => new RegExp(`\\b${d}\\b`).test(text));
  if (!types.length) return null;
  const rest = text
    .replace(new RegExp(`\\b(?:${DAMAGE_TYPES.join('|')}|and|damage)\\b`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rest) return { types, mundane: false };
  return MUNDANE_ONLY.test(rest) ? { types, mundane: true } : null; // silvered / adamantine weapons count as nonmagical ones here
}
interface DamageMods {
  resist: string[];
  immune: string[];
  vulnerable: string[];
  /** The types resisted / ignored only when the blow is not magical. */
  resistMundane: string[];
  immuneMundane: string[];
}
/** A creature's damage resistances, immunities and vulnerabilities: a monster's statblock, and a raging hero's resistance to the weapon kinds. */
function damageModsOf(room: Room, t: Token): DamageMods {
  const out: DamageMods = { resist: [], immune: [], vulnerable: [], resistMundane: [], immuneMundane: [] };
  const m = t.monsterId && !t.wild ? monsterOf(room, t) : undefined;
  const take = (entries: string[] | undefined, all: string[], mundane: string[] | null) => {
    for (const e of entries ?? []) {
      const r = readDamageEntry(e);
      if (!r) continue;
      if (r.mundane && mundane) mundane.push(...r.types);
      else if (!r.mundane) all.push(...r.types);
    }
  };
  if (m) {
    take(m.resist, out.resist, out.resistMundane);
    take(m.immune, out.immune, out.immuneMundane);
    take(m.vulnerable, out.vulnerable, null);
  }
  if (t.raging) out.resist.push(...RAGE_RESISTED);
  // a hero: its race's, feats' and subclass's plain resistances and its worn items' (kept in a beast's form too)
  const hero = t.kind === 'pc' ? heroOf(room, t) : null;
  if (hero) {
    out.resist.push(...hero.d.defense.resist);
    out.immune.push(...hero.d.defense.immune);
    if (hero.rules.some((r) => r.key === 'avatar-of-battle-2014')) out.resistMundane.push(...RAGE_RESISTED);
    // the Totem Warrior's Bear (2014: all but psychic) and the Wild Heart's Bear (2024: all but force, necrotic, psychic, radiant), raging
    if (t.raging) {
      const bear = hero.d.features.find((f) => /^(?:totem: bear|bear)$/i.test(f.name.trim()));
      const spared = bear && /^totem/i.test(bear.name.trim()) ? ['psychic'] : ['force', 'necrotic', 'psychic', 'radiant'];
      if (bear) out.resist.push(...DAMAGE_TYPES.filter((ty) => !spared.includes(ty)));
    }
  }
  if (inState(t, WILD.resist)) out.resist.push(...DAMAGE_TYPES);
  if (inState(t, CAPSTONE.empty) || inState(t, CAPSTONE.defense)) out.resist.push(...DAMAGE_TYPES.filter((ty) => ty !== 'force'));
  if (inState(t, WILD.plant)) out.vulnerable.push(...DAMAGE_TYPES);
  if (t.riders?.some((r) => r.spell === WILD.pierced)) out.vulnerable.push('piercing');
  out.resist.push(...auraWarding(room, t)); // a paladin's Aura of Warding (2024)
  // the 2024 Superior Hunter's Defense: the type it was used against, until the end of that turn
  const c = room.battle.combat;
  if (t.huntDefense && c.active && t.huntDefense.on === `${c.round}:${c.turnTokenId}`) out.resist.push(t.huntDefense.type.toLowerCase());
  return out;
}
/**
 * The damage as the creature takes it, part by part: an immune type does nothing, a resisted one half (rounded down), a vulnerable one
 * double. `half`: a successful save's half comes first. Unchanged parts keep the total as it was given (the Reduce spell's shrink ...).
 */
/** The kinds of the damage a creature took last (Undead Fortitude asks whether it was radiant). */
let lastTaken: { id: string; types: string[]; psychic?: number } = { id: '', types: [] };

export function damageTaken(
  room: Room,
  t: Token,
  parts: { type: string; total: number }[],
  total: number,
  { magical = false, half = false, spell = false }: { magical?: boolean; half?: boolean; spell?: boolean } = {},
): { total: number; note: string } {
  const mods = damageModsOf(room, t);
  const spellWard = spell && auraSpellWarding(room, t); // the 2014 Aura of Warding: every spell's damage
  lastTaken = { id: t.id, types: parts.filter((p) => p.total > 0).map((p) => p.type.toLowerCase()) };
  // Regeneration stops for the creature's next turn when it takes the damage its trait names ("acid or fire")
  if (t.monsterId && total > 0) {
    const regen = traitText(room, t, /^regeneration\b/i);
    const stop = regen ? /takes ([a-z ,]+?) damage,? this trait doesn['’]t function/i.exec(regen) : null;
    if (stop && lastTaken.types.some((ty) => new RegExp(`\\b${ty}\\b`, 'i').test(stop[1]))) t.regenOff = true;
  }
  const notes: string[] = [];
  let changed = false;
  let psychic = 0;
  const count = (acc: number, type: string, n: number) => {
    if (type === 'psychic') psychic += n;
    return acc + n;
  };
  const sum = parts.reduce((acc, p) => {
    const type = p.type.toLowerCase();
    const base = half ? Math.floor(p.total / 2) : p.total;
    if (mods.immune.includes(type) || (!magical && mods.immuneMundane.includes(type))) {
      changed = true;
      notes.push(`${type}: immunis`);
      return acc;
    }
    const resisted = spellWard || mods.resist.includes(type) || (!magical && mods.resistMundane.includes(type));
    const vulnerable = mods.vulnerable.includes(type);
    if (resisted === vulnerable) return count(acc, type, base); // both: they cancel out
    changed = true;
    notes.push(`${type}: ${resisted ? 'ellenálló (fele)' : 'sérülékeny (dupla)'}`);
    return count(acc, type, resisted ? Math.floor(base / 2) : base * 2);
  }, 0);
  if (psychic) lastTaken.psychic = psychic;
  if (!changed) return { total: half ? Math.floor(total / 2) : total, note: '' };
  return { total: sum, note: ` (${[...new Set(notes)].join(', ')})` };
}
/** The log of a resisted / ignored / doubled damage: a raging hero's for everybody, a monster's statblock only for the DM. */

export function resistLine(room: Room, t: Token, rolled: number, taken: { total: number; note: string }, secret: boolean): void {
  const T = publicName(t);
  if (t.raging && !t.monsterId) addLog(room, `   🛡 ${T} dühöng: a fizikai sebzés fele (${rolled} → ${taken.total}).`, secret);
  else addLog(room, `   🛡 ${T}: ${rolled} → ${taken.total} sebzés${taken.note}.`, true);
}
/** The parts of a roll, as damageTaken takes them. */

export const partsOf = (damage: { part: DamagePart; total: number }[]) => damage.map((d) => ({ type: d.part.type, total: d.total }));
/** A weapon blow that counts as magical: a magic item, a spell on the weapon (Magic Weapon, Elemental Weapon, Shillelagh), or a monster whose weapon attacks are magical. */
export function magicalBlow(room: Room, att: Token, opt: AttackOption, riders: TokenRider[]): boolean {
  if (riders.some((r) => r.weaponId || r.weaponDie || (r.weaponOnly && r.attackBonus))) return true;
  if (opt.magical) return true; // a "+1" or a known magic weapon by its name
  if (opt.itemId) {
    const hero = heroOf(room, att);
    const item = hero ? catalogOf(hero.c.rulesetId, hero.c.worldId).items.find((i) => i.id === opt.itemId) : undefined;
    if (item?.rarity) return true;
  }
  const m = att.monsterId ? monsterOf(room, att) : undefined;
  return !!m?.traits.some((tr) => /weapon attacks are magical/i.test(tr.text ?? ''));
}
/**
 * Undead Fortitude: damage that drops the creature to 0 asks a Constitution save, DC 5 + the damage; a success leaves it at 1 hit point.
 * Not against radiant damage or a critical hit. True: it stays up.
 */
function undeadFortitude(room: Room, t: Token, total: number, crit: boolean): boolean {
  if (!t.monsterId || crit || !hasTrait(room, t, /^undead fortitude\b/i)) return false;
  if (lastTaken.id === t.id && lastTaken.types.includes('radiant')) return false;
  const dc = 5 + total;
  const { d20, note } = saveD20(t, 'con');
  const got = d20 + saveBonusOf(room, t, 'con');
  const ok = got >= dc;
  addLog(room, `   🧟 ${publicName(t)} Undead Fortitude: CON-mentő ${d20}${note} → ${got} (DC ${dc}) – ${ok ? 'talpon marad 1 HP-val' : 'elesik'}.`, t.hidden);
  if (ok) t.hp = 1;
  return ok;
}
/** Regeneration: the monster regains its hit points at the start of its turn, unless the damage its trait names stopped it. */
export function regenAtTurnStart(room: Room, t: Token): void {
  if (!t.monsterId) return;
  const off = t.regenOff;
  delete t.regenOff;
  const text = traitText(room, t, /^regeneration\b/i);
  const n = text ? /regains (\d+) hit points/i.exec(text) : null;
  if (!n || t.dead || t.hp <= 0) return;
  if (off) return addLog(room, `🔥 ${publicName(t)}: a Regeneration most nem működik.`, t.hidden);
  const before = t.hp;
  t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + Number(n[1])));
  if (t.hp > before) addLog(room, `💚 ${publicName(t)}: Regeneration, +${t.hp - before} HP.`, t.hidden);
}
/** Magic Resistance: a monster with it saves against spells with advantage (the reason for the log, or ''). */

export function magicResistance(room: Room, t: Token): string {
  return hasTrait(room, t, /^magic resistance\b/i) ? 'Magic Resistance' : '';
}
/**
 * Why a creature saves with advantage, or '': a monster's Magic Resistance against a spell, a hero's features and items (Steel Will and a
 * Halfling's Brave against being frightened, Fey Ancestry against charm, Dwarven Resilience against poison, Gnome Cunning against magic,
 * Danger Sense on Dexterity ...). `magic`: the save is against a spell or a magical effect; `conditions`: what a failed save would bring.
 */
export function saveEdge(
  room: Room,
  t: Token,
  ability: Ability,
  {
    conditions = [],
    magic = false,
    from,
    by,
    turning = false,
  }: {
    conditions?: string[];
    magic?: boolean;
    /** The caster of the spell it saves against. */
    from?: Token;
    /** Whoever makes it save in another way (a monster's ability, its hit). */
    by?: Token;
    turning?: boolean;
  } = {},
): string {
  const why: string[] = [];
  // an ally's aura (Aura of Authority, Marshal Undead against turning)
  why.push(...allyAuraEdge(room, t, 'save', turning));
  if (magic && magicResistance(room, t)) why.push('Magic Resistance');
  const hero = t.kind === 'pc' ? heroOf(room, t) : null;
  // Mage Slayer (2014): a spell of a creature within 5 feet of the hero
  if (from && from.id !== t.id && distance(from, t) <= 1 && hero?.rules.some((r) => r.key === 'mage-slayer-2014')) why.push('Mage Slayer');
  // Holy Nimbus: 2014 the spells of fiends and undead, 2024 every save one of them asks for
  const who = from ?? (hero?.rules.some((r) => r.key === 'holy-nimbus') ? by : undefined);
  if (who && inState(t, CAPSTONE.nimbus) && /\b(?:fiend|undead)\b/i.test(creatureTypeOf(room, who) ?? '')) why.push(CAPSTONE.nimbus);
  const fits = (e: SaveEdge) =>
    (!e.abilities || e.abilities.includes(ability)) &&
    (!e.conditions || e.conditions.some((c) => conditions.includes(c))) &&
    (!e.magic || magic) &&
    (!!e.abilities || !!e.conditions || !!e.magic) &&
    (!e.senses || !t.conditions.some((c) => c === 'blinded' || c === 'deafened' || CANNOT_ACT.includes(c)));
  for (const e of hero?.d.defense.saveAdv ?? []) if (fits(e) && !why.includes(e.source)) why.push(e.source);
  return why.join(', ');
}
/** Evasion (a rogue, a monk, the 2014 Hunter): a Dexterity save for half damage gives none on a success, half on a failure. */

export function evades(room: Room, t: Token, ability: Ability, half: boolean): boolean {
  if (!half || ability !== 'dex' || t.kind !== 'pc' || t.conditions.some((c) => CANNOT_ACT.includes(c))) return false;
  return !!heroOf(room, t)?.rules.some((r) => r.key === 'evasion');
}
/** Whether a monster's statblock has a trait by this name (Pack Tactics, Magic Resistance ...). */
export function hasTrait(room: Room, t: Token, name: RegExp): boolean {
  return !!monsterOf(room, t)?.traits.some((tr) => name.test(tr.name.trim()));
}
/** The text of a monster's trait (Regeneration ...), or undefined. */
function traitText(room: Room, t: Token, name: RegExp): string | undefined {
  return monsterOf(room, t)?.traits.find((tr) => name.test(tr.name.trim()))?.text ?? undefined;
}
/** What a monster's hit does besides its damage: a grapple (escape DC), a condition with no save, a saving throw with damage and conditions. */
export function monsterHitFollows(room: Room, att: Token, tgt: Token, opt: AttackOption, secret: boolean): void {
  const m = monsterOf(room, att);
  const index = /^m(\d+)$/.exec(opt.id);
  const action = m && index ? m.actions[Number(index[1])] : undefined;
  const fx = monsterHitEffect(action?.text);
  if (!fx || tgt.dead) return;
  const T = publicName(tgt);
  const say = (text: string) => addLog(room, `   ↳ ${opt.name}: ${text}`, secret);
  if (fx.maxSize && !pushableSize(sizeOf(room, tgt), fx.maxSize)) return say(`${T} túl nagy a hatáshoz.`);
  const give = (c: string, rounds?: number) => {
    if (immuneTo(room, tgt, c) || (c === 'grappled' && tgt.hp <= 0)) return false;
    addCondition(room, tgt, c);
    if (rounds) (tgt.conditionTurns ??= {})[c] = rounds;
    return true;
  };
  if (fx.grapple && give('grappled')) {
    if (fx.grapple.restrained) give('restrained');
    tgt.grappledBy = { by: att.id, escape: fx.grapple.escape, restrained: fx.grapple.restrained };
    say(`${T} megragadva (szabadulás DC ${fx.grapple.escape})${fx.grapple.restrained ? ', és Lefogott, amíg a fogás tart' : ''}.`);
  }
  const free = fx.conditions.filter((c) => give(c));
  if (free.length) say(`${T}: ${free.map((c) => conditionName(room, c)).join(', ')}.`);
  incapacitatedEndsConcentration(room, tgt);
  const sv = fx.save;
  if (!sv || tgt.dead) return;
  const blessed = blessDie(tgt);
  const { d20, note } = saveD20(tgt, sv.ability, false, saveEdge(room, tgt, sv.ability, { conditions: sv.conditions, by: att }));
  saveThen(room, tgt, sv.ability, sv.dc, d20 + saveBonusOf(room, tgt, sv.ability) + blessed.add, (total) => {
    const ok = total >= sv.dc;
    const rolled = sv.damage.length ? rollDamage(sv.damage, undefined, attackRng) : { damage: [], total: 0 };
    const evade = sv.damage.length > 0 && evades(room, tgt, sv.ability, sv.half);
    const taken = ok && (!sv.half || evade) ? { total: 0, note: '' } : damageTaken(room, tgt, partsOf(rolled.damage), rolled.total, { half: ok || evade });
    if (evade) say(`${T}: Evasion – ${ok ? 'semmi sebzés' : 'csak a fele'}.`);
    const got = ok ? [] : sv.conditions.filter((c) => give(c, sv.conditionRounds));
    say(
      `${T} ${sv.ability.toUpperCase()}-mentője: ${d20}${note} → ${total} (DC ${sv.dc}) – ${ok ? 'sikeres' : 'sikertelen'}${taken.total ? `, ${taken.total} sebzés${ok ? ' (a fele)' : ''} (${describeParts(rolled.damage)})` : ''}${got.length ? `; ${got.map((c) => conditionName(room, c)).join(', ')}${sv.conditionRounds ? ` (${sv.conditionRounds} kör)` : ''}` : ''}.`,
    );
    if (taken.total > 0) {
      const h = hurt(tgt, taken.total);
      addLog(room, `   ↳ ${T}: ${h.before} → ${tgt.hp}/${tgt.maxHp} HP`, true);
      afterHurt(room, tgt, h, taken.total, false, att);
    }
    if (got.length) incapacitatedEndsConcentration(room, tgt);
    if (!ok && index) swallowOnFailedSave(room, att, 'actions', Number(index[1]), tgt, secret);
    // "The target can repeat the saving throw at the end of each of its turns": the server rolls it, a success ends the conditions
    if (got.length && /repeat the saving throw at the end of each of its turns/i.test(action?.text ?? ''))
      addHold(tgt, { by: att.id, spell: opt.name, conditions: got, save: { ability: sv.ability, dc: sv.dc } });
  });
}
/** What follows damage: falling (or the death saves of a downed hero), and the Constitution save that keeps a spell going. */

export function afterHurt(room: Room, t: Token, h: ReturnType<typeof hurt>, total: number, crit: boolean, by?: Token): void {
  if (h.bastion) addLog(room, `   ⚖ Bastion of Law: ${publicName(t)} védelme ${h.bastion.length}d8 [${h.bastion.join(', ')}] sebzést fog fel.`, t.hidden);
  if (total > 0 && t.spellHolds?.some((x) => x.fragile)) releaseHolds(room, t, (x) => !!x.fragile, ': sebzést kapott');
  if (total > 0) dropRiders(t, (r) => r.spell === CAPSTONE.abjured);
  thoughtShield(room, t, by);
  hurtFromInside(t, total, by);
  if (h.shed) addLog(room, `🐾 ${publicName(t)}: a(z) ${h.shed} alak elfogyott, visszaalakul (${t.hp}/${t.maxHp} HP).`, t.hidden);
  if (h.dropped && undeadFortitude(room, t, total, crit)) return;
  if (h.dropped) {
    fallToZero(room, t, total - h.before);
    breakConcentration(room, t, 'elesett');
    if (by) darkOnesBlessing(room, by, t);
  } else if (h.downHit) damageWhileDown(room, t, total, crit);
  else if (total > 0) concentrationCheck(room, t, total, by);
  if (by && total > 0) retaliation(room, t, by);
}
/** Thought Shield (Great Old One): whoever deals psychic damage to the warlock takes as much (given back once: no `by` goes on). */
function thoughtShield(room: Room, t: Token, by: Token | undefined): void {
  const n = lastTaken.id === t.id ? (lastTaken.psychic ?? 0) : 0;
  if (!n || !by || by.id === t.id || by.dead || !heroOf(room, t)?.rules.some((r) => r.key === 'thought-shield')) return;
  lastTaken = { id: '', types: [] };
  const taken = damageTaken(room, by, [{ type: 'psychic', total: n }], n, { magical: true });
  const h = hurt(by, taken.total);
  addLog(room, `   🧠 Thought Shield: ${publicName(by)} is ${taken.total} pszichikai sebzést kap.`, t.hidden || by.hidden);
  afterHurt(room, by, h, taken.total, false);
}
/** Retaliation (Berserker): a creature within 5 ft that hurt the barbarian draws a melee attack with its reaction. */
function retaliation(room: Room, t: Token, by: Token): void {
  if (!room.battle.combat.active || by.id === t.id || by.kind === t.kind || by.dead || !canReact(t) || distance(t, by) > 1) return;
  if (!heroOf(room, t)?.rules.some((r) => r.key === 'retaliation')) return;
  offerOpportunity(room, t, by, `${publicName(by)} megsebezte ${publicName(t)}-t: Retaliation`, true);
}
/** Dark One's Blessing (Fiend warlock): a hostile creature dropped to 0 gives Charisma + the warlock's level temporary hit points (at least 1). */
function darkOnesBlessing(room: Room, by: Token, t: Token): void {
  if (by.id === t.id || by.kind === t.kind || by.dead) return;
  const hero = heroOf(room, by);
  if (!hero?.rules.some((r) => r.key === 'dark-ones-blessing')) return;
  const gain = Math.max(1, hero.d.mods.cha + hero.ctx.level);
  if ((by.tempHp ?? 0) >= gain) return; // temporary hit points do not add up: the bigger stays
  by.tempHp = gain;
  addLog(room, `😈 ${publicName(by)}: Dark One's Blessing, ${gain} ideiglenes HP.`, by.hidden);
}
/** An incapacitated creature (paralyzed, stunned ...) cannot keep a spell going. */

export function incapacitatedEndsConcentration(room: Room, t: Token): void {
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (stuck) dropRiders(t, (r) => r.spell === CAPSTONE.defense && r.by === t.id); // Superior Defense
  if (stuck && (t.conditions.includes('concentrating') || t.concentration)) breakConcentration(room, t, conditionName(room, stuck));
}

export function breakConcentration(room: Room, t: Token, why: string): void {
  if (!t.conditions.includes('concentrating') && !t.concentration) return;
  const spell = t.concentration;
  t.conditions = t.conditions.filter((c) => c !== 'concentrating');
  if (t.conditionTurns) {
    delete t.conditionTurns.concentrating;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  delete t.concentration;
  delete t.concentrationSaves;
  delete t.mark; // Hunter's Mark, Hex
  for (const o of room.battle.tokens) dropRiders(o, (r) => r.by === t.id && !!r.concentration); // Fount of Moonlight, Elemental Weapon ...
  for (const o of room.battle.tokens) if (o.burning?.by === t.id && o.burning.concentration) delete o.burning; // the 2014 Searing Smite
  if (t.duplicate?.conc) delete t.duplicate; // the 2014 Invoke Duplicity
  delete t.smiteReady; // a 2014 smite that never landed
  for (const o of room.battle.tokens) if (o.blessed?.by === t.id) delete o.blessed; // Bless
  for (const o of room.battle.tokens) if (o.heroism?.by === t.id) endHeroism(o);
  addLog(room, `🧠 ${publicName(t)} elvesztette a koncentrációját${spell ? ` (${spell})` : ''}: ${why}.`, t.hidden);
  for (const o of room.battle.tokens) releaseHolds(room, o, (h) => h.by === t.id && !!h.concentration); // Hold Person's paralysis
  dropZones(room, t.id, true);
  dismissSummons(room, t.id, (s) => !!s.concentration);
}
