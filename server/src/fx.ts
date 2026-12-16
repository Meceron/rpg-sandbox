// What just happened on the battle map (a walk, a push, a hit), for the clients to animate. It is collected while one message is
// handled and sent along with the state it led to; it is never stored. The handlers only report what a comparison of the tokens
// before and after cannot tell (how a token got there, how much a hit was); everything else comes from that comparison.
import { axialToOffset, type BattleFx, type Hex, type RoomView, type Token } from '@rpg/shared';
import type { Actor, Room } from './room-core';

/** An effect with what the filtering needs to know about its token, also when the token is gone by now. */
export interface MapFx {
  fx: BattleFx;
  /** An area that starts at its caster: its shape tells where they stand. */
  self?: boolean;
  /** Set when the token left the map in the same step: where it stood and whether it was one the players could see. */
  gone?: { q: number; r: number; hidden: boolean; pc: boolean };
}

type MoveKind = Extract<BattleFx, { type: 'move' }>['kind'];

type Strike = Extract<BattleFx, { type: 'strike' }>;

type Pulse = Extract<BattleFx, { type: 'pulse' }>;

interface Collector {
  areas: MapFx[];
  pulses: Pulse[];
  strikes: Strike[];
  moves: Map<string, { kind: MoveKind; path: Hex[] }>;
  hits: { id: string; amount: number }[];
}

let current: Collector | null = null;

const cell = (h: Hex): Hex => ({ q: h.q, r: h.r });

/** A token moved in a known way, along `path` (where it stood first, where it stands now last). */
export function fxMove(t: Token, kind: MoveKind, path: Hex[]): void {
  current?.moves.set(t.id, { kind, path: path.map(cell) });
}

/** One attack roll, ray or dart of `by` at `at` (nothing to show when somebody targets themselves). */
export function fxStrike(by: Token, at: Token, style: Strike['style'], result: Strike['result'], damageType?: string): void {
  if (by.id === at.id) return;
  current?.strikes.push({ type: 'strike', id: by.id, targetId: at.id, style, result, ...(damageType ? { damageType: damageType.toLowerCase() } : {}) });
}

/** An area spell of `caster` went off over `cells`, aimed at `aim` (`self`: the area starts at the caster, not at a chosen point). */
export function fxArea(caster: Token, cells: Hex[], aim: Hex, self: boolean, damageType?: string): void {
  current?.areas.push({
    fx: {
      type: 'area',
      id: caster.id,
      cells: cells.map(cell),
      origin: cell(self ? caster : aim),
      ...(self ? {} : { from: cell(caster) }),
      ...(damageType ? { damageType: damageType.toLowerCase() } : {}),
    },
    self,
  });
}

/** An area reached `t` without an attack: a zone struck it, or it saved against all of it. */
export function fxPulse(t: Token, result: Pulse['result'], damageType?: string): void {
  current?.pulses.push({ type: 'pulse', id: t.id, result, ...(damageType ? { damageType: damageType.toLowerCase() } : {}) });
}

/** A token was struck for `amount`: the whole hit, also the part temporary hit points soaked or that went past 0. */
export function fxDamage(t: Token, amount: number): void {
  if (amount > 0) current?.hits.push({ id: t.id, amount });
}

/** Runs one message's handling and says what it did to the tokens. */
export function collectFx(room: Room, apply: () => void): MapFx[] {
  const before = new Map(room.battle.tokens.map((t) => [t.id, { q: t.q, r: t.r, hp: t.hp, maxHp: t.maxHp, hidden: !!t.hidden, pc: t.kind === 'pc' }] as const));
  const seen: Collector = { areas: [], pulses: [], strikes: [], moves: new Map(), hits: [] };
  current = seen;
  try {
    apply();
  } finally {
    current = null;
  }
  const out: MapFx[] = [...seen.areas, ...[...seen.strikes, ...seen.pulses].map((fx) => ({ fx }))];
  for (const t of room.battle.tokens) {
    const was = before.get(t.id);
    if (!was) continue; // a new token: the client sees it appear by itself
    before.delete(t.id);
    if (was.q !== t.q || was.r !== t.r) {
      const move = seen.moves.get(t.id) ?? { kind: 'teleport' as const, path: [cell(was), cell(t)] };
      out.push({ fx: { type: 'move', id: t.id, ...move } });
    }
    const hits = seen.hits.filter((h) => h.id === t.id);
    for (const h of hits) out.push({ fx: { type: 'damage', id: t.id, amount: h.amount } });
    // a changed maximum is a new sheet or a new shape, not a hit or a heal
    if (!hits.length && was.maxHp === t.maxHp && was.hp !== t.hp) {
      out.push({ fx: { type: t.hp < was.hp ? 'damage' : 'heal', id: t.id, amount: Math.abs(t.hp - was.hp) } });
    }
  }
  // struck and gone in one step (a summon at 0 HP)
  for (const [id, was] of before) {
    for (const h of seen.hits.filter((x) => x.id === id)) {
      out.push({ fx: { type: 'damage', id, amount: h.amount }, gone: { q: was.q, r: was.r, hidden: was.hidden, pc: was.pc } });
    }
  }
  return out;
}

/**
 * The effects one client may get, going by the view made for it: nothing about a token it does not see, only the part of a walk
 * the party can see, and no healing of the others' creatures (their hit points are the DM's).
 */
export function fxForView(list: MapFx[], view: RoomView, actor: Actor): BattleFx[] {
  if (actor.role === 'dm') return list.map((e) => e.fx);
  const { fog, tokens } = view.battle;
  const visible = (h: Hex): boolean => {
    if (!fog) return true;
    const { col, row } = axialToOffset(h.q, h.r);
    return fog.rows[row]?.[col] === '2';
  };
  const out: BattleFx[] = [];
  for (const { fx, gone, self } of list) {
    if (fx.type === 'area') {
      // an explosion is seen where the player sees; where it came from only if they see the caster
      const caster = tokens.some((x) => x.id === fx.id);
      const cells = self && !caster ? [] : fx.cells.filter(visible);
      if (!cells.length) continue;
      out.push({
        type: 'area',
        id: caster ? fx.id : '',
        cells,
        ...(fx.origin && (caster || visible(fx.origin)) ? { origin: fx.origin } : {}),
        ...(fx.from && caster ? { from: fx.from } : {}),
        ...(fx.damageType ? { damageType: fx.damageType } : {}),
      });
      continue;
    }
    if (gone) {
      if (!gone.hidden && (gone.pc || visible(gone))) out.push(fx);
      continue;
    }
    const t = tokens.find((x) => x.id === fx.id);
    if (!t) continue;
    // an attack is shown only between two tokens the player sees (an arrow out of the dark would tell where the archer is)
    if (fx.type === 'strike' && !tokens.some((x) => x.id === fx.targetId)) continue;
    if (fx.type === 'heal' && t.kind !== 'pc') continue;
    if (fx.type === 'move' && t.kind !== 'pc') {
      let from = fx.path.length;
      while (from > 0 && visible(fx.path[from - 1])) from--;
      const path = fx.path.slice(from);
      if (path.length > 1) out.push({ ...fx, path });
      continue;
    }
    out.push(fx);
  }
  return out;
}
