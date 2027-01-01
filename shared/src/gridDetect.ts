// The hex grid drawn on a map picture: its size and place, so the game's own grid can lie exactly on it.
// Map makers draw it as thin, faint lines over busy textures, so no single line can be trusted. What gives it away is that it repeats:
// the picture is folded onto one cell of a guessed size (every cell laid over the others), where the texture averages out and the
// lines add up; the guess whose folded cell looks most like a hexagon wins. Pure functions on RGBA pixels (browser and tests).
import { GRID_LIMITS, SQRT3, type PictureFrame } from './hex';
import type { RgbaImage } from './terrainDetect';

export interface HexGridFound {
  /** Distance of two neighbouring hex centres, in pixels of the picture. */
  size: number;
  /** true = the hexes stand on an edge ("flat-top"): the picture lies turned under the game's grid (PictureFrame.turned). */
  flat: boolean;
  /** The centre of one of the hexes, in pixels of the picture. */
  x: number;
  y: number;
  /** How clearly the hexagon stands out of the folded picture (standard deviations). */
  clarity: number;
}

/** The picture is examined at about this many pixels on its longer side. */
const WORK = 1200;
/** Hexes smaller than this (in examined pixels) have lines too close to tell apart. */
const MIN_SIZE = 16;
/** A picture has at least this many hexes on its shorter side; fewer do not repeat enough to be sure. */
const MIN_CELLS = 5;
/** Below this the "hexagon" is a chance alignment of the texture. */
const MIN_CLARITY = 7;
/** Each of the three directions of the edges must carry at least this share of the average: a square grid has only some of them. */
const MIN_EDGE = 0.4;

/** The most one direction can add when the sizes are compared (in standard deviations). */
const BEAT_CAP = 8;

interface Lines {
  data: Float32Array;
  w: number;
  h: number;
}

/** Box blur, both directions (edges repeat the last pixel). */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (from: Float32Array, n: number, step: number, count: number, next: number): Float32Array => {
    const out = new Float32Array(from.length);
    for (let l = 0; l < count; l++) {
      const o = l * next;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[o + Math.min(n - 1, Math.max(0, i)) * step];
      for (let i = 0; i < n; i++) {
        out[o + i * step] = sum / (2 * r + 1);
        sum += from[o + Math.min(n - 1, i + r + 1) * step] - from[o + Math.max(0, i - r) * step];
      }
    }
    return out;
  };
  return pass(pass(src, w, 1, h, w), h, w, w, 1);
}

/** How much darker (sign 1) or lighter (-1) each point is than its surroundings, compared with how busy the picture is there. */
function thinLines(img: RgbaImage, sign: number): Lines & { scale: number } {
  const { data, width, height } = img;
  const scale = Math.max(1, Math.max(width, height) / WORK);
  // the lines are found at up to twice the examined size (a line may be one pixel thin), then averaged down
  const fine = Math.max(1, scale / 2);
  const fw = Math.floor(width / fine);
  const fh = Math.floor(height / fine);
  const grey = new Float32Array(fw * fh);
  for (let y = 0; y < fh; y++) {
    const y0 = Math.floor(y * fine);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fine));
    for (let x = 0; x < fw; x++) {
      const x0 = Math.floor(x * fine);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fine));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * width + xx) * 4;
          sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
        }
      grey[y * fw + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  const around = blur(grey, fw, fh, 4);
  const dev = new Float32Array(grey.length);
  for (let i = 0; i < grey.length; i++) dev[i] = Math.abs(grey[i] - around[i]);
  const busy = blur(dev, fw, fh, 6);
  const step = scale / fine;
  const w = Math.floor(fw / step);
  const h = Math.floor(fh / step);
  const out = new Float32Array(w * h);
  let mean = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let yy = Math.floor(y * step); yy < Math.floor((y + 1) * step); yy++)
        for (let xx = Math.floor(x * step); xx < Math.floor((x + 1) * step); xx++) {
          const i = yy * fw + xx;
          sum += Math.min(1.5, Math.max(-1, (sign * (around[i] - grey[i])) / (busy[i] + 3)));
          n++;
        }
      out[y * w + x] = sum / n;
      mean += sum / n;
    }
  mean /= out.length;
  for (let i = 0; i < out.length; i++) out[i] -= mean;
  return { data: out, w, h, scale };
}

interface Fit {
  score: number;
  clarity: number;
  x: number;
  y: number;
}

/**
 * Fold the lines onto the repeating rectangle of a hex grid (two hexes: size x size * sqrt 3) and look for the hexagon in it.
 */
function fit(l: Lines, size: number, flat: boolean): Fit {
  const pw = flat ? size * SQRT3 : size; // the repeating rectangle, in pixels
  const ph = flat ? size : size * SQRT3;
  const bw = Math.max(8, Math.round(pw));
  const bh = Math.max(8, Math.round(ph));
  const sum = new Float32Array(bw * bh);
  const count = new Uint32Array(bw * bh);
  const binX = new Int32Array(l.w);
  for (let x = 0; x < l.w; x++) binX[x] = Math.min(bw - 1, Math.floor((((x + 0.5) % pw) / pw) * bw));
  for (let y = 0; y < l.h; y++) {
    const row = Math.min(bh - 1, Math.floor((((y + 0.5) % ph) / ph) * bh)) * bw;
    const src = y * l.w;
    for (let x = 0; x < l.w; x++) {
      const b = row + binX[x];
      sum[b] += l.data[src + x];
      count[b]++;
    }
  }
  // the two hexes of the rectangle lie half a rectangle apart: laid over each other, one hexagon is left to look for
  const cell = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const a = y * bw + x;
      const b = ((y + (bh >> 1)) % bh) * bw + ((x + (bw >> 1)) % bw);
      const n = count[a] + count[b];
      cell[a] = n ? (sum[a] + sum[b]) / n : 0;
    }
  // points of three neighbouring edges, one of each direction (the other three belong to the neighbours)
  const R = size / SQRT3;
  const corner = (i: number) => {
    const a = ((i * 60 + (flat ? 0 : 30)) * Math.PI) / 180;
    return [Math.cos(a) * R, Math.sin(a) * R];
  };
  const n = Math.max(6, Math.round(R * 0.7));
  const edges = [0, 1, 2].map((e) => {
    const [ax, ay] = corner(e);
    const [bx, by] = corner(e + 1);
    return Array.from({ length: n }, (_, k) => {
      const t = (k + 0.5) / n;
      return [(Math.round(((ax + (bx - ax) * t) / pw) * bw) + 2 * bw) % bw, (Math.round(((ay + (by - ay) * t) / ph) * bh) + 2 * bh) % bh];
    });
  });
  let best = -Infinity;
  let at = 0;
  let total = 0;
  let squares = 0;
  // (the lower half repeats the upper one)
  const half = bh >> 1;
  for (let y = 0; y < half; y++)
    for (let x = 0; x < bw; x++) {
      let all = 0;
      let least = Infinity;
      for (const edge of edges) {
        let s = 0;
        for (const p of edge) {
          let px = x + p[0];
          let py = y + p[1];
          if (px >= bw) px -= bw;
          if (py >= bh) py -= bh;
          s += cell[py * bw + px];
        }
        all += s;
        if (s < least) least = s;
      }
      total += all;
      squares += all * all;
      if (all > best && least >= (all / 3) * MIN_EDGE) {
        best = all;
        at = y * bw + x;
      }
    }
  if (best <= 0) return { score: 0, clarity: 0, x: 0, y: 0 };
  const cells = bw * half;
  const mean = total / cells;
  const spread = Math.sqrt(Math.max(1e-12, squares / cells - mean * mean));
  return {
    score: best / (3 * n),
    clarity: (best - mean) / spread,
    x: (((at % bw) + 0.5) / bw) * pw,
    y: ((Math.floor(at / bw) + 0.5) / bh) * ph,
  };
}

/** The lines added up along one direction: how much of them lies at each distance from the corner, measured across that direction. */
function across(l: Lines, degrees: number): Float32Array {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  const shift = Math.max(0, -cos * l.w); // so that no distance is negative (sin never is here)
  const length = Math.ceil(Math.abs(cos) * l.w + sin * l.h) + 2;
  const sum = new Float32Array(length);
  const count = new Float32Array(length);
  for (let y = 0; y < l.h; y++) {
    const from = shift + y * sin;
    const src = y * l.w;
    for (let x = 0; x < l.w; x++) {
      const t = from + x * cos;
      const i = Math.floor(t);
      const part = t - i;
      const v = l.data[src + x];
      sum[i] += v * (1 - part);
      sum[i + 1] += v * part;
      count[i] += 1 - part;
      count[i + 1] += part;
    }
  }
  // a distance only a corner of the picture reaches says little: the weight grows with the length of the line inside the picture
  const full = Math.min(l.w, l.h);
  return sum.map((v, i) => (count[i] < 1 ? 0 : (v / count[i]) * Math.sqrt(Math.min(1, count[i] / full))));
}

/** How clearly something repeats at every `period` (standard deviations of the strongest place in the folded line). */
function beat(line: Float32Array, period: number): number {
  const bins = Math.max(6, Math.round(period));
  const sum = new Float32Array(bins);
  const count = new Uint32Array(bins);
  let squares = 0;
  let total = 0;
  for (let i = 0; i < line.length; i++) {
    const b = Math.min(bins - 1, Math.floor(((i % period) / period) * bins));
    sum[b] += line[i];
    count[b]++;
    total += line[i];
    squares += line[i] * line[i];
  }
  const mean = total / line.length;
  const spread = Math.sqrt(Math.max(1e-12, squares / line.length - mean * mean));
  let best = 0;
  for (let b = 0; b < bins; b++) if (count[b]) best = Math.max(best, ((sum[b] / count[b] - mean) / spread) * Math.sqrt(count[b]));
  return best;
}

function search(l: Lines): { size: number; flat: boolean; fit: Fit } | null {
  const max = Math.min(l.w, l.h) / MIN_CELLS;
  const side = Math.max(l.w, l.h);
  // 1) every size, quickly: the edges of a hex grid lie on three sets of parallel lines, half a hex apart. Planks or tiles may beat
  // louder than the grid, but in one or two directions: no direction counts for more than BEAT_CAP.
  const found: { size: number; flat: boolean; score: number }[] = [];
  for (const flat of [false, true]) {
    const lines = (flat ? [30, 90, 150] : [0, 60, 120]).map((d) => across(l, d));
    const scores: { size: number; flat: boolean; score: number }[] = [];
    for (let size = MIN_SIZE; size <= max; size *= 1 + 1 / side) {
      let score = 0;
      for (const line of lines) score += Math.min(BEAT_CAP, beat(line, size / 2));
      scores.push({ size, flat, score });
    }
    found.push(...scores.filter((s, i) => s.score >= (scores[i - 1]?.score ?? 0) && s.score > (scores[i + 1]?.score ?? 0)));
  }
  // 2) the promising sizes: is there a hexagon in the folded picture? 3) The best ones step by step finer.
  const seen = found
    .sort((a, b) => b.score - a.score)
    .slice(0, 16)
    .map((c) => ({ size: c.size, flat: c.flat, fit: fit(l, c.size, c.flat) }))
    .sort((a, b) => b.fit.clarity - a.fit.clarity)
    .slice(0, 2);
  for (const here of seen) {
    for (let step = 0.8 / side; step > 0.08 / side; step /= 2) {
      const middle = here.size;
      for (const k of [-2, -1, 1, 2]) {
        const size = middle * (1 + k * step);
        const f = fit(l, size, here.flat);
        if (f.score > here.fit.score) {
          here.size = size;
          here.fit = f;
        }
      }
    }
  }
  return seen.sort((a, b) => b.fit.clarity - a.fit.clarity)[0] ?? null;
}

/** The hex grid drawn on a picture, or null when there is none to be seen. */
export function detectHexGrid(img: RgbaImage): HexGridFound | null {
  // dark lines first (the usual), light ones when there are none
  for (const sign of [1, -1]) {
    const l = thinLines(img, sign);
    if (Math.min(l.w, l.h) < MIN_SIZE * MIN_CELLS) return null;
    const b = search(l);
    if (b && b.fit.clarity >= MIN_CLARITY) return { size: b.size * l.scale, flat: b.flat, x: b.fit.x * l.scale, y: b.fit.y * l.scale, clarity: b.fit.clarity };
  }
  return null;
}

/**
 * The game's grid that lies on a drawn one: its columns and rows, and where the picture goes under it. Null when the grid can not be
 * followed (more cells than a battle map may have, or too few).
 */
export function gridOnPicture(found: HexGridFound, width: number, height: number): { cols: number; rows: number; frame: PictureFrame } | null {
  if (found.flat) {
    // turned a quarter to the left the same hexes stand on a corner
    const on = gridOnPicture({ ...found, flat: false, x: found.y, y: width - found.x }, height, width);
    return on && { ...on, frame: { ...on.frame, turned: true } };
  }
  const { size } = found;
  const R = size / SQRT3;
  const sliver = size * 0.06; // a cell that shows less than this of itself at the edge is not worth a column
  // the first row whose centre is on the picture or not far above it, and its first hex from the left
  const up = Math.floor((found.y + R / 2) / (1.5 * R));
  const y = found.y - up * 1.5 * R;
  const shifted = found.x + (up & 1 ? size / 2 : 0);
  const from = -size / 2 + sliver;
  const x = shifted - Math.floor((shifted - from) / size) * size;
  const cols = Math.ceil((width - sliver - x) / size);
  const rows = Math.ceil((height + R / 2 - y) / (1.5 * R));
  if (cols < GRID_LIMITS.minCols || rows < GRID_LIMITS.minRows || cols > GRID_LIMITS.maxCols || rows > GRID_LIMITS.maxRows) return null;
  return { cols, rows, frame: { x: -x / R, y: -y / R, w: width / R, h: height / R } };
}
