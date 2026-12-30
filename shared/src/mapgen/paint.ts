// Shared painting tools of the map renderers: terrain classes, colour helpers, the distance transform and the Paint
// class (soft-edged shapes over an RGBA buffer, lit from the north-west).
import type { RGB } from './biomes';
import { fbm, valueNoise } from './noise';

// terrain classes of the pixel map
export const FLOOR = 0;
export const WALL = 1;
export const WATER = 2;
export const DIFF = 3;
export const classOf = (ch: string): number => (ch === '#' ? WALL : ch === '~' ? WATER : ch === ',' ? DIFF : FLOOR);

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

/** Distance (in pixels) of every pixel to the nearest "edge" pixel (a chamfer transform: two sweeps). */
export function distanceField(w: number, h: number, isEdge: (i: number, right: number, down: number) => boolean): Float32Array {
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

/** How much of the ground is inland grass (0 = beach): `d` = distance from the water, x, y = the place, all in hex sizes. */
export const inlandShare = (d: number, x: number, y: number, seed: number): number =>
  clamp01((d - 4.5 - 4 * (fbm(x * 0.35, y * 0.35, seed + 61, 3) - 0.5)) / 1.6);

/** The breaking waves of a sea (0..1): two or three wavy lines of foam along the shore, broken here and there. */
export function surfLine(d: number, x: number, y: number, seed: number): number {
  if (d > 2.6) return 0;
  const bent = d + 0.5 * (fbm(x * 0.6, y * 0.6, seed + 62, 2) - 0.5);
  const phase = bent / 0.8;
  const line = clamp01(1 - Math.abs(phase - Math.floor(phase) - 0.5) / 0.09);
  return line * clamp01((valueNoise(x * 1.1, y * 1.1, seed + 63) - 0.3) * 4) * clamp01(1.25 - d / 2.4);
}

/** Soft-edged shapes painted over the background. Everything is lit from the north-west. */
export class Paint {
  constructor(
    readonly w: number,
    readonly h: number,
    readonly data: Uint8ClampedArray,
    /** Colour grade of everything painted (the realistic style desaturates and darkens a little): saturation and brightness factors. */
    readonly grade: { sat: number; mul: number } = { sat: 1, mul: 1 },
  ) {}

  private blend(x: number, y: number, c: RGB, a: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    let r = c[0];
    let g = c[1];
    let b = c[2];
    const { sat, mul } = this.grade;
    if (sat !== 1 || mul !== 1) {
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;
      r = (lum + (r - lum) * sat) * mul;
      g = (lum + (g - lum) * sat) * mul;
      b = (lum + (b - lum) * sat) * mul;
    }
    d[i] += (r - d[i]) * a;
    d[i + 1] += (g - d[i + 1]) * a;
    d[i + 2] += (b - d[i + 2]) * a;
  }

  /** A soft shadow: a dark blob whose strength fades out towards its rim (no hard edge). */
  shadow(cx: number, cy: number, r: number, alpha: number, c: RGB = [8, 12, 8]): void {
    for (let y = Math.floor(cy - r * 1.25); y <= Math.ceil(cy + r * 1.25); y++)
      for (let x = Math.floor(cx - r * 1.25); x <= Math.ceil(cx + r * 1.25); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
        const t = clamp01((1.2 - d) / 0.7);
        if (t > 0) this.blend(x, y, c, alpha * t * t * (3 - 2 * t));
      }
  }

  /** A filled triangle (flat colour): the facets of a rock. */
  tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB, alpha = 1): void {
    const minX = Math.floor(Math.min(x0, x1, x2));
    const maxX = Math.ceil(Math.max(x0, x1, x2));
    const minY = Math.floor(Math.min(y0, y1, y2));
    const maxY = Math.ceil(Math.max(y0, y1, y2));
    const den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(den) < 1e-6) return;
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const a = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / den;
        const b = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / den;
        const cc = 1 - a - b;
        const m = Math.min(a, b, cc);
        if (m >= -0.02) this.blend(x, y, c, alpha * clamp01(0.5 + m * 40));
      }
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

export function pick2<T>(list: T[], v: number): T {
  return list[Math.min(list.length - 1, Math.floor(v * list.length))];
}

/**
 * Light on solid rock (caves, mines): open ground in the shadow of a wall to its north-west gets darker (the longer the
 * closer it is), the lip of a wall that faces the light (open ground to its north-west) is bright, the opposite lip dark.
 * Returns a brightness factor for the pixel (x, y).
 */
export function cliffShade(cls: Uint8Array, W: number, H: number, x: number, y: number, S: number): number {
  const at = (px: number, py: number): number => cls[Math.min(H - 1, Math.max(0, Math.round(py))) * W + Math.min(W - 1, Math.max(0, Math.round(px)))];
  if (cls[y * W + x] !== WALL) {
    const ds = [0.08, 0.2, 0.34, 0.5];
    const f = [0.52, 0.66, 0.79, 0.9];
    for (let k = 0; k < ds.length; k++) if (at(x - ds[k] * S * 0.75, y - ds[k] * S * 0.75) === WALL) return f[k];
    return 1;
  }
  const r = 0.12 * S;
  if (at(x - r * 0.75, y - r * 0.75) !== WALL) return 1.5;
  if (at(x + r * 0.75, y + r * 0.75) !== WALL) return 0.6;
  return 1;
}
