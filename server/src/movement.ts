import {
  type Token,
  inBounds,
  groundCost,
  terrainAt,
  zoneStepCost,
  hexKey,
  facingToward,
  distance,
  reachable,
  findPath,
  fogEnabled,
  wallsOnStep,
  STAIRS_COST,
  stairsAt,
  stairsEnd,
} from '@rpg/shared';
import { fxMove } from './fx';
import { type Room, addLog, darkvisionOf, openCells, publicName, sightFrom, UserError } from './room-core';
import { engineFor, tokenAt, discover, nearestFree, DM_WALK_LIMIT } from './rooms';

// ---------- walking and following ----------
/** How far the step penalties may push a walk's price past the budget (they are rounded off it). */
export const PENALTY_ROOM = 0.5;
/** What a walking token pays for the cells: walls, locked doors and the other side block, difficult ground and slowing zones cost double. */
export function walkOptions(room: Room, t: Token) {
  const b = room.battle;
  const slow = engineFor(room).slowCells?.(room, t);
  const ground = groundCost(b);
  const penalty = engineFor(room).stepPenalty?.(room, t);
  return {
    inBounds: (q: number, r: number) => inBounds(b.cols, b.rows, q, r),
    cost: (q: number, r: number, from?: { q: number; r: number }) => {
      const c = ground(q, r, from);
      if (c === null) return null;
      const occ = tokenAt(room, q, r, t.id);
      if (occ && occ.kind !== t.kind) return null; // cannot pass through enemies

      // the penalties are tiny: they only choose between ways of the same length, and are rounded off what the walk costs
      return zoneStepCost(c, !!slow?.has(hexKey(q, r))) + (from && penalty ? penalty(from, { q, r }) : 0);
    },
  };
}
/** A token walks a way on foot: it opens the doors it passes and sees what is along it. */
export function walkAlong(room: Room, t: Token, path: { q: number; r: number }[], passed: Set<string>): void {
  const b = room.battle;
  const from = { q: t.q, r: t.r };
  const to = path[path.length - 1];
  for (const c of path) if (terrainAt(b.terrain, c.q, c.r) === 'door') b.terrain[hexKey(c.q, c.r)] = 'opendoor'; // walking through a closed door opens it
  const opened = new Set(path.flatMap((c, i) => wallsOnStep(b.walls, path[i - 1] ?? from, c).filter((w) => w.kind === 'door')));
  if (opened.size) b.walls = b.walls!.map((w) => (opened.has(w) ? { ...w, kind: 'opendoor' } : w));

  // walking reveals what is seen all along the way, not only at the end; on each step the hero looks the way it walks
  let prev = from;
  const dark = t.kind === 'pc' ? darkvisionOf(room, t) : 0;
  const along = path.map((c) => {
    const here = { q: c.q, r: c.r, facing: facingToward(prev, c, t.facing ?? 0), dark };
    prev = c;
    return here;
  });
  if (t.kind === 'pc' && (b.combat.active || fogEnabled(b))) {
    let seen = new Set<string>();
    if (t.carries && b.ambient === 'dark') {
      // its light goes with it: on each step it lights another place
      for (const at of along) {
        t.q = at.q;
        t.r = at.r;
        for (const k of sightFrom(room, [at])) seen.add(k);
      }
    } else seen = sightFrom(room, along);
    discover(room, along, seen);
    if (b.combat.active) for (const k of openCells(room, seen)) passed.add(k);
  }
  t.facing = along[along.length - 1]?.facing ?? t.facing;
  t.q = to.q;
  t.r = to.r;
  fxMove(t, 'walk', [from, ...path]);
}
/**
 * The tokens pinned to `leader` come after it (and theirs after them), each to the free cell it can reach that is the closest to the leader
 * on foot; one already next to it stays. In a fight only those come that act in the leader's turn (its own summon, or a token with no
 * initiative), and they spend their own movement. `byDm`: the DM moved the leader, so like the DM's drag it costs nothing, and a follower
 * with no way there jumps along.
 */
export function followLeader(room: Room, leader: Token, byDm: boolean, passed: Set<string>, moved: Set<string> = new Set([leader.id])): void {
  const b = room.battle;
  const engine = engineFor(room);
  for (const t of b.tokens.filter((x) => x.follows === leader.id)) {
    if (moved.has(t.id)) continue;
    moved.add(t.id);
    if (distance(t, leader) <= 1 || engine.moveBlock(room, t)) continue;
    if (b.combat.active && (t.summon ? t.summon.by !== leader.id : t.initiative !== null)) continue;
    const from = { q: t.q, r: t.r };
    let walked: { q: number; r: number }[] | undefined;
    const opts = walkOptions(room, t);
    const budget = byDm ? Infinity : engine.moveBudget(room, t);
    // how far each cell is from the leader on foot (who stands where does not matter for this)
    const near = reachable(leader, Infinity, {
      inBounds: opts.inBounds,
      cost: groundCost(b),
    });
    let best = { q: t.q, r: t.r, away: near.get(hexKey(t.q, t.r)) ?? Infinity, cost: 0 };
    for (const [key, cost] of reachable(from, budget + PENALTY_ROOM, opts)) {
      const away = near.get(key) ?? Infinity;
      if (away > best.away || (away === best.away && cost >= best.cost)) continue;
      const [q, r] = key.split(',').map(Number);
      if (!tokenAt(room, q, r, t.id)) best = { q, r, away, cost };
    }
    if (best.away === Infinity) {
      const spot = byDm ? nearestFree(room, leader.q, leader.r, 1, new Set([t.id]))[0] : undefined;
      if (!spot) continue;
      t.q = spot.q;
      t.r = spot.r;
    } else {
      const walk = best.cost ? findPath(from, best, budget + PENALTY_ROOM, opts) : null;
      if (!walk) continue;
      if (!byDm) {
        walkAlong(room, t, walk.path, passed);
        walked = walk.path;
        if (b.combat.active) t.movementUsed += Math.floor(walk.cost);
      } else {
        t.q = best.q;
        t.r = best.r;
        t.facing = facingToward(from, best, t.facing ?? 0);
        if (walk.cost <= DM_WALK_LIMIT) fxMove(t, 'walk', [from, ...walk.path]); // a farther one is a jump
      }
    }
    engine.afterMove(room, t, from, byDm ? undefined : walked);
    followLeader(room, t, byDm, passed, moved);
  }
}
/** The tokens that go where `leader` goes: its followers, theirs, and so on. */
export function trainOf(room: Room, leader: Token): Token[] {
  const train = [leader];
  for (const x of train) train.push(...room.battle.tokens.filter((t) => t.follows === x.id && !train.includes(t)));
  return train.slice(1);
}
/**
 * A token goes over the stairs under it, to their other end or to the nearest free cell there. On a player's turn it costs the height of
 * the floor (the DM moves for free, as when they drag), and an enemy at the other end holds the stairs. Out of a fight those who follow
 * it and can walk to the stairs come along.
 */
export function goOverStairs(room: Room, t: Token, byDm: boolean): void {
  const b = room.battle;
  const engine = engineFor(room);
  const here = stairsAt(b.furniture, t);
  if (!here) throw new UserError('Ehhez a lépcsőn kell állni.');
  const end = stairsEnd(b.furniture, here);
  if (!end || !inBounds(b.cols, b.rows, end.q, end.r)) throw new UserError('Ez a lépcső nem vezet sehová.');
  if (!byDm) {
    const blocked = engine.moveBlock(room, t);
    if (blocked) throw new UserError(blocked);
    if (b.combat.active && b.combat.turnTokenId !== t.id && b.combat.turnTokenId !== t.summon?.by) throw new UserError('Nem a te köröd.');
    if (engine.moveBudget(room, t) < STAIRS_COST) throw new UserError('Nincs elég mozgásod a lépcsőhöz.');
    const holder = tokenAt(room, end.q, end.r, t.id);
    if (holder && holder.kind !== t.kind) throw new UserError('Valaki elállja a lépcső másik végét.');
  }
  const from = { q: t.q, r: t.r };
  const party = b.combat.active
    ? []
    : trainOf(room, t).filter((x) => !engine.moveBlock(room, x) && reachable(x, Infinity, walkOptions(room, x)).has(hexKey(t.q, t.r)));
  // the free cells of the other floor, the nearest to the stairs first
  const spots = [...reachable(end, Infinity, walkOptions(room, t))]
    .sort((x, y) => x[1] - y[1])
    .map(([key]) => key.split(',').map(Number))
    .map(([q, r]) => ({ q, r }));
  const step = (x: Token): boolean => {
    const at = spots.find((c) => !tokenAt(room, c.q, c.r, x.id));
    if (at) Object.assign(x, at);
    return !!at;
  };
  if (!step(t)) throw new UserError('A lépcső másik végén nincs hely.');
  if (b.combat.active && !byDm) t.movementUsed += STAIRS_COST;
  addLog(room, `🪜 ${publicName(t)} ${here.kind === 'stairsdown' ? 'lement' : 'felment'} a lépcsőn.`, t.kind === 'npc');
  engine.afterMove(room, t, from);
  for (const x of party) {
    const was = { q: x.q, r: x.r };
    if (step(x)) engine.afterMove(room, x, was);
  }
}
/** Pin a token to another one, or let it go (null). A player pins to the party only: following an enemy would give away where it goes. */
export function setFollows(room: Room, t: Token, leaderId: unknown, isDm: boolean): void {
  if (!leaderId) {
    delete t.follows;
    return;
  }
  const find = (id: unknown) => room.battle.tokens.find((x) => x.id === id);
  const leader = find(leaderId);
  if (!leader || (!isDm && (leader.kind !== 'pc' || leader.hidden))) throw new UserError('Ehhez a tokenhez nem köthető.');
  for (let x: Token | undefined = leader; x; x = find(x.follows)) if (x.id === t.id) throw new UserError('Körbe nem követhetik egymást.');
  t.follows = leader.id;
}
