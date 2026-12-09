// The one painter of generated maps. It draws the terrain rows of ANY biome, so all maps share one hand: light from the
// north-west, the same soft shading, outlines, shadows and sprite scale. A biome only supplies palette and sprite kinds
// (see biomes.ts). No DOM, no dependencies: it fills an RGBA pixel buffer, which the browser turns into a picture
// (canvas) and the tests read directly.
import { SQRT3, gridBox } from '../hex';
import { BIOMES, FOREST, type BiomeDef, type RGB, type Scatter } from './biomes';
import { fbm, hash2, seedOf, valueNoise } from './noise';

export interface RenderOptions {
  biome: BiomeDef | string;
  /** Any number or text (the seed of the layout is a good choice: the picture then repeats too). */
  seed: number | string;
  /** Hex size, centre to corner, in picture pixels. 8 = a small preview, 26 = the playing picture. */
  hexPx: number;
  /** Size of the trees / rocks (walls): 1 = normal, 0.5..1.6. Smaller ones come several to a cell, bigger ones may overhang the next cell. */
  treeScale?: number;
  /** The decoration layer (flowers, fallen trees, bones ...): 0 = off, 1 = normal, up to 2 = twice as many. */
  decor?: number;
}

export interface RenderedMap {
  width: number;
  height: number;
  /** RGBA, row after row. */
  data: Uint8ClampedArray;
}

// terrain classes of the pixel map
const FLOOR = 0;
const WALL = 1;
const WATER = 2;
const DIFF = 3;
const classOf = (ch: string): number => (ch === '#' ? WALL : ch === '~' ? WATER : ch === ',' ? DIFF : FLOOR);

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

/** Distance (in pixels) of every pixel to the nearest "edge" pixel (a chamfer transform: two sweeps). */
function distanceField(w: number, h: number, isEdge: (i: number, right: number, down: number) => boolean): Float32Array {
  const d = new Float32Array(w * h).fill(1e9);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (isEdge(i, x + 1 < w ? i + 1 : i, y + 1 < h ? i + w : i)) d[i] = 0;
    }
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1);
        if (x > 0) v = Math.min(v, d[i - w - 1] + D);
        if (x + 1 < w) v = Math.min(v, d[i - w + 1] + D);
      }
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (x + 1 < w) v = Math.min(v, d[i + 1] + 1);
      if (y + 1 < h) {
        v = Math.min(v, d[i + w] + 1);
        if (x + 1 < w) v = Math.min(v, d[i + w + 1] + D);
        if (x > 0) v = Math.min(v, d[i + w - 1] + D);
      }
      d[i] = v;
    }
  return d;
}

/** Soft-edged shapes painted over the background. Everything is lit from the north-west. */
class Paint {
  constructor(
    readonly w: number,
    readonly h: number,
    readonly data: Uint8ClampedArray,
  ) {}

  private blend(x: number, y: number, c: RGB, a: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    d[i] += (c[0] - d[i]) * a;
    d[i + 1] += (c[1] - d[i + 1]) * a;
    d[i + 2] += (c[2] - d[i + 2]) * a;
  }

  /** A flat disc (anti-aliased). */
  disc(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const cov = clamp01(r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
        if (cov > 0) this.blend(x, y, c, cov * alpha);
      }
  }

  /** A lit ball: dark side to the south-east, light to the north-west, a darker rim. */
  ball(cx: number, cy: number, r: number, dark: RGB, light: RGB, alpha = 1): void {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const dx = (x + 0.5 - cx) / r;
        const dy = (y + 0.5 - cy) / r;
        const dist = Math.hypot(dx, dy);
        const cov = clamp01((1 - dist) * r + 0.5);
        if (cov <= 0) continue;
        const lit = clamp01(0.45 + 0.42 * (-0.6 * dx - 0.8 * dy) + 0.2 * Math.sqrt(Math.max(0, 1 - dist * dist)) - 0.22 * dist * dist * dist);
        const c = mix(dark, light, lit);
        this.blend(x, y, c, cov * alpha);
      }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, alpha = 1): void {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
        const cov = clamp01((1 - d) * Math.min(rx, ry) + 0.5);
        if (cov > 0) this.blend(x, y, c, cov * alpha);
      }
  }

  /** A line of round dots; the width tapers from `w0` to `w1`. */
  stroke(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, c: RGB, alpha = 1): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      this.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, (w0 + (w1 - w0) * t) / 2, c, alpha);
    }
  }
}

export function renderMap(terrain: string[], cols: number, rows: number, opts: RenderOptions): RenderedMap {
  const biome = typeof opts.biome === 'string' ? (BIOMES.find((b) => b.id === opts.biome) ?? FOREST) : opts.biome;
  const st = biome.style;
  const seed = seedOf(opts.seed);
  const box = gridBox(cols, rows);
  const S = Math.max(4, opts.hexPx);
  const W = Math.max(16, Math.round(box.width * S));
  const H = Math.max(16, Math.round(box.height * S));
  const sx = W / box.width;
  const sy = H / box.height;

  // ---- 1. which terrain lies under every pixel (the lookup is warped by noise, so the borders are organic, not hexagonal)
  const cellClass = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cellClass[r * cols + c] = classOf(terrain[r]?.[c] ?? '.');

  const STEP = 4;
  const gw = Math.ceil(W / STEP) + 2;
  const gh = Math.ceil(H / STEP) + 2;
  const warpX = new Float32Array(gw * gh);
  const warpY = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      const ux = box.minX + (gx * STEP) / sx;
      const uy = box.minY + (gy * STEP) / sy;
      warpX[gy * gw + gx] = (fbm(ux * 0.9, uy * 0.9, seed + 1, 3) - 0.5) * 0.95;
      warpY[gy * gw + gx] = (fbm(ux * 0.9 + 17.3, uy * 0.9 + 9.1, seed + 2, 3) - 0.5) * 0.95;
    }

  const cls = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const gy = y / STEP;
    const gy0 = Math.floor(gy);
    const fy = gy - gy0;
    for (let x = 0; x < W; x++) {
      const gx = x / STEP;
      const gx0 = Math.floor(gx);
      const fx = gx - gx0;
      const a = gy0 * gw + gx0;
      const wx = (warpX[a] * (1 - fx) + warpX[a + 1] * fx) * (1 - fy) + (warpX[a + gw] * (1 - fx) + warpX[a + gw + 1] * fx) * fy;
      const wy = (warpY[a] * (1 - fx) + warpY[a + 1] * fx) * (1 - fy) + (warpY[a + gw] * (1 - fx) + warpY[a + gw + 1] * fx) * fy;
      const ux = box.minX + (x + 0.5) / sx + wx;
      const uy = box.minY + (y + 0.5) / sy + wy;
      // pixel -> hex (size 1, pointy top), cube rounding
      const q = (SQRT3 / 3) * ux - uy / 3;
      const rr = (2 / 3) * uy;
      const cx = q;
      const cz = rr;
      const cy = -cx - cz;
      let rx = Math.round(cx);
      const ry = Math.round(cy);
      let rz = Math.round(cz);
      const dx = Math.abs(rx - cx);
      const dy = Math.abs(ry - cy);
      const dz = Math.abs(rz - cz);
      if (dx > dy && dx > dz) rx = -ry - rz;
      else if (dy > dz) {
        /* ry is recomputed from rx and rz */
      } else rz = -rx - ry;
      let col = rx + (rz - (rz & 1)) / 2;
      let row = rz;
      col = col < 0 ? 0 : col >= cols ? cols - 1 : col;
      row = row < 0 ? 0 : row >= rows ? rows - 1 : row;
      cls[y * W + x] = cellClass[row * cols + col];
    }
  }

  // ---- 2. distances to the borders: to any other terrain (outlines, shade) and to the shore (water depth, foam)
  const dEdge = distanceField(W, H, (i, right, down) => cls[i] !== cls[right] || cls[i] !== cls[down]);
  const dShore = distanceField(W, H, (i, right, down) => (cls[i] === WATER) !== (cls[right] === WATER) || (cls[i] === WATER) !== (cls[down] === WATER));

  // ---- 3. the ground: texture, water depth, soft shade along every border
  const data = new Uint8ClampedArray(W * H * 4);
  const [g0, g1] = st.ground;
  const shallow = st.water.shallow;
  const deep = st.water.deep;
  const foam = st.water.foam;
  const aoReach = 0.42 * S;
  const depthReach = 0.95 * S;
  const foamReach = 0.2 * S;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const ux = box.minX + (x + 0.5) / sx;
      const uy = box.minY + (y + 0.5) / sy;
      const c = cls[i];
      const n1 = fbm(ux * 1.1, uy * 1.1, seed + 3, 3);
      const n2 = valueNoise(ux * 4.2, uy * 4.2, seed + 4);
      const grain = (hash2(x, y, seed + 5) - 0.5) * 7;
      let r: number;
      let g: number;
      let b: number;
      let shade = 1;
      if (c === WATER) {
        const depth = Math.pow(clamp01(dShore[i] / depthReach), 0.8);
        const ripple = valueNoise(ux * 2.4, uy * 7.5, seed + 6);
        const light = ripple > 0.64 ? (ripple - 0.64) * 70 : 0;
        r = shallow[0] + (deep[0] - shallow[0]) * depth + light + grain * 0.5;
        g = shallow[1] + (deep[1] - shallow[1]) * depth + light + grain * 0.5;
        b = shallow[2] + (deep[2] - shallow[2]) * depth + light + grain * 0.5;
        const f = clamp01(1 - dShore[i] / foamReach) * (0.35 + 0.65 * n2);
        r += (foam[0] - r) * f * 0.7;
        g += (foam[1] - g) * f * 0.7;
        b += (foam[2] - b) * f * 0.7;
      } else if (c === WALL) {
        const k = 0.85 + 0.3 * n2;
        r = st.wall.ground[0] * k + grain;
        g = st.wall.ground[1] * k + grain;
        b = st.wall.ground[2] * k + grain;
        shade = 1 - 0.1 * clamp01(1 - dEdge[i] / aoReach);
      } else if (c === DIFF) {
        const k = 0.88 + 0.24 * n2;
        r = st.difficult.ground[0] * k + grain;
        g = st.difficult.ground[1] * k + grain;
        b = st.difficult.ground[2] * k + grain;
        shade = 1 - 0.2 * clamp01(1 - dEdge[i] / aoReach);
      } else {
        const t = clamp01(n1 * 1.9 - 0.45);
        r = g0[0] + (g1[0] - g0[0]) * t;
        g = g0[1] + (g1[1] - g0[1]) * t;
        b = g0[2] + (g1[2] - g0[2]) * t;
        const p = clamp01((n2 - 0.6) * 3.2) * clamp01((n1 - 0.45) * 4);
        r += (st.patch[0] - r) * p * 0.6 + grain;
        g += (st.patch[1] - g) * p * 0.6 + grain;
        b += (st.patch[2] - b) * p * 0.6 + grain;
        shade = 1 - 0.24 * clamp01(1 - dEdge[i] / aoReach);
        if (dShore[i] < 0.1 * S) shade *= 0.82; // wet bank
      }
      if (dEdge[i] < 1.3) shade *= 0.6; // the outline
      const o = i * 4;
      data[o] = r * shade;
      data[o + 1] = g * shade;
      data[o + 2] = b * shade;
      data[o + 3] = 255;
    }

  // ---- 4. sprites: shadows of the walls first, then everything in row order (lower rows lie over upper ones)
  const paint = new Paint(W, H, data);
  const centre = (col: number, row: number) => ({ x: (SQRT3 * (col + (row & 1) * 0.5) - box.minX) * sx, y: (1.5 * row - box.minY) * sy });
  const jitter = (col: number, row: number, k: number, amp: number) => (hash2(col, row, seed + 100 + k) - 0.5) * 2 * amp;
  const classAt = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : cls[Math.floor(y) * W + Math.floor(x)]);

  const ts = Math.max(0.5, Math.min(1.6, opts.treeScale ?? 1));
  const decor = Math.max(0, Math.min(2, opts.decor ?? 1));
  /** The trees (rocks ...) of a wall cell: one normal one, or several small ones when the trees are small. */
  const treesOf = (col: number, row: number) => {
    const n = Math.min(3, Math.max(1, Math.round(1 / (ts * ts))));
    const p = centre(col, row);
    return Array.from({ length: n }, (_, ti) => {
      const a = (ti / n) * Math.PI * 2 + hash2(col, row, seed + 300 + ti) * 0.9;
      const d = n > 1 ? 0.42 * S : 0;
      return {
        x: p.x + (n > 1 ? Math.cos(a) * d : 0) + jitter(col, row, 2 + ti * 11, 0.14 * S),
        y: p.y + (n > 1 ? Math.sin(a) * d : 0) + jitter(col, row, 3 + ti * 11, 0.12 * S),
        h: (k: number) => hash2(col, row, seed + 200 + k + ti * 997),
      };
    });
  };

  const shadowTint: RGB = [10, 18, 12];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      if (cellClass[row * cols + col] !== WALL) continue;
      const kind = st.wall.kind;
      const rad = (kind === 'canopy' ? 0.95 : kind === 'rock' ? 0.8 : 0.5) * S * ts;
      for (const t of treesOf(col, row)) paint.disc(t.x + 0.28 * S * ts, t.y + 0.34 * S * ts, rad, shadowTint, kind === 'deadtree' ? 0.14 : 0.3);
    }

  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const cc = cellClass[row * cols + col];
      const p = centre(col, row);
      const h = (k: number) => hash2(col, row, seed + 200 + k);
      if (cc === WALL) for (const t of treesOf(col, row)) drawWall(paint, biome, t.x, t.y, S * ts, t.h);
      else if (cc === DIFF) drawDifficult(paint, biome, p.x, p.y, S, h);
      else if (decor > 0) {
        const list = cc === WATER ? st.waterScatter : st.floorScatter;
        let n = 0;
        for (const sc of list) {
          for (let k = 0; k < 2; k++) {
            if (h(30 + n * 7 + k) >= Math.min(1, sc.density * 1.4 * decor)) continue;
            const ox = (h(40 + n * 7 + k) - 0.5) * 1.1 * S;
            const oy = (h(50 + n * 7 + k) - 0.5) * 0.95 * S;
            if (classAt(p.x + ox, p.y + oy) !== cc) continue;
            drawScatter(paint, sc, p.x + ox, p.y + oy, PROPS.has(sc.kind) ? S * 1.35 : S, (j) => h(60 + n * 7 + k * 3 + j));
          }
          n++;
        }
      }
    }
  return { width: W, height: H, data };
}

/** The bigger decorations (fallen trees, bones ...): drawn a little larger than flowers and pebbles so they read at play zoom. */
const PROPS = new Set(['log', 'stump', 'mushroom', 'fern', 'bones', 'skull']);

function drawWall(paint: Paint, biome: BiomeDef, x: number, y: number, S: number, h: (k: number) => number): void {
  const w = biome.style.wall;
  if (w.kind === 'canopy') {
    const R = (0.92 + 0.22 * h(1)) * S;
    const v = h(2) * 0.55;
    const dark = mix(w.colors[0], w.accent, v * 0.5);
    const light = mix(w.colors[1], w.accent, v * 0.3);
    paint.ball(x, y, R, dark, light);
    for (let k = 0; k < 5; k++) {
      const a = h(10 + k) * Math.PI * 2;
      const d = (0.35 + 0.25 * h(20 + k)) * R;
      const rr = (0.3 + 0.12 * h(30 + k)) * R;
      paint.ball(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, mix(dark, light, 0.25), mix(dark, light, 1.05), 0.9);
    }
    for (let k = 0; k < 7; k++) {
      const a = h(40 + k) * Math.PI * 2;
      const d = Math.sqrt(h(50 + k)) * 0.7 * R;
      paint.disc(x + Math.cos(a) * d - 0.12 * R, y + Math.sin(a) * d - 0.14 * R, 0.07 * R + 0.5, mix(light, [255, 255, 235], 0.25), 0.4);
    }
  } else if (w.kind === 'deadtree') {
    const trunkD = w.colors[0];
    const trunkL = w.colors[1];
    paint.ball(x, y, 0.2 * S, trunkD, mix(trunkD, trunkL, 0.6));
    const n = 5 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + h(10 + k) * 0.7;
      const len = (0.5 + 0.45 * h(20 + k)) * S;
      const ex = x + Math.cos(a) * len;
      const ey = y + Math.sin(a) * len * 0.9;
      const col = mix(trunkD, trunkL, 0.25 + 0.5 * h(30 + k));
      paint.stroke(x, y, ex, ey, 0.13 * S, 0.05 * S, col);
      for (const s of [-1, 1]) {
        const a2 = a + s * (0.5 + 0.3 * h(40 + k));
        paint.stroke(
          x + (ex - x) * 0.6,
          y + (ey - y) * 0.6,
          ex + Math.cos(a2) * 0.28 * S - (ex - x) * 0.0,
          ey + Math.sin(a2) * 0.28 * S,
          0.06 * S,
          0.03 * S,
          col,
        );
      }
      if (h(50 + k) < 0.4) paint.disc(ex, ey, 0.08 * S + 0.5, w.accent, 0.8);
    }
    paint.ball(x, y, 0.13 * S, mix(trunkD, trunkL, 0.3), trunkL);
  } else {
    const n = 4 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const a = h(10 + k) * Math.PI * 2;
      const d = 0.4 * h(20 + k) * S;
      const rr = (0.38 + 0.2 * h(30 + k)) * S;
      const tone = h(40 + k) * 0.3;
      paint.ball(x + Math.cos(a) * d, y + Math.sin(a) * d, rr, mix(w.colors[0], w.accent, tone * 0.3), mix(w.colors[1], w.colors[0], tone));
    }
    paint.disc(x - 0.2 * S, y - 0.15 * S, 0.2 * S, w.accent, 0.22);
  }
}

function drawDifficult(paint: Paint, biome: BiomeDef, x: number, y: number, S: number, h: (k: number) => number): void {
  const d = biome.style.difficult;
  if (d.kind === 'bush') {
    const n = 4 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const a = h(10 + k) * Math.PI * 2;
      const dist = (0.2 + 0.4 * h(20 + k)) * S;
      const px = x + Math.cos(a) * dist;
      const py = y + Math.sin(a) * dist * 0.85;
      const rr = (0.2 + 0.12 * h(30 + k)) * S;
      paint.disc(px + 0.07 * S, py + 0.1 * S, rr, [12, 22, 14], 0.3);
      const t = h(40 + k);
      paint.ball(px, py, rr, pick2(d.colors.slice(0, 2), t), pick2(d.colors.slice(1), t));
    }
  } else if (d.kind === 'reeds') {
    const n = 8 + Math.floor(h(1) * 5);
    for (let k = 0; k < n; k++) {
      const bx = x + (h(10 + k) - 0.5) * 1.15 * S;
      const by = y + (h(20 + k) - 0.5) * 0.9 * S + 0.25 * S;
      const len = (0.45 + 0.4 * h(30 + k)) * S;
      const lean = (h(40 + k) - 0.5) * 0.5;
      const ex = bx + lean * len;
      const ey = by - len;
      const col = pick2(d.colors, h(50 + k));
      paint.stroke(bx + 0.04 * S, by + 0.04 * S, ex + 0.04 * S, ey + 0.04 * S, 0.06 * S, 0.03 * S, [20, 22, 14], 0.3);
      paint.stroke(bx, by, ex, ey, 0.07 * S, 0.035 * S, col);
      if (h(60 + k) < 0.3) paint.stroke(bx + (ex - bx) * 0.78, by + (ey - by) * 0.78, ex, ey, 0.13 * S, 0.1 * S, [104, 70, 44]); // a cattail
    }
  } else if (d.kind === 'dune') {
    // crescent ridges: a dark lee side (south-east) under a lit crest (north-west)
    const n = 2 + Math.floor(h(1) * 2);
    for (let k = 0; k < n; k++) {
      const cx = x + (h(10 + k) - 0.5) * 0.5 * S;
      const cy = y + (k - (n - 1) / 2) * 0.42 * S + (h(20 + k) - 0.5) * 0.15 * S;
      const half = (0.4 + 0.2 * h(30 + k)) * S;
      const bow = (0.1 + 0.08 * h(40 + k)) * S;
      const pts: [number, number][] = [];
      for (let i = 0; i <= 8; i++) {
        const t = (i / 8) * 2 - 1;
        pts.push([cx + t * half, cy - bow * (1 - t * t)]);
      }
      for (let i = 1; i < pts.length; i++) {
        paint.stroke(pts[i - 1][0] + 0.03 * S, pts[i - 1][1] + 0.07 * S, pts[i][0] + 0.03 * S, pts[i][1] + 0.07 * S, 0.14 * S, 0.14 * S, d.colors[0], 0.32);
        paint.stroke(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 0.07 * S, 0.07 * S, d.colors[d.colors.length - 1], 0.7);
      }
    }
  } else {
    const n = 3 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const px = x + (h(10 + k) - 0.5) * 0.9 * S;
      const py = y + (h(20 + k) - 0.5) * 0.8 * S;
      const rr = (0.14 + 0.12 * h(30 + k)) * S;
      paint.disc(px + 0.05 * S, py + 0.08 * S, rr, [20, 18, 14], 0.3);
      paint.ball(px, py, rr, d.colors[0], d.colors[d.colors.length - 1]);
    }
  }
}

function drawScatter(paint: Paint, sc: Scatter, x: number, y: number, S: number, h: (k: number) => number): void {
  const col = pick2(sc.colors, h(0));
  if (sc.kind === 'flower') {
    paint.disc(x, y, 0.1 * S + 0.5, col);
    paint.disc(x - 0.02 * S, y - 0.02 * S, 0.04 * S + 0.3, [255, 255, 240], 0.75);
  } else if (sc.kind === 'pebble') {
    const rx = (0.09 + 0.05 * h(1)) * S;
    paint.ellipse(x + 0.03 * S, y + 0.04 * S, rx, rx * 0.7, [14, 16, 12], 0.3);
    paint.ball(x, y, rx, mix(col, [20, 20, 20], 0.35), mix(col, [255, 255, 255], 0.25));
  } else if (sc.kind === 'tuft') {
    for (let k = -1; k <= 1; k++)
      paint.stroke(x + k * 0.05 * S, y, x + k * 0.12 * S, y - (0.2 + 0.08 * h(2 + k)) * S, 0.05 * S, 0.02 * S, pick2(sc.colors, h(6 + k)));
  } else if (sc.kind === 'cactus') {
    const hgt = (0.7 + 0.22 * h(1)) * S;
    const dark = mix(sc.colors[0], [10, 30, 16], 0.3);
    paint.ellipse(x + 0.12 * S, y + 0.05 * S, 0.2 * S, 0.07 * S, [60, 40, 20], 0.3);
    for (const [dx, up, len] of [
      [0, 1, hgt],
      [-0.14 * S, 0.55, 0.22 * S],
      [0.14 * S, 0.7, 0.26 * S],
    ] as const) {
      const bx = x + dx;
      paint.stroke(bx + 0.03 * S, y, bx + 0.03 * S, y - len * up, 0.19 * S, 0.15 * S, dark);
      paint.stroke(bx, y, bx, y - len * up, 0.17 * S, 0.14 * S, sc.colors[0]);
      paint.stroke(bx - 0.03 * S, y - 0.02 * S, bx - 0.03 * S, y - len * up + 0.02 * S, 0.06 * S, 0.06 * S, sc.colors[1], 0.8);
    }
  } else if (sc.kind === 'log') {
    // a fallen tree: bark body with a lit top, the cut end shows the rings, a broken branch
    const a = (h(1) - 0.5) * 1.2;
    const hl = (0.4 + 0.15 * h(2)) * S;
    const dx = Math.cos(a) * hl;
    const dy = Math.sin(a) * hl;
    const bark = sc.colors[0];
    const wood = sc.colors[1] ?? bark;
    paint.stroke(x - dx + 0.06 * S, y - dy + 0.1 * S, x + dx + 0.06 * S, y + dy + 0.1 * S, 0.2 * S, 0.2 * S, [12, 14, 10], 0.3);
    paint.stroke(x - dx, y - dy, x + dx, y + dy, 0.2 * S, 0.2 * S, bark);
    paint.stroke(x - dx, y - dy - 0.04 * S, x + dx, y + dy - 0.04 * S, 0.08 * S, 0.08 * S, mix(bark, wood, 0.5), 0.8);
    paint.ellipse(x + dx, y + dy, 0.07 * S, 0.1 * S, wood);
    paint.ellipse(x + dx, y + dy, 0.035 * S, 0.05 * S, mix(wood, bark, 0.5));
    paint.stroke(x + dx * 0.2, y + dy * 0.2, x + dx * 0.2 - 0.05 * S, y + dy * 0.2 - 0.2 * S, 0.06 * S, 0.03 * S, bark);
  } else if (sc.kind === 'stump') {
    const rr = (0.16 + 0.05 * h(1)) * S;
    const bark = sc.colors[0];
    const wood = sc.colors[1] ?? bark;
    paint.ellipse(x + 0.05 * S, y + 0.11 * S, rr * 1.2, rr * 0.7, [12, 14, 10], 0.3);
    paint.ellipse(x, y + 0.07 * S, rr, rr * 0.7, bark);
    paint.ellipse(x, y, rr, rr * 0.7, wood);
    paint.ellipse(x, y, rr * 0.62, rr * 0.43, mix(wood, bark, 0.35), 0.6);
    paint.ellipse(x, y, rr * 0.26, rr * 0.18, wood);
  } else if (sc.kind === 'mushroom') {
    const n = 1 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const mx = x + (h(10 + k) - 0.5) * 0.3 * S;
      const my = y + (h(20 + k) - 0.5) * 0.2 * S;
      const cap = pick2(sc.colors, h(30 + k));
      paint.ellipse(mx + 0.03 * S, my + 0.02 * S, 0.1 * S, 0.04 * S, [10, 14, 10], 0.3);
      paint.stroke(mx, my, mx, my - 0.1 * S, 0.05 * S, 0.04 * S, [232, 224, 202]);
      paint.ellipse(mx, my - 0.12 * S, 0.11 * S, 0.075 * S, cap);
      paint.ellipse(mx - 0.03 * S, my - 0.14 * S, 0.06 * S, 0.035 * S, mix(cap, [255, 255, 255], 0.3), 0.7);
      paint.disc(mx + 0.04 * S, my - 0.12 * S, 0.014 * S + 0.3, [250, 248, 235], 0.9);
    }
  } else if (sc.kind === 'fern') {
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.38 + (h(2 + k) - 0.5) * 0.15;
      const len = (0.26 + 0.1 * h(10 + k)) * S;
      const mx = x + Math.cos(a) * len * 0.55;
      const my = y + Math.sin(a) * len * 0.55 - 0.03 * S;
      const col = pick2(sc.colors, h(20 + k));
      paint.stroke(x, y, mx, my, 0.045 * S, 0.04 * S, col);
      paint.stroke(mx, my, x + Math.cos(a) * len, y + Math.sin(a) * len + 0.05 * S, 0.04 * S, 0.012 * S, col);
    }
  } else if (sc.kind === 'bones') {
    const bone = sc.colors[0];
    const dark = mix(bone, [60, 50, 40], 0.45);
    const a = h(1) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const P = (u: number, v: number): [number, number] => [x + (u * ca - v * sa) * S, y + (u * sa + v * ca) * S * 0.9];
    const stick = (u0: number, v0: number, u1: number, v1: number, w: number) => {
      const [x0, y0] = P(u0, v0);
      const [x1, y1] = P(u1, v1);
      paint.stroke(x0 + 0.02 * S, y0 + 0.03 * S, x1 + 0.02 * S, y1 + 0.03 * S, w * S, w * S, dark, 0.35);
      paint.stroke(x0, y0, x1, y1, w * S, w * S, bone);
    };
    if (h(2) < 0.55) {
      // a ribcage: spine, ribs on both sides, a skull
      stick(-0.22, 0, 0.26, 0, 0.04);
      for (let i = 0; i < 5; i++) {
        const u = -0.16 + i * 0.09;
        stick(u, 0, u + 0.03, -0.13 + i * 0.008, 0.032);
        stick(u, 0, u + 0.03, 0.13 - i * 0.008, 0.032);
      }
      const [sx0, sy0] = P(-0.3, 0);
      paint.ball(sx0, sy0, 0.075 * S, dark, mix(bone, [255, 255, 250], 0.2));
      paint.disc(sx0 - 0.02 * S, sy0 - 0.015 * S, 0.016 * S + 0.3, [30, 24, 20]);
      paint.disc(sx0 + 0.02 * S, sy0 - 0.015 * S, 0.016 * S + 0.3, [30, 24, 20]);
    } else {
      // a few loose bones
      for (let i = 0; i < 4; i++) {
        const u = (h(10 + i) - 0.5) * 0.5;
        const v = (h(20 + i) - 0.5) * 0.3;
        const ang = h(30 + i) * Math.PI;
        const l = (0.07 + 0.07 * h(40 + i)) * 0.5;
        stick(u - Math.cos(ang) * l, v - Math.sin(ang) * l, u + Math.cos(ang) * l, v + Math.sin(ang) * l, 0.035);
        for (const s of [-1, 1]) {
          const [kx, ky] = P(u + Math.cos(ang) * l * s, v + Math.sin(ang) * l * s);
          paint.disc(kx, ky, 0.032 * S + 0.3, bone);
        }
      }
    }
  } else if (sc.kind === 'skull') {
    // a horned skull (cattle, ram)
    const bone = sc.colors[0];
    const dark = mix(bone, [60, 50, 40], 0.45);
    paint.ellipse(x + 0.04 * S, y + 0.06 * S, 0.16 * S, 0.07 * S, [20, 16, 10], 0.3);
    for (const s of [-1, 1]) {
      paint.stroke(x + s * 0.09 * S, y - 0.04 * S, x + s * 0.2 * S, y - 0.1 * S, 0.05 * S, 0.03 * S, dark);
      paint.stroke(x + s * 0.2 * S, y - 0.1 * S, x + s * 0.24 * S, y - 0.2 * S, 0.03 * S, 0.014 * S, bone);
    }
    paint.ball(x, y, 0.12 * S, dark, mix(bone, [255, 255, 250], 0.2));
    paint.ellipse(x, y + 0.08 * S, 0.06 * S, 0.05 * S, bone);
    for (const s of [-1, 1]) paint.disc(x + s * 0.045 * S, y - 0.01 * S, 0.022 * S + 0.3, [28, 22, 18]);
    paint.disc(x, y + 0.08 * S, 0.012 * S + 0.3, [28, 22, 18], 0.8);
  } else {
    const rx = (0.3 + 0.08 * h(1)) * S;
    paint.ellipse(x + 0.02 * S, y + 0.03 * S, rx, rx * 0.72, [10, 24, 18], 0.3);
    paint.ellipse(x, y, rx, rx * 0.72, sc.colors[0]);
    paint.ellipse(x - rx * 0.2, y - rx * 0.15, rx * 0.55, rx * 0.35, mix(sc.colors[0], [255, 255, 255], 0.18), 0.6);
    if (sc.colors[1] && h(2) < 0.4) paint.disc(x, y - 0.02 * S, 0.07 * S + 0.4, sc.colors[1]);
  }
}

function pick2<T>(list: T[], v: number): T {
  return list[Math.min(list.length - 1, Math.floor(v * list.length))];
}
