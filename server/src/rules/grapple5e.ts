// A monster's grapple ("grappled (escape DC 16)"): the grappled creature escapes with an action, a Strength (Athletics) or Dexterity
// (Acrobatics) check against the escape DC; the grapple ends by itself when the grappler dies, is incapacitated or is out of its reach.
import { abilityMod, distance, exhaustionDisadvantage, type Token } from '@rpg/shared';
import { UserError, addLog, feetPerHex, findToken, publicName, type Actor, type Room } from '../room-core';
import { CANNOT_ACT, attackOptionsFor, attackRng, monsterOf } from './dnd5e';
import { heroOf } from './features5e';
import { signed } from './zones5e';

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

const SKILL = {
  athletics: { ability: 'str', name: 'Atlétika', en: 'Athletics' },
  acrobatics: { ability: 'dex', name: 'Akrobatika', en: 'Acrobatics' },
} as const;
type Skill = keyof typeof SKILL;

/** The creature's bonus with the skill: a hero's sheet, a monster's statblock ("Athletics +6", else the ability), a plain token none. */
function skillBonus(room: Room, t: Token, skill: Skill): number {
  const hero = t.kind === 'pc' ? heroOf(room, t) : null;
  const s = hero?.d.skills.find((x) => x.id === skill);
  if (s) return s.total;
  const m = t.monsterId ? monsterOf(room, t) : undefined;
  if (!m) return 0;
  const listed = m.skills.map((x) => new RegExp(`^${SKILL[skill].en}\\s*([+-]\\d+)`, 'i').exec(x.trim())).find(Boolean);
  return listed ? Number(listed[1]) : abilityMod(m, SKILL[skill].ability);
}

/** The grapple ends: the grappled condition (and the restraint that came with it) goes. */
export function endGrapple(room: Room, t: Token, why: string): void {
  const g = t.grappledBy;
  if (!g) return;
  delete t.grappledBy;
  t.conditions = t.conditions.filter((c) => c !== 'grappled' && !(g.restrained && c === 'restrained'));
  addLog(room, `🤼 ${publicName(t)} kiszabadult a fogásból: ${why}.`, t.hidden);
}

/** The grappled creature tries to escape (its action in a fight): Athletics or Acrobatics against the escape DC. */
export function doEscape(room: Room, actor: Actor, payload: unknown): void {
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && (!actor.playerId || t.ownerId !== actor.playerId)) throw new UserError('Ez nem a te lényed.');
  const g = t.grappledBy;
  if (!g) throw new UserError(`${t.name} nincs megragadva.`);
  if (t.dead || t.conditions.some((c) => CANNOT_ACT.includes(c))) throw new UserError(`${t.name} nem cselekedhet.`);
  const combat = room.battle.combat;
  if (combat.active) {
    if (combat.turnTokenId !== t.id) throw new UserError('A szabadulás a saját körödben megy.');
    if (t.actionUsed) throw new UserError('Már elhasználtad az akciódat.');
  }
  const skill: Skill = p.skill === 'acrobatics' ? 'acrobatics' : 'athletics';
  const bonus = skillBonus(room, t, skill);
  const one = () => 1 + Math.floor(attackRng() * 20);
  const dis = t.conditions.includes('poisoned') || exhaustionDisadvantage(t.exhaustion, 'check');
  const rolls = dis ? [one(), one()] : [one()];
  const d20 = Math.min(...rolls);
  const total = d20 + bonus;
  if (combat.active) t.actionUsed = true;
  const ok = total >= g.escape;
  const by = room.battle.tokens.find((o) => o.id === g.by);
  addLog(
    room,
    `🤼 ${publicName(t)} szabadulni próbál${by ? ` ${publicName(by)} fogásából` : ''}: ${SKILL[skill].name} d20 [${rolls.join(', ')}]${dis ? ' (hátrány)' : ''} ${signed(bonus)} = ${total} vs DC ${g.escape} – ${ok ? 'sikerül' : 'nem sikerül'}.`,
    t.hidden,
  );
  if (ok) endGrapple(room, t, 'sikeres próba');
}

/** The grappler's reach in hexes: its longest melee attack (at least the next hex). */
function reachOf(room: Room, g: Token): number {
  const reach = Math.max(5, ...attackOptionsFor(room, g).map((o) => o.reach ?? 0));
  return Math.max(1, Math.floor(reach / feetPerHex(room)));
}

/** After every message: a grapple whose grappler is dead, gone, incapacitated or out of reach ends. */
export function grappleSettle(room: Room): void {
  for (const t of room.battle.tokens) {
    const g = t.grappledBy;
    if (!g || t.swallowedBy) continue;
    const by = room.battle.tokens.find((o) => o.id === g.by);
    if (t.dead) {
      delete t.grappledBy;
      continue;
    }
    if (!by || by.dead) endGrapple(room, t, 'a fogója meghalt');
    else if (by.conditions.some((c) => CANNOT_ACT.includes(c))) endGrapple(room, t, `${publicName(by)} cselekvésképtelen`);
    else if (distance(by, t) > reachOf(room, by)) endGrapple(room, t, `${publicName(by)} már nem éri el`);
    else if (!t.conditions.includes('grappled')) delete t.grappledBy; // the DM took the condition off
  }
}
