// The D&D 5e engine: attacks, damage and dying, death saves, spells and slots, the economy of a turn (action, bonus action,
// reaction), timed conditions. The room core calls it through the RulesEngine interface (see engine.ts).
import { randomBytes } from 'node:crypto';
import {
  sanitizeCharacter,
  type Zone,
  deriveStats,
  type ClientMsg,
  type Token,
  getRuleset,
  hexKey,
  distance,
  inBounds,
  fogEnabled,
  ATTACK_LIMITS,
  abilityMod,
  crProficiency,
  rollDamage,
  spellDamage,
  spellHealDice,
  areaCells,
  areaBounds,
  describeArea,
  type Ability,
  TURN_STATES,
  heroAttacksPerAction,
  multiattackCount,
  multiattackPlan,
  damageAtZero,
  massiveDamage,
  noDeathSaves,
  rollDeathSave,
  tickConditions,
  attackModifiers,
  characterAttacks,
  checkAttackDice,
  combineMode,
  describeDamage,
  describeToHit,
  monsterAttacks,
  parseDamageExpr,
  parseDice,
  resolveAttack,
  type AttackOption,
  type DamagePart,
  type RollMode,
} from '@rpg/shared';
import { registerEngine, type RulesEngine } from './engine';
import {
  UserError,
  addLog,
  catalogOf,
  clampInt,
  cleanStr,
  feetPerHex,
  findToken,
  getCharacterBook,
  heroCells,
  openCells,
  publicName,
  sightFrom,
  type Actor,
  type Room,
} from '../room-core';

// ---------- attacks ----------

/** Dice for attacks come from the roller's 3D dice; tests (and nothing else) swap the random source. */
let attackRng: () => number = Math.random;
export const setAttackRng = (f: () => number) => (attackRng = f);

/** What a token can attack with: a bestiary entry's attack actions, a character's weapons; nothing for a plain token (use a hand-typed attack). */
export function attackOptionsFor(room: Room, t: Token): AttackOption[] {
  const cat = catalogOf(room.rulesetId);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const singles = monsterAttacks(m.actions);
      const plan = multiattackPlan(m.actions, singles);
      if (plan.length < 2) return singles;
      // the whole Multiattack as the first choice: one click runs every attack of the action
      const byId = new Map(singles.map((o) => [o.id, o]));
      const label = [...new Set(plan)]
        .map((id) => `${plan.filter((x) => x === id).length > 1 ? `${plan.filter((x) => x === id).length}× ` : ''}${byId.get(id)!.name}`)
        .join(' + ');
      return [{ ...byId.get(plan[0])!, id: 'multi', name: `Többtámadás: ${label}`.slice(0, ATTACK_LIMITS.name), steps: plan }, ...singles];
    }
  }
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) {
      const singles = characterAttacks(c, deriveStats(c, cat), cat.items);
      const n = heroAttacksPerAction(c.classId, c.level);
      if (n < 2) return singles;
      // Extra Attack: each weapon also as a whole action
      return [
        ...singles,
        ...singles.map((o): AttackOption => ({
          ...o,
          id: `${o.id}*`,
          name: `Extra Attack ×${n}: ${o.name}`.slice(0, ATTACK_LIMITS.name),
          steps: Array(n).fill(o.id),
        })),
      ];
    }
  }
  return [];
}

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

function doAttack(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'attack' }>): void {
  const b = room.battle;
  const att = findToken(room, msg.attackerId);
  const tgt = findToken(room, msg.targetId);
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  if (tgt.dead) throw new UserError(`${tgt.name} már halott.`);
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  // in combat an attack is the Attack action (the first one; Multiattack / Extra Attack give more), or a reaction out of turn
  const ownTurn = b.combat.active && b.combat.turnTokenId === att.id;
  const asReaction = b.combat.active && !ownTurn && !!msg.reaction;
  if (actor.role !== 'dm') {
    if (att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== att.id && !msg.reaction) throw new UserError('Nem a te köröd. (Lehetőségi támadásnál jelöld a reakciót.)');
    const stuck = att.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${att.name} most nem tud támadni (${condName(stuck)}).`);
    if (asReaction && att.reactionUsed) throw new UserError('A reakciód már elhasználtad.');
    if (ownTurn && !att.attacksLeft && att.actionUsed) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    // what a player cannot see, they cannot target: hidden tokens, and (with fog of war) what is out of sight
    if (tgt.hidden || (fogEnabled(b) && !openCells(room, sightFrom(room, heroCells(room))).has(hexKey(tgt.q, tgt.r))))
      throw new UserError('Nem látod a célpontot.');
  }

  // an opportunity attack: the target is struck where it stood when it left the reach
  const offer = asReaction ? att.opportunity?.find((o) => o.id === tgt.id) : undefined;
  const tgtAt = offer ? { q: offer.q, r: offer.r } : { q: tgt.q, r: tgt.r };

  // the attack: one of the token's own, or a hand-typed one
  let opt: AttackOption;
  if (msg.custom) {
    const c = msg.custom;
    const damage = parseDamageExpr(String(c.damage ?? ''), String(c.type ?? ''));
    if (!damage) throw new UserError('Érvénytelen sebzés (pl. 1d8+3).');
    const bonus = clampInt(c.bonus, -ATTACK_LIMITS.bonus, ATTACK_LIMITS.bonus, 0);
    opt = {
      id: 'custom',
      name: cleanStr(c.name, ATTACK_LIMITS.name, 'Támadás'),
      bonus,
      damage: [damage],
      reach: clampInt(c.rangeFt, 5, 600, 5),
      range: null,
      source: 'custom',
    };
  } else {
    const found = attackOptionsFor(room, att).find((o) => o.id === msg.attackId);
    if (!found) throw new UserError('Ennek a tokennek nincs ilyen támadása.');
    opt = found;
  }

  // reach: melee within the reach, else the ranged use (disadvantage beyond its normal range)
  const ft = distance({ q: att.q, r: att.r }, tgtAt) * feetPerHex(room);
  if (offer && opt.reach === null) throw new UserError('A lehetőségi támadás közelharci támadás.');
  let melee = false;
  let farShot = false;
  if (opt.reach !== null && ft <= Math.max(opt.reach, feetPerHex(room)))
    melee = true; // at least the next hex, also on a map of 10 ft hexes
  else if (opt.range && ft <= opt.range[1]) farShot = ft > opt.range[0];
  else throw new UserError(`Túl messze van (${ft} láb, a támadás ${opt.range ? `max ${opt.range[1]}` : `hatótávja ${opt.reach ?? 0}`} láb).`);

  const mods = attackModifiers(
    att.helpedBy ? [...att.conditions, 'helped'] : att.conditions,
    tgt.dodging ? [...tgt.conditions, 'dodging'] : tgt.conditions,
    ft <= feetPerHex(room) ? Math.min(ft, 5) : ft,
    melee,
  ); // next door counts as 5 ft whatever the hex size
  const why = (ids: string[]) => ids.map(condName);
  const dis = [...why(mods.dis), ...(farShot ? ['nagy távolság'] : [])];
  const adv = why(mods.adv);
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';
  const mode = combineMode({ ...mods, dis: farShot ? [...mods.dis, 'far'] : mods.dis }, manual);

  // the roller's dice are used when they fit this attack (the right number of dice); values out of range are refused
  const wantD20 = mode === 'normal' ? 1 : 2;
  const d20In = Array.isArray(msg.d20) && msg.d20.length === wantD20 ? msg.d20 : undefined;
  const fits =
    Array.isArray(msg.dmg) &&
    msg.dmg.length === opt.damage.length &&
    opt.damage.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  let dice: { d20?: number[]; dmg?: number[][] };
  try {
    dice = checkAttackDice({ mode, damage: opt.damage, d20: d20In, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  // the turn's economy is spent now that the attack is certain to happen
  if (att.helpedBy) delete att.helpedBy; // the Help is used up by this attack
  if (ownTurn) {
    if (att.attacksLeft) {
      att.attacksLeft -= 1;
      if (att.attacksLeft <= 0) delete att.attacksLeft;
    } else {
      att.actionUsed = true;
      const more = attacksPerAction(room, att) - 1;
      if (more > 0) att.attacksLeft = more;
    }
  } else if (asReaction) att.reactionUsed = true;
  if (offer) att.opportunity = att.opportunity!.filter((o) => o !== offer); // taken
  if (att.opportunity && !att.opportunity.length) delete att.opportunity;
  const res = resolveAttack({ bonus: opt.bonus, ac: tgt.ac, mode, damage: opt.damage, ...dice, autoCrit: mods.autoCrit, rng: attackRng });

  // the damage
  const h = res.hit ? hurt(tgt, res.total) : { before: tgt.hp, dropped: false, downHit: false };
  const before = h.before;

  // the log: the table sees what happened (the target's AC only when it is a hero's), the DM also the numbers behind it
  const A = publicName(att);
  const T = publicName(tgt);
  const secret = att.hidden || tgt.hidden;
  const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
  const shown = `⚔ ${A} → ${T} (${opt.name}): ${describeToHit(res)}${tgt.kind === 'pc' ? ` vs AC ${tgt.ac}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`;
  addLog(room, shown, secret);
  const notes = [
    ...(mode === 'adv' || adv.length ? [`előny: ${adv.join(', ') || 'kézi'}`] : []),
    ...(mode === 'dis' || dis.length ? [`hátrány: ${dis.join(', ') || 'kézi'}`] : []),
  ];
  if (mode === 'normal' && (adv.length || dis.length)) notes.push('előny és hátrány kiolvassa egymást');
  addLog(room, `   ↳ AC ${tgt.ac}${notes.length ? `; ${notes.join('; ')}` : ''}${res.hit ? `; ${T}: ${before} → ${tgt.hp}/${tgt.maxHp} HP` : ''}`, true);
  if (res.hit) afterHurt(room, tgt, h, res.total, res.crit);

  // the DM is told (a notification), like any throw of the table's dice
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Támadás: ${opt.name} → ${T}`,
    text: `${describeToHit(res)} – ${verdict}${res.hit ? `, ${res.total} sebzés` : ''}`,
    total: res.hit ? res.total : 0,
    secret,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

// ---------- damage in general: HP, the dying state, concentration ----------

/** Take HP off a token; says what happened (it dropped to 0, or was hit while already down). */
function hurt(t: Token, total: number): { before: number; dropped: boolean; downHit: boolean } {
  const before = t.hp;
  t.hp = Math.max(0, before - total);
  return { before, dropped: before > 0 && t.hp === 0, downHit: before === 0 };
}

/** What follows damage: falling (or the death saves of a downed hero), and the Constitution save that keeps a spell going. */
function afterHurt(room: Room, t: Token, h: { before: number; dropped: boolean; downHit: boolean }, total: number, crit: boolean): void {
  if (h.dropped) {
    fallToZero(room, t, total - h.before);
    breakConcentration(room, t, 'elesett');
  } else if (h.downHit) damageWhileDown(room, t, total, crit);
  else if (total > 0) concentrationCheck(room, t, total);
}

function breakConcentration(room: Room, t: Token, why: string): void {
  if (!t.conditions.includes('concentrating') && !t.concentration) return;
  const spell = t.concentration;
  t.conditions = t.conditions.filter((c) => c !== 'concentrating');
  if (t.conditionTurns) {
    delete t.conditionTurns.concentrating;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  delete t.concentration;
  addLog(room, `🧠 ${publicName(t)} elvesztette a koncentrációját${spell ? ` (${spell})` : ''}: ${why}.`, t.hidden);
  dropZones(room, t.id, true);
}

// ---------- areas that stay: Spirit Guardians, Moonbeam, Hunger of Hadar ... ----------

/** Take a caster's areas off the map (all of them, or only the ones that depend on concentration). */
function dropZones(room: Room, casterId: string, onlyConcentration = false): void {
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
  return new Set(areaCells(z.area, at, z.aim ?? at, feetPerHex(room), areaBounds(b.terrain, b.cols, b.rows)).map((h) => hexKey(h.q, h.r)));
}

const zoneAffects = (z: Zone, t: Token): boolean => !t.dead && !z.exclude.includes(t.id) && (t.id !== z.casterId || z.area.origin === 'point');

/** A creature starts its turn in a zone, or enters it: the saving throw and the damage (once a round for each creature). */
function zoneStrike(room: Room, z: Zone, t: Token): void {
  const round = room.battle.combat.round;
  if (z.hit[t.id] === round) return;
  z.hit[t.id] = round;
  const caster = room.battle.tokens.find((x) => x.id === z.casterId);
  const secret = !!(caster?.hidden || t.hidden);
  const rolled = rollDamage(z.parts, undefined, attackRng);
  let total = rolled.total;
  let line = `🌀 ${publicName(t)} a(z) ${z.name} területén: ${describeParts(rolled.damage)}`;
  if (z.save) {
    const bonus = saveBonusOf(room, t, z.save.ability);
    const d20 = 1 + Math.floor(attackRng() * 20);
    const ok = d20 + bonus >= z.save.dc;
    line += ` – ${z.save.ability.toUpperCase()} mentő d20 [${d20}] ${signed(bonus)} = ${d20 + bonus} vs DC ${z.save.dc}: ${ok ? 'sikeres' : 'sikertelen'}`;
    total = ok ? (z.save.half ? Math.floor(total / 2) : 0) : total;
  }
  if (total > 0) {
    const h = hurt(t, total);
    afterHurt(room, t, h, total, false);
    addLog(room, `${line}, ${total} sebzés`, secret);
    addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
  } else addLog(room, line, secret);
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
function zonesAtTurnStart(room: Room, t: Token): void {
  tidyZones(room);
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells?.has(hexKey(t.q, t.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}

/** A token moved: a zone it was not in before, and is in now, strikes it. */
function zonesOnEntering(room: Room, t: Token, from: { q: number; r: number }): void {
  // only on the creature's own turn: the DM dragging a token around the map is not a creature walking in
  if (!room.battle.combat.active || room.battle.combat.turnTokenId !== t.id) return;
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells && cells.has(hexKey(t.q, t.r)) && !cells.has(hexKey(from.q, from.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}

/** The caster's turn ends: the zones count one round down (a vanished caster takes them along). */
function zonesAtTurnEnd(room: Room, t: Token): void {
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

/** The saving throw bonus of a token: the sheet's for a hero, the statblock's for a monster, 0 for a plain token. */
function saveBonusOf(room: Room, t: Token, ability: Ability): number {
  const cat = catalogOf(room.rulesetId);
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) return deriveStats(c, cat).saves[ability].total;
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const named = m.saves.map((s) => /^(\w+)\s*([+-]\d+)/.exec(s)).find((x) => x && x[1].toLowerCase().startsWith(ability));
      return named ? Number(named[2]) : abilityMod(m, ability);
    }
  }
  return 0;
}

const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);

/** A concentrating token is hurt: a Constitution save (DC 10 or half the damage) keeps the spell going. */
function concentrationCheck(room: Room, t: Token, damage: number): void {
  if (!t.conditions.includes('concentrating')) return;
  const dc = Math.max(10, Math.floor(damage / 2));
  const bonus = saveBonusOf(room, t, 'con');
  const d20 = 1 + Math.floor(attackRng() * 20);
  const text = `Constitution mentő: d20 [${d20}] ${signed(bonus)} = ${d20 + bonus} vs DC ${dc}`;
  if (d20 + bonus >= dc) addLog(room, `🧠 ${publicName(t)} megtartja a koncentrációját (${text}).`, t.hidden);
  else breakConcentration(room, t, text);
}

// ---------- spells ----------

interface CasterInfo {
  kind: 'pc' | 'monster' | 'plain';
  attackBonus: number;
  saveDc: number;
  /** The spellcasting ability modifier (healing adds it). */
  mod: number;
  /** The caster's level (cantrips grow with it). */
  level: number;
  /** Spell slots by spell level; known spells (null = any). */
  slots: number[];
  known: Set<string> | null;
}

function casterInfo(room: Room, t: Token): CasterInfo {
  const cat = catalogOf(room.rulesetId);
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) {
      const d = deriveStats(c, cat);
      const best = Math.max(d.mods.int, d.mods.wis, d.mods.cha);
      const mod = d.cls?.spellcasting ? d.mods[d.cls.spellcasting] : best;
      return {
        kind: 'pc',
        attackBonus: d.spellAttack ?? d.proficiency + mod,
        saveDc: d.spellSaveDc ?? 8 + d.proficiency + mod,
        mod,
        level: c.level,
        slots: d.spellSlots,
        known: new Set(c.spells ?? []),
      };
    }
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const mod = Math.max(abilityMod(m, 'int'), abilityMod(m, 'wis'), abilityMod(m, 'cha'));
      const prof = crProficiency(m.crNum);
      return {
        kind: 'monster',
        attackBonus: prof + mod,
        saveDc: 8 + prof + mod,
        mod,
        level: Math.max(1, Math.round(m.crNum)),
        slots: Array(9).fill(0),
        known: null,
      };
    }
  }
  return { kind: 'plain', attackBonus: 5, saveDc: 13, mod: 3, level: 5, slots: Array(9).fill(0), known: null };
}

/** The range of a spell in feet from its text ("60 láb", "Érintés", "Önmaga (30 láb sugarú)"); null when it is not a distance. */
function spellRangeFeet(range: string): number | null {
  if (/^Érintés/i.test(range)) return 5;
  const m = /(\d+)\s*láb/.exec(range);
  return m ? Number(m[1]) : null;
}

function doCast(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'cast' }>): void {
  const b = room.battle;
  const cat = catalogOf(room.rulesetId);
  const caster = findToken(room, msg.casterId);
  const spell = cat.spells.find((s) => s.id === msg.spellId);
  if (!spell) throw new UserError('Nincs ilyen varázslat a katalógusban.');
  const isDm = actor.role === 'dm';
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  if (!isDm) {
    if (caster.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    const stuck = caster.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${caster.name} most nem tud varázsolni (${condName(stuck)}).`);
  }
  const info = casterInfo(room, caster);
  if (!isDm && info.kind !== 'pc') throw new UserError('Karakterlap nélkül csak a DM varázsolhat a nevedben.');
  if (!isDm && !info.known?.has(spell.id)) throw new UserError('Ezt a varázslatot nem ismered (a karakterlapodon felvehetsz újat).');

  // the slot: a cantrip needs none, a spell its own level or higher; monsters and plain tokens cast for free
  const slot = spell.level === 0 ? 0 : clampInt(msg.slot ?? spell.level, spell.level, 9, spell.level);
  const free = info.kind !== 'pc' || spell.level === 0 || (isDm && !!msg.free);
  if (!free && (info.slots[slot - 1] ?? 0) - (caster.slotsUsed?.[slot - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${slot}. szintű varázshelyed.`);

  // the turn: the action, bonus action or reaction the spell takes
  const combat = b.combat.active;
  const ownTurn = combat && b.combat.turnTokenId === caster.id;
  if (combat && !isDm) {
    if (spell.castingTime === 'longer') throw new UserError('Ezt a varázslatot csak harcon kívül lehet elmondani.');
    if (spell.castingTime === 'reaction') {
      if (caster.reactionUsed) throw new UserError('A reakciót már elhasználtad.');
    } else {
      if (!ownTurn) throw new UserError('Nem a te köröd.');
      if (spell.castingTime === 'bonus' ? caster.bonusUsed : caster.actionUsed)
        throw new UserError(spell.castingTime === 'bonus' ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
    }
  }

  // the targets: one by one (seen, alive, in range) or, for an area spell, whoever stands in the template
  const feet = feetPerHex(room);
  const reachFt = spellRangeFeet(spell.range);
  const needsTarget = !!(spell.attack || spell.save || spell.damage || spell.heal);
  const from = { q: caster.q, r: caster.r };
  let areaHexes: { q: number; r: number }[] | null = null;
  let targets: Token[];
  const area = spell.area;
  // a sphere / aura from yourself needs no aim; every other area wants a cell (otherwise the old way: the targets are picked by hand)
  const aim =
    area && msg.aim && Number.isFinite(msg.aim.q) && Number.isFinite(msg.aim.r)
      ? { q: Math.round(msg.aim.q), r: Math.round(msg.aim.r) }
      : area && area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape)
        ? from
        : null;
  if (area && aim) {
    if (!inBounds(b.cols, b.rows, aim.q, aim.r)) throw new UserError('A célpont a pályán kívül van.');
    if (area.origin === 'point') {
      const d = distance(from, aim) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`A célpont túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    } else if (!['sphere', 'emanation', 'cylinder'].includes(area.shape) && aim.q === from.q && aim.r === from.r)
      throw new UserError('Jelöld ki, merre irányítod (' + describeArea(area) + ').');
    areaHexes = areaCells(area, from, aim, feet, areaBounds(b.terrain, b.cols, b.rows));
    const covered = new Set(areaHexes.map((h) => hexKey(h.q, h.r)));
    const spared = new Set((msg.exclude ?? []).map(String));
    // everyone in the area is hit, hidden or not, seen or not; the dead are not
    targets = b.tokens
      .filter((t) => !t.dead && covered.has(hexKey(t.q, t.r)) && !spared.has(t.id) && (t.id !== caster.id || area.origin === 'point'))
      .slice(0, 40);
  } else {
    const ids = [...new Set((msg.targetIds ?? []).map(String))].slice(0, 12);
    targets = ids.map((id) => findToken(room, id));
    if (needsTarget && !targets.length) throw new UserError(area ? `Jelöld ki a területet a térképen (${describeArea(area)}).` : 'Válassz célpontot.');
    const visible = !isDm && fogEnabled(b) ? openCells(room, sightFrom(room, heroCells(room))) : null;
    for (const t of targets) {
      if (t.dead) throw new UserError(`${t.name} már halott.`);
      if (!isDm && t.id !== caster.id && (t.hidden || (visible && !visible.has(hexKey(t.q, t.r))))) throw new UserError('Nem látod a célpontot.');
      const d = distance(from, { q: t.q, r: t.r }) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`${t.name} túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    }
  }

  // the dice: damage (or healing) dice of this cast; the roller's own 3D dice are used when they fit
  const mod = info.mod;
  const healDice = spell.heal ? spellHealDice(spell, slot) : null;
  const parts: DamagePart[] = healDice ? [{ dice: healDice, flat: spell.heal!.addMod ? mod : 0, type: 'gyógyítás' }] : spellDamage(spell, slot, info.level);
  const fits =
    Array.isArray(msg.dmg) &&
    msg.dmg.length === parts.length &&
    parts.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';

  // the roller's dice are checked before anything is spent (a refused cast changes nothing)
  let firstDice: { d20?: number[]; dmg?: number[][] } = {};
  try {
    if (spell.attack && targets[0]) {
      const t0 = targets[0];
      const ft0 = distance({ q: caster.q, r: caster.r }, { q: t0.q, r: t0.r }) * feet;
      const mode0 = combineMode(
        attackModifiers(
          caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions,
          t0.dodging ? [...t0.conditions, 'dodging'] : t0.conditions,
          ft0,
          spell.attack === 'melee',
        ),
        manual,
      );
      firstDice = checkAttackDice({
        mode: mode0,
        damage: parts,
        d20: Array.isArray(msg.d20) && msg.d20.length === (mode0 === 'normal' ? 1 : 2) ? msg.d20 : undefined,
        dmg: fits ? msg.dmg : undefined,
      });
    } else if (parts.length) firstDice = checkAttackDice({ mode: 'normal', damage: parts, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }

  // from here on nothing fails: the economy and the slot are spent
  if (combat) {
    if (spell.castingTime === 'reaction') caster.reactionUsed = true;
    else if (spell.castingTime === 'bonus') caster.bonusUsed = true;
    else if (spell.castingTime === 'action') {
      caster.actionUsed = true;
      delete caster.attacksLeft;
    }
  }
  if (!free) {
    caster.slotsUsed ??= Array(9).fill(0);
    caster.slotsUsed[slot - 1] += 1;
  }
  const A = publicName(caster);
  const secretOf = (t?: Token) => caster.hidden || !!t?.hidden;
  const upcast = slot > spell.level ? ` (${slot}. szintű hellyel)` : '';
  addLog(
    room,
    `✨ ${A} varázsol: ${spell.name}${upcast}${areaHexes ? ` (${describeArea(area!)})` : ''}${targets.length ? ` → ${targets.map(publicName).join(', ')}` : areaHexes ? ' – senkit nem ér el' : ''}`,
    caster.hidden,
  );
  const summary: string[] = [];
  let dealt = 0;

  const inflictOn = (t: Token, total: number, crit: boolean): { before: number } => {
    const h = hurt(t, total);
    afterHurt(room, t, h, total, crit);
    return { before: h.before };
  };
  const applyConditions = (t: Token): void => {
    for (const c of spell.conditions ?? []) {
      if (!ruleset.conditions.some((x) => x.id === c)) continue;
      if (!t.conditions.includes(c)) t.conditions.push(c);
      if (spell.conditionRounds) (t.conditionTurns ??= {})[c] = spell.conditionRounds;
      addLog(room, `   ↳ ${publicName(t)}: ${condName(c)}${spell.conditionRounds ? ` (${spell.conditionRounds} kör)` : ''}`, secretOf(t));
    }
  };

  let newZone: Zone | null = null;
  if (spell.persistent && area && areaHexes && parts.length) {
    // an area that stays: nobody is hit now; it strikes whoever starts a turn in it, or enters it (see zoneStrike)
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    newZone = {
      id: randomBytes(3).toString('hex'),
      spellId: spell.id,
      name: spell.name,
      casterId: caster.id,
      area,
      aim: area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape) ? null : aim,
      rounds: spell.zoneRounds ?? 10,
      parts: parts.slice(0, 1), // "radiant or necrotic", "at the start of a turn and at its end": the first kind only (a zone strikes once a time)
      save: spell.save ? { ability: spell.save.ability, half: spell.save.half, dc } : null, // Cloud of Daggers has none: the damage is plain
      lastRound: room.battle.combat.active ? room.battle.combat.round : 0,
      exclude: [...new Set((msg.exclude ?? []).map(String))],
      concentration: spell.concentration,
      hit: {},
    };
    addLog(
      room,
      `   ↳ a terület ${newZone.rounds} körig marad (${describeParts(newZone.parts.map((p) => ({ part: p, values: [], extra: [] })))} a kör elején / belépéskor${spell.save ? `, a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc}` : ', mentő nélkül'})`,
      caster.hidden,
    );
    summary.push('a terület a pályán marad');
  } else if (spell.attack) {
    // a spell attack roll against each target's AC (the first with the roller's dice)
    targets.forEach((t, i) => {
      const ft = distance({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }) * feet;
      const mods = attackModifiers(
        caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions,
        t.dodging ? [...t.conditions, 'dodging'] : t.conditions,
        ft,
        spell.attack === 'melee',
      );
      const mode = combineMode(mods, manual);
      const dice = i === 0 ? firstDice : {};
      const bonus = isDm && Number.isFinite(msg.attackBonus) ? Math.round(Number(msg.attackBonus)) : info.attackBonus;
      const res = resolveAttack({ bonus, ac: t.ac, mode, damage: parts, ...dice, autoCrit: mods.autoCrit, rng: attackRng });
      if (caster.helpedBy && i === 0) delete caster.helpedBy;
      const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
      const h = res.hit ? hurt(t, res.total) : { before: t.hp, dropped: false, downHit: false };
      addLog(
        room,
        `⚔ ${A} → ${publicName(t)} (${spell.name}): ${describeToHit(res)}${t.kind === 'pc' ? ` vs AC ${t.ac}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`,
        secretOf(t),
      );
      addLog(room, `   ↳ AC ${t.ac}${res.hit ? `; ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP` : ''}`, true);
      if (res.hit) {
        afterHurt(room, t, h, res.total, res.crit);
        applyConditions(t);
        dealt += res.total;
      }
      summary.push(`${publicName(t)}: ${verdict}${res.hit ? ` (${res.total})` : ''}`);
    });
  } else if (spell.save) {
    // one damage roll for everybody; every target makes its own saving throw
    const rolled = parts.length ? rollDamage(parts, firstDice.dmg, attackRng) : { damage: [] as ReturnType<typeof rollDamage>['damage'], total: 0 };
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    if (rolled.total) addLog(room, `   ↳ ${describeParts(rolled.damage)} (a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc})`, caster.hidden);
    for (const t of targets) {
      const bonus = saveBonusOf(room, t, spell.save.ability);
      const d20 = 1 + Math.floor(attackRng() * 20);
      const ok = d20 + bonus >= dc;
      const total = ok ? (spell.save.half ? Math.floor(rolled.total / 2) : 0) : rolled.total;
      const line = `✨ ${publicName(t)}: ${spell.save.ability.toUpperCase()} mentő d20 [${d20}] ${signed(bonus)} = ${d20 + bonus} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}`;
      if (total > 0) {
        const h = inflictOn(t, total, false);
        addLog(room, `${line}, ${total} sebzés${ok ? ' (a fele)' : ''}`, secretOf(t));
        addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
        dealt += total;
      } else addLog(room, line, secretOf(t));
      if (!ok) applyConditions(t);
      summary.push(`${publicName(t)}: ${ok ? 'sikeres mentő' : 'sikertelen mentő'}${total ? ` (${total})` : ''}`);
    }
  } else if (spell.heal) {
    const rolled = rollDamage(parts, firstDice.dmg, attackRng);
    for (const t of targets) {
      const before = t.hp;
      t.hp = Math.min(t.maxHp, t.hp + rolled.total);
      if (before === 0 && t.hp > 0) wakeUp(room, t);
      addLog(room, `💚 ${publicName(t)}: +${t.hp - before} HP (${describeParts(rolled.damage)})`, secretOf(t));
      summary.push(`${publicName(t)}: +${t.hp - before} HP`);
      dealt += t.hp - before;
    }
  } else if (spell.damage) {
    // damage without a roll or a save (Magic Missile): it just hits
    for (const t of targets) {
      const rolled = rollDamage(parts, t === targets[0] ? firstDice.dmg : undefined, attackRng);
      const h = inflictOn(t, rolled.total, false);
      addLog(room, `✨ ${publicName(t)}: ${rolled.total} sebzés (${describeParts(rolled.damage)})`, secretOf(t));
      addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
      applyConditions(t);
      dealt += rolled.total;
      summary.push(`${publicName(t)}: ${rolled.total}`);
    }
  } else {
    // a spell with no numbers (a buff, a utility, a condition): the text is the rule; a listed condition lands on the targets
    for (const t of targets) applyConditions(t);
  }

  // concentration: a new spell ends the old one
  if (spell.concentration) {
    if (caster.conditions.includes('concentrating')) breakConcentration(room, caster, `új varázslat: ${spell.name}`);
    if (!caster.conditions.includes('concentrating')) caster.conditions.push('concentrating');
    caster.concentration = spell.name;
    addLog(room, `🧠 ${A} koncentrál: ${spell.name}.`, caster.hidden);
  }
  if (newZone) (room.battle.zones ??= []).push(newZone); // after the concentration block: a new concentration spell ended the old areas, not this one

  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: isDm ? null : actor.playerId,
    who: isDm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Varázslat: ${spell.name}${upcast}`,
    text: summary.length ? summary.join('; ') : 'elvarázsolva',
    total: dealt,
    secret: caster.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

/** "8d6 [3, 5, 2, 6, 1, 4, 4, 6] fire" for the log. */
function describeParts(parts: { part: DamagePart; values: number[]; extra: number[] }[]): string {
  return parts
    .map((d) =>
      `${d.part.dice ? `${d.part.dice} [${d.values.join(', ')}]` : ''}${d.part.flat ? ` ${signed(d.part.flat)}` : ''}${d.part.type ? ` ${d.part.type}` : ''}`.trim(),
    )
    .join(' + ');
}

// ---------- the economy of a turn: action, bonus action, reaction, movement ----------

/** A new turn (or a new combat): the token's action, bonus action, reaction and the turn's states start over. */
function resetEconomy(t: Token): void {
  delete t.actionUsed;
  delete t.bonusUsed;
  delete t.reactionUsed;
  delete t.dashes;
  delete t.attacksLeft;
  delete t.dodging;
  delete t.disengaged;
  delete t.opportunity;
}

/** Attacks one Attack action gives: a monster's Multiattack, a martial hero's Extra Attack. */
function attacksPerAction(room: Room, t: Token): number {
  const cat = catalogOf(room.rulesetId);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) return multiattackCount(m.actions);
  }
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) return heroAttacksPerAction(c.classId, c.level);
  }
  return 1;
}

/** A token leaves the reach of enemies (5 ft) without Disengage: the table is told who may take an opportunity attack (a reaction). */
function warnOpportunity(room: Room, t: Token, from: { q: number; r: number }): void {
  const b = room.battle;
  if (!b.combat.active || b.combat.turnTokenId !== t.id || t.disengaged) return;
  const ft = feetPerHex(room);
  // the reach of an enemy in hexes: its longest melee reach, at least the next hex (a hex may be 10 ft)
  const reachHexes = (e: Token): number => Math.max(1, Math.floor(Math.max(5, ...attackOptionsFor(room, e).map((o) => o.reach ?? 0)) / ft));
  const who = b.tokens.filter(
    (e) =>
      e.kind !== t.kind &&
      !e.dead &&
      e.hp > 0 &&
      !e.reactionUsed &&
      !e.conditions.some((c) => CANNOT_ACT.includes(c)) &&
      distance({ q: e.q, r: e.r }, from) <= reachHexes(e) &&
      distance({ q: e.q, r: e.r }, { q: t.q, r: t.r }) > reachHexes(e),
  );
  if (!t.hidden) for (const e of who) e.opportunity = [...(e.opportunity ?? []).filter((o) => o.id !== t.id), { id: t.id, q: from.q, r: from.r }]; // the offer lasts until the mover's turn ends
  if (who.length) addLog(room, `⚠ ${publicName(t)} elhagyta ${who.map(publicName).join(', ')} hatókörét: lehetőségi támadás (reakció)!`, t.hidden);
}

/** The offers made by (or to) a token's turn are over: a mover's offers when its turn ends, all of them when the combat starts or ends. */
function clearOpportunities(room: Room, moverId?: string): void {
  for (const e of room.battle.tokens) {
    if (!e.opportunity) continue;
    const rest = moverId ? e.opportunity.filter((o) => o.id !== moverId) : [];
    if (rest.length) e.opportunity = rest;
    else delete e.opportunity;
  }
}

const TURN_ACTION_TEXT: Record<string, string> = {
  hide: '🫥 elbújik (Hide)',
  ready: '⏳ vár egy eseményre (Ready)',
  action: '✋ akciót használ',
};

function doTurnAction(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'turnAction' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!b.combat.active) throw new UserError('A cselekvéseket csak harcban követjük.');
  const strict = actor.role !== 'dm'; // the DM may bend the economy; a player may not
  const name = publicName(t);
  const note = cleanStr(msg.note, 80);
  const tail = note ? `: ${note}` : '';
  const ownTurn = b.combat.turnTokenId === t.id;

  if (msg.kind === 'refund') {
    const which = msg.which;
    if (which !== 'action' && which !== 'bonus' && which !== 'reaction') throw new UserError('Mit adjak vissza?');
    if (which === 'action') {
      delete t.actionUsed;
      delete t.attacksLeft;
    } else if (which === 'bonus') delete t.bonusUsed;
    else delete t.reactionUsed;
    addLog(room, `↺ ${name}: a(z) ${which === 'action' ? 'akció' : which === 'bonus' ? 'bónusz cselekvés' : 'reakció'} visszaadva.`, t.hidden);
    return;
  }
  if (msg.kind === 'reaction') {
    if (t.reactionUsed && strict) throw new UserError('A reakciód már elhasználtad.');
    t.reactionUsed = true;
    addLog(room, `↩ ${name} reakciót használt${tail}`, t.hidden);
    return;
  }
  if (strict && !ownTurn) throw new UserError('Nem a te köröd.');
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck)
    throw new UserError(`${t.name} most nem cselekedhet (${getRuleset(room.rulesetId).conditions.find((c) => c.id === stuck)?.name ?? stuck}).`);
  if (msg.kind === 'bonus') {
    if (t.bonusUsed && strict) throw new UserError('A bónusz cselekvésed már elhasználtad.');
    t.bonusUsed = true;
    addLog(room, `➕ ${name} bónusz cselekvést használt${tail}`, t.hidden);
    return;
  }

  // everything else is the action of the turn
  let ally: Token | undefined;
  if (msg.kind === 'help') {
    ally = b.tokens.find((o) => o.id === msg.targetId && o.id !== t.id && o.kind === t.kind && !o.dead);
    if (!ally) throw new UserError('Válassz egy szövetségest, akit segítesz.');
  }
  if (t.actionUsed && strict) throw new UserError('Az akciód már elhasználtad ebben a körben.');
  t.actionUsed = true;
  delete t.attacksLeft; // a started Attack action is over
  switch (msg.kind) {
    case 'dash':
      t.dashes = (t.dashes ?? 0) + 1;
      addLog(room, `🏃 ${name} rohan: még ${t.speed} láb mozgás.`, t.hidden);
      break;
    case 'disengage':
      t.disengaged = true;
      addLog(room, `🛡 ${name} kitér (Disengage): mozgása nem von lehetőségi támadást.`, t.hidden);
      break;
    case 'dodge':
      t.dodging = true;
      addLog(room, `🌀 ${name} védekezik (Dodge): a támadások ellene hátránnyal mennek a következő köréig.`, t.hidden);
      break;
    case 'help':
      ally!.helpedBy = t.id;
      addLog(room, `🤝 ${name} segít ${publicName(ally!)}-nak: a következő támadása előnnyel megy.`, t.hidden);
      break;
    case 'hide':
    case 'ready':
    case 'action':
      addLog(room, `${name} ${TURN_ACTION_TEXT[msg.kind]}${tail}`, t.hidden);
      break;
    default:
      throw new UserError('Ismeretlen cselekvés.');
  }
}

// ---------- dying, death saves, timed conditions ----------

const IMMOBILE = ['paralyzed', 'petrified', 'stunned', 'unconscious'];

const conditionName = (room: Room, id: string): string => getRuleset(room.rulesetId).conditions.find((c) => c.id === id)?.name ?? id;

function addCondition(t: Token, id: string): void {
  if (!t.conditions.includes(id)) t.conditions.push(id);
}

/** The token's HP just ran out: a monster dies; a hero goes down (unconscious, death saves), or dies at once when the overflow is at least their maximum HP. */
function fallToZero(room: Room, t: Token, overflow: number): void {
  const name = publicName(t);
  if (t.kind === 'npc') {
    killToken(room, t);
    return;
  }
  if (massiveDamage(overflow, t.maxHp)) {
    killToken(room, t, 'a sebzés megölte egy csapásra');
    return;
  }
  addCondition(t, 'unconscious');
  t.deathSaves = noDeathSaves();
  t.stable = false;
  delete t.deathSaveRound;
  addLog(room, `🩸 ${name} elesett: haldoklik (0 HP). Halálmentők jönnek.`, t.hidden);
}

function killToken(room: Room, t: Token, why = ''): void {
  t.hp = 0;
  t.dead = true;
  t.stable = false;
  if (t.kind === 'pc') {
    addCondition(t, 'unconscious');
    t.deathSaves = { successes: t.deathSaves?.successes ?? 0, failures: 3 };
  }
  addLog(room, `${t.kind === 'pc' ? '☠' : '💀'} ${publicName(t)} ${t.kind === 'pc' ? 'meghalt' : 'elesett'}${why ? ` (${why})` : ''}.`, t.hidden);
}

/** Back above 0 HP: the dying state is over (the saves reset, the token is awake). */
function wakeUp(room: Room, t: Token): void {
  if (!t.dead && !t.deathSaves && !t.stable && !t.conditions.includes('unconscious')) return;
  t.dead = false;
  t.stable = false;
  delete t.deathSaves;
  delete t.deathSaveRound;
  t.conditions = t.conditions.filter((c) => c !== 'unconscious');
  if (t.conditionTurns) {
    delete t.conditionTurns.unconscious;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  addLog(room, `💚 ${publicName(t)} magához tért.`, t.hidden);
}

/** A hit on a hero who is already down: a failed death save (two for a critical hit), massive damage kills. */
function damageWhileDown(room: Room, t: Token, damage: number, crit: boolean): void {
  if (t.kind !== 'pc' || t.dead) return;
  const r = damageAtZero(t.stable ? noDeathSaves() : (t.deathSaves ?? noDeathSaves()), damage, t.maxHp, crit);
  t.stable = false;
  t.deathSaves = r.saves;
  if (r.dead) killToken(room, t, damage >= t.maxHp ? 'a sebzés megölte egy csapásra' : 'három kudarc');
  else addLog(room, `🩸 ${publicName(t)}: a földön ért sebzés ${crit ? 'két kudarc' : 'kudarc'} (${r.saves.failures}/3).`, t.hidden);
}

/** The turn of a downed hero (not stable, not dead) comes: remind the table of the death save. */
function announceDying(room: Room, t: Token): void {
  if (t.kind === 'pc' && t.hp <= 0 && !t.dead && !t.stable)
    addLog(room, `🩸 ${publicName(t)} haldoklik: halálmentő! (${t.deathSaves?.successes ?? 0}/3 siker, ${t.deathSaves?.failures ?? 0}/3 kudarc)`, t.hidden);
}

/** One of the token's turns is over: its timed conditions count down and the finished ones end. */
function tickConditionTimers(room: Room, t: Token): void {
  if (!t.conditionTurns) return;
  const r = tickConditions(t.conditionTurns, t.conditions);
  t.conditions = r.conditions;
  if (Object.keys(r.turns).length) t.conditionTurns = r.turns;
  else delete t.conditionTurns;
  for (const id of r.expired) addLog(room, `⏳ ${publicName(t)}: ${conditionName(room, id)} véget ért.`, t.hidden);
}

function doDeathSave(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'deathSave' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm') {
    if (t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
  }
  if (t.kind !== 'pc' || t.hp > 0 || t.dead) throw new UserError('Ennek a tokennek nincs halálmentője.');
  if (t.stable) throw new UserError(`${t.name} stabil, nem kell halálmentőt dobnia.`);
  if (b.combat.active && t.deathSaveRound === b.combat.round) throw new UserError('Ebben a körben már dobtál halálmentőt.');
  const given = Number(msg.d20);
  const d20 = Number.isInteger(given) && given >= 1 && given <= 20 ? given : 1 + Math.floor(attackRng() * 20);
  const r = rollDeathSave(t.deathSaves ?? noDeathSaves(), d20);
  const name = publicName(t);
  if (b.combat.active) t.deathSaveRound = b.combat.round;
  t.deathSaves = r.saves;
  let text: string;
  if (r.revived) {
    t.hp = 1;
    text = `természetes 20: feláll 1 HP-val`;
    wakeUp(room, t);
  } else if (r.dead) {
    text = `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} – ${r.saves.failures}/3 kudarc: meghalt`;
    killToken(room, t, 'három kudarc');
  } else if (r.stable) {
    t.stable = true;
    text = `siker – ${r.saves.successes}/3 siker: stabilizálódott`;
    addLog(room, `🩹 ${name} stabilizálódott (0 HP, eszméletlen, de nem hal meg).`, t.hidden);
  } else {
    text =
      r.kind === 'success'
        ? `siker (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)`
        : `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)`;
  }
  addLog(room, `🩸 ${name} halálmentője: d20 [${d20}] – ${text}`, t.hidden);
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Halálmentő: ${name}`,
    text: `d20 [${d20}] – ${text}`,
    total: d20,
    secret: t.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

// ---------- long rest ----------

function doLongRest(room: Room, actor: Actor, msg: { id: string }): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (b.combat.active && actor.role !== 'dm') throw new UserError('Harc közben nem lehet pihenni.');
  delete t.slotsUsed;
  breakConcentration(room, t, 'pihenő');
  if (t.kind === 'pc') {
    t.hp = t.maxHp;
    wakeUp(room, t);
  }
  addLog(room, `🛏 ${publicName(t)} hosszan pihent: a varázshelyek és az életerő visszatértek.`, t.hidden);
}

// ---------- the engine ----------

/** The spell slots of a caster hero (null for everything else): the maximum by spell level. */
function maxSlotsOf(t: Token): number[] | null {
  if (t.kind !== 'pc' || !t.characterId) return null;
  const c = getCharacterBook().get(t.characterId);
  if (!c) return null;
  const slots = deriveStats(c, catalogOf(c.rulesetId)).spellSlots;
  return slots.some((n) => n > 0) ? slots : null;
}

export const dnd5e: RulesEngine = {
  id: '5e',
  messages: { attack: doAttack, deathSave: doDeathSave, turnAction: doTurnAction, cast: doCast, longRest: doLongRest },
  moveBlock(room, t) {
    if (t.dead) return `${t.name} halott.`;
    const stuck = t.conditions.find((c) => IMMOBILE.includes(c));
    return stuck ? `${t.name} most nem mozoghat (${conditionName(room, stuck)}).` : null;
  },
  // in combat the turn's remaining movement is the budget; each Dash adds the base speed again
  moveBudget: (room, t) => (room.battle.combat.active ? Math.floor((t.speed * (1 + (t.dashes ?? 0))) / feetPerHex(room)) - t.movementUsed : Infinity),
  afterMove(room, t, from) {
    warnOpportunity(room, t, from);
    zonesOnEntering(room, t, from);
  },
  combatStarted(room) {
    clearOpportunities(room);
    for (const t of room.battle.tokens) resetEconomy(t);
  },
  combatEnded(room) {
    clearOpportunities(room);
    delete room.battle.zones;
    for (const t of room.battle.tokens) resetEconomy(t);
  },
  turnEnded(room, t) {
    clearOpportunities(room, t.id);
    zonesAtTurnEnd(room, t);
    tickConditionTimers(room, t);
  },
  turnStarted(room, t) {
    resetEconomy(t);
    for (const o of room.battle.tokens) if (o.helpedBy === t.id) delete o.helpedBy; // the Help lasts until the helper's next turn
    announceDying(room, t);
    zonesAtTurnStart(room, t);
  },
  conditionsChanged(room, t, before) {
    // the DM took 'concentrating' off by hand: it counts as losing the concentration
    if (before.includes('concentrating') && !t.conditions.includes('concentrating')) {
      const spell = t.concentration;
      delete t.concentration;
      if (spell) addLog(room, `🧠 ${publicName(t)} elvesztette a koncentrációját (${spell}): a DM levette.`, t.hidden);
      dropZones(room, t.id, true);
    }
  },
  hpChanged(room, t, before) {
    if (before > 0 && t.hp === 0) fallToZero(room, t, 0);
    else if (before === 0 && t.hp > 0) wakeUp(room, t);
  },
  sanitizeCharacter: (input, base) => sanitizeCharacter(input, catalogOf(base.rulesetId), base, () => randomBytes(3).toString('hex')),
  characterStats(c) {
    const s = deriveStats(c, catalogOf(c.rulesetId));
    return { maxHp: s.maxHp, ac: s.ac, speed: s.speed, initBonus: s.initiative };
  },
  viewToken(_room, t) {
    const slots = maxSlotsOf(t);
    return slots ? { slotsMax: slots } : {};
  },
  attackOptions: attackOptionsFor,
};

registerEngine(dnd5e);
