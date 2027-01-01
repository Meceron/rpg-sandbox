// Terrain from a map picture: a first draft of the walkable area, which the DM then corrects with the brush.
// Printed dungeon maps (like the WoW book's) draw the rock as flat, saturated parchment around the stone floors, so
// "parchment" = wall; blue areas = water. Pure functions on RGBA pixels, so the same code runs in the browser and in tests.
import { cellCenterFraction, neighbors, hexKey, offsetToAxial, pictureBox, SQRT3, type PictureFrame } from './hex';
import { TERRAIN_CHARS } from './types';

export interface RgbaImage {
  data: ArrayLike<number>; // RGBA bytes, like canvas ImageData.data
  width: number;
  height: number;
}

export interface DetectOptions {
  /** Hue range (degrees) of the "rock" colour (parchment orange-brown). */
  rockHue: [number, number];
  /** Minimum saturation / brightness (0..1) for a pixel to count as rock. */
  rockSaturation: number;
  rockValue: number;
  /** A rock patch smaller than this share of the picture is a speck (a lamp, a wooden plank), not rock. */
  minRockShare: number;
  /** Share of a cell that must be rock / water for the cell to become wall / water. */
  cellShare: number;
  /** Walkable areas smaller than this many cells are cut off from everything and become wall (noise, tiny islets). */
  minWalkableCells: number;
  /**
   * A plain backdrop around the picture (transparent, white or black, connected to the picture's edge) is outside the map, so it
   * is wall too. Generated and exported maps usually have one, however the parchment is painted.
   */
  exterior: boolean;
  /** A blue patch smaller than this many cells (a rug, a puddle, a window) is floor, not water. */
  minWaterCells: number;
  /** Where the picture lies under the grid; absent = stretched over it. */
  frame?: PictureFrame;
}

export const DEFAULT_DETECT: DetectOptions = {
  rockHue: [26, 40],
  rockSaturation: 0.56,
  rockValue: 0.48,
  minRockShare: 0.0017,
  cellShare: 0.5,
  minWalkableCells: 20,
  exterior: true,
  minWaterCells: 6,
};

function hsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const mx = Math.max(rr, gg, bb);
  const d = mx - Math.min(rr, gg, bb);
  if (!d) return { h: 0, s: 0, v: mx };
  let h = mx === rr ? ((gg - bb) / d) % 6 : mx === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: d / mx, v: mx };
}

const isWater = (p: { h: number; s: number; v: number }) => p.h > 165 && p.h < 250 && p.s > 0.18 && p.v > 0.12;

/**
 * Shallow water over a visible bed: the pixels are brown, green and dark blue mixed, and only their average is water-coloured, darker
 * and colder than anything that grows (grass and leaves keep much more red than blue, or more green than both).
 */
const isShallows = (p: { h: number; s: number; v: number }) => p.h > 145 && p.h < 250 && p.s > 0.18 && p.v > 0.05 && p.v < 0.4;

/** May be the bed of a river (mud, weeds under dark water) - or a dark stone floor: only counts next to sure water, see step 3a. */
const isMurky = (p: { h: number; s: number; v: number }) => p.v > 0.05 && p.v < 0.38 && (p.s < 0.25 || (p.h > 95 && p.h < 250));

/** Rows of terrain characters (see TERRAIN_CHARS) for a cols x rows hex grid laid over the picture. */
export function detectTerrain(img: RgbaImage, cols: number, rows: number, opts: Partial<DetectOptions> = {}): string[] {
  const o = { ...DEFAULT_DETECT, ...opts };
  const { data, width: w, height: h } = img;
  const px = (x: number, y: number) => {
    const i = (Math.min(h - 1, Math.max(0, Math.floor(y))) * w + Math.min(w - 1, Math.max(0, Math.floor(x)))) * 4;
    return hsv(data[i], data[i + 1], data[i + 2]);
  };

  // 1) rock mask at reduced resolution (cheap, and it smooths the printed texture)
  const f = Math.max(1, Math.round(w / 425));
  const mw = Math.max(1, Math.floor(w / f));
  const mh = Math.max(1, Math.floor(h / f));
  const mask = new Uint8Array(mw * mh);
  for (let y = 0; y < mh; y++)
    for (let x = 0; x < mw; x++) {
      let hit = 0;
      let n = 0;
      for (let dy = 0; dy < f; dy += 2)
        for (let dx = 0; dx < f; dx += 2) {
          const p = px(x * f + dx, y * f + dy);
          n++;
          if (p.h >= o.rockHue[0] && p.h <= o.rockHue[1] && p.s >= o.rockSaturation && p.v >= o.rockValue) hit++;
        }
      mask[y * mw + x] = hit / n >= 0.7 ? 1 : 0;
    }

  // 2) keep only big rock regions (4-connected); lamps and wooden planks that look like rock are specks
  const label = new Int32Array(mw * mh).fill(-1);
  const big: boolean[] = [];
  const minArea = Math.max(4, o.minRockShare * mw * mh);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || label[i] >= 0) continue;
    const id = big.length;
    let area = 0;
    const stack = [i];
    label[i] = id;
    while (stack.length) {
      const p = stack.pop()!;
      area++;
      const x = p % mw;
      const y = (p / mw) | 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
        const q = ny * mw + nx;
        if (mask[q] && label[q] < 0) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    big.push(area >= minArea);
  }
  const isRock = (x: number, y: number) => {
    const mx = Math.min(mw - 1, Math.max(0, Math.floor(x / f)));
    const my = Math.min(mh - 1, Math.max(0, Math.floor(y / f)));
    const l = label[my * mw + mx];
    return l >= 0 && big[l];
  };

  // 2b) the backdrop around the picture: transparent / white / black pixels connected to its edge
  const backdrop = (x: number, y: number): boolean => {
    const i = (Math.min(h - 1, Math.max(0, Math.floor(y))) * w + Math.min(w - 1, Math.max(0, Math.floor(x)))) * 4;
    if (data[i + 3] < 40) return true;
    const p = hsv(data[i], data[i + 1], data[i + 2]);
    return (p.v > 0.93 && p.s < 0.08) || p.v < 0.06;
  };
  const outside = new Uint8Array(mw * mh);
  if (o.exterior) {
    const plain = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++) {
        let hit = 0;
        let n = 0;
        for (let dy = 0; dy < f; dy += 2)
          for (let dx = 0; dx < f; dx += 2) {
            n++;
            if (backdrop(x * f + dx, y * f + dy)) hit++;
          }
        plain[y * mw + x] = hit / n >= 0.7 ? 1 : 0;
      }
    const stack: number[] = [];
    const take = (x: number, y: number) => {
      const p = y * mw + x;
      if (plain[p] && !outside[p]) {
        outside[p] = 1;
        stack.push(p);
      }
    };
    for (let x = 0; x < mw; x++) {
      take(x, 0);
      take(x, mh - 1);
    }
    for (let y = 0; y < mh; y++) {
      take(0, y);
      take(mw - 1, y);
    }
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % mw;
      const y = (p / mw) | 0;
      if (x > 0) take(x - 1, y);
      if (x < mw - 1) take(x + 1, y);
      if (y > 0) take(x, y - 1);
      if (y < mh - 1) take(x, y + 1);
    }
  }
  const isOutside = (x: number, y: number) =>
    outside[Math.min(mh - 1, Math.max(0, Math.floor(y / f))) * mw + Math.min(mw - 1, Math.max(0, Math.floor(x / f)))] === 1;

  // 3) per cell: share of rock samples -> wall, share of blue samples -> water
  const hexW = (SQRT3 * (o.frame?.turned ? h : w)) / pictureBox(cols, rows, o.frame).width; // hex width in picture pixels
  /** The average colour around a point, over a good third of a hex. */
  const average = (x: number, y: number) => {
    const reach = hexW * 0.2;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++) {
        const xx = Math.min(w - 1, Math.max(0, Math.floor(x + (i * reach) / 3)));
        const yy = Math.min(h - 1, Math.max(0, Math.floor(y + (j * reach) / 3)));
        const k = (yy * w + xx) * 4;
        r += data[k];
        g += data[k + 1];
        b += data[k + 2];
      }
    return hsv(r / 49, g / 49, b / 49);
  };
  const grid: string[][] = [];
  const murky: boolean[][] = [];
  for (let row = 0; row < rows; row++) {
    const line: string[] = [];
    const dark: boolean[] = [];
    for (let col = 0; col < cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const c = cellCenterFraction(cols, rows, q, r, o.frame);
      const cx = c.x * w;
      const cy = c.y * h;
      let rock = 0;
      let water = 0;
      let mud = 0;
      let n = 0;
      for (let a = -1; a <= 1; a += 0.5)
        for (let b = -1; b <= 1; b += 0.5) {
          const x = cx + a * hexW * 0.4;
          const y = cy + b * hexW * 0.4;
          n++;
          if (isRock(x, y) || isOutside(x, y)) rock++;
          else {
            const near = average(x, y);
            if (isWater(px(x, y)) || isShallows(near)) water++;
            else if (isMurky(near)) mud++;
          }
        }
      line.push(rock / n >= o.cellShare ? TERRAIN_CHARS.wall : water / n >= o.cellShare ? TERRAIN_CHARS.water : TERRAIN_CHARS.floor);
      dark.push(line[col] === TERRAIN_CHARS.floor && (water + mud) / n >= 0.7);
    }
    grid.push(line);
    murky.push(dark);
  }

  // 3a) the murky cells that lie against sure water are water too, if they are the smaller part of the patch: a pool in a dark stone
  // hall touches murky cells as well, but there the whole floor is one
  {
    const seenPatch = new Set<string>();
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const start = offsetToAxial(col, row);
        if (grid[row][col] !== TERRAIN_CHARS.water || seenPatch.has(hexKey(start.q, start.r))) continue;
        const mud: { col: number; row: number }[] = [];
        let sure = 1;
        const stack = [start];
        seenPatch.add(hexKey(start.q, start.r));
        while (stack.length) {
          const cur = stack.pop()!;
          for (const nb of neighbors(cur)) {
            const k = hexKey(nb.q, nb.r);
            const row2 = nb.r;
            const col2 = nb.q + (nb.r - (nb.r & 1)) / 2;
            if (seenPatch.has(k) || col2 < 0 || col2 >= cols || row2 < 0 || row2 >= rows) continue;
            if (grid[row2][col2] === TERRAIN_CHARS.water) sure++;
            else if (murky[row2][col2]) mud.push({ col: col2, row: row2 });
            else continue;
            seenPatch.add(k);
            stack.push(nb);
          }
        }
        if (mud.length < sure / 2) for (const c of mud) grid[c.row][c.col] = TERRAIN_CHARS.water;
      }
  }

  // 3b) a blue patch of a few cells is a rug or a puddle: floor
  {
    const seenWater = new Set<string>();
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const start = offsetToAxial(col, row);
        if (grid[row][col] !== TERRAIN_CHARS.water || seenWater.has(hexKey(start.q, start.r))) continue;
        const cells = [{ col, row }];
        const stack = [start];
        seenWater.add(hexKey(start.q, start.r));
        while (stack.length) {
          const cur = stack.pop()!;
          for (const nb of neighbors(cur)) {
            const k = hexKey(nb.q, nb.r);
            const row2 = nb.r;
            const col2 = nb.q + (nb.r - (nb.r & 1)) / 2;
            if (seenWater.has(k) || col2 < 0 || col2 >= cols || row2 < 0 || row2 >= rows || grid[row2][col2] !== TERRAIN_CHARS.water) continue;
            seenWater.add(k);
            cells.push({ col: col2, row: row2 });
            stack.push(nb);
          }
        }
        if (cells.length < o.minWaterCells) for (const c of cells) grid[c.row][c.col] = TERRAIN_CHARS.floor;
      }
  }

  // 4) walkable islets that connect to nothing big are noise: make them wall
  const wall = TERRAIN_CHARS.wall;
  const seen = new Set<string>();
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const start = offsetToAxial(col, row);
      if (grid[row][col] === wall || seen.has(hexKey(start.q, start.r))) continue;
      const cells = [{ col, row }];
      const stack = [start];
      seen.add(hexKey(start.q, start.r));
      while (stack.length) {
        const cur = stack.pop()!;
        for (const nb of neighbors(cur)) {
          const k = hexKey(nb.q, nb.r);
          if (seen.has(k)) continue;
          const row2 = nb.r;
          const col2 = nb.q + (nb.r - (nb.r & 1)) / 2;
          if (col2 < 0 || col2 >= cols || row2 < 0 || row2 >= rows || grid[row2][col2] === wall) continue;
          seen.add(k);
          cells.push({ col: col2, row: row2 });
          stack.push(nb);
        }
      }
      if (cells.length < o.minWalkableCells) for (const cell of cells) grid[cell.row][cell.col] = wall;
    }

  return grid.map((l) => l.join(''));
}
