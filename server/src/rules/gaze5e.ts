// Gazes (a medusa's, a basilisk's, an umber hulk's): they work only on a creature that sees the monster's eyes, so a blinded one is spared,
// and one that averts its eyes (2014: not while surprised) is spared too but cannot see the gazer (its attacks at it go with disadvantage,
// the gazer's at it with advantage). A petrifying gaze restrains first and petrifies on the failed repeat save at the end of the next turn.
import { gazeNeedsEyes, monsterAuras, type Ability, type StoneGaze, type Token } from '@rpg/shared';
import { UserError, addLog, findToken, publicName, type Actor, type Room } from '../room-core';
import { addHold, monsterOf } from './dnd5e';
import { addCondition, conditionName } from './dying5e';

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

/** It does not meet the gazer's eyes: blinded, or averting them (a surprised creature cannot). */
export const looksAway = (t: Token): boolean => t.conditions.includes('blinded') || (!!t.averting && !t.surprised);

/** The monster has a gaze that needs the eyes to meet (a trait or an action). */
export function hasGaze(room: Room, t: Token): boolean {
  const m = t.monsterId ? monsterOf(room, t) : undefined;
  if (!m) return false;
  if (monsterAuras(m).some((a) => a.gaze?.eyes)) return true;
  return [...m.actions, ...(m.bonus ?? []), ...(m.reactions ?? [])].some((e) => gazeNeedsEyes(e.name, e.text));
}

/** A gaze ability (cast as a spell) that a creature escapes by not looking: true when it is spared. */
export function sparedByEyes(room: Room, name: string, text: string, t: Token, secret: boolean): boolean {
  if (!gazeNeedsEyes(name, text) || !looksAway(t)) return false;
  addLog(
    room,
    `🙈 ${publicName(t)} nem néz a szemébe (${t.conditions.includes('blinded') ? 'vak' : 'elfordítja a tekintetét'}): a(z) ${name} nem hat rá.`,
    secret,
  );
  return true;
}

/**
 * A failed save against a petrifying gaze: failed by 5 or more (when the gaze says so) the creature turns to stone at once; otherwise the
 * restraint it got is held, and the save made again at the end of its next turn petrifies it on a failure or ends it on a success.
 */
export function turnToStone(room: Room, by: Token, name: string, t: Token, save: { ability: Ability; dc: number }, got: number, stone: StoneGaze): void {
  if (t.dead) return;
  if (stone.byFive && got <= save.dc - 5) {
    t.conditions = t.conditions.filter((c) => c !== 'restrained');
    addCondition(room, t, 'petrified');
    addLog(room, `   🗿 ${publicName(t)} 5-tel vagy többel bukta a mentőt: azonnal ${conditionName(room, 'petrified')} (${name}).`, t.hidden || by.hidden);
    return;
  }
  if (!t.conditions.includes('restrained')) return;
  // met at the start of its own turn: "the end of its next turn" is the one after this
  const own = room.battle.combat.active && room.battle.combat.turnTokenId === t.id;
  addHold(t, { by: by.id, spell: name, conditions: ['restrained'], save, worsen: 'petrified', ...(own ? { wait: true } : {}) });
  addLog(
    room,
    `   🗿 ${publicName(t)} kővé kezd válni: a következő köre végén újra ment, kudarcnál ${conditionName(room, 'petrified')}.`,
    t.hidden || by.hidden,
  );
}

/** The creature's player (or the DM) has it avert its eyes from the gazes, or look again. */
export function doAvert(room: Room, actor: Actor, payload: unknown): void {
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && (!actor.playerId || t.ownerId !== actor.playerId)) throw new UserError('Ez nem a te lényed.');
  const on = p.on === true;
  if (on === !!t.averting) return;
  if (on) t.averting = true;
  else delete t.averting;
  addLog(
    room,
    on
      ? `🙈 ${publicName(t)} elfordítja a tekintetét: a tekintetek nem érik, de a tekintetes lényeket nem látja (ellenük hátránnyal támad, azok előnnyel őt).`
      : `👀 ${publicName(t)} újra odanéz.`,
    t.hidden,
  );
}
