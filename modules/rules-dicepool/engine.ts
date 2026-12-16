// The "dice pool" demo rule system, the second rules module of HexaRPG. The rules are invented here (not a published game):
//
//   * every token has a pool of d6 to attack with and a defence pool (token.ext.pool, token.ext.defense);
//   * a strike: the attacker rolls the pool, the defender rolls the defence; a 5 or 6 is a hit;
//   * the attacker's hits minus the defender's hits are the net hits; with net hits the target loses
//     net hits + the weapon's power as hit points (the hit points are the "condition track");
//   * initiative: a d6 plus the token's reaction (token.ext.reaction), rolled with the system's own hook.
//
// It exists to show what a module has to provide: this file (the engine), ui/index.tsx (the panel) and module.json.
// Everything it needs from the room core comes through server/src/room-core.ts and rules/engine.ts.
import type { Character, Token } from '@rpg/shared';
import { distance } from '@rpg/shared';
import { UserError, addLog, findToken, publicName, type Actor, type Room } from '../../server/src/room-core';
import { NO_RULES, type RulesEngine } from '../../server/src/rules/engine';
import { fxStrike } from '../../server/src/fx';

/** Dice come from the roller's 3D dice; tests (and nothing else) swap the random source. */
let rng: () => number = Math.random;
export const setPoolRng = (f: () => number): void => void (rng = f);

const d6 = (): number => 1 + Math.floor(rng() * 6);
const rollPool = (n: number): number[] => Array.from({ length: n }, d6);
export const hitsOf = (dice: number[]): number => dice.filter((d) => d >= 5).length;

const int = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** A token's numbers from its ext bag, with defaults and limits. */
export function statsOf(t: Token): { pool: number; defense: number; reaction: number } {
  const e = t.ext ?? {};
  return { pool: int(e.pool, 1, 30, 6), defense: int(e.defense, 0, 30, 3), reaction: int(e.reaction, 0, 20, 2) };
}

/** The dice the roller threw, when they fit the pool (right count, all 1..6); otherwise null and the server rolls. */
const thrown = (v: unknown, count: number): number[] | null =>
  Array.isArray(v) && v.length === count && v.every((x) => Number.isInteger(x) && x >= 1 && x <= 6) ? (v as number[]) : null;

interface StrikePayload {
  attackerId?: string;
  targetId?: string;
  /** Extra hit points lost on a successful strike (the weapon). */
  power?: number;
  /** The roller's own dice: `attack` (the pool) and `defense`. */
  attack?: number[];
  defense?: number[];
}

function strike(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as StrikePayload;
  const att = findToken(room, p.attackerId);
  const tgt = findToken(room, p.targetId);
  if (actor.role !== 'dm' && att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (att.dead || att.hp <= 0) throw new UserError(`${att.name} már nem tud harcolni.`);
  if (tgt.dead) throw new UserError(`${tgt.name} már kiesett.`);
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  const a = statsOf(att);
  const d = statsOf(tgt);
  const aDice = thrown(p.attack, a.pool) ?? rollPool(a.pool);
  const dDice = thrown(p.defense, d.defense) ?? rollPool(d.defense);
  const aHits = hitsOf(aDice);
  const dHits = hitsOf(dDice);
  const net = Math.max(0, aHits - dHits);
  const power = int(p.power, 0, 10, 1);
  const damage = net > 0 ? net + power : 0;
  const before = tgt.hp;
  fxStrike(att, tgt, distance(att, tgt) <= 1 ? 'melee' : 'arrow', damage > 0 ? 'hit' : 'miss');
  tgt.hp = Math.max(0, before - damage);
  const A = publicName(att);
  const T = publicName(tgt);
  addLog(
    room,
    `⚔ ${A} → ${T}: támadás [${aDice.join(', ')}] = ${aHits} találat, védelem [${dDice.join(', ')}] = ${dHits} találat – ${net > 0 ? `${net} nettó találat, ${damage} sebzés` : 'elhárítva'}`,
    att.hidden || tgt.hidden,
  );
  if (damage > 0 && tgt.hp === 0) addLog(room, `💀 ${T} kiesett.`, tgt.hidden);
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Támadás: ${att.name} → ${tgt.name}`,
    text: `${aHits} vs ${dHits} találat${net > 0 ? `, ${damage} sebzés` : ''}`,
    total: damage,
    secret: att.hidden || tgt.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

/** The DM sets a token's numbers (the panel's form); a hero's numbers normally come from the sheet's ext. */
function setStats(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM állíthatja.');
  const p = (payload ?? {}) as { id?: string; pool?: unknown; defense?: unknown; reaction?: unknown };
  const t = findToken(room, p.id);
  const cur = statsOf(t);
  t.ext = { ...(t.ext ?? {}), pool: int(p.pool, 1, 30, cur.pool), defense: int(p.defense, 0, 30, cur.defense), reaction: int(p.reaction, 0, 20, cur.reaction) };
}

const engine: RulesEngine = {
  ...NO_RULES,
  id: 'dicepool',
  actions: { strike, setStats },
  // the system's initiative: a d6 plus the reaction number
  rollInitiative(_room, t) {
    const roll = d6();
    const { reaction } = statsOf(t);
    return { value: roll + reaction, text: `d6 [${roll}] + reakció ${reaction}` };
  },
  // a sheet: the hit points are the condition track (ext.track, default 8), the rest feeds the token's ext
  characterStats(c: Character) {
    const e = (c.ext ?? {}) as Record<string, unknown>;
    return { maxHp: int(e.track, 1, 40, 8), ac: 0, speed: int(e.speed, 0, 60, 10), initBonus: 0 };
  },
  tokenExt(c: Character) {
    const e = (c.ext ?? {}) as Record<string, unknown>;
    return { pool: int(e.pool, 1, 30, 6), defense: int(e.defense, 0, 30, 3), reaction: int(e.reaction, 0, 20, 2) };
  },
};

export default engine;
