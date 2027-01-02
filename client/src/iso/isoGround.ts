// The ground of the isometric view: the map's own picture, with the trees painted on it covered by ground (they stand there in space now),
// and the veil over what a player does not know.
import { hexAt, R3, wallX, wallZ, wildCells, type Cells } from './isoPlan';

/** Where the picture lies: a hex has its corners at 1. */
export const LEFT = -R3 / 2;
export const BACK = -1;
export const widthOf = (cols: number): number => R3 * (cols + 0.5);
export const depthOf = (rows: number): number => 1.5 * rows + 0.5;

const canvas = (w: number, h: number): HTMLCanvasElement => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });

type Rgb = [number, number, number];
/** The colour of the picture at a place, from a small copy of it. */
export type Sampler = (x: number, z: number) => Rgb;
export function sampler(img: CanvasImageSource, cols: number, rows: number): Sampler {
  const per = 3; // pixels a unit: a cell is an average of a few
  const small = canvas(widthOf(cols) * per, depthOf(rows) * per);
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, small.width, small.height);
  const { data, width, height } = ctx.getImageData(0, 0, small.width, small.height);
  return (x, z) => {
    const px = Math.max(0, Math.min(width - 1, Math.floor((x - LEFT) * per)));
    const py = Math.max(0, Math.min(height - 1, Math.floor((z - BACK) * per)));
    const i = (py * width + px) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
}

/** For every tree the cell of open ground to cover it with: a near one of the usual colour (not a road, not a field). */
export function covers(trees: [number, number][], cells: Cells, colour: Sampler): Map<string, [number, number]> {
  const open = (c: number, r: number) =>
    cells.ch(c, r) === '.' && !cells.part(c, r) && cells.known(c, r) && c >= 0 && r >= 0 && c < cells.cols && r < cells.rows;
  const beside = (c: number, r: number): [number, number][] =>
    [[-1, 0], [1, 0], [r & 1 ? 0 : -1, -1], [r & 1 ? 1 : 0, -1], [r & 1 ? 0 : -1, 1], [r & 1 ? 1 : 0, 1]].map(([a, b]) => [c + a, r + b]); // prettier-ignore
  const all: [number, number][] = [];
  for (let r = 0; r < cells.rows; r++) for (let c = 0; c < cells.cols; c++) if (open(c, r)) all.push([c, r]);
  const clear = all.filter(([c, r]) => beside(c, r).every(([a, b]) => cells.ch(a, b) === '.' || cells.ch(a, b) === ','));
  let pool = clear.length > 5 ? clear : all;
  const near = pool.filter(([c, r]) => beside(c, r).some(([a, b]) => beside(a, b).some(([d, e]) => cells.ch(d, e) === '#')));
  const seen = (near.length > 5 ? near : pool).map(([c, r]) => colour(...hexAt(c, r)));
  const middle = [0, 1, 2].map((k) => seen.map((x) => x[k]).sort((a, b) => a - b)[seen.length >> 1] ?? 0);
  const off = ([c, r]: [number, number]) => colour(...hexAt(c, r)).reduce((s, v, k) => s + Math.abs(v - middle[k]), 0);
  const usual = pool.filter((p) => off(p) < 48);
  if (usual.length > 3) pool = usual;
  const byPlace = new Map<string, [number, number][]>();
  for (const p of pool) {
    const key = `${p[0] >> 3},${p[1] >> 3}`;
    byPlace.set(key, [...(byPlace.get(key) ?? []), p]);
  }
  const out = new Map<string, [number, number]>();
  if (!pool.length) return out;
  for (const [c, r] of trees) {
    let best: [number, number] | null = null;
    for (let ring = 0; ring < 20 && !best; ring++) {
      let least = Infinity;
      for (let y = (r >> 3) - ring; y <= (r >> 3) + ring; y++)
        for (let x = (c >> 3) - ring; x <= (c >> 3) + ring; x++)
          if (Math.max(Math.abs(y - (r >> 3)), Math.abs(x - (c >> 3))) === ring)
            for (const p of byPlace.get(`${x},${y}`) ?? []) {
              const d = (p[0] - c) ** 2 + (p[1] - r) ** 2 + ((p[0] * 7 + p[1] * 13 + c * 5 + r * 3) % 9); // not the same one for all
              if (d < least) [least, best] = [d, p];
            }
    }
    out.set(`${c},${r}`, best ?? pool[(c * 31 + r * 17) % pool.length]);
  }
  return out;
}

/** The picture of the ground. It is kept and worked on further when a player learns of more trees. */
export class GroundPicture {
  readonly canvas: HTMLCanvasElement;
  readonly colour: Sampler;
  private covered = new Set<string>();
  private readonly scale: number;
  constructor(
    private img: HTMLImageElement,
    cols: number,
    rows: number,
    limit: number,
  ) {
    const small = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight));
    this.canvas = canvas(img.naturalWidth * small, img.naturalHeight * small);
    this.canvas.getContext('2d')!.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
    this.scale = this.canvas.width / widthOf(cols);
    this.colour = sampler(img, cols, rows);
  }

  /** Covers the trees that are not covered yet; answers whether anything changed. */
  cover(cells: Cells, bushes: boolean): boolean {
    const all = [...wildCells(cells, '#'), ...(bushes ? wildCells(cells, ',') : [])];
    const fresh = all.filter(([c, r]) => !this.covered.has(`${c},${r}`));
    if (!fresh.length) return false;
    const from = covers(fresh, cells, this.colour);
    const k = this.scale;
    const ctx = this.canvas.getContext('2d')!;
    const R = 1.5 * k;
    const stamp = canvas(R * 2, R * 2);
    const s = stamp.getContext('2d')!;
    const fade = s.createRadialGradient(R, R, R * 0.62, R, R, R);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, '#0000');
    const back = this.img.naturalWidth / this.canvas.width; // the patches come from the picture as it was
    const px = (x: number, z: number): [number, number] => [(x - LEFT) * k, (z - BACK) * k];
    const touched = new Set<number>();
    for (const [c, r] of fresh) {
      const at = from.get(`${c},${r}`);
      if (!at) continue;
      const [sx, sy] = px(...hexAt(...at));
      const [x, y] = px(...hexAt(c, r));
      s.globalCompositeOperation = 'copy';
      s.drawImage(this.img, (sx - R) * back, (sy - R) * back, R * 2 * back, R * 2 * back, 0, 0, R * 2, R * 2);
      s.globalCompositeOperation = 'destination-in';
      s.fillStyle = fade;
      s.fillRect(0, 0, R * 2, R * 2);
      ctx.drawImage(stamp, x - R, y - R);
      this.covered.add(`${c},${r}`);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (c + dc >= 0 && c + dc < cells.cols) touched.add((r + dr) * cells.cols + c + dc);
    }
    // the patches went over the edge of houses and water: those come back as they were
    const near = (c: number, r: number) => touched.has(r * cells.cols + c);
    ctx.save();
    ctx.beginPath();
    for (const p of cells.built) {
      if (p.kind === 'townwall' || p.kind === 'palisade') continue;
      let beside = false;
      for (let r = p.row; r < p.row + p.h && !beside; r++) for (let c = p.col; c < p.col + p.w && !beside; c++) beside = near(c, r);
      if (!beside) continue;
      const [x0, y0] = px(wallX(p.col) - 0.25, wallZ(p.row) - 0.25);
      const [x1, y1] = px(wallX(p.col + p.w - 1) + 0.25, wallZ(p.row + p.h - 1) + 0.25);
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
    }
    for (const [c, r] of wildCells(cells, '~')) if (near(c, r)) this.hex(ctx, c, r, 1);
    ctx.clip();
    ctx.drawImage(this.img, 0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();
    return true;
  }

  private hex(ctx: CanvasRenderingContext2D, c: number, r: number, size: number): void {
    const [x, z] = hexAt(c, r);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      const [px, py] = [(x - LEFT + size * Math.cos(a)) * this.scale, (z - BACK + size * Math.sin(a)) * this.scale];
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
}

/** The veil: black over what a player never saw, half of it over what they only remember. */
export function paintFog(fog: string[], cols: number, rows: number, into: HTMLCanvasElement): void {
  const k = Math.min(10, 2048 / widthOf(cols), 2048 / depthOf(rows));
  into.width = Math.round(widthOf(cols) * k);
  into.height = Math.round(depthOf(rows) * k);
  const ctx = into.getContext('2d')!;
  ctx.fillStyle = '#07080b';
  ctx.fillRect(0, 0, into.width, into.height);
  const holes = (states: string) => {
    ctx.beginPath();
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        if (!states.includes(fog[r]?.[c] ?? '0')) continue;
        const [x, z] = hexAt(c, r);
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 180) * (60 * i - 30);
          const [px, py] = [(x - LEFT + 1.06 * Math.cos(a)) * k, (z - BACK + 1.06 * Math.sin(a)) * k];
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
      }
    ctx.fill();
  };
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  holes('12');
  ctx.fillStyle = '#000';
  holes('2');
}
