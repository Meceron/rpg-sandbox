import { inState } from './subclass5e';
import { isAway } from './surge5e';
import {
  type Zone,
  areaCells,
  areaBounds,
  hexKey,
  type Token,
  rollDamage,
  getRuleset,
  pushableSize,
  pushCells,
  pushAway,
  sightBlocked,
  stepBlocked,
  type Hex,
  inBounds,
  terrainAt,
  TERRAINS,
  furnitureEffects,
  creatureTypeText,
  type AttackOption,
  type TokenRider,
  riderFits,
  handItems,
  deriveStats,
  type Ability,
  abilityMod,
  resistancePerDay,
  type LegendaryResistance,
  legendaryResistanceOf,
  exhaustionD20,
  exhaustionDisadvantage,
} from '@rpg/shared';
import { fxPulse, fxMove } from '../fx';
import { type Room, addLog, feetPerHex, publicName, catalogOf, getCharacterBook } from '../room-core';
import { attackRng, monsterOf } from './dnd5e';
import { damageTaken, partsOf, evades, hurt, afterHurt, incapacitatedEndsConcentration, breakConcentration, saveEdge } from './damage5e';
import { saveThen, indomitable } from './decisions5e';
import { auraNoCharm, auraSaveBonus } from './heroauras5e';
import { heroOf } from './features5e';
import { describeParts } from './spells5e';
import { formOf, formSave } from './wildshape5e';

// ---------- areas that stay: Spirit Guardians, Moonbeam, Hunger of Hadar ... ----------
/** Take a caster's areas off the map (all of them, or only the ones that depend on concentration). */
export function dropZones(room: Room, casterId: string, onlyConcentration = false): void {
  const zones = room.battle.zones;
  if (!zones?.length) return;
  const rest = zones.filter((z) => z.casterId !== casterId || (onlyConcentration && !z.concentration));
  if (rest.length === zones.length) return;
  for (const z of zones) if (!rest.includes(z)) addLog(room, `🌀 ${z.name}: a terület eltűnt.`, room.battle.tokens.find((x) => x.id === casterId)?.hidden);
  if (rest.length) room.battle.zones = rest;
  else delete room.battle.zones;
}
/** The cells a zone covers now (a "self" origin follows its caster). */
function zoneCells(room: Room, z: Zone): Set<string> | null {
  const caster = room.battle.tokens.find((x) => x.id === z.casterId);
  if (!caster) return null;
  const at = { q: caster.q, r: caster.r };
  const b = room.battle;
  return new Set(areaCells(z.area, at, z.aim ?? at, feetPerHex(room), areaBounds(b.terrain, b.cols, b.rows, b.walls)).map((h) => hexKey(h.q, h.r)));
}
const zoneAffects = (z: Zone, t: Token): boolean => !t.dead && !isAway(t) && !z.exclude.includes(t.id) && (t.id !== z.casterId || z.area.origin === 'point');
/**
 * A creature starts its turn in a zone, or enters it: the saving throw and the damage (once a round for each creature). `after` hears
 * whether the creature saved (a monster's aura makes a creature that saved immune to it).
 */
export function zoneStrike(room: Room, z: Zone, t: Token, after?: (saved: boolean, got: number) => void): void {
  const round = room.battle.combat.round;
  if (z.hit[t.id] === round) return;
  z.hit[t.id] = round;
  const caster = room.battle.tokens.find((x) => x.id === z.casterId);
  const secret = !!(caster?.hidden || t.hidden);
  const rolled = rollDamage(z.parts, undefined, attackRng);
  const line0 = `${z.spellId.startsWith('aura:') ? '🔥' : '🌀'} ${publicName(t)} a(z) ${z.name} ${z.spellId.startsWith('aura:') ? 'aurájában' : 'területén'}${rolled.damage.length ? `: ${describeParts(rolled.damage)}` : ''}`;
  const land = (half: boolean) => damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half, spell: !z.spellId.startsWith('aura:') });
  if (!z.save) {
    zoneLands(room, z, t, line0, land(false), false, secret);
    return after?.(false, NaN);
  }
  const save = z.save;
  const blessed = blessDie(t);
  const bonus = saveBonusOf(room, t, save.ability) + blessed.add;
  const { d20, note: twice } = saveD20(t, save.ability, false, saveEdge(room, t, save.ability, { conditions: z.conditions ?? [], magic: true }));
  saveThen(room, t, save.ability, save.dc, d20 + bonus, (got) => {
    const saved = got >= save.dc;
    const evade = evades(room, t, save.ability, save.half);
    const line = `${line0} – ${save.ability.toUpperCase()} mentő d20 [${d20}]${twice} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${save.dc}: ${saved ? 'sikeres' : 'sikertelen'}${evade ? ' (Evasion)' : ''}`;
    zoneLands(room, z, t, line, saved && (!save.half || evade) ? { total: 0, note: '' } : land(saved || evade), saved, secret);
    after?.(saved, got);
  });
}
/** What a zone does to a creature once its save (if any) is decided: the damage, and the conditions on a failed save. */
function zoneLands(room: Room, z: Zone, t: Token, line: string, taken: { total: number; note: string }, saved: boolean, secret: boolean): void {
  const total = taken.total;
  if (total > 0) {
    const h = hurt(t, total);
    addLog(room, `${line}, ${total} sebzés`, secret);
    if (taken.note) addLog(room, `   🛡 ${publicName(t)}${taken.note}.`, true);
    addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
    afterHurt(room, t, h, total, false);
  } else addLog(room, line, secret);
  fxPulse(t, total > 0 ? 'hit' : 'saved', z.parts[0]?.type);
  // the area's conditions land on a failed save (an area with no save: always); one already on stays, its rounds start over
  if (!saved && !t.dead) zoneConditionsOn(room, z, t, secret);
}
/** Put a zone's conditions on a creature it struck (the ones the rule system knows). */
function zoneConditionsOn(room: Room, z: Zone, t: Token, secret: boolean): void {
  const known = getRuleset(room.rulesetId).conditions;
  for (const c of z.conditions ?? []) {
    const def = known.find((x) => x.id === c);
    if (!def || immuneTo(room, t, c)) continue;
    const fresh = !t.conditions.includes(c);
    if (fresh) t.conditions.push(c);
    if (z.conditionRounds) (t.conditionTurns ??= {})[c] = z.conditionRounds;
    if (fresh) addLog(room, `   ↳ ${publicName(t)}: ${def.name}${z.conditionRounds ? ` (${z.conditionRounds} kör)` : ''} (${z.name})`, secret);
  }
  incapacitatedEndsConcentration(room, t);
}
/** The cells of the zones that are difficult terrain for this token (it is not spared, and not the caster of an aura). */
export function slowCellsFor(room: Room, t: Token): Set<string> {
  const out = new Set<string>();
  for (const z of room.battle.zones ?? []) {
    if (!z.difficult || !zoneAffects(z, t)) continue;
    for (const k of zoneCells(room, z) ?? []) out.add(k);
  }
  return out;
}
/**
 * Zones whose caster is gone are dropped; the zones of a caster with no initiative (it never gets a turn to end) are counted
 * down once a round, when a new round's first turn starts.
 */
function tidyZones(room: Room): void {
  const b = room.battle;
  if (!b.zones?.length) return;
  for (const z of [...b.zones]) {
    if (!b.zones) break; // an expired zone dropped the last one
    const caster = b.tokens.find((x) => x.id === z.casterId);
    if (!caster) {
      b.zones = b.zones.filter((x) => x !== z);
      continue;
    }
    if (caster.initiative === null && b.combat.active && z.lastRound !== undefined && b.combat.round > z.lastRound) {
      z.rounds -= b.combat.round - z.lastRound;
      z.lastRound = b.combat.round;
      if (z.rounds <= 0) {
        addLog(room, `🌀 ${z.name}: a varázslat lejárt.`, caster.hidden);
        if (z.concentration) breakConcentration(room, caster, 'a varázslat lejárt');
        dropZones(room, caster.id);
      }
    }
  }
  if (b.zones && !b.zones.length) delete b.zones;
}
/** Every zone the token stands in strikes it (when it starts its turn there). */
export function zonesAtTurnStart(room: Room, t: Token): void {
  tidyZones(room);
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells?.has(hexKey(t.q, t.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}
/** A token moved: a zone it was not in before, and is in now, strikes it. */
export function zonesOnEntering(room: Room, t: Token, from: { q: number; r: number }): void {
  // only on the creature's own turn: the DM dragging a token around the map is not a creature walking in
  if (!room.battle.combat.active || room.battle.combat.turnTokenId !== t.id) return;
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells && cells.has(hexKey(t.q, t.r)) && !cells.has(hexKey(from.q, from.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}
/** The size of a token (T S M L H G): its bestiary entry's, a hero's people's, else Medium. */
export function sizeOf(room: Room, t: Token): string {
  const cat = catalogOf(room.rulesetId, room.worldId);
  if (t.monsterId) return cat.monsters.find((m) => m.id === t.monsterId)?.size ?? 'M';
  if (t.wild) return formOf(room, t)?.size ?? 'M';
  const c = t.characterId ? getCharacterBook().get(t.characterId) : undefined;
  return cat.races.find((r) => r.id === c?.raceId)?.size ?? 'M';
}
/**
 * Repelling Blast: the creature a cantrip hit is pushed straight away from the caster, as far as the invocation says, and stops at a wall
 * (a closed door too: a push does not open it), at another creature or at the edge of the map.
 */

export function repel(room: Room, caster: Token, t: Token, boost: { pushFt: number; pushMaxSize?: string }, label = 'Repelling Blast'): void {
  const b = room.battle;
  const T = publicName(t);
  const say = (text: string) => addLog(room, `   ↳ ${label}: ${text}`, caster.hidden || t.hidden);
  if (t.dead || t.id === caster.id) return;
  if (!pushableSize(sizeOf(room, t), boost.pushMaxSize)) return say(`${T} túl nagy ahhoz, hogy ellökjék.`);
  const ft = feetPerHex(room);
  const n = pushCells(boost.pushFt, ft);
  if (n < 1) return say(`${T} nem mozdul (egy mező ${ft} láb).`);
  const things = furnitureEffects(b.furniture);
  let last: Hex = { q: t.q, r: t.r };
  const res = pushAway({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }, n, (q, r) => {
    if (!inBounds(b.cols, b.rows, q, r)) return 'edge';
    if (sightBlocked(b.walls, last, { q, r }) || stepBlocked(b.walls, last, { q, r })) return 'wall';
    last = { q, r };
    const terrain = terrainAt(b.terrain, q, r);
    if (TERRAINS[terrain].cost === null || terrain === 'door') return 'wall';
    if (things.get(hexKey(q, r)) === 'block') return 'thing';
    return b.tokens.some((o) => o.id !== t.id && o.q === q && o.r === r) ? 'creature' : undefined;
  });
  const why = res.stop ? { wall: 'falnak ütközik', thing: 'egy tárgynak ütközik', creature: 'valaki útban van', edge: 'a pálya széléig' }[res.stop] : '';
  if (!res.steps) return say(`${T} nem mozdul (${why}).`);
  fxMove(t, 'push', [{ q: t.q, r: t.r }, res.to]);
  t.q = res.to.q;
  t.r = res.to.r;
  say(`${T} ${res.steps * ft} lábbal hátrébb kerül${why ? ` (${why})` : ''}.`);
}
/** The caster's turn ends: the zones count one round down (a vanished caster takes them along). */
export function zonesAtTurnEnd(room: Room, t: Token): void {
  const zones = room.battle.zones;
  if (!zones?.length) return;
  for (const z of [...zones]) {
    if (z.casterId !== t.id) continue;
    z.rounds -= 1;
    if (z.rounds <= 0) {
      addLog(room, `🌀 ${z.name}: a varázslat lejárt.`, t.hidden);
      if (z.concentration) breakConcentration(room, t, 'a varázslat lejárt');
      dropZones(room, t.id);
    }
  }
}
/** The creature type a token is of: its bestiary entry's (a shaped druid: the beast's), a hero is a humanoid; null: unknown (a plain token). */

export function creatureTypeOf(room: Room, t: Token): string | null {
  const m = formOf(room, t) ?? monsterOf(room, t);
  if (m) return creatureTypeText(m.type);
  return heroOf(room, t) ? 'humanoid' : null;
}
/** The creature types a spell's target is limited to, in Hungarian. */

export const TYPE_NAMES: Record<string, string> = { humanoid: 'humanoid', beast: 'állat (beast)', undead: 'élőhalott (undead)', plant: 'növény (plant)' };
/** The saving throw bonus of a token: the sheet's for a hero, the statblock's for a monster, 0 for a plain token. */
/** The buffs on a creature's hits that count for this attack: a weapon / melee one, against a creature near enough. */

export function ridersFor(t: Token, source: string, melee: boolean, ft: number, opt?: Pick<AttackOption, 'equipmentId' | 'itemId'>): TokenRider[] {
  return (t.riders ?? []).filter((r) => riderFits(r, source, melee, opt) && (r.within === undefined || ft <= r.within));
}
/**
 * The weapon a spell touches (Magic Weapon, Elemental Weapon, Holy Weapon) of a hero with a sheet: the one asked for, if it is one of the
 * hero's weapons; else the first in hand; else the first carried. Null: no sheet or no weapon (the spell then holds for every weapon).
 */

export function touchedWeapon(room: Room, t: Token, asked: unknown): Pick<TokenRider, 'weaponId' | 'weaponItemId' | 'weaponName'> | null {
  const hero = heroOf(room, t);
  if (!hero) return null;
  const items = catalogOf(hero.c.rulesetId, hero.c.worldId).items;
  const weapons = handItems(hero.c.equipment, items).filter((h) => !h.shield);
  const w = weapons.find((h) => h.id === asked) ?? weapons.find((h) => h.held) ?? weapons[0];
  if (!w) return null;
  const e = hero.c.equipment.find((x) => x.id === w.id);
  return { weaponId: w.id, ...(e?.itemId ? { weaponItemId: e.itemId } : {}), weaponName: w.name };
}
/** The worn armor (or shield) a hero is not trained with: disadvantage on Str/Dex saves and attacks, no spells. Not in a wild shape. */

export function untrainedArmorOf(t: Token): string | undefined {
  if (t.kind !== 'pc' || !t.characterId || t.wild) return undefined;
  const c = getCharacterBook().get(t.characterId);
  return c ? deriveStats(c, catalogOf(c.rulesetId, c.worldId)).untrainedArmor : undefined;
}
/** The d20 of a saving throw: two for a Strength save of an enlarged (advantage) or reduced (disadvantage) creature. */

export function saveD20(t: Token, ability: Ability, heightened = false, advWhy = ''): { d20: number; note: string } {
  if (t.foretold) {
    const d20 = t.foretold;
    delete t.foretold;
    return { d20, note: ' (Portent)' };
  }
  const tides = t.tides ? 'Tides of Chaos' : '';
  delete t.tides;
  const got = rollSaveD20(t, ability, heightened, [advWhy, tides].filter(Boolean).join(', '));
  // Trance of Order: 9 or lower counts as 10
  return got.d20 < 10 && inState(t, 'Trance of Order') ? { d20: 10, note: `${got.note} (${got.d20}, Trance of Order: 10)` } : got;
}
function rollSaveD20(t: Token, ability: Ability, heightened: boolean, advWhy: string): { d20: number; note: string } {
  const one = () => 1 + Math.floor(attackRng() * 20);
  const armor = ability === 'str' || ability === 'dex' ? untrainedArmorOf(t) : undefined;
  const tired = exhaustionDisadvantage(t.exhaustion, 'save'); // 2014 exhaustion, level 3+
  if (ability !== 'str' && !heightened && !armor && !advWhy && !tired) return { d20: one(), note: '' };
  const adv = !!advWhy || (ability === 'str' && !!t.riders?.some((r) => r.strSave === 'adv'));
  const dis = heightened || !!armor || (ability === 'str' && !!t.riders?.some((r) => r.strSave === 'dis')) || tired;
  if (adv === dis) return { d20: one(), note: '' };
  const a = one();
  const b = one();
  return { d20: adv ? Math.max(a, b) : Math.min(a, b), note: ` (${adv ? `előny${advWhy ? ` – ${advWhy}` : ''}` : 'hátrány'}: ${a}, ${b})` };
}

export const riderLine = (r: TokenRider): string =>
  `   ✨ ${r.spell}: ${[
    r.attackBonus ? `+${r.attackBonus} a támadásra` : '',
    r.dice ? `+${r.dice}${r.type ? ` ${r.type}` : ''}` : '',
    r.flat ? `+${r.flat}` : '',
  ]
    .filter(Boolean)
    .join(', ')}${r.dice || r.flat ? ' sebzés' : ''}.`;
/** Take some buffs off a creature. */

export function dropRiders(t: Token, which: (r: TokenRider) => boolean): void {
  if (!t.riders) return;
  t.riders = t.riders.filter((r) => !which(r));
  if (!t.riders.length) delete t.riders;
}
/** A condition a spell keeps off the creature (Heroism: frightened). The DM can still set it by hand. */

export function immuneTo(room: Room, t: Token, condition: string): boolean {
  // Heroism: no fear; Mindless Rage: no charm or fear while raging; Aura of Devotion: no charm
  if (condition === 'charmed' && (auraNoCharm(room, t) || heroOf(room, t)?.rules.some((r) => r.key === 'beguiling-immunity'))) return true;
  return (condition === 'frightened' && !!t.heroism) || ((condition === 'frightened' || condition === 'charmed') && !!t.raging && !!t.mindless);
}
/** Heroism at the start of the creature's turn: its temporary hit points (they do not add up, the bigger stays). */

export function heroismAtTurnStart(room: Room, t: Token): void {
  const h = t.heroism;
  if (!h || t.dead || (t.tempHp ?? 0) >= h.hp) return;
  t.tempHp = h.hp;
  h.gave = true;
  addLog(room, `🦁 ${publicName(t)}: +${h.hp} ideiglenes HP (${h.spell}).`, t.hidden);
}
/** The spell is over: the 2014 one takes back what is left of its temporary hit points (not a bigger pile from elsewhere). */
export function endHeroism(t: Token): void {
  const h = t.heroism;
  if (h?.gave && h.drop && (t.tempHp ?? 0) <= h.hp) delete t.tempHp;
  delete t.heroism;
}
/** Bless: the d4 a blessed creature adds to an attack roll or a saving throw (0: not blessed), and the note for the log. */

export function blessDie(t: Token): { add: number; note: string } {
  if (!t.blessed) return { add: 0, note: '' };
  const add = 1 + Math.floor(attackRng() * 4);
  return { add, note: ` (${t.blessed.spell} +${add})` };
}

export function saveBonusOf(room: Room, t: Token, ability: Ability): number {
  // 2024 exhaustion: -2 a level on every saving throw
  return ownSaveBonus(room, t, ability) + exhaustionD20(t.exhaustion) + auraSaveBonus(room, t);
}
function ownSaveBonus(room: Room, t: Token, ability: Ability): number {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const form = formOf(room, t);
  if (form) {
    const hero = heroOf(room, t);
    if (hero) return formSave(t, form, hero, ability);
  }
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) return deriveStats(c, cat).saves[ability].total;
  }
  if (t.monsterId) {
    const m = monsterOf(room, t);
    if (m) {
      const named = m.saves.map((s) => /^(\w+)\s*([+-]\d+)/.exec(s)).find((x) => x && x[1].toLowerCase().startsWith(ability));
      return named ? Number(named[2]) : abilityMod(m, ability);
    }
  }
  return 0;
}

export const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);
/**
 * A saving throw that has just failed may still be saved: a monster's armed Legendary Resistance, or a hero's armed Indomitable.
 * Every save of the engine goes through here; it gives back the total the save counts with.
 */

export function failedSave(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  if (total >= dc) return total;
  return t.resistArmed ? legendaryResist(room, t, ability, dc, total) : indomitable(room, t, ability, dc, total);
}
/** Legendary Resistance: the failed save is a success (it counts as the DC). One of the day's uses is spent and the arming ends. */
function legendaryResist(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  const info = resistanceOf(room, t);
  delete t.resistArmed;
  const per = info ? resistancePerDay(info, t.inLair) : 0;
  const used = t.resistUsed ?? 0;
  if (used >= per) return total;
  t.resistUsed = used + 1;
  addLog(room, `🐲 ${publicName(t)} Legendary Resistance: a sikertelen ${ability.toUpperCase()}-mentő (${total} vs DC ${dc}) sikeres lesz.`, t.hidden);
  addLog(room, `   ↳ ${t.name}: ${per - used - 1}/${per} Legendary Resistance maradt mára.`, true);
  return dc;
}
export function resistanceOf(room: Room, t: Token): LegendaryResistance | null {
  const m = t.monsterId ? monsterOf(room, t) : undefined;
  return m ? legendaryResistanceOf(m) : null;
}
/** What a save's log line adds when it was saved after all ('' when the roll stood). */

export const rescueNote = (t: Token, rolled: number, got: number): string =>
  got === rolled ? '' : t.monsterId ? ' → Legendary Resistance' : ` → Indomitable: ${got}`;
