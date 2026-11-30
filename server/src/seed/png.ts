// A tiny dependency-free raster painter: enough to generate the demo maps as PNG files.
import { deflateSync } from 'node:zlib';

export type RGB = [number, number, number];

/** Deterministic pseudo-random number in [0,1) from integer coordinates + seed (so the maps are reproducible). */
export function hash01(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 100000) / 100000;
}

export class Canvas {
  readonly px: Uint8Array;

  constructor(
    readonly w: number,
    readonly h: number,
    fill: RGB,
  ) {
    this.px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.px.set(fill, i * 3);
  }

  set(x: number, y: number, c: RGB): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.px.set(c, (y * this.w + x) * 3);
  }

  get(x: number, y: number): RGB {
    const i = (Math.min(this.h - 1, Math.max(0, Math.round(y))) * this.w + Math.min(this.w - 1, Math.max(0, Math.round(x)))) * 3;
    return [this.px[i], this.px[i + 1], this.px[i + 2]];
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: RGB): this {
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.floor(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(this.w - 1, Math.floor(x1)); x++) this.set(x, y, c);
    return this;
  }

  /** Filled ellipse; `wobble` makes the outline irregular (coastlines, lakes). */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, wobble = 0, seed = 1): this {
    for (let y = Math.floor(cy - ry * 1.2); y <= Math.ceil(cy + ry * 1.2); y++)
      for (let x = Math.floor(cx - rx * 1.2); x <= Math.ceil(cx + rx * 1.2); x++) {
        const w = wobble ? (Math.sin(x / 23 + seed) * 0.07 + Math.cos(y / 31 + seed * 2) * 0.07) * wobble : 0;
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + w < 1) this.set(x, y, c);
      }
    return this;
  }

  /** A thick line made of discs (roads, rivers, corridors). */
  line(x0: number, y0: number, x1: number, y1: number, thick: number, c: RGB): this {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      this.ellipse(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, thick / 2, thick / 2, c);
    }
    return this;
  }

  polyline(points: [number, number][], thick: number, c: RGB): this {
    for (let i = 1; i < points.length; i++) this.line(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1], thick, c);
    return this;
  }

  /** Per-pixel brightness jitter: gives flat areas a stone / grass texture. */
  noise(amount: number, seed = 7): this {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const d = (hash01(x, y, seed) - 0.5) * 2 * amount;
        const i = (y * this.w + x) * 3;
        for (let k = 0; k < 3; k++) this.px[i + k] = Math.max(0, Math.min(255, this.px[i + k] + d));
      }
    return this;
  }

  /** Darken the edges (a vignette), so the map looks like an old chart. */
  vignette(strength = 0.45): this {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const dx = (x - this.w / 2) / (this.w / 2);
        const dy = (y - this.h / 2) / (this.h / 2);
        const f = 1 - Math.min(1, Math.max(0, (dx * dx + dy * dy - 0.35) * strength));
        const i = (y * this.w + x) * 3;
        for (let k = 0; k < 3; k++) this.px[i + k] = this.px[i + k] * f;
      }
    return this;
  }

  /** A hand-drawn-looking frame around the map. */
  frame(c: RGB, width = 8): this {
    this.rect(0, 0, this.w, width, c)
      .rect(0, this.h - width, this.w, this.h, c)
      .rect(0, 0, width, this.h, c)
      .rect(this.w - width, 0, this.w, this.h, c);
    return this;
  }

  toPng(): Buffer {
    const stride = this.w * 3 + 1;
    const raw = Buffer.alloc(stride * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * stride] = 0;
      Buffer.from(this.px.buffer, this.px.byteOffset + y * this.w * 3, this.w * 3).copy(raw, y * stride + 1);
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (buf: Buffer) => {
      let c = 0xffffffff;
      for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type), data]);
      const c = Buffer.alloc(4);
      c.writeUInt32BE(crc(td));
      return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }
}
