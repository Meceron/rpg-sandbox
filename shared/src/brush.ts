// Terrain brushes beyond the single cell: a straight line, a rectangle, and a bucket fill on the hex grid.
import { type Hex, axialToOffset, hexKey, inBounds, neighbors, offsetToAxial } from './hex';
import { hexLine } from './vision';

export type BrushShape = 'free' | 'line' | 'rect' | 'fill';

export const BRUSH_SHAPES: Record<BrushShape, { label: string; hint: string }> = {
  free: { label: '✏ Szabad', hint: 'Húzással mezőnként festesz.' },
  line: { label: '╱ Vonal', hint: 'Húzd egyenesen: a kezdő és a végpont közti mezők (falak, folyosók).' },
  rect: { label: '▭ Téglalap', hint: 'Húzd át: a téglalap minden mezője (padló, víz).' },
  fill: { label: '🪣 Kitöltés', hint: 'Kattints: az összefüggő, azonos terepű terület átfestődik.' },
};

/** The cells on the straight line between two cells (both ends included), inside the grid. */
export function lineCells(a: Hex, b: Hex, cols: number, rows: number): Hex[] {
  return hexLine(a, b).filter((h) => inBounds(cols, rows, h.q, h.r));
}

/** The cells of the rectangle between two cells, as the grid is seen on screen (a range of columns and rows), inside the grid. */
export function rectCells(a: Hex, b: Hex, cols: number, rows: number): Hex[] {
  const oa = axialToOffset(a.q, a.r);
  const ob = axialToOffset(b.q, b.r);
  const out: Hex[] = [];
  for (let row = Math.min(oa.row, ob.row); row <= Math.max(oa.row, ob.row); row++)
    for (let col = Math.min(oa.col, ob.col); col <= Math.max(oa.col, ob.col); col++) {
      const h = offsetToAxial(col, row);
      if (inBounds(cols, rows, h.q, h.r)) out.push(h);
    }
  return out;
}

/** The connected area (6-neighbour) around `start` whose cells all have the same terrain as the start (`terrainOf` tells it), inside the grid. */
export function fillCells(start: Hex, cols: number, rows: number, terrainOf: (q: number, r: number) => string, limit = 30000): Hex[] {
  if (!inBounds(cols, rows, start.q, start.r)) return [];
  const want = terrainOf(start.q, start.r);
  const seen = new Set<string>([hexKey(start.q, start.r)]);
  const out: Hex[] = [];
  const stack: Hex[] = [start];
  while (stack.length && out.length < limit) {
    const cur = stack.pop()!;
    out.push(cur);
    for (const n of neighbors(cur)) {
      const k = hexKey(n.q, n.r);
      if (seen.has(k) || !inBounds(cols, rows, n.q, n.r) || terrainOf(n.q, n.r) !== want) continue;
      seen.add(k);
      stack.push(n);
    }
  }
  return out;
}
