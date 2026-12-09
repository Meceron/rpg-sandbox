import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, hexKey, lineAway, offsetToAxial, pushAway, pushCells, pushableSize, type PushStop } from '../src/index';

test('a push goes in a straight line away from the pusher, one cell at a time', () => {
  const pusher = offsetToAxial(5, 5);
  for (const target of [offsetToAxial(6, 5), offsetToAxial(4, 5), offsetToAxial(5, 4), offsetToAxial(5, 6), offsetToAxial(8, 5), offsetToAxial(5, 8)]) {
    const line = lineAway(pusher, target, 4);
    assert.equal(line.length, 4);
    let prev = target;
    for (const c of line) {
      assert.equal(distance(prev, c), 1, 'each cell is next to the one before');
      assert.ok(distance(pusher, c) > distance(pusher, prev), 'and farther from the pusher');
      prev = c;
    }
  }
  // straight east: the row stays
  const east = lineAway(offsetToAxial(5, 5), offsetToAxial(6, 5), 3);
  assert.deepEqual(east, [offsetToAxial(7, 5), offsetToAxial(8, 5), offsetToAxial(9, 5)]);
});

test('a push is as many cells as fit in the feet (a cell is not split)', () => {
  assert.equal(pushCells(10, 5), 2);
  assert.equal(pushCells(10, 10), 1);
  assert.equal(pushCells(10, 15), 0);
});

test('a push stops before a wall, another creature and the edge of the map', () => {
  const pusher = offsetToAxial(5, 5);
  const target = offsetToAxial(6, 5);
  const stops = (at: Record<string, PushStop>) => pushAway(pusher, target, 2, (q, r) => at[hexKey(q, r)]);
  const open = stops({});
  assert.deepEqual([open.to, open.steps, open.stop], [offsetToAxial(8, 5), 2, undefined]);
  const w1 = offsetToAxial(8, 5);
  const wall = stops({ [hexKey(w1.q, w1.r)]: 'wall' });
  assert.deepEqual([wall.to, wall.steps, wall.stop], [offsetToAxial(7, 5), 1, 'wall']);
  const w2 = offsetToAxial(7, 5);
  const blocked = stops({ [hexKey(w2.q, w2.r)]: 'creature' });
  assert.deepEqual([blocked.to, blocked.steps, blocked.stop], [target, 0, 'creature']);
  const edge = pushAway(pusher, target, 2, (q) => (q > offsetToAxial(7, 5).q ? 'edge' : undefined));
  assert.equal(edge.stop, 'edge');
});

test('"Large or smaller": Huge and Gargantuan creatures stay; no limit means anything goes', () => {
  assert.deepEqual(
    ['T', 'M', 'L', 'H', 'G', undefined].map((s) => pushableSize(s, 'L')),
    [true, true, true, false, false, true],
  );
  assert.equal(pushableSize('G', undefined), true);
});
