// The "realistic" look of the map renderer. Same biomes, same terrain, same light (north-west), but painted like a
// top-down photograph / painting instead of a cartoon: no outlines (terrains melt into each other), rich multi-scale
// ground texture, water that is clear at the shore and dark in the middle, soft cast shadows, trees made of hundreds of
// leaf dabs, faceted rocks. The cartoon renderer stays the default (render.ts); render.ts calls these where the style
// is "realistic".
import type { BiomeDef, BiomeStyle, RGB, Scatter } from './biomes';
import { floorPattern } from './buildings';
import { fbm, valueNoise, hash2 } from './noise';
import { DIFF, FLOOR, WALL, WATER, Paint, clamp01, cliffShade, inlandShare, mix, surfLine } from './paint';

/** Slightly desaturated and darker than the cartoon palette. */
export const REAL_GRADE = { sat: 0.78, mul: 0.94 };

export interface GroundCtx {
  W: number;
  H: number;
  cls: Uint8Array;
  dEdge: Float32Array;
  dShore: Float32Array;
  minX: number;
  minY: number;
  sx: number;
  sy: number;
  seed: number;
  S: number;
  /** The looks on the map and which one every pixel has. */
  styles: BiomeStyle[];
  sty: Uint8Array;
  data: Uint8ClampedArray;
}

// sample directions for the soft border between two terrains: two rings of 8
const RING: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
  [-0.7, -0.7],
];

/** The ground of the realistic style: no outlines; terrains blend into each other along a noisy, soft border. */
export function paintGroundReal(c: GroundCtx): void {
  const { W, H, cls, dEdge, dShore, S, seed, data } = c;
  const { styles, sty } = c;
  let st = styles[0]; // the look colorOf paints with
  const counts = new Int32Array(4);
  const lookOf = new Uint8Array(4); // the look of the neighbouring terrain, by class
  const out = new Float64Array(3);
  const tmp = new Float64Array(3);
  const rho1 = 0.11 * S;
  const rho2 = 0.26 * S;
  const reach = rho2 * 1.15;
  const earth: RGB = [104 * 0.8, 88 * 0.8, 62 * 0.8];
  const beach = styles.some((s) => s.inland || s.water.surf);
  let ux0 = 0;
  let uy0 = 0;

  let n1 = 0;
  let n2 = 0;
  let gr = 0;
  let rip = 0;
  let grain = 0;
  let green = 0; // how far inland (the grass behind a beach)
  let wave = 0; // the breaking waves
  let sh = 0; // shore distance of the pixel (for the water colour)

  /** The colour of terrain class `k` at this pixel (the noise values are those of the pixel). */
  const colorOf = (k: number, o: Float64Array): void => {
    const [g0, g1] = st.ground;
    const solid = st.wall.kind === 'solid';
    if (k === WATER) {
      const depth = Math.pow(clamp01(sh / ((st.water.reach ?? 1.15) * S)), 0.75);
      const clear = Math.pow(1 - depth, 2) * 0.6;
      const [sr, sg, sb] = st.water.shallow;
      const [dr, dg, db] = st.water.deep;
      let r = sr + (dr - sr) * depth;
      let g = sg + (dg - sg) * depth;
      let b = sb + (db - sb) * depth;
      // the bottom shows through at the shore: muddy ground colour
      const bed = st.bare ?? [g0[0] * 0.62, g0[1] * 0.58, g0[2] * 0.45];
      r += (bed[0] - r) * clear;
      g += (bed[1] - g) * clear;
      b += (bed[2] - b) * clear;
      const glint = clamp01((rip - 0.6) * 5) * (0.35 + 0.65 * (1 - depth * 0.6)) * 30;
      const v = 0.9 + 0.2 * n1;
      o[0] = r * v + glint + grain * 3;
      o[1] = g * v + glint + grain * 3;
      o[2] = b * v + glint * 1.1 + grain * 3;
      if (st.water.surf) {
        const f = Math.max(wave * 0.7, clamp01(1 - sh / (0.22 * S)) * (0.3 + 0.6 * n2));
        for (let q = 0; q < 3; q++) o[q] += (st.water.foam[q] - o[q]) * f;
      }
    } else if (k === WALL) {
      // solid rock: layered strata, speckle and cracks
      const strata = solid ? 0.8 + 0.4 * valueNoise(ux0 * 1.6, uy0 * 7, seed + 8) : 1;
      const crack = solid && Math.abs(valueNoise(ux0 * 6, uy0 * 6, seed + 9) - 0.5) < 0.022 ? 0.6 : 1;
      const v = (solid ? 0.7 + 0.55 * n1 + 0.2 * n2 : 0.62 + 0.55 * n2) * (0.85 + 0.3 * gr) * strata * crack;
      o[0] = st.wall.ground[0] * v + grain * 8;
      o[1] = st.wall.ground[1] * v + grain * 8;
      o[2] = st.wall.ground[2] * v + grain * 8;
    } else if (k === DIFF) {
      const v = (0.78 + 0.4 * n2) * (0.88 + 0.24 * gr);
      o[0] = st.difficult.ground[0] * v + grain * 9;
      o[1] = st.difficult.ground[1] * v + grain * 9;
      o[2] = st.difficult.ground[2] * v + grain * 9;
    } else {
      const t = clamp01(n1 * 1.8 - 0.4);
      let r = g0[0] + (g1[0] - g0[0]) * t;
      let g = g0[1] + (g1[1] - g0[1]) * t;
      let b = g0[2] + (g1[2] - g0[2]) * t;
      let p = clamp01((n2 - 0.56) * 3) * clamp01((n1 - 0.4) * 4); // lighter patches
      if (st.inland) {
        const [i0, i1] = st.inland;
        r += (i0[0] + (i1[0] - i0[0]) * t - r) * green;
        g += (i0[1] + (i1[1] - i0[1]) * t - g) * green;
        b += (i0[2] + (i1[2] - i0[2]) * t - b) * green;
        p *= 1 - green;
      }
      r += (st.patch[0] - r) * p * 0.55;
      g += (st.patch[1] - g) * p * 0.55;
      b += (st.patch[2] - b) * p * 0.55;
      const bare = st.floor ? 0 : clamp01((0.34 - n2) * 3.2); // bare earth where the noise is low
      const [e0, e1, e2] = st.bare ?? earth;
      r += (e0 - r) * bare * 0.45;
      g += (e1 - g) * bare * 0.45;
      b += (e2 - b) * bare * 0.45;
      const v = (0.88 + 0.24 * gr) * (st.floor ? floorPattern(st.floor, ux0, uy0, seed) : 1); // blades / grains
      o[0] = r * v + grain * 10;
      o[1] = g * v + grain * 10;
      o[2] = b * v + grain * 10;
    }
  };

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const ux = c.minX + (x + 0.5) / c.sx;
      const uy = c.minY + (y + 0.5) / c.sy;
      ux0 = ux;
      uy0 = uy;
      const own = cls[i];
      n1 = fbm(ux * 0.9, uy * 0.9, seed + 3, 4);
      n2 = fbm(ux * 3.3, uy * 3.3, seed + 4, 3);
      gr = valueNoise(ux * 22, uy * 28, seed + 7);
      rip = valueNoise(ux * 3, uy * 9, seed + 6);
      grain = hash2(x, y, seed + 5) - 0.5;
      sh = dShore[i];
      if (beach) {
        green = inlandShare(sh / S, x / c.sx, y / c.sy, seed);
        wave = own === WATER ? surfLine(sh / S, ux, uy, seed) : 0;
      }
      st = styles[sty[i]];
      const solid = st.wall.kind === 'solid';
      colorOf(own, out);
      let r = out[0];
      let g = out[1];
      let b = out[2];

      if (dEdge[i] < reach) {
        counts.fill(0);
        lookOf.fill(sty[i]);
        let total = 0;
        for (const rho of [rho1, rho2])
          for (const [dx, dy] of RING) {
            const nx = Math.min(W - 1, Math.max(0, Math.round(x + dx * rho)));
            const ny = Math.min(H - 1, Math.max(0, Math.round(y + dy * rho)));
            const k = cls[ny * W + nx];
            if (k !== own) {
              counts[k]++;
              lookOf[k] = sty[ny * W + nx];
              total++;
            }
          }
        if (total) {
          const wTot = Math.min(0.62, total / 16);
          let nr = 0;
          let ng = 0;
          let nb = 0;
          for (let k = 0; k < 4; k++) {
            if (!counts[k]) continue;
            // the neighbour's water depth is judged from this pixel's shore distance (it is the same shore)
            st = styles[lookOf[k]];
            colorOf(k, tmp);
            const wk = counts[k] / total;
            nr += tmp[0] * wk;
            ng += tmp[1] * wk;
            nb += tmp[2] * wk;
          }
          r = r * (1 - wTot) + nr * wTot;
          g = g * (1 - wTot) + ng * wTot;
          b = b * (1 - wTot) + nb * wTot;
        }
      }

      // broad soft occlusion along the borders (no outline)
      const near = clamp01(1 - dEdge[i] / (0.85 * S));
      let shade = own === FLOOR ? 1 - 0.3 * near * near : own === WALL ? 1 - 0.1 * near : own === DIFF ? 1 - 0.16 * near : 1;
      if (solid && dEdge[i] < 0.55 * S) shade *= cliffShade(cls, W, H, x, y, S);
      if (own !== WATER && sh < 0.14 * S) shade *= 0.86 + 0.14 * clamp01(sh / (0.14 * S)); // wet bank
      if (own === FLOOR && styles[sty[i]].water.surf) shade *= 1 - 0.2 * clamp01(1.6 - sh / (0.45 * S) + (n2 - 0.5)); // wet sand
      if (own === WATER && sh < 0.07 * S) shade *= 1.1; // sheen on the water line
      const o = i * 4;
      data[o] = r * shade;
      data[o + 1] = g * shade;
      data[o + 2] = b * shade;
      data[o + 3] = 255;
    }
}

const dirAngle = -Math.PI * 0.75; // the light comes from the north-west

/** Trees (canopies) and rocks of the walls. `S` is the hex size already scaled by the tree size. */
export function wallReal(paint: Paint, biome: BiomeDef, x: number, y: number, S: number, h: (k: number) => number): void {
  const w = biome.style.wall;
  if (w.kind === 'canopy') {
    const R = (0.92 + 0.22 * h(1)) * S;
    const dark = mix(w.colors[0], [0, 0, 0], 0.25);
    const light = w.colors[1];
    paint.disc(x, y, R * 0.98, dark);
    const N = Math.round(46 + R * 1.6);
    for (let i = 0; i < N; i++) {
      const a = h(10 + i) * Math.PI * 2;
      const rr = Math.sqrt(h(310 + i)) * 0.92 * R;
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      const nx = (px - x) / R;
      const ny = (py - y) / R;
      const lit = clamp01(0.42 - 0.3 * nx - 0.4 * ny + (h(610 + i) - 0.5) * 0.45 + 0.18 * (1 - rr / R));
      const size = (0.11 + 0.09 * h(910 + i)) * R;
      let col = mix(dark, light, lit);
      if (h(1210 + i) < 0.25) col = mix(col, w.accent, 0.5);
      paint.ellipse(px, py, size, size * 0.82, col, 0.95);
    }
    for (let k = 0; k < 12; k++) {
      const a = Math.PI * (1 + 0.5 * h(1500 + k));
      const rr = Math.sqrt(h(1520 + k)) * 0.72 * R;
      paint.disc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0.05 * R + 0.5, mix(light, [236, 246, 190], 0.4), 0.55);
    }
    for (let k = 0; k < 8; k++) {
      const a = h(1540 + k) * Math.PI * 2;
      const rr = Math.sqrt(h(1560 + k)) * 0.8 * R;
      paint.disc(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0.07 * R + 0.4, [6, 16, 10], 0.35);
    }
  } else if (w.kind === 'deadtree') {
    const trunkD = mix(w.colors[0], [20, 20, 18], 0.2);
    const trunkL = w.colors[1];
    const n = 5 + Math.floor(h(1) * 3);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + h(10 + k) * 0.7;
      const len = (0.55 + 0.45 * h(20 + k)) * S;
      const ex = x + Math.cos(a) * len;
      const ey = y + Math.sin(a) * len * 0.9;
      const col = mix(trunkD, trunkL, 0.25 + 0.4 * h(30 + k));
      paint.stroke(x + 0.03 * S, y + 0.04 * S, ex + 0.03 * S, ey + 0.04 * S, 0.1 * S, 0.03 * S, [10, 10, 8], 0.3);
      paint.stroke(x, y, ex, ey, 0.1 * S, 0.025 * S, col);
      paint.stroke(x - 0.01 * S, y - 0.02 * S, ex, ey - 0.01 * S, 0.035 * S, 0.012 * S, mix(col, trunkL, 0.5), 0.7);
      for (const s of [-1, 1]) {
        const a2 = a + s * (0.45 + 0.3 * h(40 + k));
        const mx = x + (ex - x) * (0.5 + 0.2 * h(60 + k));
        const my = y + (ey - y) * (0.5 + 0.2 * h(60 + k));
        paint.stroke(mx, my, mx + Math.cos(a2) * 0.3 * S, my + Math.sin(a2) * 0.3 * S, 0.04 * S, 0.012 * S, col);
      }
      if (h(50 + k) < 0.4) paint.ellipse(ex, ey, 0.09 * S, 0.07 * S, w.accent, 0.7); // a tuft of moss / dead leaves
    }
    paint.ball(x, y, 0.16 * S, trunkD, mix(trunkD, trunkL, 0.6));
  } else if (w.kind === 'pine') {
    // needled boughs in rings from the rim to the top, snow lying on the side of the light
    const R = (0.9 + 0.2 * h(1)) * S;
    const dark = mix(w.colors[0], [0, 0, 0], 0.3);
    const shade = mix(w.accent, [120, 146, 180], 0.55); // snow in the shadow
    paint.disc(x, y, R * 0.6, dark);
    let q = 10;
    for (let tier = 0; tier < 5; tier++) {
      const r = R * (1 - tier * 0.19);
      const n = 15 - tier * 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + tier * 0.7 + (h(q++) - 0.5) * 0.3;
        const len = r * (0.82 + 0.22 * h(q++));
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        const lit = clamp01(0.5 + 0.5 * Math.cos(a - dirAngle) + (h(q++) - 0.5) * 0.35);
        const green = mix(dark, w.colors[1], 0.2 + 0.5 * lit + tier * 0.06);
        paint.stroke(x + ca * r * 0.2, y + sa * r * 0.2, x + ca * len, y + sa * len, 0.13 * R, 0.03 * R, green, 0.95);
        for (const s of [-1, 1])
          for (const f of [0.45, 0.7]) {
            const a2 = a + s * 0.75;
            const [mx, my] = [x + ca * len * f, y + sa * len * f];
            paint.stroke(mx, my, mx + Math.cos(a2) * 0.17 * R, my + Math.sin(a2) * 0.17 * R, 0.05 * R, 0.015 * R, green, 0.9);
          }
        if (h(q++) < 0.8)
          paint.stroke(
            x + ca * r * 0.35,
            y + sa * r * 0.35,
            x + ca * len * 0.86,
            y + sa * len * 0.86,
            0.17 * R,
            0.05 * R,
            mix(shade, w.accent, lit),
            0.45 + 0.45 * lit,
          );
      }
    }
    paint.ball(x, y, 0.13 * R, shade, w.accent);
  } else {
    const chunks = 2 + Math.floor(h(1) * 2);
    for (let c = 0; c < chunks; c++) {
      const cx = x + (h(10 + c) - 0.5) * 0.8 * S;
      const cy = y + (h(20 + c) - 0.5) * 0.7 * S;
      const R = (0.42 + 0.22 * h(30 + c)) * S;
      const m = 9;
      const vx: number[] = [];
      const vy: number[] = [];
      for (let i = 0; i < m; i++) {
        const ang = (i / m) * Math.PI * 2 + (h(40 + c * 12 + i) - 0.5) * 0.5;
        const rad = R * (0.72 + 0.3 * h(80 + c * 12 + i));
        vx.push(cx + Math.cos(ang) * rad);
        vy.push(cy + Math.sin(ang) * rad * 0.9);
      }
      paint.shadow(cx + 0.22 * R, cy + 0.28 * R, R * 1.1, 0.32);
      const fx = cx - 0.14 * R;
      const fy = cy - 0.16 * R;
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        const mid = Math.atan2((vy[i] + vy[j]) / 2 - cy, (vx[i] + vx[j]) / 2 - cx);
        const lit = clamp01(0.5 + 0.5 * Math.cos(mid - dirAngle) + (h(120 + c * 12 + i) - 0.5) * 0.3);
        paint.tri(fx, fy, vx[i], vy[i], vx[j], vy[j], mix(w.colors[0], w.colors[1], lit));
      }
      for (let k = 0; k < 14; k++) {
        const a = h(160 + c * 20 + k) * Math.PI * 2;
        const rr = Math.sqrt(h(200 + c * 20 + k)) * 0.78 * R;
        paint.disc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0.035 * R + 0.4, k % 2 ? w.colors[0] : w.colors[1], 0.4);
      }
      for (let k = 0; k < 3; k++) paint.ellipse(cx - 0.25 * R + h(240 + k) * 0.3 * R, cy - 0.3 * R + h(250 + k) * 0.2 * R, 0.16 * R, 0.1 * R, w.accent, 0.45);
    }
  }
}

export function difficultReal(paint: Paint, style: BiomeStyle, x: number, y: number, S: number, h: (k: number) => number): void {
  const d = style.difficult;
  const dark = d.colors[0];
  const light = d.colors[d.colors.length - 1];
  if (d.kind === 'bush') {
    paint.shadow(x + 0.1 * S, y + 0.14 * S, 0.5 * S, 0.3);
    for (let i = 0; i < 20; i++) {
      const a = h(10 + i) * Math.PI * 2;
      const rr = Math.sqrt(h(40 + i)) * 0.5 * S;
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * 0.85;
      const lit = clamp01(0.5 - 0.5 * ((px - x) / S) - 0.6 * ((py - y) / S) + (h(70 + i) - 0.5) * 0.5);
      const size = (0.07 + 0.06 * h(100 + i)) * S;
      paint.ellipse(px, py, size, size * 0.8, mix(dark, light, lit), 0.95);
    }
  } else if (d.kind === 'reeds') {
    const n = 16 + Math.floor(h(1) * 7);
    for (let k = 0; k < n; k++) {
      const bx = x + (h(10 + k) - 0.5) * 1.2 * S;
      const by = y + (h(40 + k) - 0.5) * 0.9 * S + 0.25 * S;
      const len = (0.4 + 0.45 * h(70 + k)) * S;
      const lean = (h(100 + k) - 0.5) * 0.6;
      const mx = bx + lean * len * 0.4;
      const my = by - len * 0.55;
      const ex = bx + lean * len;
      const ey = by - len;
      const col = mix(d.colors[0], d.colors[Math.min(d.colors.length - 1, 1 + Math.floor(h(130 + k) * (d.colors.length - 1)))], h(160 + k));
      paint.stroke(bx, by, mx, my, 0.045 * S, 0.035 * S, col, 0.95);
      paint.stroke(mx, my, ex, ey, 0.035 * S, 0.012 * S, col, 0.95);
      if (h(190 + k) < 0.22) paint.stroke(mx + (ex - mx) * 0.5, my + (ey - my) * 0.5, ex, ey, 0.1 * S, 0.08 * S, [92, 62, 42]);
    }
  } else if (d.kind === 'drift') {
    // deep snow: soft swells that melt into each other, fine lines left by the wind
    for (let k = 0; k < 3; k++) {
      const cx = x + (h(10 + k) - 0.5) * 0.9 * S;
      const cy = y + (k - 1) * 0.42 * S;
      const r = (0.34 + 0.16 * h(20 + k)) * S;
      paint.shadow(cx + 0.14 * S, cy + 0.15 * S, r, 0.32, dark);
      paint.shadow(cx - 0.06 * S, cy - 0.06 * S, r, 0.8, light);
    }
    for (let k = 0; k < 4; k++) {
      const x0 = x + (h(30 + k) - 0.8) * 0.7 * S;
      const y0 = y + (k - 1.5) * 0.26 * S;
      paint.stroke(x0, y0, x0 + (0.4 + 0.3 * h(40 + k)) * S, y0 + 0.06 * S, 0.02 * S, 0.02 * S, dark, 0.35);
    }
  } else if (d.kind === 'marram') {
    const [shadow, g0, g1, sand] = d.colors;
    paint.shadow(x + 0.14 * S, y + 0.16 * S, 0.6 * S, 0.3, shadow);
    paint.shadow(x - 0.1 * S, y - 0.05 * S, 0.5 * S, 0.5, sand);
    const n = 24 + Math.floor(h(1) * 12);
    for (let k = 0; k < n; k++) {
      const bx = x + (h(10 + k) - 0.5) * 1.15 * S;
      const by = y + (h(60 + k) - 0.5) * 0.8 * S + 0.12 * S;
      const len = (0.2 + 0.25 * h(110 + k)) * S;
      const lean = 0.35 + (h(160 + k) - 0.5) * 0.9;
      paint.stroke(bx, by, bx + lean * len, by - len, 0.035 * S, 0.01 * S, mix(g0, g1, h(210 + k)), 0.92);
    }
  } else if (d.kind === 'dune') {
    // a soft drift: light slope to the north-west, shaded lee to the south-east, fine wind ripples
    const cx = x + (h(1) - 0.5) * 0.3 * S;
    paint.ellipse(cx + 0.12 * S, y + 0.1 * S, 0.7 * S, 0.24 * S, dark, 0.2);
    paint.ellipse(cx - 0.1 * S, y - 0.06 * S, 0.62 * S, 0.2 * S, light, 0.26);
    for (let k = 0; k < 6; k++) {
      const yy = y + (k - 2.5) * 0.15 * S;
      const x0 = cx - (0.3 + 0.2 * h(10 + k)) * S;
      paint.stroke(x0, yy, x0 + (0.45 + 0.3 * h(20 + k)) * S, yy + (h(30 + k) - 0.5) * 0.05 * S, 0.02 * S, 0.02 * S, light, 0.3);
    }
  } else {
    for (let k = 0; k < 4; k++) {
      const px = x + (h(10 + k) - 0.5) * 0.9 * S;
      const py = y + (h(20 + k) - 0.5) * 0.8 * S;
      const rr = (0.12 + 0.1 * h(30 + k)) * S;
      paint.shadow(px + 0.06 * S, py + 0.08 * S, rr * 1.2, 0.3);
      paint.ball(px, py, rr, dark, light);
    }
  }
}

/** The decorations that look different in the realistic style; false = the cartoon sprite is fine (bones, logs ...). */
export function scatterReal(paint: Paint, sc: Scatter, x: number, y: number, S: number, h: (k: number) => number): boolean {
  const col = sc.colors[Math.min(sc.colors.length - 1, Math.floor(h(0) * sc.colors.length))];
  if (sc.kind === 'flower') {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + h(1) * 2;
      paint.disc(x + Math.cos(a) * 0.04 * S, y + Math.sin(a) * 0.04 * S, 0.035 * S + 0.4, col, 0.95);
    }
    paint.disc(x, y, 0.02 * S + 0.3, mix(col, [150, 110, 30], 0.6));
    return true;
  }
  if (sc.kind === 'tuft') {
    for (let k = -2; k <= 2; k++) {
      const c2 = sc.colors[Math.min(sc.colors.length - 1, Math.floor(h(6 + k) * sc.colors.length))];
      paint.stroke(x + k * 0.04 * S, y, x + k * 0.1 * S, y - (0.16 + 0.1 * h(2 + k)) * S, 0.03 * S, 0.01 * S, c2, 0.95);
    }
    return true;
  }
  if (sc.kind === 'pebble') {
    const r = (0.07 + 0.05 * h(1)) * S;
    paint.shadow(x + 0.04 * S, y + 0.05 * S, r * 1.5, 0.28);
    paint.ball(x, y, r, mix(col, [30, 28, 26], 0.4), mix(col, [255, 252, 245], 0.2));
    return true;
  }
  if (sc.kind === 'lily') {
    const r = (0.26 + 0.07 * h(1)) * S;
    paint.shadow(x + 0.03 * S, y + 0.05 * S, r * 1.1, 0.25, [4, 14, 10]);
    paint.ellipse(x, y, r, r * 0.75, mix(sc.colors[0], [10, 30, 16], 0.2));
    paint.ellipse(x - r * 0.15, y - r * 0.12, r * 0.6, r * 0.4, mix(sc.colors[0], [200, 240, 170], 0.2), 0.55);
    const a = h(3) * Math.PI * 2;
    paint.stroke(x, y, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.75, 0.03 * S, 0.03 * S, [20, 50, 38], 0.8); // the slit of the pad
    if (sc.colors[1] && h(2) < 0.35) paint.disc(x, y - 0.02 * S, 0.06 * S + 0.4, sc.colors[1]);
    return true;
  }
  return false;
}
