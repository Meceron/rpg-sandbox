// What grows on the landscape of the isometric view: trees, rocks, bushes, many of each from a few models.
import * as T from 'three';
import { hash2 } from '@rpg/shared';
import { hexAt, type Cells, wildCells } from './isoPlan';
import type { Sampler } from './isoGround';

/** What a landscape's "wall" is in space, and what its difficult ground is. */
type Wild = 'tree' | 'pine' | 'bare' | 'rock' | 'block';
const WILD: Record<string, Wild> = { canopy: 'tree', pine: 'pine', deadtree: 'bare', rock: 'rock', solid: 'block' };
export const wildOf = (kind: string | undefined): Wild => WILD[kind ?? 'canopy'] ?? 'rock';

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A crown of leaf cards around a few balls; their light is that of the whole crown, not of each card. */
function crown(lobes: number[][], cards: number, size: number, rnd: () => number): T.BufferGeometry {
  const [p, n, u, c, index]: number[][] = [[], [], [], [], []];
  const turn = new T.Euler();
  const v = new T.Vector3();
  for (let i = 0; i < cards; i++) {
    const [x, y, z, r] = lobes[i % lobes.length];
    const up = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const s = Math.sqrt(1 - up * up);
    const d = [s * Math.cos(a), up, s * Math.sin(a)];
    const deep = 0.72 + 0.28 * rnd();
    turn.set(rnd() * 6.28, rnd() * 6.28, 0);
    const normal = new T.Vector3(x * 0.5 + d[0], d[1] + 0.35, z * 0.5 + d[2]).normalize();
    const shade = 0.5 + ((deep - 0.72) / 0.28) * 0.5 * (0.75 + 0.25 * up);
    const first = p.length / 3;
    for (const [cx, cy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      // prettier-ignore
      v.set((cx * size) / 2, (cy * size) / 2, 0).applyEuler(turn);
      p.push(x + d[0] * r * deep + v.x, y + d[1] * r * deep * 0.85 + v.y, z + d[2] * r * deep + v.z);
      n.push(normal.x, normal.y, normal.z);
      u.push((cx + 1) / 2, (cy + 1) / 2);
      c.push(shade, shade, shade);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  g.setIndex(index);
  return g;
}

function leafPicture(needles: boolean): T.Texture {
  const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
  const ctx = c.getContext('2d')!;
  const rnd = random(5);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 6.28;
    const d = Math.sqrt(rnd()) * 44;
    ctx.save();
    ctx.translate(64 + Math.cos(a) * d, 64 + Math.sin(a) * d);
    ctx.rotate(rnd() * 6.28);
    const v = 0.62 + rnd() * 0.38;
    ctx.fillStyle = `rgb(${235 * v}, ${240 * v}, ${225 * v})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, needles ? 13 : 10, needles ? 2.4 : 4.6, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

function rock(rnd: () => number): T.BufferGeometry {
  const g = new T.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const bumps = Array.from({ length: 16 }, () => new T.Vector3(rnd() - 0.5, rnd() - 0.3, rnd() - 0.5).normalize());
  const v = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1;
    for (const b of bumps) k = Math.min(k, 0.74 / Math.max(0.5, v.dot(b))); // flat faces, as if they were broken off
    p.setXYZ(i, v.x * k, Math.max(-0.2, v.y * k), v.z * k);
  }
  const flat = g;
  flat.computeVertexNormals();
  flat.setAttribute('color', new T.Float32BufferAttribute(new Array(flat.attributes.position.count * 3).fill(1) as number[], 3));
  return flat;
}

function bareTree(rnd: () => number): T.BufferGeometry {
  const parts: T.BufferGeometry[] = [];
  const branch = (from: T.Vector3, dir: T.Vector3, length: number, r: number, deep: number) => {
    const g = new T.CylinderGeometry(r * 0.55, r, length, 5, 1, true);
    g.translate(0, length / 2, 0);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
    if (!deep) return;
    const end = from.clone().addScaledVector(dir, length * 0.92);
    for (let i = 0; i < 3; i++)
      branch(
        end,
        dir
          .clone()
          .add(new T.Vector3((rnd() - 0.5) * 1.7, rnd() * 0.5, (rnd() - 0.5) * 1.7))
          .normalize(),
        length * (0.55 + rnd() * 0.2),
        r * 0.55,
        deep - 1,
      );
  };
  branch(new T.Vector3(), new T.Vector3(0.05, 1, 0.03).normalize(), 1.7, 0.2, 3);
  return joined(parts);
}
/** Several shapes of the same make as one. */
function joined(parts: T.BufferGeometry[]): T.BufferGeometry {
  const [p, n, index]: number[][] = [[], [], []];
  for (const g of parts) {
    const first = p.length / 3;
    p.push(...g.attributes.position.array);
    n.push(...g.attributes.normal.array);
    for (const i of g.index!.array) index.push(first + i);
    g.dispose();
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(new Array(p.length).fill(1) as number[], 3));
  g.setIndex(index);
  return g;
}

interface Place {
  x: number;
  y?: number;
  z: number;
  turn: number;
  s: number;
  tall?: number;
  colour?: T.Color;
}
/** Many of one thing, in tiles of the map: what is outside the window is not drawn. */
function many(group: T.Group, g: T.BufferGeometry, mat: T.Material, places: Place[], depth?: T.Material): void {
  const tiles = new Map<string, Place[]>();
  for (const p of places) {
    const key = `${Math.floor(p.x / 36)},${Math.floor(p.z / 36)}`;
    const list = tiles.get(key);
    if (list) list.push(p);
    else tiles.set(key, [p]);
  }
  const m = new T.Matrix4();
  const q = new T.Quaternion();
  const up = new T.Vector3(0, 1, 0);
  for (const list of tiles.values()) {
    const mesh = new T.InstancedMesh(g, mat, list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(new T.Vector3(p.x, p.y ?? 0, p.z), q.setFromAxisAngle(up, p.turn), new T.Vector3(p.s, p.tall ?? p.s, p.s)));
      if (p.colour) mesh.setColorAt(i, p.colour);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (depth) mesh.customDepthMaterial = depth;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
}

/** The models and their materials, kept as long as the view: only the places change. */
export class Wilds {
  private rnd = random(11);
  private leaf = leafPicture(false);
  private needle = leafPicture(true);
  private bark = new T.MeshStandardMaterial({ color: 0x6b5644, roughness: 1 });
  private stone: T.MeshStandardMaterial;
  private leaves: T.MeshStandardMaterial;
  private needles: T.MeshStandardMaterial;
  private leafShade: T.MeshDepthMaterial;
  private needleShade: T.MeshDepthMaterial;
  private kept: T.BufferGeometry[] = [];
  constructor() {
    this.stone = new T.MeshStandardMaterial({ roughness: 0.95 });
    const leafy = (map: T.Texture) => {
      const m = new T.MeshStandardMaterial({ map, alphaTest: 0.45, side: T.DoubleSide, vertexColors: true, roughness: 0.9 });
      // the back of a card has the light of the crown too
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
      };
      return m;
    };
    const shade = (map: T.Texture) => new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.45 });
    [this.leaves, this.needles] = [leafy(this.leaf), leafy(this.needle)];
    [this.leafShade, this.needleShade] = [shade(this.leaf), shade(this.needle)];
  }

  private keep<G extends T.BufferGeometry>(g: G): G {
    this.kept.push(g);
    return g;
  }

  /** The landscape's trees or rocks, and its bushes. `wall`, `rough` = what the landscape's impassable and difficult cells are. */
  grow(group: T.Group, cells: Cells, colour: Sampler, wall: string | undefined, rough: string | undefined): void {
    for (const g of this.kept) g.dispose();
    this.kept = [];
    const what = wildOf(wall);
    const trees = wildCells(cells, '#');
    const rnd = (this.rnd = random(11));
    const h = (c: number, r: number, k: number) => hash2(c, r, 200 + k);
    /** The colour the picture has there, livened: the light comes from the scene. */
    const tint = (c: number, r: number, more: number): T.Color => {
      const [x, z] = hexAt(c, r);
      const sum = [0, 0, 0];
      for (const [dx, dz] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) colour(x + dx, z + dz).forEach((v, k) => (sum[k] += v / 5)); // prettier-ignore
      const hsl = { h: 0, s: 0, l: 0 };
      new T.Color().setRGB(sum[0] / 255, sum[1] / 255, sum[2] / 255, T.SRGBColorSpace).getHSL(hsl, T.SRGBColorSpace);
      // the painted one has its own shadows in it: it keeps its colour, not its darkness
      const light = (0.3 + 0.35 * hsl.l) * more * (0.88 + 0.24 * h(c, r, 7));
      return new T.Color().setHSL(hsl.h, hsl.s * 0.9, Math.min(0.92, light), T.SRGBColorSpace);
    };
    const places = trees.map(([c, r]): Place => {
      const [x, z] = hexAt(c, r);
      const s = 0.95 + 0.25 * h(c, r, 1);
      return { x: x + (h(c, r, 2) - 0.5) * 0.28, z: z + (h(c, r, 3) - 0.5) * 0.24, turn: h(c, r, 4) * 6.28, s, tall: s * (0.95 + 0.4 * h(c, r, 5)) };
    });
    // a wood of thousands gets plainer crowns, so that an ordinary machine still draws it
    const cards = Math.round(Math.max(130, Math.min(600, 420_000 / Math.max(1, trees.length))));
    const leafSize = 0.66 * Math.sqrt(600 / cards) ** 0.8;
    const thirds = (list: Place[], k: number) => list.filter((_, i) => i % 3 === k);
    if (what === 'tree') {
      places.forEach((p, i) => (p.colour = tint(...trees[i], 1.12)));
      for (let k = 0; k < 3; k++) {
        const lobes = [[0, 3.5, 0, 1.15]];
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 6.28 + rnd();
          const d = 0.75 + rnd() * 0.35;
          lobes.push([Math.cos(a) * d, 2.05 + rnd() * 1.3, Math.sin(a) * d, 0.7 + rnd() * 0.28]);
        }
        many(group, this.keep(crown(lobes, cards, leafSize, rnd)), this.leaves, thirds(places, k), this.leafShade);
      }
      this.trunks(group, places, 2.9, 0.28);
    } else if (what === 'pine') {
      places.forEach((p, i) => (p.colour = tint(...trees[i], 1.35)));
      for (let k = 0; k < 3; k++) {
        const lobes: number[][] = [];
        for (let i = 0; i < 16; i++) {
          const up = i / 16;
          const a = i * 2.4 + rnd();
          lobes.push([Math.cos(a) * 0.75 * (1 - up), 0.9 + up * 3.7, Math.sin(a) * 0.75 * (1 - up), 0.24 + 0.5 * (1 - up)]);
        }
        many(group, this.keep(crown(lobes, cards, leafSize * 0.85, rnd)), this.needles, thirds(places, k), this.needleShade);
      }
      this.trunks(group, places, 3.4, 0.2);
    } else if (what === 'bare') {
      places.forEach((p) => (p.colour = new T.Color(0x8b7d6b)));
      for (let k = 0; k < 3; k++) many(group, this.keep(bareTree(rnd)), this.bark, thirds(places, k));
    } else if (what === 'rock') {
      places.forEach((p, i) => {
        p.colour = tint(...trees[i], 1.1);
        p.y = -0.1;
        p.s *= 0.95;
        p.tall! *= 1.15;
      });
      for (let k = 0; k < 3; k++) many(group, this.keep(rock(rnd)), this.stone, thirds(places, k));
    } else {
      // solid rock around caves and rooms: whole cells, cut low enough to look in
      const g = this.keep(new T.CylinderGeometry(1.005, 1.005, 1, 6, 1).toNonIndexed());
      g.translate(0, 0.5, 0);
      g.computeVertexNormals();
      many(
        group,
        g,
        this.stone,
        trees.map(([c, r]): Place => {
          const [x, z] = hexAt(c, r);
          return { x, z, turn: 0, s: 1, tall: 1.5 + 0.12 * h(c, r, 1), colour: tint(c, r, 1) };
        }),
      );
    }
    const bushes = wildCells(cells, ',').flatMap(([c, r]) =>
      [0, 1, 2].map((k): Place => {
        const [x, z] = hexAt(c, r);
        return {
          x: x + (h(c, r, 20 + k) - 0.5) * 1.1,
          z: z + (h(c, r, 30 + k) - 0.5) * 1.1,
          turn: h(c, r, 40 + k) * 6.28,
          s: 0.7 + 0.5 * h(c, r, 50 + k),
          colour: tint(c, r, 1.15),
        };
      }),
    );
    if (rough === 'bush') many(group, this.keep(crown([[0, 0.35, 0, 0.42], [0.35, 0.25, 0.1, 0.3], [-0.3, 0.25, 0.2, 0.31]], 90, 0.42, rnd)), this.leaves, bushes, this.leafShade); // prettier-ignore
    if (rough === 'reeds' || rough === 'marram') many(group, this.keep(this.reeds()), this.stone, bushes);
  }

  private reeds(): T.BufferGeometry {
    return joined(
      Array.from({ length: 12 }, () => {
        const h = 0.7 + this.rnd() * 0.7;
        const g = new T.CylinderGeometry(0.005, 0.03, h, 3);
        g.translate(0, h / 2, 0);
        g.rotateZ((this.rnd() - 0.5) * 0.5);
        g.translate((this.rnd() - 0.5) * 0.6, 0, (this.rnd() - 0.5) * 0.6);
        return g;
      }),
    );
  }
  private trunks(group: T.Group, places: Place[], height: number, r: number): void {
    const g = this.keep(new T.CylinderGeometry(r * 0.5, r, height, 7));
    g.translate(0, height / 2 - 0.1, 0);
    many(group, g, this.bark, places.map(({ colour: _, ...p }) => p)); // prettier-ignore
  }

  dispose(): void {
    for (const x of [...this.kept, this.leaf, this.needle, this.bark, this.stone, this.leaves, this.needles, this.leafShade, this.needleShade]) x.dispose();
  }
}
