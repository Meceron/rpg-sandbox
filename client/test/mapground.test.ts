import { expect, test } from 'vitest';
import { hexCorners, hexToPixel, offsetToAxial } from '@rpg/shared';
import { aroundGrid, beyondInks, joinBlocks, sortCells, type GroundCell } from '../src/mapGround';

const cell = (col: number, row: number): GroundCell => ({
  col,
  row,
  key: `${col},${row}`,
  x: col * 10,
  y: row * 10,
  seg: `[${col},${row}]`,
  fseg: `(${col},${row})`,
});
const cells = Array.from({ length: 40 * 20 }, (_, i) => cell(i % 40, Math.floor(i / 40)));
test('cells are sorted into blocks, each cell once, those without an ink left out', () => {
  const blocks = sortCells(cells, (c) => (c.col === 0 ? null : c.row === 0 ? 'wall' : 'floor'), 'seg', 5);
  expect(blocks).toHaveLength(3 * 2);
  const all = blocks.flatMap((b) => [...b.parts.values()]).join('');
  for (const c of cells) expect(all.split(c.seg)).toHaveLength(c.col === 0 ? 1 : 2);
  expect(blocks[0].parts.get('wall')).toBe(Array.from({ length: 15 }, (_, i) => `[${i + 1},0]`).join(''));
  expect(blocks[0]).toMatchObject({ x: 5, y: -5, w: 150, h: 160 }); // the block's cells with their edges
});

test('the fog is one outline per ink, so no line of the ground shows between two blocks', () => {
  const fog = joinBlocks(sortCells(cells, (c) => (c.row === 0 ? 'fog-seen' : 'fog-hidden'), 'fseg', 6));
  expect([...fog.keys()].sort()).toEqual(['fog-hidden', 'fog-seen']);
  for (const c of cells) expect(fog.get(c.row === 0 ? 'fog-seen' : 'fog-hidden')!.split(c.fseg)).toHaveLength(2);
});

test('the edge of the picture outside the cells is covered for who sees the fog: no cell is, and every spot beyond them', () => {
  for (const [cols, rows] of [
    [5, 4],
    [4, 5],
    [1, 1],
  ]) {
    const size = 10;
    const at = { x: -40, y: -40, w: 200, h: 180 };
    const rings = aroundGrid(cols, rows, size, at)
      .split('Z')
      .filter(Boolean)
      .map((ring) =>
        ring
          .slice(1)
          .split('L')
          .map((p) => p.split(',').map(Number)),
      );
    /** The non-zero rule: how many times the outlines go around the point. */
    const winding = (x: number, y: number, outlines: number[][][]) =>
      outlines.reduce(
        (sum, ring) =>
          sum +
          ring.reduce((n, [x0, y0], i) => {
            const [x1, y1] = ring[(i + 1) % ring.length];
            if (y0 <= y === y1 <= y || x >= x0 + ((y - y0) / (y1 - y0)) * (x1 - x0)) return n;
            return n + (y1 > y0 ? 1 : -1);
          }, 0),
        0,
      );
    const centres = Array.from({ length: cols * rows }, (_, i) => offsetToAxial(i % cols, Math.floor(i / cols))).map((c) => hexToPixel(c.q, c.r, size));
    const cellRings = centres.map((c) =>
      hexCorners(c.x, c.y, size)
        .split(' ')
        .map((p) => p.split(',').map(Number)),
    );
    for (let x = -38.3; x < 158; x += 3.1)
      for (let y = -38.7; y < 138; y += 2.9) {
        const onCell = cellRings.some((ring) => winding(x, y, [ring]) !== 0);
        expect([x, y, winding(x, y, rings) !== 0]).toEqual([x, y, !onCell]);
      }
    // turned the same way as the cells, else the two would leave a line where they overlap
    expect(Math.sign(winding(-39, -39, rings))).toBe(Math.sign(winding(centres[0].x, centres[0].y, [cellRings[0]])));
  }
});

test('beyond the cells the picture is as dark as an unlit, unexplored cell', () => {
  expect(beyondInks('dark', true, true)).toEqual(['dark-0', 'fog-hidden']);
  expect(beyondInks('dim', false, true)).toEqual(['dark-2']);
  expect(beyondInks(undefined, true, true)).toEqual(['fog-hidden']);
  expect(beyondInks('dark', true, false)).toEqual(['fog-hidden']); // (the players' fog is black by itself)
  expect(beyondInks(undefined, false, true)).toEqual([]);
});
