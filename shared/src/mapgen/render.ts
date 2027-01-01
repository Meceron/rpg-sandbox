// The one painter of generated maps. It draws the terrain rows of ANY biome, so all maps share one hand: light from the
// north-west, the same soft shading, outlines, shadows and sprite scale. A biome only supplies palette and sprite kinds
// (see biomes.ts). No DOM, no dependencies: it fills an RGBA pixel buffer, which the browser turns into a picture
// (canvas) and the tests read directly.
import { SQRT3, gridBox } from '../hex';
import { areaLayout, bridges, isMovable, straightCell, wallPainter, type GenArea } from './areas';
import { BIOMES, FOREST, type BiomeDef, type BiomeStyle, type RGB, type Scatter } from './biomes';
import { FLOOR_STYLES, floorPattern } from './buildings';
import { bendAt } from './ways';
import { fbm, hash2, seedOf, valueNoise } from './noise';
import { paintPhoto, type PhotoSet } from './render-photo';
import { paintGroundReal, REAL_GRADE, wallReal, difficultReal, scatterReal } from './render-real';
import { cliffShade, inlandShare, surfLine, DIFF, FLOOR, Paint, WALL, WATER, classOf, clamp01, distanceField, mix, pick2 } from './paint';
import { drawProp } from './props';

/** The looks of the renderer. */
export const MAP_STYLES = ['cartoon', 'realistic', 'photo'] as const;
export type MapStyle = (typeof MAP_STYLES)[number];
export const isMapStyle = (v: unknown): v is MapStyle => (MAP_STYLES as readonly unknown[]).includes(v);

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
  /** 'cartoon' (default): outlines, flat ball-shaded sprites. 'realistic': soft borders, textured ground, leaf-dab trees, soft shadows.
   *  'photo': photographed ground, everything lit by one sun; it needs `textures`, without them the map is drawn as 'realistic'. */
  style?: MapStyle;
  textures?: PhotoSet;
  /** The placed areas of the map: other landscapes and buildings, painted in their own look over the terrain given. */
  areas?: GenArea[];
  /** Leave the movable furniture of the buildings off: on the battle map they are objects (see areaFurniture). */
  bare?: boolean;
}

export interface RenderedMap {
  width: number;
  height: number;
  /** RGBA, row after row. */
  data: Uint8ClampedArray;
}

export function renderMap(terrain: string[], cols: number, rows: number, opts: RenderOptions): RenderedMap {
  const biome = typeof opts.biome === 'string' ? (BIOMES.find((b) => b.id === opts.biome) ?? FOREST) : opts.biome;
  const textures = opts.style === 'photo' ? opts.textures : undefined;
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
  // the placed areas: every cell has a look (0 = the map's biome), buildings are drawn on a straight grid
  const areas = opts.areas?.length ? areaLayout(biome, opts.areas, cols, rows) : null;
  const looks: { style: BiomeStyle; biome: BiomeDef | null }[] = areas ? [...areas.styles] : [{ style: biome.style, biome }];
  const look = areas?.look ?? new Uint8Array(cols * rows);
  const built = areas?.built ?? new Uint8Array(cols * rows);
  const sealed = areas?.sealed ?? new Uint8Array(cols * rows); // the other floors, their dark frame too, are cut out straight
  const path = areas?.path;
  const cobbles = areas ? areas.styles.findIndex((l) => l.style === FLOOR_STYLES.yard) : -1;
  let planks = -1;
  if (areas) {
    const over = bridges(areas, terrain, cols, rows);
    if (over.includes(1)) {
      planks = looks.push({ style: FLOOR_STYLES.wood, biome: null }) - 1;
      over.forEach((b, i) => b && (look[i] = planks));
    }
  }
  // the winding roads over every cell; their curve is drawn from their bends, not from the cells
  const curves: (GenArea[] | undefined)[] = [];
  for (const a of areas?.curves ?? [])
    for (let r = a.row; r < a.row + a.h; r++) for (let c = a.col; c < a.col + a.w; c++) (curves[r * cols + c] ??= []).push(a);
  /** The road cell to draw at a point (hex sizes) of a winding road, -1 beside it. */
  const onCurve = (over: GenArea[], ux: number, uy: number, wx: number, wy: number): number => {
    for (let k = over.length - 1; k >= 0; k--) {
      const a = over[k];
      const paved = a.kind === 'street';
      const c = (ux + (paved ? 0 : wx * 0.4)) / SQRT3 + 0.25 - a.col; // cells from the corner of the box
      const r = (uy + (paved ? 0 : wy * 0.4)) / 1.5 + 0.5 - a.row;
      const [along, across] = a.w >= a.h ? [c, r] : [r, c];
      const bend = bendAt(a.bend!, along - 0.5);
      const wide = Math.min(a.w, a.h) - Math.max(...a.bend!);
      if (across < bend || across >= bend + wide) continue;
      const x = Math.max(0, Math.min(Math.max(a.w, a.h) - 1, Math.floor(along)));
      const first = Math.round(bendAt(a.bend!, x));
      const y = Math.max(first, Math.min(first + wide - 1, Math.floor(across)));
      const cell = a.w >= a.h ? (a.row + y) * cols + a.col + x : (a.row + x) * cols + a.col + y;
      if (path![cell] || areas!.ring[cell]) return cell; // also its gate in a town wall
    }
    return -1;
  };
  const flat = areas?.flat;
  const wallAt = areas && wallPainter(areas, terrain, cols, rows);
  const pieces = (areas?.props ?? []).filter((p) => !opts.bare || !isMovable(p));
  const props = pieces.filter((p) => cellClass[p.row * cols + p.col] === FLOOR || cellClass[p.row * cols + p.col] === DIFF);
  for (const p of props) cellClass[p.row * cols + p.col] = FLOOR; // the floor goes on under the furniture

  const warp = biome.style.warp ?? 0.95;
  const STEP = 4;
  const gw = Math.ceil(W / STEP) + 2;
  const gh = Math.ceil(H / STEP) + 2;
  const warpX = new Float32Array(gw * gh);
  const warpY = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      const ux = box.minX + (gx * STEP) / sx;
      const uy = box.minY + (gy * STEP) / sy;
      warpX[gy * gw + gx] = (fbm(ux * 0.9, uy * 0.9, seed + 1, 3) - 0.5) * warp;
      warpY[gy * gw + gx] = (fbm(ux * 0.9 + 17.3, uy * 0.9 + 9.1, seed + 2, 3) - 0.5) * warp;
    }

  /** The cell over a point (hex sizes, pointy top), cube rounding. */
  const cellAt = (ux: number, uy: number): number => {
    const cx = (SQRT3 / 3) * ux - uy / 3;
    const cz = (2 / 3) * uy;
    const cy = -cx - cz;
    let rx = Math.round(cx);
    const ry = Math.round(cy);
    let rz = Math.round(cz);
    const dx = Math.abs(rx - cx);
    const dy = Math.abs(ry - cy);
    const dz = Math.abs(rz - cz);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy <= dz) rz = -rx - ry;
    const col = rx + (rz - (rz & 1)) / 2;
    return Math.max(0, Math.min(rows - 1, rz)) * cols + Math.max(0, Math.min(cols - 1, col));
  };

  const cls = new Uint8Array(W * H);
  const sty = new Uint8Array(W * H); // the look of every pixel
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
      const ux = box.minX + (x + 0.5) / sx;
      const uy = box.minY + (y + 0.5) / sy;
      let cell = cellAt(ux + wx, uy + wy);
      const i = y * W + x;
      if (areas) {
        // buildings have straight walls: inside one (and right at its foot) the plain, unshifted grid decides
        const s = straightCell(cols, rows, ux, uy);
        const plain = s.row * cols + s.col;
        const spot = built[plain] ? wallAt!(ux, uy) : 'own';
        if (spot === 'outside' || typeof spot === 'number') {
          // the floor and the ground outside come up to the foot of the thin wall
          if (built[cell] || (typeof spot === 'number' && built[spot])) {
            sty[i] = spot === 'outside' ? 0 : look[spot];
            if (typeof spot === 'number' && areas.curved[spot]) {
              const way = onCurve(curves[spot]!, ux, uy, wx, wy);
              sty[i] = way >= 0 ? look[way] : areas.under[spot];
            }
            cls[i] = FLOOR;
            continue;
          }
        } else if (built[plain] || built[cell] || sealed[plain] || sealed[cell]) cell = plain;
        const over = built[plain] || sealed[plain] ? undefined : curves[plain];
        if (over && cellClass[plain] !== WATER && !(flat![plain] && path![plain])) {
          const way = onCurve(over, ux, uy, wx, wy);
          if (way >= 0 || areas.curved[plain]) {
            sty[i] = look[plain] === planks ? planks : way >= 0 ? look[way] : areas.under[plain];
            cls[i] = path![plain] ? cellClass[plain] : FLOOR;
            continue;
          }
        }
        // the roads and the fields run on the straight grid too: a paved street has a straight edge, the others a wavy edge
        if (flat && !built[plain] && !sealed[plain]) {
          const w = straightCell(cols, rows, ux + wx * 0.8, uy + wy * 0.8);
          const wavy = w.row * cols + w.col;
          if (flat[plain] && look[plain] === cobbles) cell = plain;
          else if (flat[wavy] && look[wavy] !== cobbles) cell = wavy;
          else if (flat[cell] || areas.curved[cell]) cell = flat[plain] && !built[wavy] && !sealed[wavy] ? wavy : plain;
        }
        sty[i] = look[cell];
        if (areas.curved[cell] && cell !== plain) sty[i] = onCurve(curves[cell]!, ux, uy, wx, wy) >= 0 ? look[cell] : areas.under[cell]; // at the foot of a house
        if (!built[cell] && !sealed[cell] && !path?.[cell] && !flat?.[cell]) {
          // two landscapes melt into each other over about a cell
          // (in patches on a photographed ground, where single stray pixels would show as noise)
          const stray = (k: number) => (textures ? valueNoise(ux * 2.6, uy * 2.6, seed + k) : hash2(x, y, seed + k)) - 0.5;
          const near = cellAt(ux + wx + stray(71) * 0.9, uy + wy + stray(72) * 0.9);
          if (!built[near] && !sealed[near] && !path?.[near] && !flat?.[near]) sty[i] = look[near];
        }
      }
      cls[i] = cellClass[cell];
    }
  }

  // ---- 2. distances to the borders: to any other terrain (outlines, shade) and to the shore (water depth, foam)
  const dEdge = distanceField(W, H, (i, right, down) => cls[i] !== cls[right] || cls[i] !== cls[down]);
  const dShore = distanceField(W, H, (i, right, down) => (cls[i] === WATER) !== (cls[right] === WATER) || (cls[i] === WATER) !== (cls[down] === WATER));

  /** Is this point on the grass behind a beach? Shells and driftwood stay on the sand, flowers on the grass. */
  const onGrass = (x: number, y: number) => inlandShare(dShore[Math.floor(y) * W + Math.floor(x)] / S, x / sx, y / sy, seed) > 0.5;

  // ---- 3. the ground: texture, water depth, soft shade along every border
  const data = new Uint8ClampedArray(W * H * 4);
  const solidLook = looks.map((l) => l.style.wall.kind === 'solid'); // caves, mines, buildings: the walls are painted into the ground, no sprites
  const real = opts.style === 'realistic' || opts.style === 'photo';
  if (textures) {
    // painted below, together with the trees and the rocks
  } else if (real) {
    paintGroundReal({ W, H, cls, dEdge, dShore, minX: box.minX, minY: box.minY, sx, sy, seed, S, styles: looks.map((l) => l.style), sty, data });
  } else {
    const aoReach = 0.42 * S;
    const depthReach = 0.95 * S;
    const foamReach = 0.2 * S;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const ux = box.minX + (x + 0.5) / sx;
        const uy = box.minY + (y + 0.5) / sy;
        const c = cls[i];
        const st = looks[sty[i]].style;
        const solid = solidLook[sty[i]];
        const n1 = fbm(ux * 1.1, uy * 1.1, seed + 3, 3);
        const n2 = valueNoise(ux * 4.2, uy * 4.2, seed + 4);
        const grain = (hash2(x, y, seed + 5) - 0.5) * 7;
        let r: number;
        let g: number;
        let b: number;
        let shade = 1;
        if (c === WATER) {
          const { shallow, deep, foam } = st.water;
          const depth = Math.pow(clamp01(dShore[i] / (st.water.reach ? st.water.reach * S : depthReach)), 0.8);
          const ripple = valueNoise(ux * 2.4, uy * 7.5, seed + 6);
          const light = ripple > 0.64 ? (ripple - 0.64) * 70 : 0;
          r = shallow[0] + (deep[0] - shallow[0]) * depth + light + grain * 0.5;
          g = shallow[1] + (deep[1] - shallow[1]) * depth + light + grain * 0.5;
          b = shallow[2] + (deep[2] - shallow[2]) * depth + light + grain * 0.5;
          const f = clamp01(1 - dShore[i] / foamReach) * (0.35 + 0.65 * n2);
          r += (foam[0] - r) * f * 0.7;
          g += (foam[1] - g) * f * 0.7;
          b += (foam[2] - b) * f * 0.7;
          if (st.water.surf) {
            const wave = surfLine(dShore[i] / S, ux, uy, seed) * 0.75;
            r += (foam[0] - r) * wave;
            g += (foam[1] - g) * wave;
            b += (foam[2] - b) * wave;
          }
        } else if (c === WALL) {
          // solid rock gets cracks and lighter / darker blotches, plain wall ground is just textured
          const crack = solid ? (Math.abs(valueNoise(ux * 7, uy * 7, seed + 9) - 0.5) < 0.03 ? 0.62 : 1) : 1;
          const k = (solid ? 0.72 + 0.5 * n1 + 0.25 * n2 : 0.85 + 0.3 * n2) * crack;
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
          const [g0, g1] = st.ground;
          const t = clamp01(n1 * 1.9 - 0.45);
          r = g0[0] + (g1[0] - g0[0]) * t;
          g = g0[1] + (g1[1] - g0[1]) * t;
          b = g0[2] + (g1[2] - g0[2]) * t;
          let p = clamp01((n2 - 0.6) * 3.2) * clamp01((n1 - 0.45) * 4);
          if (st.inland) {
            const [i0, i1] = st.inland;
            const w = inlandShare(dShore[i] / S, x / sx, y / sy, seed);
            r += (i0[0] + (i1[0] - i0[0]) * t - r) * w;
            g += (i0[1] + (i1[1] - i0[1]) * t - g) * w;
            b += (i0[2] + (i1[2] - i0[2]) * t - b) * w;
            p *= 1 - w;
          }
          r += (st.patch[0] - r) * p * 0.6 + grain;
          g += (st.patch[1] - g) * p * 0.6 + grain;
          b += (st.patch[2] - b) * p * 0.6 + grain;
          if (st.floor) {
            const f = floorPattern(st.floor, ux, uy, seed);
            r *= f;
            g *= f;
            b *= f;
          }
          shade = 1 - 0.24 * clamp01(1 - dEdge[i] / aoReach);
          if (dShore[i] < 0.1 * S) shade *= 0.82; // wet bank
          if (st.water.surf) shade *= 1 - 0.16 * clamp01(1.6 - dShore[i] / (0.45 * S) + (n2 - 0.5)); // wet sand
        }
        if (solid && dEdge[i] < 0.55 * S) shade *= cliffShade(cls, W, H, x, y, S);
        if (dEdge[i] < 1.3) shade *= 0.6; // the outline
        const o = i * 4;
        data[o] = r * shade;
        data[o + 1] = g * shade;
        data[o + 2] = b * shade;
        data[o + 3] = 255;
      }
  }

  // ---- 4. sprites: shadows of the walls first, then everything in row order (lower rows lie over upper ones)
  const paint = new Paint(W, H, data, real ? REAL_GRADE : undefined);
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

  const hidden =
    textures && paintPhoto({ W, H, S, seed, cols, rows, cls, sty, looks, look, cellClass, dShore, textures, data, treeScale: ts, decor, centre, treesOf });

  const shadowTint: RGB = [10, 18, 12];
  for (let row = 0; row < rows && !textures; row++)
    for (let col = 0; col < cols; col++) {
      const st = looks[look[row * cols + col]].style;
      if (st.wall.kind === 'solid' || cellClass[row * cols + col] !== WALL) continue;
      const kind = st.wall.kind;
      const rad = (kind === 'canopy' ? 0.95 : kind === 'rock' ? 0.8 : kind === 'pine' ? 0.86 : 0.5) * S * ts;
      if (real) {
        if (kind !== 'rock')
          for (const t of treesOf(col, row)) paint.shadow(t.x + 0.42 * S * ts, t.y + 0.5 * S * ts, rad * 1.08, kind === 'deadtree' ? 0.22 : 0.42);
      } else for (const t of treesOf(col, row)) paint.disc(t.x + 0.28 * S * ts, t.y + 0.34 * S * ts, rad, shadowTint, kind === 'deadtree' ? 0.14 : 0.3);
    }

  const propAt = new Map(props.map((p) => [p.row * cols + p.col, p]));
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const { style: st, biome: own } = looks[look[row * cols + col]];
      const cc = cellClass[row * cols + col];
      const p = centre(col, row);
      const h = (k: number) => hash2(col, row, seed + 200 + k);
      const prop = propAt.get(row * cols + col);
      if (prop) {
        const x = (SQRT3 * (col + 0.25) - box.minX) * sx; // on the straight grid of the buildings
        drawProp(paint, prop.kind, x, p.y, S, prop.tone === undefined ? h : (k) => (k === 1 ? prop.tone! : h(k)), prop.across);
      } else if (textures && (cc === WALL || cc === DIFF)) {
        continue; // painted with the ground
      } else if (cc === WALL) {
        if (st.wall.kind !== 'solid') for (const t of treesOf(col, row)) (real ? wallReal : drawWall)(paint, own ?? biome, t.x, t.y, S * ts, t.h);
      } else if (cc === DIFF) (real ? difficultReal : drawDifficult)(paint, st, p.x, p.y, S, h);
      else if (decor > 0) {
        const list = cc === WATER ? st.waterScatter : st.floorScatter;
        let n = 0;
        for (const sc of list) {
          for (let k = 0; k < 2; k++) {
            if (h(30 + n * 7 + k) >= Math.min(1, sc.density * 1.4 * decor)) continue;
            const ox = (h(40 + n * 7 + k) - 0.5) * 1.1 * S;
            const oy = (h(50 + n * 7 + k) - 0.5) * 0.95 * S;
            if (classAt(p.x + ox, p.y + oy) !== cc || hidden?.(p.x + ox, p.y + oy)) continue;
            if (textures && own && sc.kind === 'pebble') continue; // real stones lie there
            if (st.inland && cc !== WATER && (sc.kind === 'flower' ? !onGrass(p.x + ox, p.y + oy) : BEACH.has(sc.kind) && onGrass(p.x + ox, p.y + oy)))
              continue;
            const size = sc.kind === 'boat' ? S * 1.8 : PROPS.has(sc.kind) ? S * 1.35 : S;
            const hh = (j: number) => h(60 + n * 7 + k * 3 + j);
            if (!(real && scatterReal(paint, sc, p.x + ox, p.y + oy, size, hh))) drawScatter(paint, sc, p.x + ox, p.y + oy, size, hh);
          }
          n++;
        }
      }
    }
  return { width: W, height: H, data };
}

/** The bigger decorations (fallen trees, bones ...): drawn a little larger than flowers and pebbles so they read at play zoom. */
const PROPS = new Set(['log', 'stump', 'mushroom', 'fern', 'bones', 'skull', 'crystal', 'stalagmite', 'crate', 'barrel', 'beam', 'ore', 'floe']);
/** Only on the sand, not on the grass behind it. */
const BEACH = new Set(['shell', 'starfish', 'boat', 'log']);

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
  } else if (w.kind === 'pine') {
    // a fir from above: tiers of pointed boughs, each smaller and lighter, snow on them
    const R = (0.88 + 0.2 * h(1)) * S;
    const turn = h(2) * Math.PI;
    for (let tier = 0; tier < 4; tier++) {
      const r = R * (1 - tier * 0.24);
      const n = 11 - tier * 2;
      const green = mix(w.colors[0], w.colors[1], tier / 3);
      for (let k = 0; k < n; k++) {
        const a = turn + tier * 0.5 + (k / n) * Math.PI * 2;
        const len = r * (0.88 + 0.16 * h(10 + tier * 12 + k));
        const [ex, ey] = [x + Math.cos(a) * len, y + Math.sin(a) * len];
        const half = (Math.PI / n) * 1.15;
        const [ax, ay] = [x + Math.cos(a - half) * r * 0.62, y + Math.sin(a - half) * r * 0.62];
        const [bx, by] = [x + Math.cos(a + half) * r * 0.62, y + Math.sin(a + half) * r * 0.62];
        const lit = 0.5 + 0.5 * Math.cos(a + Math.PI * 0.75);
        paint.tri(ex, ey, ax, ay, bx, by, mix(green, w.colors[0], 0.5 - 0.5 * lit));
        paint.stroke(
          x + Math.cos(a) * r * 0.3,
          y + Math.sin(a) * r * 0.3,
          x + Math.cos(a) * len * 0.9,
          y + Math.sin(a) * len * 0.9,
          0.24 * r,
          0.07 * r,
          w.accent,
          0.4 + 0.55 * lit,
        );
      }
      paint.disc(x, y, r * 0.5, green);
    }
    paint.ball(x, y, 0.2 * R, mix(w.accent, [120, 146, 176], 0.5), w.accent);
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

function drawDifficult(paint: Paint, style: BiomeStyle, x: number, y: number, S: number, h: (k: number) => number): void {
  const d = style.difficult;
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
  } else if (d.kind === 'drift') {
    // wind-blown snow: rounded swells, blue in the lee (south-east), white on the crest
    const n = 2 + Math.floor(h(1) * 2);
    const light = d.colors[d.colors.length - 1];
    for (let k = 0; k < n; k++) {
      const cx = x + (h(10 + k) - 0.5) * 0.8 * S;
      const cy = y + (k - (n - 1) / 2) * 0.5 * S + (h(20 + k) - 0.5) * 0.2 * S;
      const rx = (0.4 + 0.18 * h(30 + k)) * S;
      const ry = rx * 0.42;
      paint.ellipse(cx + 0.08 * S, cy + 0.12 * S, rx, ry, d.colors[0], 0.55);
      paint.ellipse(cx, cy, rx, ry, mix(d.colors[0], light, 0.72));
      paint.ellipse(cx - 0.06 * S, cy - 0.05 * S, rx * 0.78, ry * 0.66, light);
    }
  } else if (d.kind === 'marram') {
    // a sand hill with beach grass on it
    const [shadow, g0, g1, sand] = d.colors;
    const rx = (0.6 + 0.12 * h(1)) * S;
    paint.ellipse(x + 0.08 * S, y + 0.16 * S, rx, rx * 0.5, shadow, 0.4);
    paint.ellipse(x, y + 0.04 * S, rx, rx * 0.48, mix(shadow, sand, 0.7), 0.9);
    paint.ellipse(x - 0.08 * S, y - 0.02 * S, rx * 0.7, rx * 0.28, sand, 0.8);
    const n = 9 + Math.floor(h(2) * 5);
    for (let k = 0; k < n; k++) {
      const bx = x + (h(10 + k) - 0.5) * 1.0 * S;
      const by = y + (h(30 + k) - 0.5) * 0.45 * S + 0.12 * S;
      const len = (0.28 + 0.24 * h(50 + k)) * S;
      const lean = 0.25 + (h(70 + k) - 0.5) * 0.9; // the wind comes from the sea and the west
      paint.stroke(bx, by, bx + lean * len, by - len, 0.06 * S, 0.02 * S, mix(g0, g1, h(90 + k)));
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
  } else if (sc.kind === 'crystal') {
    // a cluster of glowing shards
    paint.disc(x, y, 0.36 * S, col, 0.14);
    paint.disc(x, y, 0.2 * S, col, 0.16);
    const n = 3 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const ang = -Math.PI / 2 + (k - (n - 1) / 2) * 0.5 + (h(10 + k) - 0.5) * 0.3;
      const len = (0.24 + 0.22 * h(20 + k)) * S;
      const bx = x + (h(30 + k) - 0.5) * 0.18 * S;
      const by = y + 0.06 * S;
      const tx = bx + Math.cos(ang) * len;
      const ty = by + Math.sin(ang) * len;
      paint.stroke(bx + 0.03 * S, by + 0.02 * S, tx + 0.03 * S, ty + 0.02 * S, 0.1 * S, 0.012 * S, [10, 14, 30], 0.3);
      paint.stroke(bx, by, tx, ty, 0.1 * S, 0.015 * S, mix(col, [20, 30, 60], 0.35));
      paint.stroke(bx - 0.025 * S, by - 0.01 * S, tx - 0.005 * S, ty + 0.01 * S, 0.04 * S, 0.01 * S, mix(col, [255, 255, 255], 0.55), 0.85);
    }
  } else if (sc.kind === 'stalagmite') {
    for (let k = 0; k < 2; k++) {
      const sx = x + (k ? 0.17 : 0) * S;
      const sy = y + (k ? 0.06 : 0) * S;
      const hgt = (k ? 0.18 : 0.3 + 0.16 * h(1)) * S;
      const wb = (k ? 0.07 : 0.11 + 0.04 * h(2)) * S;
      paint.ellipse(sx + 0.07 * S, sy + 0.03 * S, wb * 2.2, wb * 0.8, [8, 8, 10], 0.32);
      paint.ellipse(sx, sy, wb * 1.1, wb * 0.45, mix(sc.colors[0], [0, 0, 0], 0.3));
      paint.tri(sx, sy - hgt, sx - wb, sy, sx + 0.01 * S, sy + 0.02 * S, sc.colors[1] ?? sc.colors[0]);
      paint.tri(sx, sy - hgt, sx + 0.01 * S, sy + 0.02 * S, sx + wb, sy, mix(sc.colors[0], [0, 0, 0], 0.25));
    }
  } else if (sc.kind === 'crate') {
    // a wooden crate seen from above, a little turned
    const a = (h(1) - 0.5) * 0.9;
    const s = (0.3 + 0.06 * h(2)) * S;
    const wood = sc.colors[0];
    const dark = sc.colors[1] ?? mix(wood, [0, 0, 0], 0.4);
    const pt = (u: number, v: number): [number, number] => [x + (u * Math.cos(a) - v * Math.sin(a)) * s, y + (u * Math.sin(a) + v * Math.cos(a)) * s];
    const [p0, p1, p2, p3] = [pt(-0.5, -0.5), pt(0.5, -0.5), pt(0.5, 0.5), pt(-0.5, 0.5)];
    paint.ellipse(x + 0.1 * S, y + 0.14 * S, s * 0.95, s * 0.5, [10, 8, 6], 0.32);
    paint.tri(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], wood);
    paint.tri(p0[0], p0[1], p2[0], p2[1], p3[0], p3[1], wood);
    for (const [u, v] of [
      [p0, p1],
      [p1, p2],
      [p2, p3],
      [p3, p0],
    ] as const)
      paint.stroke(u[0], u[1], v[0], v[1], 0.035 * S, 0.035 * S, dark);
    paint.stroke(p0[0], p0[1], p2[0], p2[1], 0.03 * S, 0.03 * S, dark, 0.8);
    paint.stroke(p1[0], p1[1], p3[0], p3[1], 0.03 * S, 0.03 * S, dark, 0.8);
    paint.stroke(p0[0], p0[1], p1[0], p1[1], 0.02 * S, 0.02 * S, mix(wood, [255, 240, 200], 0.4), 0.8);
  } else if (sc.kind === 'barrel') {
    const rr = (0.15 + 0.02 * h(1)) * S;
    const wood = sc.colors[0];
    paint.ellipse(x + 0.07 * S, y + 0.1 * S, rr * 1.15, rr * 0.7, [10, 8, 6], 0.32);
    paint.ball(x, y, rr, mix(wood, [0, 0, 0], 0.4), mix(wood, [255, 230, 190], 0.2));
    paint.disc(x, y, rr * 0.8, sc.colors[1] ?? [72, 72, 80], 0.9); // the iron hoop
    paint.ball(x, y, rr * 0.7, mix(wood, [0, 0, 0], 0.3), mix(wood, [255, 235, 200], 0.3));
    paint.stroke(x - rr * 0.6, y, x + rr * 0.6, y, 0.025 * S, 0.025 * S, mix(wood, [0, 0, 0], 0.5), 0.7); // plank seam
  } else if (sc.kind === 'beam') {
    // a timber support: a cross beam on two posts
    const a = (h(1) - 0.5) * 0.5;
    const hl = (0.34 + 0.08 * h(2)) * S;
    const dx = Math.cos(a) * hl;
    const dy = Math.sin(a) * hl;
    const wood = sc.colors[0];
    const dark = sc.colors[1] ?? mix(wood, [0, 0, 0], 0.4);
    paint.stroke(x - dx + 0.05 * S, y - dy + 0.09 * S, x + dx + 0.05 * S, y + dy + 0.09 * S, 0.13 * S, 0.13 * S, [10, 8, 6], 0.3);
    paint.stroke(x - dx, y - dy, x + dx, y + dy, 0.13 * S, 0.13 * S, wood);
    paint.stroke(x - dx, y - dy - 0.03 * S, x + dx, y + dy - 0.03 * S, 0.04 * S, 0.04 * S, mix(wood, [255, 235, 190], 0.35), 0.8);
    for (const s of [-1, 1]) paint.ball(x + dx * s, y + dy * s, 0.085 * S, dark, mix(dark, wood, 0.8));
  } else if (sc.kind === 'ore') {
    const [gold, blue] = [sc.colors[0], sc.colors[1] ?? sc.colors[0]];
    for (let k = 0; k < 4; k++) {
      const px = x + (h(10 + k) - 0.5) * 0.3 * S;
      const py = y + (h(20 + k) - 0.5) * 0.2 * S;
      const rr = (0.06 + 0.04 * h(30 + k)) * S;
      paint.ellipse(px + 0.03 * S, py + 0.04 * S, rr * 1.2, rr * 0.7, [10, 8, 8], 0.3);
      paint.ball(px, py, rr, [56, 50, 48], [128, 118, 108]);
    }
    for (let k = 0; k < 5; k++) {
      const px = x + (h(40 + k) - 0.5) * 0.34 * S;
      const py = y + (h(50 + k) - 0.5) * 0.22 * S;
      const c2 = k % 2 ? blue : gold;
      paint.disc(px, py, 0.09 * S, c2, 0.15);
      paint.disc(px, py, 0.028 * S + 0.3, mix(c2, [255, 255, 255], 0.35));
    }
  } else if (sc.kind === 'floe') {
    // a sheet of ice adrift: an uneven slab with a thick, bluish edge
    const n = 6;
    const R = (0.22 + 0.16 * h(1)) * S;
    const pts = Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2 + (h(3 + (k % 4)) - 0.5) * 0.6;
      const r = R * (0.75 + 0.4 * ((h(2) * 7 + k * 0.61) % 1));
      return [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8];
    });
    for (const [dx, dy, c] of [
      [0.03, 0.07, mix(col, [40, 84, 116], 0.55)],
      [0, 0, col],
    ] as const)
      pts.forEach(([ax, ay], k) => {
        const [bx, by] = pts[(k + 1) % n];
        paint.tri(x + dx * S, y + dy * S, ax + dx * S, ay + dy * S, bx + dx * S, by + dy * S, c);
      });
    paint.ellipse(x - 0.2 * R, y - 0.2 * R, 0.4 * R, 0.22 * R, [255, 255, 255], 0.6);
  } else if (sc.kind === 'shell') {
    // a scallop: a fan with ribs
    const r = (0.09 + 0.03 * h(1)) * S;
    const turn = h(2) * Math.PI * 2;
    paint.ellipse(x + 0.02 * S, y + 0.04 * S, r * 1.1, r * 0.8, [70, 54, 34], 0.3);
    for (let k = -2; k <= 2; k++) {
      const a = turn + k * 0.42;
      paint.stroke(
        x - Math.cos(turn) * r * 0.6,
        y - Math.sin(turn) * r * 0.6,
        x + Math.cos(a) * r,
        y + Math.sin(a) * r,
        0.03 * S,
        0.055 * S,
        k % 2 ? mix(col, [120, 80, 70], 0.25) : col,
      );
    }
  } else if (sc.kind === 'starfish') {
    const r = (0.13 + 0.04 * h(1)) * S;
    const turn = h(2) * Math.PI * 2;
    for (const [d, c, al] of [
      [0.03 * S, [70, 54, 34] as RGB, 0.3],
      [0, col, 1],
    ] as const)
      for (let k = 0; k < 5; k++) {
        const a = turn + (k / 5) * Math.PI * 2;
        paint.stroke(x + d, y + d, x + d + Math.cos(a) * r, y + d + Math.sin(a) * r, 0.085 * S, 0.03 * S, c, al);
      }
    paint.disc(x, y, 0.03 * S, mix(col, [255, 240, 210], 0.5), 0.8);
  } else if (sc.kind === 'boat') {
    // a rowing boat pulled up on the sand
    const a = h(1) * Math.PI;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const wood = sc.colors[0];
    const plank = sc.colors[1] ?? wood;
    const hull = (grow: number, dx: number, dy: number, c: RGB, al = 1) => {
      for (let k = -6; k < 6; k++) {
        const w0 = (0.2 * Math.sqrt(1 - Math.pow(k / 6.2, 2)) + grow) * S;
        const u = ((k + 0.5) / 6) * 0.5 * S;
        paint.stroke(x + dx + u * ca + w0 * -sa, y + dy + u * sa + w0 * ca, x + dx + u * ca + w0 * sa, y + dy + u * sa - w0 * ca, 0.1 * S, 0.1 * S, c, al);
      }
    };
    hull(0.01, 0.07 * S, 0.1 * S, [60, 46, 30], 0.12);
    hull(0, 0, 0, mix(wood, [20, 12, 8], 0.35));
    hull(-0.045, 0, 0, plank);
    paint.stroke(x - 0.42 * S * ca, y - 0.42 * S * sa, x + 0.42 * S * ca, y + 0.42 * S * sa, 0.03 * S, 0.03 * S, wood, 0.8);
    for (const u of [-0.24, 0, 0.24])
      paint.stroke(
        x + u * S * ca - 0.15 * S * sa,
        y + u * S * sa + 0.15 * S * ca,
        x + u * S * ca + 0.15 * S * sa,
        y + u * S * sa - 0.15 * S * ca,
        0.08 * S,
        0.08 * S,
        wood,
      );
  } else {
    const rx = (0.3 + 0.08 * h(1)) * S;
    paint.ellipse(x + 0.02 * S, y + 0.03 * S, rx, rx * 0.72, [10, 24, 18], 0.3);
    paint.ellipse(x, y, rx, rx * 0.72, sc.colors[0]);
    paint.ellipse(x - rx * 0.2, y - rx * 0.15, rx * 0.55, rx * 0.35, mix(sc.colors[0], [255, 255, 255], 0.18), 0.6);
    if (sc.colors[1] && h(2) < 0.4) paint.disc(x, y - 0.02 * S, 0.07 * S + 0.4, sc.colors[1]);
  }
}
