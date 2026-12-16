import { expect, test } from 'vitest';
import { offsetToAxial } from '@rpg/shared';
import { batchTimeline, moveDuration, moveFrames, type MoveFx } from '../src/mapfx';

const walk = (steps: number): MoveFx => ({ type: 'move', id: 'a', kind: 'walk', path: Array.from({ length: steps + 1 }, (_, i) => offsetToAxial(i, 0)) });

test('a walk hops through every cell and ends where the token stands', () => {
  const frames = moveFrames(walk(3), 32);
  expect(frames).toHaveLength(7); // the start, and a hop and a landing for each step
  expect(frames[6].transform).toBe('translate(0px, 0px) scale(1)');
  expect(frames.map((f) => f.offset)).toEqual([...frames.map((f) => f.offset)].sort());
});

test('a long march does not take longer than two seconds', () => {
  expect(moveDuration(walk(3))).toBe(420);
  expect(moveDuration(walk(40))).toBe(2000);
});

test('the hits wait for the walk and follow each other', () => {
  const hit = { type: 'damage', id: 'a', amount: 4 } as const;
  expect(batchTimeline({ n: 1, list: [walk(2), hit, hit, { type: 'heal', id: 'b', amount: 2 }] }).hits.map((h) => [h.id, h.delay])).toEqual([
    ['a', 280],
    ['a', 530],
    ['b', 0],
  ]);
});

test('the darts leave one after the other, and each number comes when its dart lands', () => {
  const dart = { type: 'strike', id: 'b', targetId: 'a', style: 'magic', result: 'hit' } as const;
  const hit = { type: 'damage', id: 'a', amount: 3 } as const;
  const { strikes, hits } = batchTimeline({ n: 1, list: [dart, dart, dart, hit, hit, hit] });
  expect(strikes.map((s) => s.delay)).toEqual([0, 200, 400]);
  expect(hits.map((h) => h.delay)).toEqual([320, 520, 720]);
});

test('a miss says so, a critical hit is marked, and a push waits for the blow', () => {
  const miss = { type: 'strike', id: 'b', targetId: 'a', style: 'arrow', result: 'miss' } as const;
  expect(batchTimeline({ n: 1, list: [miss] }).hits.map((h) => [h.kind, h.delay])).toEqual([['miss', 320]]);
  const crit = { type: 'strike', id: 'b', targetId: 'a', style: 'magic', result: 'crit' } as const;
  const push = { type: 'move', id: 'a', kind: 'push', path: [offsetToAxial(0, 0), offsetToAxial(2, 0)] } as const;
  const { moves, hits } = batchTimeline({ n: 2, list: [crit, { ...push, path: [...push.path] }, { type: 'damage', id: 'a', amount: 9 }] });
  expect(moves.get('a')?.delay).toBe(320);
  expect(hits.map((h) => [h.crit, h.delay])).toEqual([[true, 580]]);
});
