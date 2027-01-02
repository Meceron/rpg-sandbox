// The geometry of the isometric view, without drawing: walls or trees, high or low walls, roofs, what a player may know.
import { expect, test } from 'vitest';
import type { BuiltPart } from '@rpg/shared';
import { entered, readPlan, roofs, SIDES, wallPieces, wildCells } from '../src/iso/isoPlan';

const TERRAIN = ['#.......', '.#####..', '.#...#..', '.#...+..', '.##+##..', '.......,'];
const HOUSE: BuiltPart = { kind: 'house', n: 1, col: 1, row: 1, w: 5, h: 4 };
const plan = (more: object = {}) => readPlan({ cols: 8, rows: 6, terrain: TERRAIN, built: [HOUSE], fog: null, ...more });
const none = new Set<number>();

test('the wall of a house is no tree', () => {
  expect(wildCells(plan(), '#')).toEqual([[0, 0]]);
  expect(wildCells(plan(), ',')).toEqual([[7, 5]]);
  expect(plan().wall(1, 1)).toBe('wall');
  expect(plan().wall(3, 4)).toBe('door');
  expect(plan().wall(0, 0)).toBeNull();
});

test('under its roof a house has whole walls on all four sides, with the doors in them', () => {
  const list = wallPieces(plan(), 'sw', none);
  expect(list.every((w) => !w.low)).toBe(true);
  expect(list.filter((w) => w.what === 'door')).toHaveLength(2);
  // north and west whole, east and south in two pieces around the door
  expect(list.filter((w) => w.what === 'wall')).toHaveLength(6);
  expect(roofs(plan(), none)).toMatchObject([{ along: 'x', gable: [true, true], main: true }]);
});

test('without the roof only the two far walls stay high, whichever corner it is seen from', () => {
  const bare = new Set([1]);
  expect(roofs(plan(), bare)).toEqual([]);
  const far = { sw: ['n', 'e'], se: ['n', 'w'], ne: ['s', 'w'], nw: ['s', 'e'] };
  for (const { id } of SIDES) {
    const high = wallPieces(plan(), id, bare).filter((w) => !w.low);
    const sides = new Set(high.map((w) => (w.along === 'x' ? (w.out[0] ? 'n' : 's') : w.out[0] ? 'w' : 'e')));
    expect([...sides].sort()).toEqual([...far[id]].sort());
  }
});

test('a wing runs into the roof of the main block, and has a gable only at its free end', () => {
  const wing: BuiltPart = { kind: 'house', n: 1, col: 1, row: 5, w: 4, h: 4 };
  const main: BuiltPart = { kind: 'house', n: 1, col: 1, row: 1, w: 9, h: 4 };
  const list = roofs(readPlan({ cols: 12, rows: 12, terrain: [], built: [main, wing], fog: null }), none);
  expect(list[0]).toMatchObject({ along: 'x', main: true });
  expect(list[1]).toMatchObject({ along: 'z', main: false, gable: [false, true] });
  expect(list[1].z0).toBeGreaterThan(list[0].z0);
  expect(list[1].z0).toBeLessThan(list[0].z1);
  expect(list[1].rise).toBeLessThan(list[0].rise);
});

test('the roof of a house with somebody in it is off; standing before it does nothing', () => {
  expect([...entered(plan(), [{ col: 3, row: 2 }])]).toEqual([1]);
  expect([...entered(plan(), [{ col: 7, row: 2 }])]).toEqual([]);
  expect([...entered(plan({ built: [{ ...HOUSE, open: true }] }), [{ col: 3, row: 2 }])]).toEqual([]);
});

test('what a player has not seen of a house is closed by a wall, and tells of no door', () => {
  const fog = ['', '', '.22', '', '', ''].map((l) => l.replace('.', '0'));
  const known = plan({ terrain: ['', '', '.#'], fog });
  expect(known.wall(5, 3)).toBe('wall'); // a door in truth: the server does not tell, neither does the picture
  expect(known.wall(3, 3)).toBeNull();
  expect(wallPieces(known, 'sw', none).every((w) => w.what === 'wall')).toBe(true);
});
