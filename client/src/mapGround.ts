// The ground of the battle map (the picture, the cells' terrain) and the fog over it. They hold thousands of cells, and drawing those
// again for every step of a zoom made it stutter. So the whole of it is one drawing on a layer of its own (a "sheet"), which the browser
// draws once; a movement only slides and scales that layer, like a picture in a game. When the map stands still close by, the part on
// the screen gets a second, sharp sheet over it.
import { TERRAINS, hexToPixel, offsetToAxial, unlit, type Ambient, type Terrain } from '@rpg/shared';
import { TURN, UPRIGHT, rectOffScreen, rectOnScreen, visibleRect, type MapRect, type Pan } from './mapView';

/** A cell, as far as its drawing needs it. */
export interface GroundCell {
  col: number;
  row: number;
  key: string;
  x: number;
  y: number;
  /** Its outline as an SVG path. */
  seg: string;
  /** Slightly oversized, so no hairline of the ground shows between two fogged cells. */
  fseg: string;
}
export interface Ink {
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeOpacity: number;
  strokeWidth: number;
}
export type Inks = Record<string, Ink>;

/** The colours of the look, as the style sheets give them to the hidden samples (`data-ink`) inside `el`. */
export function readInks(el: Element): Inks {
  const out: Inks = {};
  el.querySelectorAll<SVGElement>('[data-ink]').forEach((s) => {
    const c = getComputedStyle(s);
    out[s.dataset.ink!] = {
      fill: c.fill,
      fillOpacity: Number(c.fillOpacity),
      stroke: c.stroke,
      strokeOpacity: Number(c.strokeOpacity),
      strokeWidth: parseFloat(c.strokeWidth),
    };
  });
  return out;
}

/** Cells are kept in blocks of this many columns and rows: only the blocks on the screen are drawn. */
const BLOCK = 16;
/** The whole map is drawn this many times bigger than what fits the window: up to that zoom it is sharp by itself. */
const READY = 2;
/** The longest side of that drawing, in the screen's pixels. */
const READY_SIDE = 4096;
/** On the way it is drawn again only when it is magnified more than this, and then only up to so many cells: it costs a frame. */
const COARSE = 3;
const ON_THE_WAY = 2500;
/** The sharp sheet goes beyond the screen by this part of it on every side, so a short pan finds it there. */
const MARGIN = 0.2;

export interface Block extends MapRect {
  id: string;
  /** What of the cells is drawn how: the ink's name to the cells' outlines. */
  parts: Map<string, string>;
}

/** The cells sorted into blocks and, within a block, by ink (null: the cell is not drawn). */
export function sortCells(cells: GroundCell[], inkOf: (c: GroundCell) => string | null, outline: 'seg' | 'fseg', size: number): Block[] {
  const blocks = new Map<string, { x0: number; y0: number; x1: number; y1: number; parts: Map<string, string[]> }>();
  for (const c of cells) {
    const ink = inkOf(c);
    if (!ink) continue;
    const id = `${Math.floor(c.col / BLOCK)},${Math.floor(c.row / BLOCK)}`;
    let b = blocks.get(id);
    if (!b) blocks.set(id, (b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, parts: new Map() }));
    b.x0 = Math.min(b.x0, c.x - size);
    b.y0 = Math.min(b.y0, c.y - size);
    b.x1 = Math.max(b.x1, c.x + size);
    b.y1 = Math.max(b.y1, c.y + size);
    const list = b.parts.get(ink);
    if (list) list.push(c[outline]);
    else b.parts.set(ink, [c[outline]]);
  }
  return [...blocks].map(([id, b]) => ({
    id,
    x: b.x0,
    y: b.y0,
    w: b.x1 - b.x0,
    h: b.y1 - b.y0,
    parts: new Map([...b.parts].map(([k, v]) => [k, v.join('')])),
  }));
}
/**
 * Everything of the rectangle `at` that is outside the cells. The picture is a rectangle, the grid's edge is jagged: what shows of the picture
 * between the two would tell a player where a river or a road meets the edge of a land they have not seen.
 */
export function aroundGrid(cols: number, rows: number, size: number, at: MapRect): string {
  const edge: string[] = [];
  /** A corner of a cell (1: upper right, then clockwise by 60 degrees). */
  const corner = (col: number, row: number, nth: number) => {
    const { q, r } = offsetToAxial(col, row);
    const { x, y } = hexToPixel(q, r, size);
    const angle = (Math.PI / 180) * (60 * nth - 90);
    edge.push(`${(x + size * Math.cos(angle)).toFixed(2)},${(y + size * Math.sin(angle)).toFixed(2)}`);
  };
  // the other way around than the rectangle and the cells: that makes it a hole, which a cell's outline may overlap
  for (let col = cols - 1; col >= 0; col--) for (const nth of [1, 0, 5]) corner(col, 0, nth);
  for (let row = 0; row < rows; row++) for (const nth of [5, 4]) corner(0, row, nth);
  for (let col = 0; col < cols; col++) for (const nth of [4, 3, 2]) corner(col, rows - 1, nth);
  for (let row = rows - 1; row >= 0; row--) for (const nth of [2, 1]) corner(cols - 1, row, nth);
  const [x0, y0, x1, y1] = [at.x, at.y, at.x + at.w, at.y + at.h];
  return `M${x0},${y0}L${x1},${y0}L${x1},${y1}L${x0},${y1}ZM${edge.join('L')}Z`;
}
/** What covers the picture beyond the cells: what an unlit, unexplored cell has. A player's fog hides it all, whatever the light. */
export function beyondInks(ambient: Ambient | undefined, fog: boolean, isDm: boolean): string[] {
  const dark = ambient && !(fog && !isDm) ? [`dark-${unlit(ambient)}`] : [];
  return [...dark, ...(fog ? ['fog-hidden'] : [])];
}
/** The blocks as one outline per ink. */
export function joinBlocks(blocks: Block[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of blocks) for (const [ink, d] of b.parts) out.set(ink, (out.get(ink) ?? '') + d);
  return out;
}
const touches = (a: MapRect, b: MapRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The picture under the cells. */
export interface Under {
  url: string;
  at: MapRect;
  opacity: number;
}
interface Sheet {
  svg: SVGSVGElement;
  /** What is drawn goes in here: on a turned map it is turned. */
  root: SVGGElement;
  /** The screen's pixels per map unit it is drawn at. */
  scale: number;
  /** The part of the map that is on it, as the screen shows it. */
  at: MapRect;
  /** The blocks on it, and what they were drawn from. */
  drawn: Map<string, { from: string; g: SVGGElement }>;
}

const svgEl = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, String(v));
  return el;
};

/** The cells of the map in one element of the page. */
export class CellLayer {
  private blocks: Block[] = [];
  private inks: Inks = {};
  private under: Under | null = null;
  private veil: Block[] = [];
  private ready: Sheet | null = null;
  private near: Sheet | null = null;

  /**
   * @param holder the element that shows it, as big as the map's window
   * @param box the whole map, as the screen shows it
   * @param count how many cells the map has
   * @param turned the cells and the picture's place are given in the grid's geometry, the screen shows them turned
   */
  constructor(
    private readonly holder: HTMLElement,
    private readonly box: MapRect,
    private readonly count: number,
    private readonly turned = false,
  ) {}

  destroy(): void {
    this.holder.replaceChildren();
  }

  /** `veil`: the fog, drawn over the cells in the same drawing: a layer of its own would be one more to lay over the window in every frame. */
  set(blocks: Block[], inks: Inks, under: Under | null = null, veil: Block[] = []): void {
    this.blocks = blocks;
    this.inks = inks;
    this.under = under;
    this.veil = veil;
    if (this.ready) this.fill(this.ready);
    if (this.near) this.fill(this.near);
  }

  private sheet(scale: number, at: MapRect, dpr: number): Sheet {
    const svg = svgEl('svg', { preserveAspectRatio: 'none' });
    const root = svg.appendChild(svgEl('g', this.turned ? { transform: TURN } : {}));
    this.holder.append(svg);
    const s: Sheet = { svg, root, scale, at, drawn: new Map() };
    this.resize(s, scale, at, dpr);
    return s;
  }
  private resize(s: Sheet, scale: number, at: MapRect, dpr: number): void {
    s.scale = scale;
    s.at = at;
    s.svg.setAttribute('viewBox', `${at.x} ${at.y} ${at.w} ${at.h}`);
    s.svg.style.width = `${(at.w * scale) / dpr}px`;
    s.svg.style.height = `${(at.h * scale) / dpr}px`;
    // inside the map the drawing has no holes: told so, the browser does not draw what is under it at all
    s.svg.style.background = covers(this.under ? rectOnScreen(this.under.at, this.turned) : this.box, at) ? (this.inks.bottom?.fill ?? '') : '';
    this.fill(s);
  }

  private stroke(ink: string, d: string): SVGPathElement {
    const { fill, fillOpacity, stroke, strokeOpacity, strokeWidth } = this.inks[ink];
    return svgEl('path', { d, fill, 'fill-opacity': fillOpacity, stroke, 'stroke-opacity': strokeOpacity, 'stroke-width': strokeWidth });
  }

  /** Bring a sheet's drawing up to date: what has not changed on it stays, so the browser need not draw that again. */
  private fill({ root, at: shown, drawn }: Sheet): void {
    const at = rectOffScreen(shown, this.turned);
    const put = (id: string, from: string, make: () => SVGElement[]) => {
      const old = drawn.get(id);
      if (old?.from === from) return;
      const g = old?.g ?? root.appendChild(svgEl('g'));
      g.replaceChildren(...make());
      drawn.set(id, { from, g });
    };
    const look = JSON.stringify(this.inks);
    const { under } = this;
    // (always there, so that the picture stays under the cells)
    put('under', JSON.stringify([under, this.inks.bottom]), () => {
      if (!under) return [];
      const { x, y, w, h } = under.at;
      const up = rectOnScreen(under.at, this.turned); // the picture itself stays upright
      const image = svgEl('image', {
        href: under.url,
        x: up.x,
        y: up.y,
        width: up.w,
        height: up.h,
        opacity: under.opacity,
        preserveAspectRatio: 'none',
        ...(this.turned ? { transform: UPRIGHT } : {}),
      });
      return [this.stroke('bottom', `M${x} ${y}h${w}v${h}h${-w}z`), image];
    });
    const seen = this.blocks.filter((b) => touches(b, at));
    const ids = new Set(['under', 'veil', ...seen.map((b) => b.id)]);
    for (const [id, { g }] of drawn)
      if (!ids.has(id)) {
        g.remove();
        drawn.delete(id);
      }
    for (const b of seen)
      put(b.id, `${look}${!under}${[...b.parts].flat().join()}`, () => [
        ...(!under ? [...b.parts.values()].map((d) => this.stroke('bottom', d)) : []),
        ...[...b.parts].map(([ink, d]) => this.stroke(ink, d)),
      ]);
    // One outline: where two would meet, their soft edges let a thin line of the ground through.
    const veil = joinBlocks(this.veil.filter((b) => touches(b, at)));
    put('veil', look + JSON.stringify([...veil]), () => [...veil].map(([ink, d]) => this.stroke(ink, d)));
    const top = drawn.get('veil')!.g;
    if (root.lastChild !== top) root.append(top); // over the blocks that came later
  }

  /** Show what the window shows at a view; `still`: the map stands there, else it is on its way. */
  paint(view: Pan, still: boolean): void {
    const { box, holder } = this;
    const width = holder.clientWidth;
    const seen = visibleRect(view, box, width, holder.clientHeight);
    if (!seen) return;
    const dpr = window.devicePixelRatio || 1;
    const fine = (width / seen.w) * dpr;
    const ready = Math.min((READY * fine) / view.k, READY_SIDE / Math.max(box.w, box.h));
    if (!this.ready) this.ready = this.sheet(ready, box, dpr);
    else if (still && Math.abs(Math.log(ready / this.ready.scale)) > 0.25) this.resize(this.ready, ready, box, dpr); // the window has changed

    const zoomingOut = !still && !!this.near && fine < this.near.scale * 0.99 && !covers(this.near.at, seen);
    if (zoomingOut || (still && fine <= this.ready.scale * 1.01)) {
      this.near?.svg.remove();
      this.near = null;
    } else if (this.needsNear(seen, fine, still)) {
      // the margins are whole pixels, so that it lies on the screen's own
      const mx = Math.round((seen.w * fine * MARGIN) / dpr) * (dpr / fine);
      const my = Math.round((seen.h * fine * MARGIN) / dpr) * (dpr / fine);
      const at = { x: seen.x - mx, y: seen.y - my, w: seen.w + 2 * mx, h: seen.h + 2 * my };
      if (this.near) this.resize(this.near, fine, at, dpr);
      else this.near = this.sheet(fine, at, dpr);
    }

    for (const s of [this.ready, this.near]) {
      if (!s) continue;
      const zoom = fine / dpr;
      s.svg.style.transform = `translate(${(s.at.x - seen.x) * zoom}px, ${(s.at.y - seen.y) * zoom}px) scale(${fine / s.scale})`;
    }
    // Under a sharp sheet that covers the window the ready one need not be drawn. It stays there, see-through (`will-change: opacity`
    // in the style sheet): a hidden one the browser would throw away, and draw again at the next movement.
    this.ready.svg.style.opacity = this.near && covers(this.near.at, seen) ? '0' : '';
  }

  private needsNear(seen: MapRect, fine: number, still: boolean): boolean {
    const { near, box } = this;
    const good = !!near && covers(near.at, seen);
    if (still) return !good || near.scale !== fine;
    if ((this.count * seen.w * seen.h) / (box.w * box.h) > ON_THE_WAY) return false;
    return good || !near ? fine > (near ?? this.ready!).scale * COARSE : true;
  }
}
const covers = (a: MapRect, b: MapRect) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;

export const terrainInks = Object.keys(TERRAINS) as Terrain[];
