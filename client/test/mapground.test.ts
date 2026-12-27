import { expect, test } from 'vitest';
import { joinBlocks, sortCells, type GroundCell } from '../src/mapGround';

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
