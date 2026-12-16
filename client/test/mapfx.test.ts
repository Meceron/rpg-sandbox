import { expect, test } from 'vitest';
import { offsetToAxial } from '@rpg/shared';
import { batchHits, moveDuration, moveFrames, type MoveFx } from '../src/mapfx';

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
  expect(batchHits({ n: 1, list: [walk(2), hit, hit, { type: 'heal', id: 'b', amount: 2 }] }).map((h) => [h.id, h.delay])).toEqual([
    ['a', 280],
    ['a', 530],
    ['b', 0],
  ]);
});
