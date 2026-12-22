// A monster's auras (Fire Aura, Fear Aura, Stench, Cold Aura ...): read from its traits (see monsterAuras) and struck the way a spell's
// lasting area strikes (zoneStrike: the save, the damage, the conditions). And the traits that burn whoever touches or hits the monster.
import {
  type Token,
  type Zone,
  type MonsterAura,
  creatureTypeText,
  distance,
  monsterAllyAuras,
  monsterAuras,
  monsterTouchAuras,
  rollDamage,
} from '@rpg/shared';
import { type Room, addLog, feetPerHex, publicName } from '../room-core';
import { CANNOT_ACT, attackRng, monsterOf } from './dnd5e';
import { damageTaken, partsOf, hurt, afterHurt } from './damage5e';
import { describeParts } from './spells5e';
import { zoneStrike } from './zones5e';
import { looksAway, turnToStone } from './gaze5e';

/** The side a token fights on: a summon its master's. */
export const sideOf = (room: Room, t: Token): string => {
  const by = t.summon?.by ? room.battle.tokens.find((x) => x.id === t.summon!.by) : undefined;
  return by ? by.kind : t.kind;
};

/** The creature type of a token (a hero is a humanoid). */
const typeOf = (room: Room, t: Token): string => {
  const m = monsterOf(room, t);
  return m ? creatureTypeText(m.type).toLowerCase() : 'humanoid';
};

/** Does the aura of `owner` reach `t` now, and is `t` one it works on? */
function auraReaches(room: Room, owner: Token, a: MonsterAura, t: Token): boolean {
  if (t.id === owner.id || t.dead) return false;
  if (a.enemiesOnly && sideOf(room, t) === sideOf(room, owner)) return false;
  if ((t.auraSafe ?? []).includes(`${owner.id}:${a.index}`)) return false;
  const type = typeOf(room, t);
  if (a.spares.some((s) => type.includes(s))) return false;
  // a gaze: the eyes have to meet (a blinded creature, or one averting its eyes, is spared; a blinded gazer sees nobody)
  if (a.gaze?.eyes && (looksAway(t) || owner.conditions.includes('blinded'))) return false;
  // already turning to stone (or stone): it does not save again
  if (a.gaze?.stone && (t.conditions.includes('petrified') || (t.spellHolds ?? []).some((h) => h.by === owner.id && h.worsen))) return false;
  const hexes = Math.max(1, Math.floor(a.rangeFt / feetPerHex(room)));
  return distance(owner, t) <= hexes;
}

/** The auras of a token that work now: a monster's, not turned off by the DM, and the monster able to act (not dead, not incapacitated). */
function activeAuras(room: Room, owner: Token): MonsterAura[] {
  if (owner.dead || owner.aurasOff || owner.hp <= 0 || owner.conditions.some((c) => CANNOT_ACT.includes(c))) return [];
  const m = monsterOf(room, owner);
  return m ? monsterAuras(m) : [];
}

/** One aura strikes one creature: a passing zone of the aura's numbers, so the save, the damage and the conditions go the zones' way. */
function strike(room: Room, owner: Token, a: MonsterAura, t: Token): void {
  const z: Zone = {
    id: `aura-${owner.id}-${a.index}`,
    spellId: `aura:${a.index}`,
    name: a.name,
    casterId: owner.id,
    area: { shape: 'emanation', size: a.rangeFt, origin: 'self' },
    aim: null,
    rounds: 1,
    parts: a.damage,
    save: a.save ?? null,
    exclude: [],
    concentration: false,
    hit: {},
    ...(a.conditions.length ? { conditions: a.conditions } : {}),
    ...(a.conditionRounds ? { conditionRounds: a.conditionRounds } : {}),
  };
  zoneStrike(room, z, t, (saved, got) => {
    if (!saved && a.gaze?.stone && a.save) turnToStone(room, owner, a.name, t, { ability: a.save.ability, dc: a.save.dc }, got, a.gaze.stone);
    if (!saved || !a.immuneOnSave) return;
    t.auraSafe = [...(t.auraSafe ?? []), `${owner.id}:${a.index}`];
    addLog(room, `   ↳ ${publicName(t)} 24 órára immunis a(z) ${a.name} aurára.`, owner.hidden || t.hidden);
  });
}

/** A creature starts its turn: the auras around it that strike a creature starting its turn there, and its own "start of my turn" auras. */
export function aurasAtTurnStart(room: Room, t: Token): void {
  if (!room.battle.combat.active) return;
  for (const owner of room.battle.tokens) {
    if (owner.id === t.id) continue;
    for (const a of activeAuras(room, owner)) if (a.trigger === 'enter' && auraReaches(room, owner, a, t)) strike(room, owner, a, t);
  }
  for (const a of activeAuras(room, t))
    if (a.trigger === 'ownStart') for (const o of [...room.battle.tokens]) if (auraReaches(room, t, a, o)) strike(room, t, a, o);
}

/** A monster's turn ends: its "end of my turn" auras (the 2024 Fire Aura) strike everyone in them. */
export function aurasAtTurnEnd(room: Room, t: Token): void {
  if (!room.battle.combat.active) return;
  for (const a of activeAuras(room, t))
    if (a.trigger === 'ownEnd') for (const o of [...room.battle.tokens]) if (auraReaches(room, t, a, o)) strike(room, t, a, o);
}

/**
 * The auras of the creature's allies (and its own) that give it advantage now: on an attack roll, or on a saving throw (`turning`: one
 * against turning undead, Marshal Undead). The names, for the log; the owner must be able to act.
 */
export function allyAuraEdge(room: Room, t: Token, kind: 'attack' | 'save', turning = false): string[] {
  const out: string[] = [];
  for (const owner of room.battle.tokens) {
    if (!owner.monsterId || owner.aurasOff || owner.dead || owner.hp <= 0 || owner.conditions.some((c) => CANNOT_ACT.includes(c))) continue;
    if (owner.id === t.id ? false : sideOf(room, owner) !== sideOf(room, t)) continue;
    const m = monsterOf(room, owner);
    for (const a of m ? monsterAllyAuras(m) : []) {
      if (owner.id === t.id && !a.self) continue;
      if (kind === 'attack' ? !a.attacks : !a.saves || (a.turningOnly && !turning)) continue;
      if (a.type && !typeOf(room, t).includes(a.type)) continue;
      if (distance(owner, t) > Math.max(1, Math.floor(a.rangeFt / feetPerHex(room)))) continue;
      if (!out.includes(a.name)) out.push(a.name);
    }
  }
  return out;
}

/** A melee hit on a monster whose body burns ("A creature that touches the balor or hits it with a melee attack ... takes 10 (3d6) fire damage"). */
export function touchAuras(room: Room, attacker: Token, target: Token, secret: boolean): void {
  if (attacker.dead || attacker.id === target.id || target.aurasOff || distance(attacker, target) > 1) return;
  const m = monsterOf(room, target);
  if (!m) return;
  for (const a of monsterTouchAuras(m)) {
    if (attacker.dead) return;
    const rolled = rollDamage(a.touch, undefined, attackRng);
    const taken = damageTaken(room, attacker, partsOf(rolled.damage), rolled.total, { magical: false, half: false });
    if (taken.total <= 0) {
      addLog(room, `   🔥 ${a.name}: ${publicName(attacker)} nem sérül (${describeParts(rolled.damage)}${taken.note}).`, secret);
      continue;
    }
    const h = hurt(attacker, taken.total);
    addLog(room, `   🔥 ${a.name}: ${publicName(attacker)} megégett a találattól, ${taken.total} sebzés (${describeParts(rolled.damage)}).`, secret);
    if (taken.note) addLog(room, `   🛡 ${publicName(attacker)}${taken.note}.`, true);
    addLog(room, `   ↳ ${publicName(attacker)}: ${h.before} → ${attacker.hp}/${attacker.maxHp} HP`, true);
    afterHurt(room, attacker, h, taken.total, false, target);
  }
}
