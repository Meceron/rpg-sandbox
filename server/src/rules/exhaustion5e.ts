// Exhaustion on a token: set by the DM (or the hero's player), a level gained when a 2014 Frenzy ends, one taken off by a long rest.
// Its effects are read where the rolls are made (exhaustionD20 / exhaustionStates / exhaustionDisadvantage, speedOf); here are the
// level itself, the halved hit point maximum of the 2014 table and the death at level 6.
import { type Exhaustion, type ExhaustionRule, type Token, exhaustedMaxHp, exhaustionEffects } from '@rpg/shared';
import { type Room, type Actor, UserError, addLog, clampInt, findToken, publicName } from '../room-core';
import { monsterOf } from './dnd5e';
import { killToken } from './dying5e';
import { heroOf } from './features5e';

/** The books of the 2024 rules (their codes as the importers write them). */
const NEW_BOOKS = /^(?:XPHB|XDMG|XMM|SRD52|PHB24|DMG24|MM25)$/i;

/** The table a token's exhaustion follows when nobody chose: the edition of the hero's class book, of the monster's book; else 2014. */
export function exhaustionRuleOf(room: Room, t: Token): ExhaustionRule {
  if (t.exhaustion) return t.exhaustion.rule;
  const source = heroOf(room, t)?.d.cls?.source ?? monsterOf(room, t)?.source ?? '';
  return NEW_BOOKS.test(source) ? '2024' : '2014';
}

/** 2014, level 4: the maximum is halved (the full one is kept to give back); below 4 it comes back. */
function fitMaxHp(t: Token, before: Exhaustion | undefined): void {
  const full = before?.fullMaxHp ?? t.maxHp;
  const now = t.exhaustion;
  const halved = exhaustedMaxHp(full, now);
  if (halved < full) {
    t.exhaustion = { ...now!, fullMaxHp: full };
    t.maxHp = halved;
    t.hp = Math.min(t.hp, t.maxHp);
  } else if (before?.fullMaxHp !== undefined) {
    t.maxHp = before.fullMaxHp;
    if (t.exhaustion) delete t.exhaustion.fullMaxHp;
  }
}

/** Set the token's exhaustion (0 takes it off); `why` goes into the log. At 6 the creature dies. */
export function setExhaustion(room: Room, t: Token, level: number, rule: ExhaustionRule, why = ''): void {
  const before = t.exhaustion;
  const n = Math.max(0, Math.min(6, Math.round(level)));
  if (n === (before?.level ?? 0) && rule === (before?.rule ?? rule)) return;
  if (n) t.exhaustion = { level: n, rule, ...(before?.fullMaxHp !== undefined ? { fullMaxHp: before.fullMaxHp } : {}) };
  else delete t.exhaustion;
  fitMaxHp(t, before);
  const T = publicName(t);
  if (!n) addLog(room, `😌 ${T}: már nem kimerült${why ? ` (${why})` : ''}.`, t.hidden);
  else addLog(room, `🥵 ${T}: kimerültség ${n}. szint (${rule}: ${exhaustionEffects(t.exhaustion!)})${why ? ` – ${why}` : ''}.`, t.hidden);
  if (n >= 6 && !t.dead) killToken(room, t, 'kimerültség');
}

/** One level more (a 2014 Frenzy's end ...): the token's own table, or the one given. */
export function addExhaustion(room: Room, t: Token, why: string, rule?: ExhaustionRule): void {
  setExhaustion(room, t, (t.exhaustion?.level ?? 0) + 1, rule ?? exhaustionRuleOf(room, t), why);
}

/** A long rest takes a level off. */
export function restExhaustion(room: Room, t: Token): void {
  if (t.exhaustion && !t.dead) setExhaustion(room, t, t.exhaustion.level - 1, t.exhaustion.rule, 'hosszú pihenő');
}

/** The sheet wrote its maximum on the token: the 2014 halving goes on top of it. */
export function exhaustionAfterSync(t: Token): void {
  const ex = t.exhaustion;
  if (!ex) return;
  const full = t.maxHp;
  const halved = exhaustedMaxHp(full, ex);
  if (halved < full) {
    t.exhaustion = { ...ex, fullMaxHp: full };
    t.maxHp = halved;
    t.hp = Math.min(t.hp, t.maxHp);
  } else delete ex.fullMaxHp;
}

/** `{ id, level, rule? }`: the DM sets any token's exhaustion, a player only their own hero's. */
export function doExhaustion(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && (t.kind !== 'pc' || t.ownerId !== actor.playerId)) throw new UserError('Ez nem a te karaktered.');
  const rule: ExhaustionRule = p.rule === '2014' || p.rule === '2024' ? p.rule : exhaustionRuleOf(room, t);
  setExhaustion(room, t, clampInt(p.level, 0, 6, t.exhaustion?.level ?? 0), rule, actor.role === 'dm' ? 'DM' : '');
}
