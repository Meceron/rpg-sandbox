import { expect, test } from 'vitest';
import { offsetToAxial } from '@rpg/shared';
import { atCell, batchTimeline, followFrames, moveDuration, moveFrames, type MoveFx } from '../src/mapfx';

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

test('an area spreads from where it is aimed, after the bolt; its numbers wait for the wave', () => {
  const area = {
    type: 'area',
    id: 'c',
    from: offsetToAxial(0, 0),
    origin: offsetToAxial(6, 0),
    cells: [offsetToAxial(6, 0), offsetToAxial(7, 0), offsetToAxial(8, 0)],
    damageType: 'fire',
  } as const;
  const stands = () => offsetToAxial(8, 0);
  const { bursts, hits, pulses } = batchTimeline(
    {
      n: 1,
      list: [
        { ...area, cells: [...area.cells] },
        { type: 'damage', id: 'a', amount: 7 },
        { type: 'pulse', id: 'b', result: 'saved' },
      ],
    },
    stands,
  );
  expect(bursts[0].flight).toEqual({ from: area.from, to: area.origin });
  expect(bursts[0].cells.map((c) => c.delay)).toEqual([320, 390, 460]);
  expect(hits.map((h) => [h.id, h.kind, h.delay])).toEqual([
    ['a', 'damage', 460],
    ['b', 'saved', 460],
  ]);
  expect(pulses.map((p) => p.delay)).toEqual([460]);
});

test('a cone has no bolt, and a creature walking into a zone is struck when it arrives', () => {
  const cone = { type: 'area', id: 'c', origin: offsetToAxial(0, 0), cells: [offsetToAxial(1, 0)] } as const;
  expect(batchTimeline({ n: 1, list: [{ ...cone, cells: [...cone.cells] }] }).bursts[0].flight).toBeUndefined();
  const { pulses } = batchTimeline({ n: 2, list: [walk(3), { type: 'pulse', id: 'a', result: 'hit' }] });
  expect(pulses[0].delay).toBe(420);
});

test('an aura follows its caster without hopping', () => {
  const frames = followFrames(walk(2), 32);
  expect(frames).toHaveLength(3);
  expect(frames[2].transform).toBe('translate(0px, 0px)');
});

test('the map finds the monster where it stands, not the hero in its stomach', () => {
  const hal = { id: 'hal', q: 2, r: 3, swallowedBy: { by: 'toad', damage: [], threshold: 0, dc: 0 } };
  const toad = { id: 'toad', q: 2, r: 3 };
  expect(atCell([hal, toad], { q: 2, r: 3 })?.id).toBe('toad');
  expect(atCell([hal], { q: 2, r: 3 })?.id).toBe('hal');
  expect(atCell([hal, toad], { q: 2, r: 4 })).toBeUndefined();
});
