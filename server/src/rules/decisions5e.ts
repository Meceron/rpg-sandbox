import { ASKS, CAPSTONE, type Token, type PendingAsk, resistancePerDay, type Ability, heroFeats, featKey, exhaustionDisadvantage } from '@rpg/shared';
import { type Room, addLog, publicName, UserError, type Actor, findToken, catalogOf } from '../room-core';
import { attackRng } from './dnd5e';
import { breakConcentration, canReact } from './damage5e';
import { heroOf, usesLeft, spendUses } from './features5e';
import { inState } from './subclass5e';
import { resistanceOf, failedSave, blessDie, saveD20, saveBonusOf, signed, rescueNote } from './zones5e';

// ---------- decisions after the dice: Uncanny Dodge, Indomitable, Legendary Resistance ----------
/** What waits on an answer, by the ask's id. In memory only: a restart forgets them (the token's ask then says so when it is answered). */
const pendingAsks = new Map<string, (use: boolean) => void>();
let askSeq = 0;
/** Ask the creature's player (the DM for a creature with no player) whether to use a feature; `then` runs with the answer. */
export function ask(room: Room, t: Token, kind: PendingAsk['kind'], text: string, then: (use: boolean) => void): void {
  const id = `${Date.now().toString(36)}${(++askSeq).toString(36)}`;
  (t.asks ??= []).push({ id, kind, text });
  pendingAsks.set(id, then);
  const what = ASKS[kind].name;
  addLog(room, `⏳ ${publicName(t)}: ${text} – ${what}? (${t.ownerId ? 'a játékosa' : 'a DM'} dönt)`, t.hidden || kind === 'legendary');
}
/** The answer to an ask: what hangs on it happens now. */
function answerAsk(room: Room, t: Token, id: string, use: boolean): void {
  const item = t.asks?.find((a) => a.id === id);
  if (!item) throw new UserError('Erre már nem kell válaszolni.');
  t.asks = t.asks!.filter((a) => a.id !== id);
  if (!t.asks.length) delete t.asks;
  const then = pendingAsks.get(id);
  pendingAsks.delete(id);
  if (!then) {
    addLog(room, `⚠ ${publicName(t)}: a döntés elveszett (a szerver újraindult közben): ${item.text}. A DM alkalmazza kézzel.`, t.hidden);
    return;
  }
  then(use);
}
export function doAnswerAsk(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  answerAsk(room, t, String(p.ask ?? ''), p.use === true);
}
/** The combat is over: what still waits is answered no. */
export function declineAsks(room: Room): void {
  for (const t of room.battle.tokens) for (const a of [...(t.asks ?? [])]) answerAsk(room, t, a.id, false);
}
type Rescue = 'legendary' | 'indomitable' | 'guardedmind' | 'legendsave' | 'stroke';
/**
 * What may still save a failed save, with a use left: a monster's Legendary Resistance, a hero's Guarded Mind (Mage Slayer 2024: a mental
 * save) or Indomitable (null: nothing).
 */
function rescueOf(room: Room, t: Token, ability: Ability, dc: number, no: string[]): Rescue | null {
  const info = resistanceOf(room, t);
  if (!no.includes('legendary') && info && (t.resistUsed ?? 0) < resistancePerDay(info, t.inLair)) return 'legendary';
  const hero = heroOf(room, t);
  const mind = hero?.rules.find((r) => r.key === 'mage-slayer');
  // Living Legend: rolled again with the reaction; Stroke of Luck (2024): the d20 is a 20
  if (hero && !no.includes('legendsave') && inState(t, CAPSTONE.legend) && canReact(t)) return 'legendsave';
  if (hero && mind && !no.includes('guardedmind') && ['int', 'wis', 'cha'].includes(ability) && (usesLeft(t, mind, hero.ctx) ?? 0) > 0) return 'guardedmind';
  const luck = hero?.rules.find((r) => r.key === 'stroke-of-luck');
  if (hero && luck && !no.includes('stroke') && 20 + saveBonusOf(room, t, ability) >= dc && (usesLeft(t, luck, hero.ctx) ?? 0) > 0) return 'stroke';
  const rule = hero?.rules.find((r) => r.key === 'indomitable' || r.key === 'indomitable-2014');
  return hero && !no.includes('indomitable') && rule && (usesLeft(t, rule, hero.ctx) ?? 0) > 0 ? 'indomitable' : null;
}
/**
 * A saving throw and what follows it: `then` gets the total the save counts with. A failed save that Legendary Resistance or Indomitable
 * could still save (and that is not armed for it in advance) is first asked about: `then` runs once the answer is in.
 */

export function saveThen(room: Room, t: Token, ability: Ability, dc: number, total: number, then: (got: number) => void, no: string[] = []): void {
  const kind = total < dc && !t.resistArmed && !t.indomitable ? rescueOf(room, t, ability, dc, no) : null;
  if (!kind) return then(failedSave(room, t, ability, dc, total));
  ask(room, t, kind, `sikertelen ${ability.toUpperCase()}-mentő (${total} vs DC ${dc})`, (use) => {
    if (!use) return saveThen(room, t, ability, dc, total, then, [...no, kind]); // the next one that may help
    if (kind === 'legendsave') return saveThen(room, t, ability, dc, legendReroll(room, t, ability, dc, total), then, [...no, kind]);
    if (kind === 'stroke') return then(strokeOfLuck(room, t, ability, dc, total));
    if (use && kind === 'guardedmind') return then(guardedMind(room, t, ability, dc, total));
    if (use && kind === 'legendary') t.resistArmed = true;
    if (use && kind === 'indomitable') t.indomitable = true;
    then(failedSave(room, t, ability, dc, total));
  });
}
/** Living Legend: the failed save is rolled again with the reaction, and the new roll stands. */
function legendReroll(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  if (!canReact(t)) return total;
  t.reactionUsed = true;
  const blessed = blessDie(t);
  const { d20, note } = saveD20(t, ability);
  const again = d20 + saveBonusOf(room, t, ability) + blessed.add;
  addLog(
    room,
    `🏅 ${publicName(t)} Living Legend (reakció): a sikertelen ${ability.toUpperCase()}-mentőt (${total}) újradobja: d20 [${d20}]${note}${blessed.note} → ${again} vs DC ${dc} – ${again >= dc ? 'sikeres' : 'sikertelen'}.`,
    t.hidden,
  );
  return again;
}
/** Stroke of Luck (2024): the d20 of the failed save is a 20. */
function strokeOfLuck(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'stroke-of-luck');
  if (!hero || !rule || (usesLeft(t, rule, hero.ctx) ?? 0) <= 0) return total;
  spendUses(t, rule, 1);
  const got = 20 + saveBonusOf(room, t, ability);
  addLog(
    room,
    `🍀 ${publicName(t)} Stroke of Luck: a sikertelen ${ability.toUpperCase()}-mentő (${total}) d20-a 20 lesz: ${got} vs DC ${dc} – sikeres.`,
    t.hidden,
  );
  return got;
}
/** Guarded Mind (Mage Slayer 2024): the failed mental save succeeds; once until a short or long rest. */
function guardedMind(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'mage-slayer');
  if (!hero || !rule || (usesLeft(t, rule, hero.ctx) ?? 0) <= 0) return failedSave(room, t, ability, dc, total);
  spendUses(t, rule, 1);
  addLog(room, `🧠 ${publicName(t)} Guarded Mind: a sikertelen ${ability.toUpperCase()}-mentő (${total} vs DC ${dc}) sikeres lesz.`, t.hidden);
  return dc;
}
/**
 * Indomitable (a fighter): a failed saving throw of a hero who armed it is rolled again, and the new roll stands (2024: plus the fighter's
 * level). One use is spent and the arming ends. The roll is logged here; the caller goes on with the total it gets back.
 */

export function indomitable(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  if (total >= dc || !t.indomitable) return total;
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'indomitable' || r.key === 'indomitable-2014');
  if (!hero || !rule || (usesLeft(t, rule, hero.ctx) ?? 0) <= 0) {
    delete t.indomitable;
    return total;
  }
  spendUses(t, rule, 1);
  delete t.indomitable;
  const blessed = blessDie(t);
  const { d20, note } = saveD20(t, ability);
  const level = rule.key === 'indomitable' ? hero.ctx.level : 0;
  const bonus = saveBonusOf(room, t, ability) + blessed.add;
  const again = d20 + bonus + level;
  addLog(
    room,
    `🛡 ${publicName(t)} Indomitable: a sikertelen ${ability.toUpperCase()}-mentőt (${total}) újradobja: d20 [${d20}]${note} ${signed(bonus)}${blessed.note}${level ? ` +${level} (szint)` : ''} = ${again} vs DC ${dc} – ${again >= dc ? 'sikeres' : 'sikertelen'}.`,
    t.hidden,
  );
  return again;
}
/** A hero of a player rolls its own concentration saves; a monster's, a summon's and a plain token's are rolled at once. */
const asksConcentrationSave = (t: Token): boolean => t.kind === 'pc' && !!t.ownerId && !!t.characterId && !t.summon;
/**
 * A concentrating token is hurt: a Constitution save (DC 10 or half the damage) keeps the spell going. A player's hero gets the save
 * to roll (it waits on the token, the spell goes on until then); anybody else rolls at once.
 */
export function concentrationCheck(room: Room, t: Token, damage: number, by?: Token): void {
  if (!t.conditions.includes('concentrating')) return;
  const dc = Math.max(10, Math.floor(damage / 2));
  // Mage Slayer: the creature it damaged saves with disadvantage
  const slayer = !!by && by.id !== t.id && !!heroOf(room, by)?.rules.some((r) => r.key === 'mage-slayer' || r.key === 'mage-slayer-2014');
  if (asksConcentrationSave(t)) {
    const n = t.concentrationSaves?.length ?? 0;
    (t.concentrationSaves ??= []).push(dc);
    if (slayer || t.concentrationDis) t.concentrationDis = [...(t.concentrationDis ?? Array(n).fill(false)), slayer];
    addLog(
      room,
      `🧠 ${publicName(t)} koncentrációs mentőt dob: Constitution, DC ${dc}${t.concentration ? ` (${t.concentration})` : ''}${slayer ? ', hátránnyal (Mage Slayer)' : ''}.`,
      t.hidden,
    );
    return;
  }
  resolveConcentrationSave(room, t, dc, 1 + Math.floor(attackRng() * 20), undefined, slayer);
}
/** What gives the hero advantage on its concentration saves: the War Caster feat or the Eldritch Mind invocation (null: nothing). */
export function concentrationEdge(room: Room, t: Token): string | null {
  const hero = heroOf(room, t);
  if (!hero) return null;
  const keys = heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).map((f) => featKey(f.name));
  return keys.includes('warcaster') ? 'War Caster' : keys.includes('eldritchmind') ? 'Eldritch Mind' : null;
}
/** One concentration save is rolled: kept, or the spell ends. With advantage the higher of two d20s counts (the second rolled here if not given). */
function resolveConcentrationSave(
  room: Room,
  t: Token,
  dc: number,
  first: number,
  second?: number,
  slayer = false,
): { ok: boolean | null; d20: number; dice: string } {
  // advantage (War Caster, Eldritch Mind) and the disadvantage (2014 exhaustion, level 3+; Mage Slayer) cancel out
  const low = [exhaustionDisadvantage(t.exhaustion, 'save') ? 'kimerültség' : '', slayer ? 'Mage Slayer' : ''].filter(Boolean).join(', ');
  const edge = low ? '' : concentrationEdge(room, t);
  const lowWhy = low && !concentrationEdge(room, t) ? low : '';
  const other = edge || lowWhy ? (second ?? 1 + Math.floor(attackRng() * 20)) : undefined;
  const rolled = other === undefined ? first : edge ? Math.max(first, other) : Math.min(first, other);
  const d20 = inState(t, 'Trance of Order') ? Math.max(10, rolled) : rolled;
  const dice = other === undefined ? `d20 [${first}]` : `2d20 ${edge ? `előnnyel (${edge})` : `hátránnyal (${lowWhy})`} [${first}, ${other}] → ${d20}`;
  const blessed = blessDie(t);
  const bonus = saveBonusOf(room, t, 'con') + blessed.add;
  let ok: boolean | null = null; // null: Indomitable is asked about first
  saveThen(room, t, 'con', dc, d20 + bonus, (got) => {
    const text = `Constitution mentő: ${dice} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc}`;
    ok = got >= dc;
    if (ok) addLog(room, `🧠 ${publicName(t)} megtartja a koncentrációját (${text}).`, t.hidden);
    else breakConcentration(room, t, text);
  });
  return { ok, d20, dice };
}
/** The player (or the DM) rolls the hero's waiting concentration save: the first one, with the roller's d20 if it came along. */
/**
 * Hunter's Mark, Hex: when the marked creature drops to 0 HP (or is gone), the caster moves the mark to another creature as a bonus action,
 * while the spell lasts.
 */
export function doMoveMark(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  const strict = actor.role !== 'dm';
  if (strict && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!t.mark) throw new UserError(`${t.name} nem jelölt meg senkit.`);
  const old = room.battle.tokens.find((x) => x.id === t.mark!.targetId);
  if (old && old.hp > 0 && !old.dead) throw new UserError('A jelet csak akkor teheted át, ha a megjelölt lény 0 HP-ra esett.');
  const to = findToken(room, String(p.targetId ?? ''));
  if (to.id === t.id || to.dead || to.hp <= 0) throw new UserError('Élő lényt jelölj meg.');
  if (strict && to.hidden) throw new UserError('Nem látod a célpontot.');
  const b = room.battle;
  if (b.combat.active && strict) {
    if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    t.bonusUsed = true;
  }
  t.mark = { ...t.mark, targetId: to.id };
  addLog(room, `🎯 ${publicName(t)} áthelyezi a jelet (${t.mark.spell}): ${publicName(to)}.`, t.hidden || to.hidden);
}
/** The caster lets the concentration go on purpose (free, any time, even out of its turn): the same as losing it. */
export function doDropConcentration(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!t.conditions.includes('concentrating') && !t.concentration) throw new UserError(`${t.name} most nem koncentrál.`);
  breakConcentration(room, t, 'elengedte');
}
export function doConcentrationSave(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const dc = t.concentrationSaves?.[0];
  if (dc === undefined) throw new UserError(`${t.name} most nem dob koncentrációs mentőt.`);
  t.concentrationSaves = t.concentrationSaves!.slice(1);
  if (!t.concentrationSaves.length) delete t.concentrationSaves;
  const slayer = !!t.concentrationDis?.[0];
  t.concentrationDis = t.concentrationDis?.slice(1);
  if (!t.concentrationSaves || !t.concentrationDis?.some(Boolean)) delete t.concentrationDis;
  const die = (v: unknown): number | undefined => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 20 ? Number(v) : undefined);
  const { ok, d20, dice } = resolveConcentrationSave(room, t, dc, die(p.d20) ?? 1 + Math.floor(attackRng() * 20), die(p.d20b), slayer);
  const bonus = saveBonusOf(room, t, 'con');
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Koncentrációs mentő: ${publicName(t)}`,
    text: `${dice} ${signed(bonus)} = ${d20 + bonus} vs DC ${dc} – ${ok === null ? 'sikertelen, Indomitable?' : ok ? 'megtartja' : 'elveszti'}`,
    total: d20 + bonus,
    secret: t.hidden,
  });
}
