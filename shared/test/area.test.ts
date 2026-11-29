import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaCells, describeArea, distance, feetToHexes, hexKey, type SpellArea } from '../src/index';

const C = { q: 10, r: 10 };
const keys = (cells: { q: number; r: number }[]) => new Set(cells.map((h) => hexKey(h.q, h.r)));

test('sphere: a 20 ft radius at 5 ft per hex is a disc of radius 4 around the aimed point (61 cells), caster included', () => {
  const area: SpellArea = { shape: 'sphere', size: 20, origin: 'point' };
  const cells = areaCells(area, C, { q: 14, r: 10 }, 5);
  assert.equal(cells.length, 61);
  assert.ok(cells.every((h) => distance(h, { q: 14, r: 10 }) <= 4));
  assert.ok(keys(cells).has(hexKey(14, 10)));
});

test('emanation: around the caster, without the caster\'s own cell', () => {
  const cells = areaCells({ shape: 'emanation', size: 15, origin: 'self' }, C, C, 5);
  assert.equal(cells.length, 36); // radius 3 disc = 37 - 1
  assert.ok(!keys(cells).has(hexKey(C.q, C.r)));
});

test('the feet scale with the map: 5 ft aura at 10 ft per hex still covers the neighbours', () => {
  assert.equal(feetToHexes(5, 10), 1);
  assert.equal(feetToHexes(20, 5), 4);
  assert.equal(areaCells({ shape: 'emanation', size: 5, origin: 'self' }, C, C, 10).length, 6);
});

test('cone: opens away from the caster, in the aimed direction only, and stays within its length', () => {
  const area: SpellArea = { shape: 'cone', size: 15, origin: 'self' };
  const east = { q: 11, r: 10 };
  const cells = areaCells(area, C, east, 5);
  assert.ok(cells.length >= 6 && cells.length <= 12, `cells ${cells.length}`);
  assert.ok(!keys(cells).has(hexKey(C.q, C.r)));
  assert.ok(cells.every((h) => h.q + h.r / 2 > C.q + C.r / 2), 'only the east side');
  assert.ok(cells.every((h) => distance(h, C) <= 3));
  assert.ok(keys(cells).has(hexKey(13, 10)), 'the tip along the axis');
  // the opposite aim covers the opposite side
  const west = areaCells(area, C, { q: 9, r: 10 }, 5);
  assert.ok(west.every((h) => h.q + h.r / 2 < C.q + C.r / 2));
});

test('line: a one-cell strip along an axis, as long as the spell says', () => {
  const area: SpellArea = { shape: 'line', size: 30, width: 5, origin: 'self' };
  const cells = areaCells(area, C, { q: 11, r: 10 }, 5);
  assert.deepEqual([...keys(cells)].sort(), [11, 12, 13, 14, 15, 16].map((q) => hexKey(q, 10)).sort());
  // a diagonal line is connected enough to be at least as long as it should be
  const diag = areaCells(area, C, { q: 10, r: 11 }, 5);
  assert.equal(diag.length, 6);
});

test('cube: from a point a block around it, from the caster a block in front of them', () => {
  assert.equal(areaCells({ shape: 'cube', size: 5, origin: 'point' }, C, { q: 12, r: 10 }, 5).length, 1);
  assert.equal(areaCells({ shape: 'cube', size: 15, origin: 'point' }, C, { q: 12, r: 10 }, 5).length, 7);
  const front = areaCells({ shape: 'cube', size: 15, origin: 'self' }, C, { q: 11, r: 10 }, 5);
  assert.ok(front.length >= 6);
  assert.ok(!keys(front).has(hexKey(C.q, C.r)));
});

test('bounds: cells outside the map are dropped; aiming at yourself with a cone / line is empty', () => {
  const area: SpellArea = { shape: 'sphere', size: 20, origin: 'point' };
  const cells = areaCells(area, { q: 0, r: 0 }, { q: 0, r: 0 }, 5, { cols: 4, rows: 4 });
  assert.ok(cells.length < 61 && cells.length > 0);
  assert.equal(areaCells({ shape: 'cone', size: 15, origin: 'self' }, C, C, 5).length, 0);
  assert.equal(areaCells({ shape: 'line', size: 30, origin: 'self' }, C, C, 5).length, 0);
});

test('describeArea', () => {
  assert.equal(describeArea({ shape: 'sphere', size: 20, origin: 'point' }), '20 láb sugarú gömb');
  assert.equal(describeArea({ shape: 'cone', size: 15, origin: 'self' }), '15 láb kúp');
  assert.equal(describeArea({ shape: 'line', size: 100, width: 5, origin: 'self' }), '100 láb hosszú, 5 láb széles vonal');
});
