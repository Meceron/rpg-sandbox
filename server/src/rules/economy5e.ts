import {
  type Token,
  warMagicUpTo,
  multiattackCount,
  heroAttacksPerAction,
  distance,
  heroFeats,
  featKey,
  handItems,
  fitHands,
  type ClientMsg,
  getRuleset,
  speedOf,
  leavesFreely,
} from '@rpg/shared';
import { type Room, catalogOf, feetPerHex, addLog, publicName, UserError, type Actor, findToken, getCharacterBook, sheetChanged, cleanStr } from '../room-core';
import { attackOptionsFor, CANNOT_ACT, doAttack, monsterOf } from './dnd5e';
import { sentinelDisengage } from './damage5e';
import { heroOf } from './features5e';
import { formOf } from './wildshape5e';

// ---------- the economy of a turn: action, bonus action, reaction, movement ----------
/** A new turn (or a new combat): the token's action, bonus action, reaction and the turn's states start over. */

export const warMagicOf = (room: Room, t: Token): number | null => {
  const hero = heroOf(room, t);
  return hero ? warMagicUpTo(hero.d.features) : null;
};
export function resetEconomy(t: Token): void {
  delete t.flurry;
  delete t.actionUsed;
  delete t.bonusUsed;
  delete t.reactionUsed;
  delete t.dashes;
  delete t.attacksLeft;
  delete t.warMagicUsed;
  delete t.dodging;
  delete t.disengaged;
  delete t.opportunity;
  delete t.halted;
  delete t.loaded;
}
/** Attacks one Attack action gives: a monster's Multiattack, a martial hero's Extra Attack. */

export function attacksPerAction(room: Room, t: Token): number {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const form = formOf(room, t);
  if (form) return multiattackCount(form.actions);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) return multiattackCount(m.actions);
  }
  const hero = heroOf(room, t);
  return hero ? heroAttacksPerAction(hero.d.features, hero.c.classId, hero.c.level) : 1;
}
/** Whether a token's walk now can draw opportunity attacks: in a fight, in the turn it acts in, without Disengage. */
const provokes = (room: Room, t: Token): boolean => movesInTurn(room, t) && !t.disengaged;
/** A token walks in a fight, in the turn it acts in (a summon in its caster's, a follower with no turn of its own in its leader's). */
const movesInTurn = (room: Room, t: Token): boolean => {
  const { combat } = room.battle;
  const acting = combat.turnTokenId === t.id || combat.turnTokenId === t.summon?.by || (!!t.follows && t.initiative === null);
  return combat.active && acting;
};
const turnOf = (room: Room): string => `${room.battle.combat.round}:${room.battle.combat.turnTokenId}`;
/** A melee attack made in the attacker's own turn, a hit or a miss: Mobile and Fancy Footwork look at whom it went at. */
export function noteStruck(room: Room, att: Token, tgt: Token): void {
  const { combat } = room.battle;
  if (!combat.active || combat.turnTokenId !== att.id) return;
  const turn = turnOf(room);
  att.struckAt = { turn, ids: [...(att.struckAt?.turn === turn ? att.struckAt.ids : []), tgt.id] };
}
/** Whether the enemy sees the mover: an opportunity attack needs it (a hidden mover is not told of at all, see warnOpportunity). */
function sees(room: Room, e: Token, t: Token): boolean {
  if (!e.conditions.includes('blinded') && !t.conditions.includes('invisible')) return true;
  const senses = (formOf(room, e) ?? monsterOf(room, e))?.senses ?? [];
  if (senses.some((s) => /blindsight/i.test(s))) return true;
  return (
    !e.conditions.includes('blinded') &&
    (senses.some((s) => /truesight/i.test(s)) || !!e.riders?.some((r) => /^(?:see invisibility|true seeing)$/i.test(r.spell)))
  );
}
/** Flyby and its like: the mover leaves anybody's reach freely (stepping into a polearm's reach still counts). */
const slipsAway = (room: Room, t: Token): boolean => {
  const m = formOf(room, t) ?? monsterOf(room, t);
  return !!m && leavesFreely(m);
};
/** The enemies that could strike a token leaving their reach, with that reach in hexes. */
function watchersOf(room: Room, t: Token): { e: Token; reach: number }[] {
  const ft = feetPerHex(room);
  // the reach of an enemy in hexes: its longest melee reach, at least the next hex (a hex may be 10 ft)
  const reachHexes = (e: Token): number => Math.max(1, Math.floor(Math.max(5, ...attackOptionsFor(room, e).map((o) => o.reach ?? 0)) / ft));
  // Mobile, Fancy Footwork: whoever it made a melee attack at in this turn does not get to strike
  const struck =
    t.struckAt?.turn === turnOf(room) && heroOf(room, t)?.rules.some((r) => r.key === 'mobile' || r.key === 'fancy-footwork') ? t.struckAt.ids : [];
  return room.battle.tokens
    .filter(
      (e) =>
        e.kind !== t.kind &&
        !e.dead &&
        e.hp > 0 &&
        !e.reactionUsed &&
        !e.riders?.some((r) => r.noReact) &&
        !e.conditions.some((c) => CANNOT_ACT.includes(c)) &&
        !struck.includes(e.id) &&
        sees(room, e, t),
    )
    .map((e) => ({ e, reach: reachHexes(e) }));
}
/**
 * A token leaves the reach of enemies without Disengage, anywhere along its way: they get the offer of an opportunity attack (a reaction),
 * struck where it stood when it left.
 */
export function warnOpportunity(room: Room, t: Token, from: { q: number; r: number }, path: { q: number; r: number }[]): void {
  if (!movesInTurn(room, t)) return;
  const steps = [from, ...path];
  const who: Token[] = [];
  const monsters: Token[] = [];
  const entered: Token[] = [];
  const free = slipsAway(room, t);
  for (const { e, reach } of watchersOf(room, t)) {
    const rules = heroOf(room, e)?.rules ?? [];
    // Disengage keeps the mover safe, but not from a 2014 Sentinel
    if (t.disengaged && !rules.some((r) => r.key === 'sentinel-2014')) continue;
    const i = free ? -1 : steps.findIndex((s, n) => n + 1 < steps.length && distance(e, s) <= reach && distance(e, steps[n + 1]) > reach);
    let at = i >= 0 ? steps[i] : undefined;
    // Polearm Master: stepping into the reach of a held polearm draws the attack too, struck where it came in
    if (!at && rules.some((r) => r.key === 'polearm-master') && attackOptionsFor(room, e).some((o) => o.polearm)) {
      const j = steps.findIndex((s, n) => n + 1 < steps.length && distance(e, s) > reach && distance(e, steps[n + 1]) <= reach);
      if (j >= 0) at = steps[j + 1];
    }
    if (!at) continue;
    if (i < 0) entered.push(e);
    if (!t.hidden) e.opportunity = [...(e.opportunity ?? []).filter((o) => o.id !== t.id), { id: t.id, q: at.q, r: at.r }]; // the offer lasts until the turn ends

    // a monster does not wait to be told: it takes the attack at once; the others are offered it
    if (e.kind === 'npc' && e.opportunity?.some((o) => o.id === t.id)) monsters.push(e);
    else who.push(e);
  }
  for (const e of monsters) if (!takeOpportunity(room, e, t)) who.push(e);
  const left = who.filter((e) => !entered.includes(e));
  const came = who.filter((e) => entered.includes(e));
  if (left.length) addLog(room, `⚠ ${publicName(t)} elhagyta ${left.map(publicName).join(', ')} hatókörét: lehetőségi támadás (reakció)!`, t.hidden);
  if (came.length)
    addLog(
      room,
      `⚠ ${publicName(t)} belépett ${came.map(publicName).join(', ')} rúdfegyverének hatókörébe (Polearm Master): lehetőségi támadás (reakció)!`,
      t.hidden,
    );
}
/**
 * A monster's opportunity attack on a token that left its reach: made at once as a reaction, with the first of its melee attacks that is ready
 * (the roll is the server's). true when it was made; false when the monster has no melee attack to make (a plain token, an attack used up):
 * the offer stays on it, for the DM.
 */
function takeOpportunity(room: Room, foe: Token, mover: Token): boolean {
  for (const o of attackOptionsFor(room, foe)) {
    if (o.reach === null || !/^m\d+$/.test(o.id)) continue; // a melee attack of its own, one at a time (not the Multiattack)
    try {
      doAttack(room, { role: 'dm', playerId: null }, { type: 'attack', attackerId: foe.id, targetId: mover.id, attackId: o.id, reaction: true });
      return true;
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
    }
  }
  return false;
}
/** Of two equally long ways the one that does not leave an enemy's reach is walked: a step out of it costs a hair more. */
export function reachPenalty(room: Room, t: Token): ((from: { q: number; r: number }, to: { q: number; r: number }) => number) | null {
  if (!provokes(room, t) || slipsAway(room, t)) return null;
  const watchers = watchersOf(room, t);
  if (!watchers.length) return null;
  return (from, to) => (watchers.some(({ e, reach }) => distance(e, from) <= reach && distance(e, to) > reach) ? 0.001 : 0);
}
/** The offer is turned down: the owner of the creature it was made to (or the DM) lets the mover go. */
export function doPassOpportunity(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as { id?: unknown; moverId?: unknown };
  const t = findToken(room, String(p.id));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  t.opportunity = t.opportunity?.filter((o) => o.id !== p.moverId);
  if (!t.opportunity?.length) delete t.opportunity;
}

export const hasWarCaster = (room: Room, t: Token): boolean => {
  const hero = heroOf(room, t);
  return !!hero && heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).some((f) => featKey(f.name) === 'warcaster');
};
/** The offers are over: at the end of the turn they were made in, and when the combat starts or ends. */
export function clearOpportunities(room: Room): void {
  for (const e of room.battle.tokens) {
    delete e.opportunity;
    delete e.halted; // Sentinel's stop lasts for the turn
  }
}
const TURN_ACTION_TEXT: Record<string, string> = {
  hide: '🫥 elbújik (Hide)',
  ready: '⏳ vár egy eseményre (Ready)',
  action: '✋ akciót használ',
};
/**
 * The weapons and the shield in hand are changed to the given set (the entries of the sheet; what is left out is put away). In a fight it
 * is the action of the turn; a set needs a weapon, so nobody gets every carried one back by holding none.
 */
export function doSwitchWeapons(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as { id?: unknown; held?: unknown };
  const t = findToken(room, String(p.id));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const c = t.characterId ? getCharacterBook().get(t.characterId) : undefined;
  if (!c) throw new UserError('Ehhez karakterlap kell.');
  if (t.wild) throw new UserError('Állat alakban nincs mit a kezedbe venni.');
  const all = handItems(c.equipment, catalogOf(c.rulesetId, c.worldId).items);
  const ids = new Set((Array.isArray(p.held) ? p.held : []).map(String));
  const held = all.filter((h) => ids.has(h.id));
  if (!held.some((h) => !h.shield)) throw new UserError('Válassz legalább egy fegyvert.');
  if (!fitHands(held) || held.filter((h) => h.shield).length > 1)
    throw new UserError('Ennyi nem fér a kezedbe: egy kétkezes fegyver, egy egykezes és pajzs, vagy két egykezes.');
  if (all.every((h) => h.held === ids.has(h.id))) throw new UserError('Pont ez van a kezedben.');
  if (room.battle.combat.active) {
    const strict = actor.role !== 'dm';
    if (strict && room.battle.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (strict && t.conditions.some((x) => CANNOT_ACT.includes(x))) throw new UserError(`${t.name} most nem cselekedhet.`);
    if ((strict || room.battle.combat.turnTokenId === t.id) && t.actionUsed) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    t.actionUsed = true;
    delete t.attacksLeft; // a started Attack action is over
  }
  const hand = new Set(all.map((h) => h.id));
  c.equipment = c.equipment.map((e) => (hand.has(e.id) ? { ...e, equipped: ids.has(e.id) } : e));
  getCharacterBook().put(c);
  sheetChanged(room, c); // the shield is part of the AC
  addLog(room, `🔁 ${publicName(t)} fegyvert vált: ${held.map((h) => h.name).join(' + ')}.`, t.hidden);
}
export function doTurnAction(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'turnAction' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!b.combat.active) throw new UserError('A cselekvéseket csak harcban követjük.');
  const strict = actor.role !== 'dm'; // the DM may act out of turn; a player may not
  const name = publicName(t);
  const note = cleanStr(msg.note, 80);
  const tail = note ? `: ${note}` : '';
  const ownTurn = b.combat.turnTokenId === t.id;
  const bound = strict || ownTurn; // in the token's own turn its economy binds the DM too (issue #36); ↺ gives a use back

  if (msg.kind === 'refund') {
    const which = msg.which;
    if (which !== 'action' && which !== 'bonus' && which !== 'reaction') throw new UserError('Mit adjak vissza?');
    if (which === 'action') {
      delete t.actionUsed;
      delete t.attacksLeft;
      delete t.warMagicUsed;
    } else if (which === 'bonus') delete t.bonusUsed;
    else delete t.reactionUsed;
    addLog(room, `↺ ${name}: a(z) ${which === 'action' ? 'akció' : which === 'bonus' ? 'bónusz cselekvés' : 'reakció'} visszaadva.`, t.hidden);
    return;
  }
  if (msg.kind === 'reaction') {
    if (t.reactionUsed) throw new UserError('A reakciód már elhasználtad.');
    t.reactionUsed = true;
    addLog(room, `↩ ${name} reakciót használt${tail}`, t.hidden);
    return;
  }
  if (strict && !ownTurn) throw new UserError('Nem a te köröd.');
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck)
    throw new UserError(`${t.name} most nem cselekedhet (${getRuleset(room.rulesetId).conditions.find((c) => c.id === stuck)?.name ?? stuck}).`);
  if (msg.kind === 'bonus') {
    if (t.bonusUsed && bound) throw new UserError('A bónusz cselekvésed már elhasználtad.');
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
  // Cunning Action: Dash, Disengage or Hide as a bonus action
  const cunning = msg.bonus === true && (msg.kind === 'dash' || msg.kind === 'disengage' || msg.kind === 'hide');
  if (cunning) {
    if (!heroOf(room, t)?.rules.some((r) => r.key === 'cunning-action')) throw new UserError('Ehhez nincs Ravasz akciód.');
    if (t.bonusUsed && bound) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    t.bonusUsed = true;
    addLog(room, `🗡 ${name}: Ravasz akció (bónusz cselekvés).`, t.hidden);
  } else {
    if (t.actionUsed && bound) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    t.actionUsed = true;
    delete t.attacksLeft; // a started Attack action is over
  }
  switch (msg.kind) {
    case 'dash':
      t.dashes = (t.dashes ?? 0) + 1;
      addLog(room, `🏃 ${name} rohan: még ${speedOf(t)} láb mozgás.`, t.hidden);
      break;
    case 'disengage':
      t.disengaged = true;
      addLog(room, `🛡 ${name} kitér (Disengage): mozgása nem von lehetőségi támadást.`, t.hidden);
      sentinelDisengage(room, t);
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
