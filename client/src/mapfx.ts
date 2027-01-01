// The animations of the battle map: how long they take, their keyframes, and the switch that turns them off.
import { useState } from 'react';
import { distance, hexToPixel, type BattleFx, type Hex } from '@rpg/shared';

/** The token that stands on a cell. A swallowed creature shares the monster's: a click there means the monster. */
export const atCell = <T extends { q: number; r: number; swallowedBy?: unknown }>(tokens: readonly T[], at: { q: number; r: number }): T | undefined => {
  const here = tokens.filter((t) => t.q === at.q && t.r === at.r);
  return here.find((t) => !t.swallowedBy) ?? here[0];
};

/** The effects that came with the latest state message; `n` grows with every message, so each is played once. */
export interface FxBatch {
  n: number;
  list: BattleFx[];
}

export type MoveFx = Extract<BattleFx, { type: 'move' }>;

const STEP_MS = 140; // one hex of a walk
const MAX_WALK_MS = 2000; // a long march is played faster instead of longer
const PUSH_MS = 260;
const JUMP_MS = 420;
const HOP = 6; // how high a step lifts the token

export function moveDuration(move: MoveFx): number {
  if (move.kind === 'push') return PUSH_MS;
  if (move.kind === 'teleport') return JUMP_MS;
  return Math.min(MAX_WALK_MS, STEP_MS * (move.path.length - 1));
}

export const moveEasing = (move: MoveFx): string => (move.kind === 'push' ? 'cubic-bezier(.2,.8,.3,1)' : 'linear');

/** The keyframes of a token that already stands at the end of its way: offsets from there, in the map's own units. */
export function moveFrames(move: MoveFx, size: number, turned = false): Keyframe[] {
  const points = move.path.map((h) => hexToPixel(h.q, h.r, size));
  const end = points[points.length - 1];
  const from = points.map((p) => ({ x: p.x - end.x, y: p.y - end.y }));
  const to = (p: { x: number; y: number }, scale = 1) => `translate(${p.x}px, ${p.y}px) scale(${scale})`;
  const home = { x: 0, y: 0 };
  if (move.kind === 'push') return [{ transform: to(from[0]) }, { transform: to(home) }];
  if (move.kind === 'teleport')
    return [
      { transform: to(from[0]), opacity: 1, offset: 0 },
      { transform: to(from[0], 0.3), opacity: 0, offset: 0.45 },
      { transform: to(home, 0.3), opacity: 0, offset: 0.55 },
      { transform: to(home), opacity: 1, offset: 1 },
    ];
  const steps = from.length - 1;
  const hop = turned ? { x: -HOP, y: 0 } : { x: 0, y: -HOP }; // upwards on the screen
  const frames: Keyframe[] = [{ transform: to(from[0]), offset: 0 }];
  for (let i = 0; i < steps; i++) {
    const a = from[i];
    const b = from[i + 1];
    frames.push({ transform: to({ x: (a.x + b.x) / 2 + hop.x, y: (a.y + b.y) / 2 + hop.y }, 1.08), offset: (i + 0.5) / steps });
    frames.push({ transform: to(b), offset: (i + 1) / steps });
  }
  return frames;
}

const NEXT_HIT_MS = 250; // the hits of one token that have no attack of their own follow each other
const STRIKE_GAP_MS = 200; // the rays, darts and arrows of one action leave one after the other
export const FLIGHT_MS = 320;
export const LUNGE_MS = 320;
const IMPACT_MS = 150; // when a lunge reaches its target

export type StrikeFx = Extract<BattleFx, { type: 'strike' }>;

/** An attack on the timeline: it starts after `delay` ms and lands at `land`. */
export type Strike = StrikeFx & { key: string; delay: number; land: number };

/** A word or a number to show over a token, `delay` ms after the message arrived. */
export interface Hit {
  key: string;
  id: string;
  kind: 'damage' | 'heal' | 'miss' | 'saved';
  amount: number;
  crit: boolean;
  delay: number;
}

const RING_MS = 70; // an area spreads one hex at a time
const MAX_SPREAD_MS = 600; // a big one spreads faster instead of longer

type AreaFx = Extract<BattleFx, { type: 'area' }>;

/** An area spell on the timeline: every cell lights up `delay` ms after the message arrived. */
export interface Burst {
  key: string;
  cells: (Hex & { delay: number })[];
  damageType?: string;
  /** Something flies from the caster to the middle of it first. */
  flight?: { from: Hex; to: Hex };
}

/** A ring around a creature a zone struck (or an area it saved against). */
export interface Pulse {
  key: string;
  id: string;
  damageType?: string;
  delay: number;
}

function burstOf(e: AreaFx, key: string): Burst {
  // a player who does not see where it starts gets it spreading from its own middle
  const mid = (pick: (c: Hex) => number) => Math.round(e.cells.reduce((a, c) => a + pick(c), 0) / e.cells.length);
  const origin = e.origin ?? { q: mid((c) => c.q), r: mid((c) => c.r) };
  const flight = e.from && e.origin && distance(e.from, e.origin) > 0 ? { from: e.from, to: e.origin } : undefined;
  const far = Math.max(1, ...e.cells.map((c) => distance(origin, c)));
  const ring = Math.min(RING_MS, MAX_SPREAD_MS / far);
  const start = flight ? FLIGHT_MS : 0;
  return {
    key,
    cells: e.cells.map((c) => ({ q: c.q, r: c.r, delay: Math.round(start + distance(origin, c) * ring) })),
    ...(e.damageType ? { damageType: e.damageType } : {}),
    ...(flight ? { flight } : {}),
  };
}

export interface Timeline {
  bursts: Burst[];
  pulses: Pulse[];
  strikes: Strike[];
  moves: Map<string, { move: MoveFx; delay: number }>;
  hits: Hit[];
}

const connects = (s: StrikeFx) => s.result === 'hit' || s.result === 'crit';

/**
 * When what of a batch happens: the attacks in their order, a push when its blow lands, the numbers when whatever causes them
 * arrives. `where` says which cell a token stands on, so an area's numbers wait for its wave to get there.
 */
export function batchTimeline(batch: FxBatch, where: (id: string) => Hex | null = () => null): Timeline {
  const bursts = batch.list.flatMap((e) => (e.type === 'area' ? [e] : [])).map((e, i) => burstOf(e, `${batch.n}-a${i}`));
  const reaches = (at: Hex | null | undefined) =>
    at ? Math.max(0, ...bursts.flatMap((b) => b.cells.filter((c) => c.q === at.q && c.r === at.r).map((c) => c.delay))) : 0;
  const strikes = batch.list
    .flatMap((e) => (e.type === 'strike' ? [e] : []))
    .map((e, i) => {
      const delay = i * STRIKE_GAP_MS;
      return { ...e, key: `${batch.n}-s${i}`, delay, land: delay + (e.style === 'melee' ? IMPACT_MS : FLIGHT_MS) };
    });
  const at = (id: string) => strikes.filter((s) => s.targetId === id);
  const moves = new Map(
    batch.list.flatMap((e) =>
      e.type === 'move'
        ? [
            [
              e.id,
              {
                move: e,
                delay:
                  e.kind === 'push'
                    ? Math.max(
                        reaches(e.path[0]),
                        ...at(e.id)
                          .filter(connects)
                          .map((s) => s.land),
                      )
                    : 0,
              },
            ] as const,
          ]
        : [],
    ),
  );
  const earlier = new Map<string, number>();
  const hits: Hit[] = [];
  for (const e of batch.list) {
    if (e.type !== 'damage' && e.type !== 'heal') continue;
    const nth = earlier.get(e.id) ?? 0;
    earlier.set(e.id, nth + 1);
    const moved = moves.get(e.id);
    const arrives = moved ? moved.delay + moveDuration(moved.move) : 0;
    const own = at(e.id).filter(connects);
    const strike = own[nth];
    // without an attack of its own (a burn, a graze on a miss) it follows what came before
    const after = (own.at(-1) ?? at(e.id).at(-1))?.land ?? 0;
    // a pushed creature was reached where it stood before
    const reach = reaches(moved?.move.path[0] ?? where(e.id));
    const delay = strike ? Math.max(strike.land, arrives) : Math.max(after, arrives, reach) + (nth - Math.max(0, own.length - 1)) * NEXT_HIT_MS;
    hits.push({ key: `${batch.n}-${e.id}-${nth}`, id: e.id, kind: e.type, amount: e.amount, crit: strike?.result === 'crit', delay });
  }
  for (const s of strikes) {
    if (s.result === 'miss' || s.result === 'saved') hits.push({ key: `${s.key}-x`, id: s.targetId, kind: s.result, amount: 0, crit: false, delay: s.land });
  }
  const pulses: Pulse[] = [];
  batch.list.forEach((e, i) => {
    if (e.type !== 'pulse') return;
    const moved = moves.get(e.id);
    // a creature that walks into a zone is struck when it gets there
    const delay = Math.max(moved ? moved.delay + moveDuration(moved.move) : 0, reaches(moved?.move.path[0] ?? where(e.id)));
    const key = `${batch.n}-p${i}`;
    pulses.push({ key, id: e.id, delay, ...(e.damageType ? { damageType: e.damageType } : {}) });
    if (e.result === 'saved') hits.push({ key: `${key}-x`, id: e.id, kind: 'saved', amount: 0, crit: false, delay });
  });
  return { bursts, pulses, strikes, moves, hits };
}

type Point = { x: number; y: number };
const shift = (x: number, y: number) => `translate(${x}px, ${y}px)`;

/** The attacker jumps towards the target (less than all the way) and back. */
export function lungeFrames(from: Point, to: Point, size: number): Keyframe[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const far = Math.hypot(dx, dy) || 1;
  const reach = Math.min(far * 0.45, size * 0.9) / far;
  return [{ transform: shift(0, 0) }, { transform: shift(dx * reach, dy * reach), offset: 0.45 }, { transform: shift(0, 0) }];
}

/**
 * The flight of an arrow or a spell, as offsets from where it starts. A miss goes past the target; `nth` bends the spells of one
 * volley apart, so three darts are seen as three.
 */
export function shotFrames(from: Point, to: Point, style: StrikeFx['style'], miss: boolean, nth: number, size: number): Keyframe[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const far = Math.hypot(dx, dy) || 1;
  const side = { x: -dy / far, y: dx / far };
  const off = miss ? size * 0.9 : 0;
  const end = { x: dx + side.x * off + (miss ? (dx / far) * size : 0), y: dy + side.y * off + (miss ? (dy / far) * size : 0) };
  const bend = style === 'magic' ? ((nth % 3) - 1) * size * 0.8 : 0;
  return [
    { transform: shift(0, 0), opacity: 1 },
    { transform: shift(end.x / 2 + side.x * bend, end.y / 2 + side.y * bend), opacity: 1 },
    { transform: shift(end.x, end.y), opacity: miss ? 0 : 1 },
  ];
}

const COLORS: Record<string, string> = {
  fire: '#ff7a29',
  cold: '#7fd6ff',
  lightning: '#ffe14d',
  thunder: '#a9c6ff',
  acid: '#9be33b',
  poison: '#5fbf5f',
  necrotic: '#9a6bd6',
  radiant: '#ffd23f',
  force: '#ff6bd6',
  psychic: '#ff9ad5',
  healing: '#7ee07e',
  slashing: '#cfd6e4',
  piercing: '#cfd6e4',
  bludgeoning: '#cfd6e4',
};
export const shotColor = (damageType?: string): string => COLORS[damageType ?? ''] ?? '#b58cff';

/** The way of an aura that follows its caster: the same way as the token's, without its hops. */
export function followFrames(move: MoveFx, size: number): Keyframe[] {
  const points = move.path.map((h) => hexToPixel(h.q, h.r, size));
  const end = points[points.length - 1];
  return points.map((p) => ({ transform: shift(p.x - end.x, p.y - end.y) }));
}

const shake = (far: number): Keyframe[] => [0, -1, 1, -0.6, 0.6, 0].map((k) => ({ transform: shift(k * far, 0) }));
/** A struck token shakes; harder on a critical hit. */
export const SHAKE = shake(5);
export const CRIT_SHAKE = shake(10);

/** A token going down: it reels and drops back into place. */
export const FALL: Keyframe[] = [
  { transform: 'rotate(0deg) scale(1)' },
  { transform: 'rotate(-20deg) scale(1.15)', offset: 0.3 },
  { transform: 'rotate(10deg) scale(.82)', offset: 0.65 },
  { transform: 'rotate(0deg) scale(1)' },
];

const KEY = 'rpg:anim';

/** On unless the browser's owner turned it off here, or asks their system for less motion. */
function initial(): boolean {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved === '1';
  } catch {
    /* no storage: the default */
  }
  return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function useAnimations(): [boolean, () => void] {
  const [on, setOn] = useState(initial);
  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      /* no storage: for this visit only */
    }
  };
  return [on, toggle];
}
