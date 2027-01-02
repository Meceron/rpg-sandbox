// What is marked on the ground of the isometric view: cells within reach, areas of spells, the cell under the pointer. They lie on the land, so a
// house or a tree in front of them hides them; only the marks that must be seen (the pointer's) show through.
import * as T from 'three';
import { hexCorners, hexToPixel, type Hex } from '@rpg/shared';
import type { Burst } from '../mapfx';

/** How a marked cell looks: css colours. */
export interface Ink {
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeOpacity: number;
}
export interface Mark {
  id: string;
  cells: readonly Hex[];
  ink: Ink;
  /** It is never hidden. */
  through?: boolean;
  /** It comes and goes softly. */
  soft?: boolean;
  /** It goes with this creature while that walks. */
  follows?: string;
}

const LIFT = 0.05;
const BURST_MS = 700;
/** The corners of a hex around its middle, `r` from it. */
const corners = (r: number): [number, number][] =>
  hexCorners(0, 0, r)
    .split(' ')
    .map((p) => p.split(',').map(Number) as [number, number]);
const OUT = corners(0.97);
const IN = corners(0.89);

/** The cells as one shape: what is inside (6 triangles a cell) and the rim (12); four numbers of colour for every corner. */
const CORNERS = 54;
function shapeOf(cells: readonly Hex[], ink: Ink): T.BufferGeometry {
  const p = new Float32Array(cells.length * CORNERS * 3);
  const c = new Float32Array(cells.length * CORNERS * 4);
  const [fill, rim] = [new T.Color(ink.fill), new T.Color(ink.stroke)];
  let n = 0;
  const put = (x: number, z: number, [dx, dz]: readonly [number, number], color: T.Color, alpha: number) => {
    p.set([x + dx, 0, z + dz], n * 3);
    c.set([color.r, color.g, color.b, alpha], n * 4);
    n++;
  };
  for (const h of cells) {
    const { x, y: z } = hexToPixel(h.q, h.r, 1);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      for (const v of [[0, 0], IN[i], IN[j]] as const) put(x, z, v as [number, number], fill, ink.fillOpacity);
      for (const v of [IN[i], OUT[i], OUT[j], IN[i], OUT[j], IN[j]]) put(x, z, v, rim, ink.strokeOpacity);
    }
  }
  return new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(p, 3)).setAttribute('color', new T.BufferAttribute(c, 4));
}
const paint = (through = false) =>
  new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: !through, toneMapped: false, side: T.DoubleSide });

type Shape = T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
interface Lying {
  key: string;
  mark: Mark;
  mesh: Shape;
  /** Since when it comes (or goes, `leaving`). */
  since: number;
  leaving: boolean;
}

export class Marks {
  group = new T.Group();
  private lying = new Map<string, Lying>();
  private going: Lying[] = [];
  private bursts: { mesh: Shape; delays: number[]; start: number; last: number }[] = [];

  /** All that is marked now, the later ones over the earlier. */
  set(marks: readonly Mark[], animate: boolean): void {
    const now = performance.now();
    const there = new Set(marks.map((m) => m.id));
    for (const [id, l] of this.lying) {
      if (there.has(id)) continue;
      this.lying.delete(id);
      if (animate && l.mark.soft) this.going.push({ ...l, since: now, leaving: true });
      else this.drop(l.mesh);
    }
    marks.forEach((mark, i) => {
      const key = JSON.stringify([mark.cells, mark.ink, mark.through]);
      let l = this.lying.get(mark.id);
      if (l && l.key !== key) this.drop(l.mesh);
      if (!l || l.key !== key) {
        const mesh = new T.Mesh(shapeOf(mark.cells, mark.ink), paint(mark.through));
        mesh.frustumCulled = false;
        this.group.add(mesh);
        l = { key, mark, mesh, since: l ? l.since : animate && mark.soft ? now : -Infinity, leaving: false };
        this.lying.set(mark.id, l);
      }
      l.mark = mark;
      l.mesh.position.y = LIFT + i * 0.0005;
      l.mesh.renderOrder = mark.through ? 2 : 1;
    });
  }

  /** An area going off: its cells light up one ring after the other. */
  burst(b: Burst, color: string): void {
    const mesh = new T.Mesh(shapeOf(b.cells, { fill: color, stroke: color, fillOpacity: 0, strokeOpacity: 0 }), paint());
    mesh.position.y = LIFT + 0.03;
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const delays = b.cells.map((c) => c.delay);
    this.bursts.push({ mesh, delays, start: performance.now(), last: Math.max(0, ...delays) + BURST_MS });
  }

  /** The next moment; `away` = how far a creature is from where it will stand. Is there more to come? */
  step(now: number, away: (id: string) => T.Vector3 | null): boolean {
    let more = false;
    for (const l of [...this.lying.values(), ...this.going]) {
      const p = Math.min(1, Math.max(0, (now - l.since) / (l.leaving ? 600 : 700)));
      l.mesh.material.opacity = l.leaving ? 1 - p : p;
      if (p < 1) more = true;
      const way = l.mark.follows ? away(l.mark.follows) : null;
      l.mesh.position.x = way?.x ?? 0;
      l.mesh.position.z = way?.z ?? 0;
    }
    this.going = this.going.filter((l) => now < l.since + 600 || this.drop(l.mesh));
    for (const b of this.bursts) {
      const c = b.mesh.geometry.attributes.color as T.BufferAttribute;
      b.delays.forEach((delay, i) => {
        const p = (now - b.start - delay) / BURST_MS;
        const alpha = p <= 0 || p >= 1 ? 0 : 0.75 * (p < 0.25 ? p / 0.25 : (1 - p) / 0.75);
        for (let k = i * CORNERS; k < (i + 1) * CORNERS; k++) c.setW(k, alpha);
      });
      c.needsUpdate = true;
    }
    this.bursts = this.bursts.filter((b) => now < b.start + b.last || this.drop(b.mesh));
    return more || this.bursts.length > 0;
  }

  private drop(mesh: Shape): false {
    this.group.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    return false;
  }
  dispose(): void {
    for (const m of [...this.group.children]) this.drop(m as Shape);
  }
}
