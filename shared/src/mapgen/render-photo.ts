// The "photo" look of the map renderer: the ground is made of photographed textures (CC0, see client/public/textures/map), and
// everything on the map has a height. Ground, trees and rocks go into one height field, and one sun (north-west) lights it: slopes
// are bright or dark, tall things cast real shadows, hollows are dim. Same biomes, same terrain as the other two looks.
// No DOM here: the caller decodes the textures (client/src/paintWorker.ts).
import type { BiomeDef, BiomeStyle, RGB } from './biomes';
import { VOID_STYLE, floorPattern } from './buildings';
import { fbm, hash2, valueNoise } from './noise';
import { DIFF, FLOOR, WALL, WATER, clamp01, distanceField, inlandShare, surfLine } from './paint';

/** The photographs: our name -> the Poly Haven texture it was made from. */
export const PHOTO_TEXTURES = {
  grass: 'leafy_grass',
  litter: 'forest_leaves_02',
  leaves: 'forest_leaves_03',
  earth: 'forest_ground_04',
  mud: 'brown_mud_02',
  gravel: 'river_small_rocks',
  dry: 'dry_ground_rocks',
  ripple: 'aerial_beach_01',
  sand: 'sand_01',
  snow: 'snow_02',
  moss: 'mossy_rock',
  red: 'cliff_side',
  grey: 'rock_boulder_dry',
  cavern: 'rock_face_04',
  wood: 'rough_wood',
  slab: 'rock_surface',
} as const;
export type PhotoName = keyof typeof PHOTO_TEXTURES;

/** A square texture that repeats: RGB = the colour, the fourth byte = the height. */
export interface PhotoTexture {
  n: number;
  data: Uint8ClampedArray;
}
export type PhotoSet = Record<PhotoName, PhotoTexture>;

/** Texture pixels over one hex size (centre to corner). */
const GRAIN = 46;
/** Towards the sun. */
const SUN = [-0.55, -0.6, 0.72].map((v, _, a) => v / Math.hypot(...a));
/** How fast the sun's ray rises over a pixel: a thing casts a shadow about as long as it is tall. */
const RISE = 0.95;

interface Material {
  n: number;
  px: Uint8ClampedArray;
  /** Texture pixels per picture pixel. */
  scale: number;
}
/** A photograph graded to an average colour; `contrast` of its own colours around it. */
type Recipe = [photo: PhotoName, colour: RGB, contrast?: number];

interface Recipes {
  /** Open ground: two kinds in turns, and what shows where it is worn (none on made floors). */
  floor: Recipe;
  floor2: Recipe;
  bare?: Recipe;
  /** How much of it is worn (0.27 = a little, 0.34 = more). */
  worn?: number;
  wall: Recipe;
  diff: Recipe;
  bed: Recipe;
  inland?: Recipe;
  stone: Recipe;
  leaf: Recipe;
  /** Strength of the relief of the ground. */
  rough?: number;
}

const LEAF: Recipe = ['leaves', [86, 103, 49], 1.25];
const BED: Recipe = ['gravel', [110, 104, 92]];
const LANDS: Record<string, Recipes> = {
  meadow: {
    floor: ['grass', [85, 100, 46], 1.35],
    floor2: ['grass', [106, 108, 58], 1.3],
    bare: ['earth', [124, 103, 77]],
    wall: ['grass', [90, 97, 55]],
    diff: ['grass', [70, 88, 38], 1.3],
    bed: BED,
    stone: ['moss', [122, 121, 112], 0.9],
    leaf: LEAF,
  },
  forest: {
    floor: ['litter', [124, 103, 66]],
    floor2: ['grass', [86, 103, 48], 1.3],
    bare: ['mud', [116, 97, 72]],
    wall: ['leaves', [88, 78, 50]],
    diff: ['grass', [75, 95, 42], 1.3],
    bed: BED,
    stone: ['moss', [118, 120, 106], 0.9],
    leaf: LEAF,
  },
  swamp: {
    floor: ['grass', [111, 120, 68], 1.2],
    floor2: ['litter', [124, 116, 76], 0.9],
    bare: ['mud', [124, 106, 78]],
    wall: ['mud', [98, 92, 62]],
    diff: ['grass', [122, 124, 66], 1.3],
    bed: ['mud', [116, 102, 74]],
    stone: ['moss', [112, 116, 98]],
    leaf: LEAF,
  },
  desert: {
    floor: ['ripple', [210, 176, 126], 1.2],
    floor2: ['sand', [206, 170, 120]],
    bare: ['dry', [186, 142, 94]],
    wall: ['dry', [180, 134, 88]],
    diff: ['ripple', [214, 180, 128], 1.2],
    bed: ['sand', [190, 160, 112]],
    stone: ['red', [172, 116, 80], 0.8],
    leaf: LEAF,
  },
  snow: {
    floor: ['snow', [226, 231, 240], 0.5],
    floor2: ['snow', [222, 229, 240], 0.5],
    bare: ['earth', [120, 112, 104]],
    worn: 0.27,
    wall: ['snow', [220, 228, 240], 0.5],
    diff: ['snow', [228, 233, 242], 0.4],
    bed: BED,
    stone: ['grey', [130, 128, 126]],
    leaf: LEAF,
    rough: 0.6,
  },
  coast: {
    floor: ['ripple', [218, 196, 150]],
    floor2: ['sand', [214, 194, 148]],
    bare: ['sand', [198, 174, 128]],
    wall: ['sand', [176, 162, 130]],
    diff: ['sand', [212, 190, 142]],
    bed: ['sand', [206, 186, 140]],
    inland: ['grass', [104, 118, 62], 1.2],
    stone: ['grey', [132, 130, 126]],
    leaf: LEAF,
  },
  cave: {
    floor: ['mud', [136, 124, 108]],
    floor2: ['slab', [128, 118, 104]],
    bare: ['gravel', [124, 114, 100]],
    wall: ['cavern', [84, 76, 72]],
    diff: ['gravel', [112, 102, 90]],
    bed: BED,
    stone: ['grey', [118, 110, 100]],
    leaf: LEAF,
  },
  mine: {
    floor: ['earth', [142, 122, 96]],
    floor2: ['mud', [134, 114, 88]],
    bare: ['gravel', [128, 112, 90]],
    wall: ['cavern', [84, 70, 58]],
    diff: ['gravel', [116, 102, 84]],
    bed: BED,
    stone: ['grey', [122, 108, 92]],
    leaf: LEAF,
  },
};

const mean = ([a, b]: [RGB, RGB]): RGB => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const brighter = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A look that is no landscape (a floor, a road, a field), or a landscape without a recipe: photographs in the colours it has. */
function recipesOf(style: BiomeStyle, biome: BiomeDef | null): Recipes {
  const own = biome && LANDS[biome.id];
  if (own) return own;
  const photo: PhotoName = style.floor === 'planks' ? 'wood' : style.floor === 'slabs' || style.floor === 'cobbles' ? 'slab' : 'earth';
  const ground = brighter(mean(style.ground), style.floor ? 0.85 : 0.92); // the sun adds to it
  const timber = style.wall.ground[0] - style.wall.ground[2] > 20;
  return {
    floor: [photo, ground],
    floor2: [photo, style === VOID_STYLE ? ground : brighter(ground, 1.06)],
    wall: [timber ? 'wood' : 'grey', brighter(style.wall.ground, style === VOID_STYLE ? 1 : 1.3)],
    diff: [photo, style.difficult.ground],
    bed: BED,
    stone: ['grey', mean([style.difficult.colors[0], style.difficult.colors[1]])],
    leaf: LEAF,
    rough: style === VOID_STYLE ? 0 : style.floor ? 0.5 : 0.8,
  };
}

/** The photograph at the size it is drawn, in the colour asked for. */
function develop(set: PhotoSet, [name, colour, contrast = 1]: Recipe, S: number): Material {
  const src = set[name];
  let { n } = src;
  let px: Uint8ClampedArray = src.data;
  let scale = GRAIN / S;
  // a small picture takes a smaller copy, or the grass would turn to noise
  for (; scale > 1.5 && n > 16; scale /= 2, n /= 2) {
    const half = new Uint8ClampedArray(n * n);
    for (let y = 0; y < n / 2; y++)
      for (let x = 0; x < n / 2; x++)
        for (let k = 0; k < 4; k++) {
          const a = (2 * y * n + 2 * x) * 4 + k;
          half[(y * (n / 2) + x) * 4 + k] = (px[a] + px[a + 4] + px[a + n * 4] + px[a + n * 4 + 4]) / 4;
        }
    px = half;
  }
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += px[i + k];
  const avg = sum.map((v) => Math.max(1, v / (n * n)));
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    for (let k = 0; k < 3; k++) out[i + k] = (1 + (px[i + k] / avg[k] - 1) * contrast) * colour[k];
    out[i + 3] = px[i + 3];
  }
  return { n, px: out, scale };
}

/** One texel between its four neighbours: colour 0..255 and height 0..1 into `o`. */
function texel(m: Material, x: number, y: number, o: Float64Array): void {
  const { n, px } = m;
  const fx0 = Math.floor(x);
  const fy0 = Math.floor(y);
  const fx = x - fx0;
  const fy = y - fy0;
  const x0 = ((fx0 % n) + n) % n;
  const y0 = ((fy0 % n) + n) % n;
  const x1 = x0 + 1 < n ? x0 + 1 : 0;
  const y1 = y0 + 1 < n ? y0 + 1 : 0;
  const a = (y0 * n + x0) * 4;
  const b = (y0 * n + x1) * 4;
  const c = (y1 * n + x0) * 4;
  const d = (y1 * n + x1) * 4;
  const wa = (1 - fx) * (1 - fy);
  const wb = fx * (1 - fy);
  const wc = (1 - fx) * fy;
  const wd = fx * fy;
  for (let k = 0; k < 4; k++) o[k] = px[a + k] * wa + px[b + k] * wb + px[c + k] * wc + px[d + k] * wd;
  o[3] /= 255;
}

const spare = new Float64Array(4);
/** The ground at a picture pixel: two turned copies of the photograph take turns (`turn` 0..1), so it is never seen to repeat. */
function sample(m: Material, x: number, y: number, turn: number, o: Float64Array): void {
  const u = x * m.scale;
  const v = y * m.scale;
  if (turn > 0.58) return texel(m, u, v, o);
  texel(m, u * 0.829 + v * 0.559 + 211, v * 0.829 - u * 0.559 + 97, o);
  if (turn < 0.42) return;
  texel(m, u, v, spare);
  const w = clamp01((turn - 0.42) / 0.16 + (spare[3] - o[3]) * 0.8);
  for (let k = 0; k < 4; k++) o[k] += (spare[k] - o[k]) * w;
}

/** A slowly changing field, worked out on a coarse net and read in between. */
function coarse(W: number, H: number, step: number, f: (x: number, y: number) => number): (x: number, y: number) => number {
  const w = Math.ceil(W / step) + 2;
  const h = Math.ceil(H / step) + 2;
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = f(x * step, y * step);
  return (x, y) => {
    const gx = x / step;
    const gy = y / step;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const i = y0 * w + x0;
    const fx = gx - x0;
    const fy = gy - y0;
    return (v[i] * (1 - fx) + v[i + 1] * fx) * (1 - fy) + (v[i + w] * (1 - fx) + v[i + w + 1] * fx) * fy;
  };
}

/** The mean height around every point within about `r` pixels (two box blurs on a smaller copy). */
function around(Z: Float32Array, W: number, H: number, r: number, step: number): (x: number, y: number) => number {
  const w = Math.ceil(W / step);
  const h = Math.ceil(H / step);
  let a = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let j = y * step; j < Math.min(H, (y + 1) * step); j++) for (let i = x * step; i < Math.min(W, (x + 1) * step); i++, n++) s += Z[j * W + i];
      a[y * w + x] = s / n;
    }
  const k = Math.max(1, Math.round(r / step));
  const line = (src: Float32Array, out: Float32Array, n: number, lines: number, next: number, nextLine: number) => {
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => src[l * nextLine + Math.max(0, Math.min(n - 1, i)) * next];
      let s = 0;
      for (let i = -k; i <= k; i++) s += at(i);
      for (let i = 0; i < n; i++) {
        out[l * nextLine + i * next] = s / (2 * k + 1);
        s += at(i + k + 1) - at(i - k);
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(w * h);
    const c = new Float32Array(w * h);
    line(a, b, w, h, 1, w);
    line(b, c, h, w, w, 1);
    a = c;
  }
  return coarse(W, H, step, (x, y) => a[Math.min(h - 1, y / step) * w + Math.min(w - 1, x / step)]);
}

export interface PhotoCtx {
  W: number;
  H: number;
  S: number;
  seed: number;
  cols: number;
  rows: number;
  cls: Uint8Array;
  sty: Uint8Array;
  looks: { style: BiomeStyle; biome: BiomeDef | null }[];
  look: Uint8Array;
  cellClass: Uint8Array;
  dShore: Float32Array;
  textures: PhotoSet;
  data: Uint8ClampedArray;
  /** Size of the trees, and whether small stones lie about. */
  treeScale: number;
  decor: number;
  centre: (col: number, row: number) => { x: number; y: number };
  treesOf: (col: number, row: number) => { x: number; y: number; h: (k: number) => number }[];
}

type Rnd = (k: number) => number;

/** Paints the whole map but its small decorations and furniture. Answers whether something tall hides the ground at a point. */
export function paintPhoto(c: PhotoCtx): (x: number, y: number) => boolean {
  const { W, H, S, seed, cls, sty, looks, look, cellClass, dShore, cols, rows, data } = c;
  const N = W * H;
  const developed = new Map<string, Material>();
  const material = (r: Recipe) => {
    const key = r.join();
    const m = developed.get(key) ?? develop(c.textures, r, S);
    developed.set(key, m);
    return m;
  };
  const kits = looks.map(({ style, biome }) => {
    const r = recipesOf(style, biome);
    return {
      style,
      made: !!style.floor,
      solid: style.wall.kind === 'solid' && style !== VOID_STYLE,
      tall: (biome ? 0.75 : 0.5) * S, // how high its solid walls stand
      swamp: biome?.id === 'swamp',
      worn: r.worn ?? 0.34,
      rough: r.rough ?? 1,
      floor: material(r.floor),
      floor2: material(r.floor2),
      bare: r.bare && material(r.bare),
      wall: material(r.wall),
      diff: material(r.diff),
      bed: material(r.bed),
      inland: r.inland && material(r.inland),
      stone: material(r.stone),
      leaf: material(r.leaf),
    };
  });
  type Kit = (typeof kits)[number];

  const step = Math.max(2, Math.round(S / 8));
  const big = coarse(W, H, step, (x, y) => fbm((x / S) * 0.35, (y / S) * 0.35, seed + 3, 4));
  const mid = (x: number, y: number) => fbm((x / S) * 1.1, (y / S) * 1.1, seed + 4, 4); // it shapes the relief, where a net would show
  const turnAt = coarse(W, H, step, (x, y) => fbm((x / S) * 0.8, (y / S) * 0.8, seed + 40, 2));
  const tone = coarse(W, H, step, (x, y) => fbm((x / S) * 0.5 + 9, (y / S) * 0.5, seed + 77, 3));

  // ---- 1. the ground: colour (data) and height (Z, in pixels)
  const Z = new Float32Array(N);
  const key = (i: number) => cls[i] + 4 * sty[i];
  const dKey = distanceField(W, H, (i, right, down) => key(i) !== key(right) || key(i) !== key(down));
  const own = new Float64Array(4);
  const other = new Float64Array(4);
  const part = new Float64Array(4);
  const lay = (from: Float64Array, to: Float64Array, w: number) => {
    for (let k = 0; k < 4; k++) to[k] += (from[k] - to[k]) * w;
  };
  let n1 = 0;
  let n2 = 0;
  let turn = 0;
  const groundOf = (kit: Kit, k: number, x: number, y: number, shore: number, o: Float64Array): void => {
    if (k === WALL) return sample(kit.wall, x, y, kit.solid && kit.made ? 1 : turn, o);
    if (k === WATER) return sample(kit.bed, x, y, turn, o);
    if (k === DIFF) return sample(kit.diff, x, y, turn, o);
    if (kit.made) {
      const board = kit.style.floor === 'planks' ? 700 * hash2(Math.floor(y / S / 0.3), 3, seed + 64) : 0; // every row of planks is another piece of wood
      sample(kit.floor, x + board, y + board, 1, o);
      const p = floorPattern(kit.style.floor!, x / S, y / S, seed);
      for (let q = 0; q < 3; q++) o[q] *= p;
      o[3] = o[3] * 0.5 + (p < 0.8 ? 0 : 0.5);
      return;
    }
    sample(kit.floor, x, y, turn, o);
    sample(kit.floor2, x, y, 1 - turn, part);
    lay(part, o, clamp01((n1 - 0.5) * 5 + 0.5 + (part[3] - o[3]) * 0.7));
    if (kit.inland) {
      const green = inlandShare(shore / S, x / S, y / S, seed);
      if (green > 0) {
        sample(kit.inland, x, y, turn, part);
        lay(part, o, clamp01(green * 1.6 - 0.3 + (part[3] - o[3]) * 0.6));
      }
    }
    const worn = kit.bare ? clamp01((kit.worn - n2) * 6 + 0.1) : 0;
    if (worn > 0) {
      sample(kit.bare!, x, y, turn, part);
      lay(part, o, clamp01(worn * 1.6 + (part[3] - o[3]) * 1.1 * worn));
    }
  };
  const soft = 0.2 * S;
  // walls of solid rock and masonry stand up, dunes and snowdrifts swell: how much of each is at a point, rounded at the edges
  const swell = (is: (i: number) => number, r: number, net: number) => {
    const m = Float32Array.from(cls, (_, i) => is(i));
    return m.some((v) => v > 0) ? around(m, W, H, r, net) : () => 0;
  };
  const walls = swell((i) => (cls[i] === WALL && kits[sty[i]].solid ? kits[sty[i]].tall : 0), 0.05 * S, 1);
  const heaps = swell((i) => (cls[i] === DIFF && /^(dune|drift)$/.test(kits[sty[i]].style.difficult.kind) ? 1 : 0), 0.3 * S, Math.max(1, Math.round(S / 12)));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const kit = kits[sty[i]];
      const k = cls[i];
      n1 = big(x, y);
      n2 = mid(x, y);
      turn = turnAt(x, y);
      const shore = dShore[i];
      groundOf(kit, k, x, y, shore, own);
      const built = kit.made || (kit.solid && k === WALL);
      if (dKey[i] < soft && !built) {
        // the neighbouring ground reaches over the border, its high spots first: stones and tufts, not a line
        let j = -1;
        for (let q = 0; q < 8 && j < 0; q++) {
          const a = (q * Math.PI) / 4;
          const r = dKey[i] + 1.5;
          const nx = Math.max(0, Math.min(W - 1, Math.round(x + Math.cos(a) * r)));
          const ny = Math.max(0, Math.min(H - 1, Math.round(y + Math.sin(a) * r)));
          if (key(ny * W + nx) !== key(i)) j = ny * W + nx;
        }
        const next = j < 0 ? null : kits[sty[j]];
        if (next && !next.made && !(next.solid && cls[j] === WALL)) {
          groundOf(next, cls[j], x, y, shore, other);
          lay(other, own, clamp01(0.5 - (0.5 * dKey[i]) / soft + (other[3] - own[3]) * 0.6 * (1 - dKey[i] / soft)));
        }
      }
      let light = built ? 1 : 0.8 + 0.4 * tone(x, y);
      let z = own[3] * 0.1 * S * kit.rough;
      z += walls(x, y);
      if (!built) {
        z += (n2 - 0.5) * 0.25 * S * (k === FLOOR && !kits[look[0]].solid ? 1 : 0.4);
        const d = (k === WATER ? shore : -shore) / S + (n2 - 0.5) * 0.25;
        z -= (0.5 - 0.5 * Math.cos(Math.PI * clamp01(d / 1.1 + 0.35))) * (kit.style.water.surf ? 0.15 : 0.42) * S; // the bank goes down to the bed
        if (k !== WATER && shore < 0.4 * S) light *= 1 - 0.42 * clamp01(1 - Math.abs(Math.min(0, d)) / 0.22); // wet
        if (k === FLOOR && kit.style.water.surf) light *= 1 - 0.22 * clamp01(1.6 - shore / (0.45 * S) + (n2 - 0.5)); // wet sand
      }
      const heap = heaps(x, y);
      if (heap > 0) z += heap * 0.5 * S * (0.35 + Math.abs(fbm((x / S) * 0.55 + (y / S) * 0.25, (y / S) * 0.9, seed + 12, 3) - 0.5) * 2.2);
      Z[i] = z;
      for (let q = 0; q < 3; q++) data[i * 4 + q] = own[q] * light;
    }

  // ---- 2. trees, rocks, bushes, reeds: each raises the height where it stands above what is there
  const G = Z.slice();
  const put = (i: number, z: number, r: number, g: number, b: number): void => {
    if (z <= Z[i]) return;
    Z[i] = z;
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
  };
  /** Every pixel within `R` of a point: dx, dy in units of R. */
  const within = (cx: number, cy: number, R: number, f: (i: number, x: number, y: number, dx: number, dy: number) => void): void => {
    for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(H, cy + R); y++)
      for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(W, cx + R); x++) f(y * W + x, x, y, (x - cx) / R, (y - cy) / R);
  };

  const boulder = (cx: number, cy: number, R: number, h: Rnd, m: Material): void => {
    const own = Math.floor(h(3) * 1e6);
    const sides = Array.from({ length: 7 }, (_, k) => {
      const a = (k / 7) * Math.PI * 2 + h(20 + k) * 0.7;
      return [Math.cos(a), Math.sin(a), 0.62 + 0.34 * h(30 + k), 0.9 + 1.2 * h(40 + k)];
    });
    const flat = 0.75 + 0.3 * h(5);
    const v = 0.86 + 0.3 * h(8);
    within(cx, cy, R * 1.2, (i, x, y, ex, ey) => {
      const dx = ex * 1.2;
      const dy = (ey * 1.2) / flat;
      let q = 1;
      for (const s of sides) q = Math.min(q, (s[2] - dx * s[0] - dy * s[1]) * s[3]);
      if (q < -0.2) return;
      q += (fbm((x / R) * 2.3, (y / R) * 2.3, own, 4) - 0.5) * 0.3;
      if (q <= 0) return;
      sample(m, x * 1.1 + h(6) * 900, y * 1.1 + h(7) * 900, 1, part);
      put(i, G[i] + (Math.min(q, 0.55 + 0.25 * q) * 0.94 + (part[3] - 0.5) * 0.14) * R, part[0] * v, part[1] * v, part[2] * v);
    });
  };

  const crown = (cx: number, cy: number, R: number, h: Rnd, m: Material): void => {
    const lobes = Array.from({ length: 15 }, (_, k) => {
      const a = h(20 + k) * Math.PI * 2;
      const d = k ? Math.sqrt(h(40 + k)) * 0.72 : 0;
      return [Math.cos(a) * d, Math.sin(a) * d, k ? 0.26 + 0.2 * h(60 + k) : 0.6, (1 - d * 0.75) * (0.85 + 0.3 * h(80 + k))];
    });
    const hue = h(9);
    const v = 0.72 + 0.5 * h(8);
    within(cx, cy, R * 1.25, (i, x, y, ex, ey) => {
      const dx = ex * 1.25;
      const dy = ey * 1.25;
      if (dx * dx + dy * dy > 1.6) return;
      const w = (fbm((x / S) * 5, (y / S) * 5, seed + 91, 3) - 0.5) * 0.34;
      let q = 0;
      for (const l of lobes) {
        const d2 = ((dx - l[0] + w) ** 2 + (dy - l[1] - w) ** 2) / (l[2] * l[2]);
        if (d2 < 1) q = Math.max(q, l[3] * 0.75 + Math.sqrt(1 - d2) * l[2] * 0.9);
      }
      if (q <= 0) return;
      sample(m, x * 1.15 + h(6) * 900, y * 1.15 + h(7) * 900, 1, part);
      if (part[3] < 0.28 && q < 0.55) return; // the ground shows between the leaves of the rim
      const t = v * (0.5 + 0.62 * clamp01(q - 0.25));
      put(i, G[i] + (q * 1.15 + (part[3] - 0.5) * 0.3) * R, part[0] * t * (0.9 + 0.35 * hue), part[1] * t, part[2] * t * (0.95 - 0.2 * hue));
    });
  };

  const pine = (cx: number, cy: number, R: number, h: Rnd): void => {
    const v = 0.8 + 0.4 * h(8);
    const turned = h(4) * 6;
    within(cx, cy, R, (i, x, y, dx, dy) => {
      const r = Math.hypot(dx, dy);
      if (r >= 1) return;
      const a = Math.atan2(dy, dx);
      let q = 0;
      for (let t = 0; t < 5; t++) {
        const ring = 1 - t * 0.19;
        const bough = 0.5 + 0.5 * Math.cos(a * (11 - t) + turned + t * 1.7 + 2 * (fbm(dx * 3 + 9, dy * 3 + t, seed + t, 2) - 0.5));
        const reach = ring * (0.5 + 0.5 * bough);
        if (r < reach) q = Math.max(q, t * 0.28 + 0.28 * (1 - r / reach) + 0.16 * bough * (r / ring));
      }
      if (q <= 0) return;
      const needle = hash2(Math.floor(a * 40 + r * 9), Math.floor((r * R) / 2.2), seed + 5);
      q += needle * 0.05;
      const snow = clamp01((valueNoise((x / S) * 7, (y / S) * 7, seed + 33) - 0.38) * 4) * clamp01(0.35 + 0.9 * q);
      const g = (0.6 + 0.7 * needle) * v;
      put(i, G[i] + q * R * 1.35, 38 * g + (228 - 38 * g) * snow, 56 * g + (234 - 56 * g) * snow, 40 * g + (244 - 40 * g) * snow);
    });
  };

  /** A round stick from one point to another, its height above the ground going from z0 to z1, its width from w0 to w1. */
  const stick = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, w0: number, w1: number, col: RGB): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let q = 0; q <= n; q++) {
      const f = q / n;
      const w = Math.max(0.55, w0 + (w1 - w0) * f);
      const cx = x0 + (x1 - x0) * f;
      const cy = y0 + (y1 - y0) * f;
      const t = 0.8 + 0.4 * hash2(Math.round(cx) >> 1, Math.round(cy), seed + 3);
      for (let y = Math.max(0, Math.round(cy - w)); y <= Math.min(H - 1, cy + w); y++)
        for (let x = Math.max(0, Math.round(cx - w)); x <= Math.min(W - 1, cx + w); x++) {
          const e = ((x - cx) ** 2 + (y - cy) ** 2) / (w * w + 0.3);
          if (e <= 1) put(y * W + x, G[y * W + x] + z0 + (z1 - z0) * f + w * Math.sqrt(1 - e), col[0] * t, col[1] * t, col[2] * t);
        }
    }
  };

  const deadTree = (cx: number, cy: number, R: number, h: Rnd): void => {
    let id = 0;
    const branch = (x: number, y: number, a: number, len: number, w: number, z: number, forks: number): void => {
      const parts = 4;
      for (let q = 0; q < parts; q++) {
        a += (h(100 + id++) - 0.5) * 0.7;
        const nx = x + (Math.cos(a) * len) / parts;
        const ny = y + (Math.sin(a) * len) / parts;
        stick(
          x,
          y,
          nx,
          ny,
          z * (1 - (0.35 * q) / parts),
          z * (1 - (0.35 * (q + 1)) / parts),
          w * (1 - (0.65 * q) / parts),
          w * (1 - (0.65 * (q + 1)) / parts),
          [84, 72, 57],
        );
        [x, y] = [nx, ny];
        if (forks && q < parts - 1)
          branch(x, y, a + (h(100 + id++) > 0.5 ? 1 : -1) * (0.5 + 0.5 * h(100 + id++)), len * 0.5, w * (0.7 - 0.12 * q), z * (1 - 0.1 * q), forks - 1);
      }
    };
    const n = 5 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) branch(cx, cy, (k / n) * Math.PI * 2 + h(10 + k) * 0.8, (0.6 + 0.45 * h(20 + k)) * R, 0.09 * R, 0.55 * R, 2);
  };

  /** Tall stalks (reeds, wheat, beach grass) leaning away from where they grow. */
  const stalks = (cx: number, cy: number, count: number, tall: number, colours: RGB[], h: Rnd): void => {
    for (let k = 0; k < count; k++) {
      const x = cx + (h(10 + k) - 0.5) * 1.7 * S;
      const y = cy + (h(210 + k) - 0.5) * 1.55 * S;
      const a = h(410 + k) * Math.PI * 2;
      const len = tall * (0.5 + 0.5 * h(610 + k)) * S;
      const col = colours[Math.min(colours.length - 1, Math.floor(h(810 + k) * colours.length))];
      stick(x, y, x + Math.cos(a) * len * 0.75, y + (Math.sin(a) * 0.75 - 0.35) * len, 0.05 * len, len * 0.4, 0.02 * S, 0.01 * S, brighter(col, 1.25));
    }
  };

  const ts = c.treeScale;
  const sub =
    (h: Rnd, k: number): Rnd =>
    (j) =>
      h(1000 + 97 * k + j);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col;
      const kit = kits[look[cell]];
      const { style } = kit;
      const { biome } = looks[look[cell]];
      const k = cellClass[cell];
      const p = c.centre(col, row);
      const h: Rnd = (j) => hash2(col, row, seed + 200 + j);
      if (k === WALL) {
        const { kind } = style.wall;
        if (kind === 'solid') continue;
        for (const t of c.treesOf(col, row)) {
          if (kind === 'canopy') crown(t.x, t.y, (0.98 + 0.25 * t.h(1)) * S * ts, t.h, kit.leaf);
          else if (kind === 'pine') pine(t.x, t.y, (0.95 + 0.25 * t.h(1)) * S * ts, t.h);
          else if (kind === 'deadtree') deadTree(t.x, t.y, 1.05 * S * ts, t.h);
          else {
            boulder(t.x, t.y, (0.85 + 0.3 * t.h(1)) * S * ts, t.h, kit.stone);
            for (let q = 0; q < 3; q++)
              boulder(t.x + (t.h(100 + q) - 0.5) * 1.7 * S, t.y + (t.h(110 + q) - 0.5) * 1.6 * S, (0.2 + 0.25 * t.h(120 + q)) * S * ts, sub(t.h, q), kit.stone);
          }
        }
      } else if (k === DIFF) {
        const { kind, colors } = style.difficult;
        if (kind === 'bush')
          for (let q = 0; q < 3; q++)
            crown(p.x + (h(10 + q) - 0.5) * 1.1 * S, p.y + (h(20 + q) - 0.5) * 1.1 * S, (0.26 + 0.2 * h(30 + q)) * S, sub(h, q), kit.leaf);
        else if (kind === 'reeds') stalks(p.x, p.y, biome ? 110 : 120, biome ? 0.62 : 0.4, colors, h);
        else if (kind === 'marram') stalks(p.x, p.y, 90, 0.42, colors.slice(1, 3), h);
        else if (kind === 'rubble')
          for (let q = 0; q < 6; q++)
            boulder(p.x + (h(10 + q) - 0.5) * 1.4 * S, p.y + (h(20 + q) - 0.5) * 1.4 * S, (0.12 + 0.2 * h(30 + q)) * S, sub(h, q), kit.stone);
      } else if (k === FLOOR && biome && c.decor > 0 && h(70) < 0.12 * c.decor)
        for (let q = 0; q < 1 + h(71) * 3; q++)
          boulder(p.x + (h(10 + q) - 0.5) * S, p.y + (h(20 + q) - 0.5) * S, (0.06 + 0.1 * h(30 + q)) * S, sub(h, q), kit.stone);
    }

  // ---- 3. light
  const net = Math.max(1, Math.round(S / 12));
  const near = around(Z, W, H, 0.16 * S, net);
  const wide = around(Z, W, H, 0.5 * S, net);
  let top = 0;
  for (let i = 0; i < N; i++) if (Z[i] > top) top = Z[i];
  const shadow = new Uint8Array(N);
  const reach = 1.9 * S * Math.max(1, ts);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const room = Math.min(reach, (top - Z[i]) / RISE);
      let s = 0;
      for (let t = 1.5; t < room && s < 1; t *= 1.15) {
        const px = Math.round(x - 0.68 * t);
        const py = Math.round(y - 0.73 * t);
        if (px < 0 || py < 0) break;
        s = Math.max(s, (Z[py * W + px] - Z[i] - t * RISE) / (0.05 * S + t * 0.22));
      }
      shadow[i] = 255 * clamp01(s);
    }
  const shade = (i: number, x: number, y: number) => {
    const l = x ? 1 : 0;
    const r = x < W - 1 ? 1 : 0;
    const u = y ? W : 0;
    const d = y < H - 1 ? W : 0;
    return (2 * shadow[i] + shadow[i - l] + shadow[i + r] + shadow[i - u] + shadow[i + d]) / (6 * 255);
  };
  const green = ['meadow', 'forest', 'swamp'].includes(looks[0].biome?.id ?? '');
  const sky = green ? 0.55 : 0.44;
  const film = (v: number) => {
    const t = (v * 1.12) / 255;
    return 255 * (t < 0.7 ? t : 0.7 + 0.3 * (1 - Math.exp(-(t - 0.7) / 0.3)));
  };
  const wave = (a: number, b: number) =>
    fbm(a * 2.6 + 1.6 * valueNoise(a * 0.9, b * 0.9, seed + 6), b * 3.4 + 1.6 * valueNoise(a * 0.8 + 5, b * 0.8, seed + 16), seed + 7, 3) * 0.8;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const o = i * 4;
      const nx = (Z[x ? i - 1 : i] - Z[x < W - 1 ? i + 1 : i]) * 0.5;
      const ny = (Z[y ? i - W : i] - Z[y < H - 1 ? i + W : i]) * 0.5;
      const dark = shade(i, x, y);
      const sun = (Math.max(0, nx * SUN[0] + ny * SUN[1] + SUN[2]) / Math.hypot(nx, ny, 1)) * (1 - dark * 0.88);
      const open = clamp01(1 + (Z[i] - near(x, y)) / (0.3 * S)) * clamp01(1.05 + Math.min(0, Z[i] - wide(x, y)) / (1.5 * S));
      const amb = sky * (0.35 + 0.65 * open);
      let r = data[o] * (1.17 * sun + 0.92 * amb);
      let g = data[o + 1] * (1.12 * sun + amb);
      let b = data[o + 2] * (sun + 1.2 * amb);
      if (cls[i] === WATER && Z[i] === G[i]) {
        const ux = x / S;
        const uy = y / S;
        const kit = kits[sty[i]];
        const { deep, foam, reach: far = 1.15, surf } = kit.style.water;
        const d = Math.max(0, dShore[i] / S + (mid(x, y) - 0.5) * 0.25);
        const murk = 1 - Math.exp((-d * 2.6 * 1.15) / far);
        const body: RGB = kit.swamp ? [58, 80, 50] : [deep[0] * 0.55, deep[1] * 0.62, deep[2] * 0.62];
        r = r * (1 - murk) * 0.78 + body[0] * murk;
        g = g * (1 - murk) * 0.9 + body[1] * murk;
        b = b * (1 - murk) * 0.92 + body[2] * murk;
        const e = 0.06;
        const w0 = wave(ux, uy);
        const wx = (w0 - wave(ux + e, uy)) / e;
        const wy = (w0 - wave(ux, uy + e)) / e;
        const glass = kit.swamp ? clamp01(0.07 + 0.025 * (wx + wy)) : clamp01(0.1 + 0.05 * (wx + wy));
        const spark = 190 * 0.3 * clamp01(0.42 + 0.2 * (wx * 0.7 + wy * 0.8)) ** 8 * (1 - dark);
        r += (150 - r) * glass + spark;
        g += (178 - g) * glass + spark;
        b += (200 - b) * glass + spark;
        const edge = clamp01(1 - d / 0.07) * clamp01((valueNoise(ux * 9, uy * 9, seed + 8) - 0.5) * 3) * 0.35;
        const f = surf ? Math.max(edge, 0.85 * surfLine(dShore[i] / S, ux, uy, seed) * (0.4 + 0.9 * valueNoise(ux * 12, uy * 12, seed + 9))) : edge;
        r += (foam[0] * 0.95 - r) * f;
        g += (foam[1] * 0.95 - g) * f;
        b += (foam[2] * 0.95 - b) * f;
      }
      data[o] = film(r);
      data[o + 1] = film(g);
      data[o + 2] = film(b);
      data[o + 3] = 255;
    }
  const tall = 0.18 * S;
  return (x, y) => {
    const i = Math.floor(y) * W + Math.floor(x);
    return Z[i] - G[i] > tall;
  };
}
