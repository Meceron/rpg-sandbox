// Swallowing monsters (a behir, a purple worm, a giant toad, the tarrasque ...): the swallowed creature is blinded and restrained inside
// the monster, nothing outside reaches it, it takes the monster's acid every turn, and it attacks only the monster. Enough damage from
// inside in one turn makes the monster save or regurgitate everything; a dead monster lets them out.
import {
  distance,
  hexKey,
  inBounds,
  monsterSwallow,
  neighbors,
  pushableSize,
  rollDamage,
  terrainAt,
  type Hex,
  type MonsterSwallow,
  type Token,
} from '@rpg/shared';
import { UserError, addLog, findToken, publicName, type Actor, type Room } from '../room-core';
import { attackRng, monsterOf } from './dnd5e';
import { addCondition } from './dying5e';
import { afterHurt, damageTaken, hurt, partsOf, saveEdge } from './damage5e';
import { saveThen } from './decisions5e';
import { blessDie, saveBonusOf, saveD20, signed, sizeOf } from './zones5e';
import { describeParts } from './spells5e';

/** What the token's statblock says about swallowing (null: it swallows nothing). */
export function swallowOf(room: Room, t: Token): MonsterSwallow | null {
  const m = t.monsterId ? monsterOf(room, t) : undefined;
  return m ? monsterSwallow(m) : null;
}

/** The creatures inside a monster. */
export const insideOf = (room: Room, mon: Token): Token[] => room.battle.tokens.filter((o) => o.swallowedBy?.by === mon.id);

/** The monster swallows the creature (its rules checked: the size, the room inside); false when it cannot. */
export function swallow(room: Room, mon: Token, t: Token, secret: boolean): boolean {
  const sw = swallowOf(room, mon);
  const say = (text: string) => addLog(room, `   ↳ ${sw?.name ?? 'Elnyelés'}: ${text}`, secret);
  if (!sw || t.dead || t.swallowedBy || t.id === mon.id) return false;
  if (sw.maxSize && !pushableSize(sizeOf(room, t), sw.maxSize)) {
    say(`${publicName(t)} túl nagy, nem nyelhető le.`);
    return false;
  }
  if (insideOf(room, mon).length >= sw.capacity) {
    say(`${publicName(mon)} gyomra tele van (${sw.capacity}).`);
    return false;
  }
  // the grapple ends; inside it is blinded and restrained
  if (t.grappledBy) {
    if (!t.grappledBy.restrained) t.conditions = t.conditions.filter((c) => c !== 'grappled');
    else t.conditions = t.conditions.filter((c) => c !== 'grappled' && c !== 'restrained');
    delete t.grappledBy;
  } else t.conditions = t.conditions.filter((c) => c !== 'grappled');
  addCondition(room, t, 'blinded');
  addCondition(room, t, 'restrained');
  t.swallowedBy = { by: mon.id, damage: sw.damage, threshold: sw.threshold ?? 0, dc: sw.dc ?? 0 };
  t.q = mon.q;
  t.r = mon.r;
  say(
    `${publicName(mon)} elnyeli ${publicName(t)} lényt: Vak és Megkötözött, kívülről semmi nem éri el${sw.damage.length ? `, ${describeParts(sw.damage.map((p) => ({ part: p, values: [], extra: [] })))} sebzés ${sw.when === 'end' ? 'a szörny köreinek végén' : 'a szörny köreinek elején'}` : ''}.`,
  );
  return true;
}

/** A free cell next to the monster (or the nearest one within two steps), for a creature coming out. */
function freeCellNear(room: Room, at: Hex): Hex {
  const b = room.battle;
  const taken = new Set(b.tokens.filter((o) => !o.swallowedBy).map((o) => hexKey(o.q, o.r)));
  const ring1 = neighbors(at);
  for (const c of [...ring1, ...ring1.flatMap((n) => neighbors(n))])
    if (inBounds(b.cols, b.rows, c.q, c.r) && terrainAt(b.terrain, c.q, c.r) === 'floor' && !taken.has(hexKey(c.q, c.r)) && distance(c, at) > 0) return c;
  return at;
}

/** The creature comes out of the monster (regurgitated, or out of the corpse): prone, next to it, no longer blinded and restrained. */
export function release(room: Room, t: Token, why: string): void {
  const mon = room.battle.tokens.find((o) => o.id === t.swallowedBy?.by);
  delete t.swallowedBy;
  t.conditions = t.conditions.filter((c) => c !== 'blinded' && c !== 'restrained');
  addCondition(room, t, 'prone');
  const spot = freeCellNear(room, mon ?? t);
  t.q = spot.q;
  t.r = spot.r;
  addLog(room, `🫦 ${publicName(t)} ${why}: kikerül${mon ? ` ${publicName(mon)} mellé` : ''}, a földön (Fekvő).`, t.hidden);
}

/** The swallowed creatures take the monster's acid (`when`: the start or the end of the monster's turn). */
function digest(room: Room, mon: Token, when: 'start' | 'end'): void {
  const sw = swallowOf(room, mon);
  if (!sw || sw.when !== when || mon.dead) return;
  for (const t of insideOf(room, mon)) {
    if (t.dead || !t.swallowedBy?.damage.length) continue;
    const rolled = rollDamage(t.swallowedBy.damage, undefined, attackRng);
    const taken = damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: false });
    const h = hurt(t, taken.total);
    addLog(
      room,
      `🫦 ${publicName(t)} ${publicName(mon)} gyomrában: ${taken.total} sebzés (${describeParts(rolled.damage)}${taken.note}).`,
      t.hidden || mon.hidden,
    );
    addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
    afterHurt(room, t, h, taken.total, false, mon);
  }
}

export const swallowAtTurnStart = (room: Room, t: Token): void => digest(room, t, 'start');

/**
 * A turn ends: a monster that took enough damage in it from a creature inside makes its Constitution save or regurgitates them all; the
 * "end of its turn" acid of the monster whose turn it was.
 */
export function swallowAtTurnEnd(room: Room, ended: Token): void {
  digest(room, ended, 'end');
  for (const mon of room.battle.tokens) {
    const n = mon.innerHurt ?? 0;
    delete mon.innerHurt;
    const sw = n > 0 ? swallowOf(room, mon) : null;
    if (!sw?.threshold || !sw.dc || n < sw.threshold || mon.dead || !insideOf(room, mon).length) continue;
    const blessed = blessDie(mon);
    const { d20, note } = saveD20(mon, 'con', false, saveEdge(room, mon, 'con'));
    const bonus = saveBonusOf(room, mon, 'con') + blessed.add;
    saveThen(room, mon, 'con', sw.dc, d20 + bonus, (total) => {
      const ok = total >= sw.dc!;
      addLog(
        room,
        `🫦 ${publicName(mon)} ${n} sebzést kapott belülről: Constitution mentő d20 [${d20}]${note} ${signed(bonus)} = ${total} vs DC ${sw.dc} – ${ok ? 'sikeres, bent tartja' : 'sikertelen, kiöklendezi'}.`,
        mon.hidden,
      );
      if (!ok) for (const t of insideOf(room, mon)) release(room, t, 'kiöklendezve');
    });
  }
}

/** Damage to the monster from a creature inside it counts toward the regurgitation. */
export function hurtFromInside(t: Token, total: number, by?: Token): void {
  if (by && total > 0 && by.swallowedBy?.by === t.id) t.innerHurt = (t.innerHurt ?? 0) + total;
}

/** After every message: a swallowed creature whose monster is dead (or gone) gets out of the corpse. */
export function swallowSettle(room: Room): void {
  for (const t of room.battle.tokens) {
    if (!t.swallowedBy) continue;
    const mon = room.battle.tokens.find((o) => o.id === t.swallowedBy!.by);
    if (mon && !mon.dead) continue;
    const ft = mon ? swallowOf(room, mon)?.escapeFt : undefined;
    release(room, t, `kimászik a tetemből${ft ? ` (${ft} láb mozgás)` : ''}`);
  }
}

/** The monster moved: what it swallowed goes with it. */
export function swallowFollows(room: Room, mon: Token): void {
  for (const t of insideOf(room, mon)) {
    t.q = mon.q;
    t.r = mon.r;
  }
}

/** A failed save against the monster's swallowing entry (a 2024 Swallow, a purple worm's bite): the creature is swallowed. */
export function swallowOnFailedSave(room: Room, mon: Token, section: string, index: number, t: Token, secret: boolean): void {
  const sw = swallowOf(room, mon);
  if (sw && (sw.kind === 'save' || sw.kind === 'hit') && sw.section === section && sw.index === index) swallow(room, mon, t, secret);
}

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

/** The DM swallows a creature next to the monster by hand (a 2024 toad's Swallow, or what the dice did not do), or lets them all out. */
export function doSwallow(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('Ezt a DM teszi.');
  const p = record(payload);
  const mon = findToken(room, String(p.id ?? ''));
  if (p.release === true) {
    const inside = insideOf(room, mon);
    if (!inside.length) throw new UserError(`${mon.name} senkit nem nyelt el.`);
    for (const t of inside) release(room, t, 'kiöklendezve');
    return;
  }
  if (!swallowOf(room, mon)) throw new UserError(`${mon.name} nem tud elnyelni senkit.`);
  const t = findToken(room, String(p.targetId ?? ''));
  if (distance(mon, t) > 2) throw new UserError(`${t.name} túl messze van.`);
  if (!swallow(room, mon, t, mon.hidden || t.hidden)) throw new UserError(`${mon.name} nem nyelheti el ${t.name} lényt (lásd a naplót).`);
}
