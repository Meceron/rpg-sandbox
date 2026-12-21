// The table's tactical states the DM (or a creature's player) sets by hand: cover marked on a token, surprise at the start of a fight.
import { COVER_NAMES, cleanCover, featKey, heroFeats, type Token } from '@rpg/shared';
import { UserError, addLog, catalogOf, findToken, publicName, type Actor, type Room } from '../room-core';
import { heroOf } from './features5e';

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

/** The DM marks the cover a creature stands in (a low wall, a tree, an arrow slit); none: only what the map gives. */
export function doCover(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('A fedezéket a DM jelöli.');
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  const mark = cleanCover(p.cover);
  if (mark === t.cover) return;
  if (mark) t.cover = mark;
  else delete t.cover;
  addLog(room, mark ? `🧱 ${publicName(t)}: ${COVER_NAMES[mark]}.` : `🧱 ${publicName(t)}: nincs több (kézzel jelölt) fedezéke.`, t.hidden);
}

// ---------- surprise ----------

/** The surprise rule of the table's books: 2024 (initiative with disadvantage) or 2014 (a lost first turn). */
export const surpriseRule = (room: Room): '2014' | '2024' => (/2024/.test(room.rulesetId) ? '2024' : '2014');

/** The 2014 Alert feat: "You can't be surprised while you are conscious." */
function alert2014(room: Room, t: Token): boolean {
  const hero = heroOf(room, t);
  if (!hero || t.hp <= 0) return false;
  return heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).some(
    (f) => featKey(f.name) === 'alert' && /can't be surprised|cannot be surprised/i.test(f.text ?? ''),
  );
}

/** The DM marks a creature surprised (before the fight, or in its first round) or takes the mark off. */
export function doSurprise(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('A meglepetést a DM jelöli.');
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  const b = room.battle;
  const on = p.on === true;
  if (!on) {
    if (t.surprised) addLog(room, `😲 ${publicName(t)}: mégsem meglepett.`, t.hidden);
    delete t.surprised;
    return;
  }
  if (t.surprised) return;
  if (b.combat.active && (b.combat.round > 1 || t.hadTurn)) throw new UserError('A meglepetés a harc elején számít (az első köre előtt).');
  if (surpriseRule(room) === '2014' && alert2014(room, t)) throw new UserError(`${t.name} nem lephető meg (Alert).`);
  t.surprised = true;
  const rule = surpriseRule(room);
  const what =
    rule === '2024'
      ? t.initiative !== null
        ? 'a kezdeményezését hátránnyal kellene dobnia (már megvan: a DM dobja újra)'
        : 'a kezdeményezése hátránnyal gurul'
      : 'az első körében nem mozoghat és nem cselekedhet, a köre végéig reakciója sincs';
  if (b.combat.active && rule === '2014' && !t.hadTurn) t.reactionUsed = true;
  addLog(room, `😲 ${publicName(t)} meglepett: ${what}.`, t.hidden);
}

/** The fight starts: a 2014 surprised creature has no reaction until its first turn is over (a 2024 one only rolled worse). */
export function surpriseAtCombatStart(room: Room): void {
  for (const t of room.battle.tokens) {
    if (!t.surprised) continue;
    if (surpriseRule(room) === '2024') {
      delete t.surprised;
      continue;
    }
    t.reactionUsed = true;
    addLog(room, `😲 ${publicName(t)} meglepett: az első körében nem mozoghat, nem cselekedhet, és addig reakciója sincs.`, t.hidden);
  }
}

/** A surprised creature's first turn (2014): no movement, no action, no bonus action, no reaction. */
export function surpriseAtTurnStart(room: Room, t: Token): void {
  if (!t.surprised || surpriseRule(room) !== '2014') return;
  t.actionUsed = true;
  t.bonusUsed = true;
  t.reactionUsed = true;
  t.halted = true;
  addLog(room, `😲 ${publicName(t)} meglepett: ebben a körben nem mozog és nem cselekszik.`, t.hidden);
}

/** The surprised creature's first turn is over: it may react again from now on. */
export function surpriseAtTurnEnd(t: Token): void {
  if (!t.surprised) return;
  delete t.surprised;
  delete t.reactionUsed;
}
