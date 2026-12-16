// The animations of the battle map: how long they take, their keyframes, and the switch that turns them off.
import { useState } from 'react';
import { hexToPixel, type BattleFx } from '@rpg/shared';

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
export function moveFrames(move: MoveFx, size: number): Keyframe[] {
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
  const frames: Keyframe[] = [{ transform: to(from[0]), offset: 0 }];
  for (let i = 0; i < steps; i++) {
    const a = from[i];
    const b = from[i + 1];
    frames.push({ transform: to({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - HOP }, 1.08), offset: (i + 0.5) / steps });
    frames.push({ transform: to(b), offset: (i + 1) / steps });
  }
  return frames;
}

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
