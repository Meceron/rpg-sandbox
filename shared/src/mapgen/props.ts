// The furniture of the buildings, painted with the same tools and light as every other sprite.
import type { RGB } from './biomes';
import type { PropKind } from './buildings';
import { Paint, mix } from './paint';

const WOOD: RGB = [150, 106, 64];
const DARK: RGB = [84, 56, 36];
const LIGHT: RGB = [196, 150, 100];
const STONE: RGB = [150, 148, 144];
const IRON: RGB = [62, 66, 74];
const STEEL: RGB = [172, 180, 190];
const CELL = Math.sqrt(3); // the width of a cell in hex sizes: neighbouring counters, tables and stalls join up

function box(p: Paint, x0: number, y0: number, x1: number, y1: number, fill: RGB, edge: RGB, S: number): void {
  const d = 0.09 * S;
  p.tri(x0 + d, y0 + d, x1 + d, y0 + d, x1 + d, y1 + d, [10, 8, 6], 0.32);
  p.tri(x0 + d, y0 + d, x1 + d, y1 + d, x0 + d, y1 + d, [10, 8, 6], 0.32);
  p.tri(x0, y0, x1, y0, x1, y1, fill);
  p.tri(x0, y0, x1, y1, x0, y1, fill);
  const w = 0.05 * S;
  p.stroke(x0, y1, x1, y1, w, w, edge);
  p.stroke(x1, y0, x1, y1, w, w, edge);
  p.stroke(x0, y0, x0, y1, w, w, edge);
  p.stroke(x0, y0, x1, y0, w, w, mix(fill, [255, 245, 215], 0.35));
}

/** Draw one piece of furniture around the centre of its cell. `S` is the hex size, `h` the cell's random numbers; `across` = turned by a quarter. */
export function drawProp(p: Paint, kind: PropKind, x: number, y: number, S: number, h: (k: number) => number, across = false): void {
  const rect = (l: number, t: number, r: number, b: number, fill: RGB, edge: RGB) =>
    across ? box(p, x + t * S, y + l * S, x + b * S, y + r * S, fill, edge, S) : box(p, x + l * S, y + t * S, x + r * S, y + b * S, fill, edge, S);
  const spot = (dx: number, dy: number): [number, number] => (across ? [x + dy * S, y + dx * S] : [x + dx * S, y + dy * S]);
  const half = CELL / 2;
  if (kind === 'table') {
    for (const [dx, dy] of [
      [-0.6, 0],
      [0.6, 0],
      [0, -0.56],
      [0, 0.56],
    ])
      p.ball(x + dx * S, y + dy * S, 0.15 * S, DARK, WOOD);
    p.disc(x + 0.08 * S, y + 0.1 * S, 0.44 * S, [10, 8, 6], 0.32);
    p.disc(x, y, 0.44 * S, DARK);
    p.disc(x, y, 0.38 * S, LIGHT);
    p.disc(x - 0.14 * S, y - 0.08 * S, 0.08 * S, h(1) < 0.5 ? [206, 200, 186] : [120, 84, 50]);
    p.disc(x + 0.15 * S, y + 0.1 * S, 0.06 * S, [214, 178, 96]);
  } else if (kind === 'longtable') {
    for (const s of [-0.62, 0.62]) rect(s - 0.1, -0.7, s + 0.1, 0.7, WOOD, DARK);
    rect(-0.36, -0.75, 0.36, 0.75, LIGHT, DARK);
    for (const s of [-0.38, 0.38]) p.disc(...spot((h(2) - 0.5) * 0.3, s), 0.1 * S, [206, 200, 186]);
  } else if (kind === 'bed') {
    const cloth: RGB[] = [
      [150, 58, 52],
      [64, 92, 136],
      [92, 118, 70],
    ];
    rect(-0.45, -0.68, 0.45, 0.68, [226, 218, 200], DARK);
    rect(-0.42, -0.16, 0.42, 0.64, cloth[Math.min(2, Math.floor(h(1) * 3))], DARK);
    p.ellipse(...spot(0, -0.42), (across ? 0.14 : 0.3) * S, (across ? 0.3 : 0.14) * S, [248, 244, 234]);
  } else if (kind === 'counter') {
    rect(-half, -0.34, half, 0.34, LIGHT, DARK);
    if (h(1) < 0.6) p.ball(...spot(h(2) - 0.5, -0.05), 0.11 * S, DARK, [220, 190, 120]);
  } else if (kind === 'shelf') {
    rect(-0.55, -0.42, 0.55, 0.42, DARK, [48, 32, 22]);
    const goods: RGB[] = [
      [176, 70, 58],
      [72, 116, 150],
      [204, 172, 88],
      [98, 140, 84],
    ];
    for (let k = 0; k < 8; k++) p.ball(...spot(-0.38 + (k % 4) * 0.25, k < 4 ? -0.18 : 0.18), 0.1 * S, [60, 44, 34], goods[Math.floor(h(3 + k) * 3.99)]);
  } else if (kind === 'hearth') {
    rect(-0.7, -0.5, 0.7, 0.4, STONE, [70, 68, 70]);
    rect(-0.45, -0.3, 0.45, 0.32, [40, 32, 30], [28, 22, 20]);
    p.disc(x, y, 0.7 * S, [255, 170, 70], 0.16);
    p.ellipse(x, y + 0.04 * S, 0.3 * S, 0.2 * S, [226, 96, 34]);
    p.ellipse(x, y + 0.06 * S, 0.17 * S, 0.12 * S, [252, 206, 96]);
  } else if (kind === 'altar') {
    rect(-0.8, -0.42, 0.8, 0.42, [214, 208, 196], [104, 100, 98]);
    rect(-0.3, -0.42, 0.3, 0.46, [156, 44, 48], [212, 176, 84]);
    p.disc(x, y - 0.04 * S, 0.14 * S, [236, 204, 104]);
  } else if (kind === 'pew') {
    rect(-half, -0.14, half, 0.3, WOOD, DARK);
    rect(-half, 0.24, half, 0.4, DARK, [48, 32, 22]);
  } else if (kind === 'throne') {
    rect(-0.46, -0.5, 0.46, 0.46, [206, 168, 72], [110, 80, 34]);
    rect(-0.3, -0.24, 0.3, 0.4, [160, 40, 48], [110, 26, 34]);
    for (const s of [-0.4, 0.4]) p.ball(x + s * S, y - 0.46 * S, 0.1 * S, [140, 100, 40], [250, 222, 130]);
  } else if (kind === 'rug') {
    const [w, t] = [half * S, 0.77 * S];
    p.tri(x - w, y - t, x + w, y - t, x + w, y + t, [150, 42, 48]);
    p.tri(x - w, y - t, x + w, y + t, x - w, y + t, [150, 42, 48]);
    if (across) for (const s of [-1, 1]) p.stroke(x - w, y + s * t * 0.9, x + w, y + s * t * 0.9, 0.07 * S, 0.07 * S, [216, 178, 90]);
    else for (const s of [-1, 1]) p.stroke(x + s * w * 0.9, y - t, x + s * w * 0.9, y + t, 0.07 * S, 0.07 * S, [216, 178, 90]);
  } else if (kind === 'candle') {
    p.disc(x, y, 0.55 * S, [255, 210, 120], 0.16);
    p.ball(x, y, 0.16 * S, [110, 84, 40], [226, 190, 104]);
    p.disc(x, y - 0.02 * S, 0.07 * S, [255, 244, 190]);
  } else if (kind === 'stall') {
    // a striped awning seen from above
    const cloth: RGB[] = [
      [178, 58, 50],
      [60, 104, 150],
      [82, 130, 74],
    ];
    const c = cloth[Math.min(2, Math.floor(h(1) * 3))];
    rect(-half, -0.6, half, 0.5, c, mix(c, [0, 0, 0], 0.4));
    for (let k = 0; k < 3; k++) {
      const x0 = x + (-half + 0.14 + k * (CELL / 3)) * S;
      p.tri(x0, y - 0.56 * S, x0 + 0.28 * S, y - 0.56 * S, x0 + 0.28 * S, y + 0.46 * S, [238, 230, 212]);
      p.tri(x0, y - 0.56 * S, x0 + 0.28 * S, y + 0.46 * S, x0, y + 0.46 * S, [238, 230, 212]);
    }
    p.stroke(x - half * S, y - 0.05 * S, x + half * S, y - 0.05 * S, 0.05 * S, 0.05 * S, mix(c, [0, 0, 0], 0.45), 0.6);
  } else if (kind === 'well') {
    p.disc(x + 0.1 * S, y + 0.13 * S, 0.62 * S, [10, 8, 6], 0.32);
    p.disc(x, y, 0.62 * S, [84, 82, 84]);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      p.ball(x + Math.cos(a) * 0.5 * S, y + Math.sin(a) * 0.5 * S, 0.15 * S, [92, 90, 90], [196, 192, 184]);
    }
    p.disc(x, y, 0.38 * S, [28, 60, 78]);
    p.stroke(x - 0.55 * S, y, x + 0.55 * S, y, 0.09 * S, 0.09 * S, WOOD);
  } else if (kind === 'stairsup' || kind === 'stairsdown') {
    // steps in a frame: they get lighter upwards, darker down into the hole
    const up = kind === 'stairsup';
    rect(-0.6, -0.68, 0.6, 0.68, DARK, [48, 32, 22]);
    for (let k = 0; k < 6; k++) {
      const t = (up ? 5 - k : k) / 5;
      rect(-0.48, -0.6 + k * 0.2, 0.48, -0.43 + k * 0.2, up ? mix(WOOD, [236, 204, 150], t) : mix([22, 18, 18], WOOD, t), [48, 32, 22]);
    }
  } else if (kind === 'forge') {
    rect(-0.72, -0.56, 0.72, 0.5, STONE, [70, 68, 70]);
    p.disc(x, y, 0.8 * S, [255, 150, 60], 0.2);
    p.disc(x, y, 0.38 * S, [42, 24, 20]);
    p.disc(x, y, 0.29 * S, [216, 78, 30]);
    p.disc(x + 0.03 * S, y + 0.03 * S, 0.15 * S, [252, 206, 96]);
  } else if (kind === 'anvil') {
    p.disc(x + 0.08 * S, y + 0.1 * S, 0.44 * S, [10, 8, 6], 0.32);
    p.disc(x, y, 0.44 * S, DARK);
    p.disc(x, y, 0.37 * S, LIGHT);
    rect(-0.34, -0.16, 0.34, 0.16, STEEL, IRON);
    p.ball(...spot(0.44, 0), 0.11 * S, IRON, STEEL);
  } else if (kind === 'grindstone') {
    rect(-0.46, -0.36, 0.46, -0.2, WOOD, DARK);
    rect(-0.46, 0.2, 0.46, 0.36, WOOD, DARK);
    rect(-0.42, -0.14, 0.42, 0.14, STONE, [70, 68, 70]);
  } else if (kind === 'workbench') {
    rect(-0.76, -0.36, 0.76, 0.36, WOOD, DARK);
    p.stroke(...spot(-0.5, -0.12), ...spot(-0.1, 0.1), 0.06 * S, 0.06 * S, STEEL);
    p.ball(...spot(0.4, 0), 0.13 * S, IRON, STEEL);
  } else if (kind === 'weaponrack') {
    rect(-0.7, -0.22, 0.7, 0.22, DARK, [48, 32, 22]);
    for (const s of [-0.45, 0, 0.45]) p.stroke(...spot(s, -0.42), ...spot(s, 0.42), 0.05 * S, 0.05 * S, STEEL);
  } else if (kind === 'sacks') {
    for (const [dx, dy] of [
      [-0.2, 0.12],
      [0.22, 0.14],
      [0.02, -0.18],
    ])
      p.ball(x + dx * S, y + dy * S, 0.27 * S, [104, 84, 56], [198, 174, 130]);
  } else if (kind === 'cart') {
    for (const s of [-0.5, 0.5]) rect(-0.3, s - 0.08, 0.3, s + 0.08, DARK, [48, 32, 22]);
    rect(-0.7, -0.4, 0.6, 0.4, WOOD, DARK);
    rect(-0.6, -0.3, 0.5, 0.3, LIGHT, DARK);
    for (const s of [-0.24, 0.24]) p.stroke(...spot(0.6, s), ...spot(1.1, s), 0.05 * S, 0.05 * S, DARK);
  } else if (kind === 'statue') {
    rect(-0.42, -0.42, 0.42, 0.42, STONE, [70, 68, 70]);
    p.ball(x, y, 0.3 * S, [104, 102, 104], [214, 210, 202]);
    p.ball(x, y - 0.06 * S, 0.14 * S, [130, 128, 128], [236, 232, 224]);
  } else if (kind === 'crate') {
    rect(-0.38, -0.38, 0.38, 0.38, WOOD, DARK);
    p.stroke(x - 0.36 * S, y - 0.36 * S, x + 0.36 * S, y + 0.36 * S, 0.05 * S, 0.05 * S, DARK, 0.8);
    p.stroke(x + 0.36 * S, y - 0.36 * S, x - 0.36 * S, y + 0.36 * S, 0.05 * S, 0.05 * S, DARK, 0.8);
  } else {
    // a barrel
    p.ellipse(x + 0.09 * S, y + 0.12 * S, 0.36 * S, 0.32 * S, [10, 8, 6], 0.32);
    p.ball(x, y, 0.34 * S, DARK, LIGHT);
    p.disc(x, y, 0.27 * S, [72, 72, 80], 0.9);
    p.ball(x, y, 0.23 * S, [100, 70, 44], LIGHT);
  }
}
