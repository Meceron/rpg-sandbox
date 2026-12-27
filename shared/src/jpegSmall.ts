// A JPEG decoder for pictures too big for the browser (it refuses one above about 536 megapixels, and a map of 70 x 100 squares at 300
// pixels a square is 630): it makes the picture at an eighth, a quarter or half of its size straight away, so the big one is never in memory.
// Baseline JPEG only, which is what map makers write; a progressive one is told apart by jpegSize.

export interface JpegSize {
  width: number;
  height: number;
  /** Baseline, 8 bits, grey or colour: decodeJpegSmall can read it. */
  readable: boolean;
}

export interface SmallPicture {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

interface Component {
  id: number;
  /** Blocks of it in one unit of the scan. */
  h: number;
  v: number;
  quant: number;
  dc: Uint16Array;
  ac: Uint16Array;
  last: number;
  /** One block of it on the small picture, and what turns coefficients into it (in both directions). */
  bw: number;
  bh: number;
  cosX: Float32Array;
  cosY: Float32Array;
  plane: Uint8ClampedArray;
  stride: number;
}

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22,
  15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** The parts of the file up to the picture data: marker, where its content starts, where it ends. */
function* segments(b: Uint8Array): Generator<{ marker: number; at: number; end: number }> {
  if (b[0] !== 0xff || b[1] !== 0xd8) return;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++; // a filling byte
      continue;
    }
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    yield { marker, at: i + 4, end };
    if (marker === 0xda) return;
    i = end;
  }
}

const isFrame = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

/** The size of a JPEG from its head (null: not a JPEG). */
export function jpegSize(b: Uint8Array): JpegSize | null {
  for (const { marker, at } of segments(b))
    if (isFrame(marker)) {
      const parts = b[at + 5];
      return {
        height: (b[at + 1] << 8) | b[at + 2],
        width: (b[at + 3] << 8) | b[at + 4],
        readable: marker <= 0xc1 && b[at] === 8 && (parts === 1 || parts === 3),
      };
    }
  return null;
}

/** For the next 16 bits: the length of the code there * 256 + its value (0: no such code). */
function codeTable(b: Uint8Array, at: number): Uint16Array {
  const table = new Uint16Array(65536);
  let code = 0;
  let value = at + 16;
  for (let length = 1; length <= 16; length++) {
    for (let n = b[at + length - 1]; n > 0; n--) {
      table.fill((length << 8) | b[value++], code, code + (1 << (16 - length)));
      code += 1 << (16 - length);
    }
  }
  return table;
}

/** cos table of a block shown in `n` pixels: row = pixel, column = frequency (those too fine for `n` pixels are left out). */
function cosines(n: number): Float32Array {
  const t = new Float32Array(n * 8);
  for (let x = 0; x < n; x++)
    for (let k = 0; k < Math.min(8, n); k++) t[x * 8 + k] = (k ? Math.SQRT2 : 1) * Math.cos(((2 * x + 1) * k * Math.PI) / (2 * n)) * Math.sqrt(1 / 8);
  return t;
}

/** The picture at `eighths`/8 of its size, as RGBA. Throws when it is not a JPEG this can read. */
export function decodeJpegSmall(b: Uint8Array, eighths: 1 | 2 | 4): SmallPicture {
  const size = jpegSize(b);
  if (!size?.readable || !size.width || !size.height) throw new Error('not a baseline JPEG');
  const quants: Float32Array[] = [];
  const codes: Uint16Array[] = []; // DC tables at 0-3, AC tables at 16-19
  const parts: Component[] = [];
  let restart = 0;
  let adobe = -1;
  let pos = 0;
  for (const { marker, at, end } of segments(b)) {
    if (marker === 0xdb)
      for (let i = at; i < end;) {
        const wide = b[i] >> 4;
        const q = new Float32Array(64);
        const id = b[i++] & 15;
        for (let k = 0; k < 64; k++) {
          q[k] = wide ? (b[i] << 8) | b[i + 1] : b[i];
          i += wide ? 2 : 1;
        }
        quants[id] = q;
      }
    else if (marker === 0xc4)
      for (let i = at; i < end;) {
        codes[b[i]] = codeTable(b, i + 1);
        let n = 0;
        for (let k = 1; k <= 16; k++) n += b[i + k];
        i += 17 + n;
      }
    else if (marker === 0xdd) restart = (b[at] << 8) | b[at + 1];
    else if (marker === 0xee && b[at] === 0x41 && b[at + 1] === 0x64) adobe = b[at + 11];
    else if (isFrame(marker))
      for (let k = 0; k < b[at + 5]; k++) {
        const i = at + 6 + k * 3;
        parts.push({ id: b[i], h: b[i + 1] >> 4, v: b[i + 1] & 15, quant: b[i + 2] } as Component);
      }
    else if (marker === 0xda) {
      if (b[at] !== parts.length) throw new Error('the colours are stored apart');
      for (let k = 0; k < parts.length; k++) {
        const c = parts.find((p) => p.id === b[at + 1 + k * 2]);
        const t = b[at + 2 + k * 2];
        if (!c || !codes[t >> 4] || !codes[16 + (t & 15)] || !quants[c.quant]) throw new Error('broken JPEG');
        c.dc = codes[t >> 4];
        c.ac = codes[16 + (t & 15)];
      }
      pos = end;
    }
  }
  if (!pos || parts.some((c) => !c.h || !c.v)) throw new Error('broken JPEG');
  if (parts.length === 1) parts[0].h = parts[0].v = 1; // a single colour is stored block by block, whatever its head says
  const hMax = Math.max(...parts.map((c) => c.h));
  const vMax = Math.max(...parts.map((c) => c.v));
  const across = Math.ceil(size.width / (8 * hMax));
  const down = Math.ceil(size.height / (8 * vMax));
  for (const c of parts) {
    // a colour stored coarser gets bigger blocks, so every plane has the size of the small picture
    c.bw = (eighths * hMax) / c.h;
    c.bh = (eighths * vMax) / c.v;
    if (c.bw % 1 || c.bh % 1) throw new Error('unusual colour sampling');
    c.cosX = cosines(c.bw);
    c.cosY = cosines(c.bh);
    c.stride = across * hMax * eighths;
    c.plane = new Uint8ClampedArray(c.stride * down * vMax * eighths);
    c.last = 0;
  }

  // the bits of the picture data: `have` of them wait in `bits`
  let bits = 0;
  let have = 0;
  const fill = () => {
    while (have <= 16) {
      let byte = pos < b.length ? b[pos] : 0;
      if (byte === 0xff && b[pos + 1] !== 0)
        byte = 0; // a marker: the data ends here, zeros follow
      else pos += byte === 0xff ? 2 : 1;
      bits = ((bits << 8) | byte) & 0xffffff;
      have += 8;
    }
  };
  const symbol = (table: Uint16Array): number => {
    if (have < 16) fill();
    const e = table[(bits >> (have - 16)) & 0xffff];
    if (!e) throw new Error('broken JPEG');
    have -= e >> 8;
    return e & 255;
  };
  const amount = (n: number): number => {
    if (!n) return 0;
    if (have < n) fill();
    have -= n;
    const v = (bits >> have) & ((1 << n) - 1);
    return v < 1 << (n - 1) ? v - (1 << n) + 1 : v;
  };

  const block = new Float32Array(64);
  const half = new Float32Array(64);
  const read = (c: Component, to: number) => {
    const { bw, bh, cosX, cosY, plane, stride } = c;
    const q = quants[c.quant];
    c.last += amount(symbol(c.dc));
    let flat = true;
    for (let k = 1; k < 64; k++) {
      const s = symbol(c.ac);
      const n = s & 15;
      if (!n) {
        if (s !== 0xf0) break;
        k += 15;
        continue;
      }
      k += s >> 4;
      const v = amount(n);
      const z = ZIGZAG[k];
      if ((z & 7) < bw && z >> 3 < bh) {
        block[z] = v * q[k];
        flat = false;
      }
    }
    const dc = c.last * q[0];
    if (flat) {
      const v = dc / 8 + 128;
      for (let y = 0; y < bh; y++) plane.fill(v, to + y * stride, to + y * stride + bw);
      return;
    }
    block[0] = dc;
    const kx = Math.min(8, bw);
    const ky = Math.min(8, bh);
    for (let v = 0; v < ky; v++)
      for (let x = 0; x < bw; x++) {
        let sum = 0;
        for (let u = 0; u < kx; u++) sum += block[v * 8 + u] * cosX[x * 8 + u];
        half[v * 8 + x] = sum;
      }
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        let sum = 128;
        for (let v = 0; v < ky; v++) sum += half[v * 8 + x] * cosY[y * 8 + v];
        plane[to + y * stride + x] = sum;
      }
    block.fill(0);
  };

  for (let unit = 0; unit < across * down; unit++) {
    if (restart && unit && unit % restart === 0) {
      while (pos < b.length - 1 && !(b[pos] === 0xff && b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7)) pos++;
      pos += 2;
      bits = have = 0;
      for (const c of parts) c.last = 0;
    }
    const mx = unit % across;
    const my = (unit - mx) / across;
    for (const c of parts) for (let y = 0; y < c.v; y++) for (let x = 0; x < c.h; x++) read(c, (my * c.v + y) * c.bh * c.stride + (mx * c.h + x) * c.bw);
  }

  const width = Math.max(1, Math.round((size.width * eighths) / 8));
  const height = Math.max(1, Math.round((size.height * eighths) / 8));
  const data = new Uint8ClampedArray(width * height * 4);
  const [p0, p1, p2] = parts;
  for (let y = 0, o = 0; y < height; y++)
    for (let x = 0, i = y * p0.stride; x < width; x++, i++, o += 4) {
      const l = p0.plane[i];
      data[o + 3] = 255;
      if (!p1) data[o] = data[o + 1] = data[o + 2] = l;
      else if (adobe === 0) {
        data[o] = l;
        data[o + 1] = p1.plane[i];
        data[o + 2] = p2.plane[i];
      } else {
        const cb = p1.plane[i] - 128;
        const cr = p2.plane[i] - 128;
        data[o] = l + 1.402 * cr;
        data[o + 1] = l - 0.344136 * cb - 0.714136 * cr;
        data[o + 2] = l + 1.772 * cb;
      }
    }
  return { data, width, height };
}
