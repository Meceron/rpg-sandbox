import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaBounds, areaCells, describeArea, distance, feetToHexes, hexKey, type SpellArea, type Terrain } from '../src/index';

const C = { q: 10, r: 10 };
const keys = (cells: { q: number; r: number }[]) => new Set(cells.map((h) => hexKey(h.q, h.r)));

test('sphere: a 20 ft radius at 5 ft per hex is a disc of radius 4 around the aimed point (61 cells), caster included', () => {
  const area: SpellArea = { shape: 'sphere', size: 20, origin: 'point' };
  const cells = areaCells(area, C, { q: 14, r: 10 }, 5);
  assert.equal(cells.length, 61);
  assert.ok(cells.every((h) => distance(h, { q: 14, r: 10 }) <= 4));
  assert.ok(keys(cells).has(hexKey(14, 10)));
});

test("emanation: around the caster, without the caster's own cell", () => {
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
  assert.ok(
    cells.every((h) => h.q + h.r / 2 > C.q + C.r / 2),
    'only the east side',
  );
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

// ---------- walls stop an area ----------

/** A straight wall at q = 12 (every r), with a closed door in it at r = 10. */
const wallAt12 = (door = false): Record<string, Terrain> => {
  const t: Record<string, Terrain> = {};
  for (let r = 0; r < 30; r++) t[hexKey(12, r)] = 'wall';
  if (door) t[hexKey(12, 10)] = 'door';
  return t;
};
const bounds = (t: Record<string, Terrain>) => areaBounds(t, 30, 30);

test('walls: a sphere on this side of a wall does not reach the other side, and the wall cells themselves are never covered', () => {
  const area: SpellArea = { shape: 'sphere', size: 20, origin: 'point' };
  const open = keys(areaCells(area, C, { q: 10, r: 10 }, 5, { cols: 30, rows: 30 }));
  const walled = keys(areaCells(area, C, { q: 10, r: 10 }, 5, bounds(wallAt12())));
  assert.ok(open.has(hexKey(13, 10)) && open.has(hexKey(12, 10)), 'without walls it covers both');
  assert.ok(walled.has(hexKey(11, 10)) && walled.has(hexKey(10, 14)), 'this side is covered');
  for (const k of walled) assert.ok(Number(k.split(',')[0]) < 12, `${k} is behind or in the wall`);
  assert.ok(walled.size < open.size);
});

test('walls: a closed door is covered but stops the spread behind it; an open one lets it through', () => {
  const area: SpellArea = { shape: 'sphere', size: 20, origin: 'point' };
  const closed = keys(areaCells(area, C, { q: 10, r: 10 }, 5, bounds(wallAt12(true))));
  assert.ok(closed.has(hexKey(12, 10)), 'the door cell itself is hit');
  assert.ok(!closed.has(hexKey(13, 10)), 'nothing behind the closed door');
  const t = wallAt12(true);
  t[hexKey(12, 10)] = 'opendoor';
  const opened = keys(areaCells(area, C, { q: 10, r: 10 }, 5, bounds(t)));
  assert.ok(opened.has(hexKey(13, 10)) && opened.has(hexKey(14, 10)), 'through the open door');
});

test('walls: a cone and a line from the caster stop at the wall; a wall behind the aimed point of a self-origin shape is no problem', () => {
  const cone: SpellArea = { shape: 'cone', size: 30, origin: 'self' };
  const line: SpellArea = { shape: 'line', size: 60, width: 5, origin: 'self' };
  const t = wallAt12();
  for (const area of [cone, line]) {
    const plain = keys(areaCells(area, C, { q: 16, r: 10 }, 5, { cols: 30, rows: 30 }));
    const stopped = keys(areaCells(area, C, { q: 16, r: 10 }, 5, bounds(t)));
    assert.ok(plain.has(hexKey(14, 10)));
    assert.deepEqual(
      [...stopped].filter((k) => Number(k.split(',')[0]) >= 12),
      [],
      `${area.shape} does not pass the wall`,
    );
    assert.ok(stopped.has(hexKey(11, 10)), `${area.shape} covers the cell in front of the wall`);
  }
  // the other way: the caster stands next to the wall and aims away from it: unchanged
  const away = keys(areaCells(cone, { q: 11, r: 10 }, { q: 7, r: 10 }, 5, bounds(t)));
  assert.deepEqual([...away].sort(), [...keys(areaCells(cone, { q: 11, r: 10 }, { q: 7, r: 10 }, 5, { cols: 30, rows: 30 }))].sort());
});

test('walls: an aura around the caster is cut by walls too, and with no walls nothing changes', () => {
  const aura: SpellArea = { shape: 'emanation', size: 15, origin: 'self' };
  const near = { q: 11, r: 10 };
  const cut = keys(areaCells(aura, near, near, 5, bounds(wallAt12())));
  assert.ok(![...cut].some((k) => Number(k.split(',')[0]) >= 12));
  assert.deepEqual([...keys(areaCells(aura, C, C, 5, bounds({})))].sort(), [...keys(areaCells(aura, C, C, 5))].sort());
});
