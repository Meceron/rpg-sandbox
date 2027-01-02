// The houses of the isometric view: walls, doors and roofs as solids, and a model for every kind of furniture.
import * as T from 'three';
import type { Furniture } from '@rpg/shared';
import { axialToOffset } from '@rpg/shared';
import { EAVES, hexAt, R3, type Roof, type WallPiece } from './isoPlan';
import type { Mesher, Skin } from './isoMesh';

const TOP = 0x3d2b1e;
const COPING = 0xa09c96;

export function buildWall(m: Mesher, w: WallPiece): void {
  const length = w.to - w.from;
  const mid = (w.from + w.to) / 2;
  const flat = w.along === 'x';
  const top: Skin = w.stone ? COPING : TOP;
  const inner: Skin = w.stone ? 'slab' : 'wood';
  const outer: Skin = w.stone ? (w.kind === 'townwall' || w.kind === 'tower' ? 'grey' : 'slab') : w.kind === 'palisade' ? 'dark' : w.low ? 'dark' : 'plaster';
  const [before, after] = w.out.map((o) => (o ? outer : inner));
  const piece = (from: number, to: number, y0: number, y1: number, half = w.half) => {
    const skins = flat ? [inner, inner, top, top, after, before] : [after, before, top, top, inner, inner];
    const [l, c] = [to - from, (from + to) / 2];
    m.box(flat ? l : half * 2, y1 - y0, flat ? half * 2 : l, flat ? c : w.at, y0, flat ? w.at : c, skins, w.stone ? 4 : 3.4);
  };
  if (w.what === 'tower' || w.what === 'post') {
    const wide = w.half * 2;
    m.box(wide, w.height, w.what === 'tower' ? 1.7 : wide * 0.9, mid, 0, w.at, w.what === 'tower' ? 'grey' : 'slab', 4);
    if (w.what === 'tower') {
      m.box(wide + 0.3, 0.3, 2, mid, w.height, w.at, 'grey', 4);
      for (const dx of [-0.85, 0, 0.85]) for (const dz of [-0.8, 0.8]) m.box(0.42, 0.45, 0.4, mid + dx, w.height + 0.3, w.at + dz, 'grey', 4);
    }
    return;
  }
  if (w.what === 'wall') {
    if (w.kind !== 'palisade') piece(w.from, w.to, 0, w.height);
    else {
      const n = Math.max(1, Math.round(length / 0.42));
      for (let i = 0; i < n; i++) {
        const at = w.from + ((i + 0.5) * length) / n;
        m.round(0.2, 0.17, w.height - 0.3 + (i % 3) * 0.08, flat ? at : w.at, 0, flat ? w.at : at, 'dark', 7);
        m.round(0.17, 0.02, 0.35, flat ? at : w.at, w.height - 0.3 + (i % 3) * 0.08, flat ? w.at : at, 'dark', 7);
      }
    }
    if (w.kind === 'townwall')
      for (let at = w.from + 0.3; at < w.to; at += 0.9)
        for (const dz of [-0.3, 0.3]) m.box(flat ? 0.45 : 0.24, 0.4, flat ? 0.24 : 0.45, flat ? at : w.at + dz, w.height, flat ? w.at + dz : at, 'grey', 4);
    return;
  }
  // a doorway: what is over the door when the wall is whole, and a leaf that is shut or stands open
  const doors = Math.max(1, Math.round(length / (flat ? R3 : 1.5)));
  const each = length / doors;
  const high = w.low ? 1.1 : Math.min(2.6, w.height * 0.74);
  if (!w.low) piece(w.from, w.to, high, w.height);
  for (let i = 0; i < doors; i++) {
    const hinge = w.from + i * each + 0.08;
    const leaf = new T.Matrix4().makeTranslation(flat ? hinge : w.at, 0, flat ? w.at : hinge);
    const shut = flat ? 0 : -Math.PI / 2;
    leaf.multiply(new T.Matrix4().makeRotationY(shut - (w.what === 'open' ? 1.35 : 0)));
    const was = m.at.clone();
    m.at.multiply(leaf);
    m.box(each - 0.16, high, 0.12, (each - 0.16) / 2, 0, 0, 'dark', 2.2);
    m.ball(0.06, each - 0.35, high * 0.45, 0.1, 0xc9a45a);
    m.ball(0.06, each - 0.35, high * 0.45, -0.1, 0xc9a45a);
    m.at.copy(was);
  }
}

export function buildRoof(m: Mesher, r: Roof): void {
  const stone = r.kind === 'temple' || r.kind === 'castle';
  const cover: Skin = stone ? 'slate' : r.kind === 'house' ? 'thatch' : 'tile';
  const flat = r.along === 'x';
  const [l0, l1] = flat ? [r.x0, r.x1] : [r.z0, r.z1];
  const [b0, b1] = flat ? [r.z0, r.z1] : [r.x0, r.x1];
  const length = l1 - l0;
  const breadth = b1 - b0;
  // drawn with the ridge along x, turned after that
  const was = m.at.clone();
  m.at.multiply(new T.Matrix4().makeTranslation((r.x0 + r.x1) / 2, r.base, (r.z0 + r.z1) / 2));
  if (!flat) m.at.multiply(new T.Matrix4().makeRotationY(-Math.PI / 2)); // x -> z
  const slope = Math.hypot(breadth / 2, r.rise);
  const angle = Math.atan2(r.rise, breadth / 2);
  for (const s of [-1, 1]) {
    const g = new T.PlaneGeometry(length, slope);
    const { uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * length) / 4.2, (uv.getY(i) * slope) / 4.2);
    // standing plane -> leaning on the ridge, its picture upright
    const lean = (lift: number) =>
      new T.Matrix4()
        .makeTranslation(0, r.rise / 2 + lift, (s * breadth) / 4)
        .multiply(new T.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI))
        .multiply(new T.Matrix4().makeRotationX(angle - Math.PI / 2));
    m.solid(g, cover, lean(0.32));
    m.box(length, 0.2, slope, 0, r.rise / 2 + 0.02, (s * breadth) / 4, TOP, 3, new T.Euler(s * angle, 0, 0));
  }
  m.box(length + 0.06, 0.2, 0.34, 0, r.rise + 0.14, 0, TOP);
  const wall = breadth / 2 - EAVES;
  r.gable.forEach((there, end) => {
    if (!there) return;
    const shape = new T.Shape([new T.Vector2(-wall, 0), new T.Vector2(wall, 0), new T.Vector2(0, r.rise * (1 - EAVES / (breadth / 2)))]);
    const g = new T.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false });
    const { uv } = g.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3.4, uv.getY(i) / 3.4);
    const x = (end ? 1 : -1) * (length / 2 - EAVES) - 0.15;
    m.solid(g, stone ? 'slab' : 'wood', new T.Matrix4().makeTranslation(x, 0.18, 0).multiply(new T.Matrix4().makeRotationY(Math.PI / 2)));
  });
  if (r.main && !stone) m.box(0.8, r.rise + 1.2, 0.8, length * 0.27, 0, -breadth * 0.16, 'grey');
  m.at.copy(was);
}

const CLOTHS = [0xa83a32, 0x3c6896, 0x52824a];
const STRAW = 0xc8a860;
const IRON = 0x45464c;
const LINEN = 0xe6dcc8;
const BOOKS = [0xb04638, 0x487496, 0xccac58, 0x628c54];

function stall(m: Mesher, cloth: number): void {
  m.box(R3 * 0.92, 0.9, 0.8, 0, 0, 0, 'wood');
  for (const x of [-0.75, 0.75]) for (const z of [-0.6, 0.6]) m.round(0.05, 0.05, z > 0 ? 1.95 : 2.45, x, 0, z, 'dark', 6);
  for (let i = 0; i < 6; i++) m.box(R3 / 6, 0.05, 1.6, ((i - 2.5) * R3) / 6, 2.2, 0, i % 2 ? 0xeee6d4 : cloth, 3, new T.Euler(0.32, 0, 0));
  for (let i = 0; i < 12; i++) m.ball(0.11, -0.6 + (i % 6) * 0.23, 0.98, i < 6 ? 0.05 : 0.27, [0xc43a2c, 0xd89a30, 0x6c9a3a, 0xe0c060][Math.floor(i / 3)]);
}
const fire = (m: Mesher, y: number, r = 0.2) => {
  m.round(r, 0.02, r * 2.4, 0, y, 0, 'glow', 7);
  m.round(r * 0.6, 0.02, r * 1.6, r * 0.7, y, r * 0.3, 'glow', 6);
};
function stairs(m: Mesher, up: boolean): void {
  for (let i = 0; i < 5; i++)
    m.box(1.2, up ? 0.28 * (i + 1) : 0.06, 0.28, 0, 0, 0.56 - i * 0.28, up ? 'wood' : ([0x6a4a30, 0x50381f, 0x382716, 0x241a10, 0x120d08] as const)[i]);
}

/** The models, each in the middle of its cell, as it stands when it is not turned. */
const MODELS: Record<string, (m: Mesher) => void> = {
  bed: (m) => {
    m.box(0.95, 0.45, 1.4, 0, 0, 0, 'dark');
    m.box(0.88, 0.15, 1.3, 0, 0.45, 0, LINEN);
    m.box(0.92, 0.17, 0.85, 0, 0.47, 0.22, CLOTHS[1]);
    m.box(0.95, 0.95, 0.1, 0, 0, -0.7, 'dark');
  },
  table: (m) => {
    m.round(0.1, 0.1, 0.75, 0, 0, 0, 'dark');
    m.round(0.55, 0.55, 0.1, 0, 0.75, 0, 'wood', 20);
    for (const [x, z] of [[-0.72, 0], [0.72, 0], [0, -0.68], [0, 0.68]]) m.round(0.18, 0.18, 0.45, x, 0, z, 'dark'); // prettier-ignore
  },
  longtable: (m) => {
    m.box(0.8, 0.1, 1.5, 0, 0.78, 0, 'wood');
    for (const z of [-0.5, 0.5]) m.box(0.5, 0.78, 0.15, 0, 0, z, 'dark');
    for (const x of [-0.65, 0.65]) m.box(0.25, 0.45, 1.4, x, 0, 0, 'dark');
  },
  chair: (m) => {
    m.box(0.45, 0.45, 0.45, 0, 0, 0, 'wood');
    m.box(0.45, 1, 0.08, 0, 0, -0.2, 'dark');
  },
  rug: (m) => m.box(1.5, 0.03, 1.1, 0, 0, 0, CLOTHS[0]),
  shelf: (m) => {
    m.box(1.1, 2, 0.5, 0, 0, 0, 'dark');
    for (let i = 0; i < 12; i++) m.box(0.2, 0.3, 0.1, -0.36 + (i % 4) * 0.24, 0.35 + Math.floor(i / 4) * 0.55, 0.23, BOOKS[i % 4]);
  },
  wardrobe: (m) => {
    m.box(1.2, 2.1, 0.6, 0, 0, 0, 'wood');
    m.box(0.04, 1.9, 0.02, 0, 0.1, 0.31, TOP);
  },
  hearth: (m) => {
    m.box(1.4, 1.3, 0.85, 0, 0, -0.1, 'grey');
    m.box(0.8, 0.65, 0.1, 0, 0.1, 0.3, 'glow');
    m.box(0.9, 1.6, 0.6, 0, 1.3, -0.2, 'grey');
  },
  workbench: (m) => {
    m.box(1.5, 0.12, 0.8, 0, 0.8, 0, 'wood');
    for (const x of [-0.6, 0.6]) m.box(0.14, 0.8, 0.7, x, 0, 0, 'dark');
    m.box(0.5, 0.1, 0.12, 0.2, 0.92, 0.1, IRON);
  },
  anvil: (m) => {
    m.round(0.3, 0.3, 0.45, 0, 0, 0, 'dark');
    m.box(0.25, 0.25, 0.25, 0, 0.45, 0, IRON);
    m.box(0.8, 0.2, 0.3, 0, 0.7, 0, IRON);
  },
  grindstone: (m) => {
    for (const x of [-0.25, 0.25]) m.box(0.1, 0.7, 0.6, x, 0, 0, 'dark');
    m.solid(
      new T.CylinderGeometry(0.42, 0.42, 0.2, 18),
      'grey',
      new T.Matrix4().makeTranslation(0, 0.72, 0).multiply(new T.Matrix4().makeRotationZ(Math.PI / 2)),
    );
  },
  forge: (m) => {
    m.box(1.6, 0.9, 1, 0, 0, 0, 'grey');
    m.box(1, 0.12, 0.6, 0, 0.88, 0.1, 'glow');
    m.box(1.3, 1.4, 0.35, 0, 0.9, -0.35, 'grey');
  },
  weaponrack: (m) => {
    m.box(1.3, 0.12, 0.3, 0, 0, 0, 'dark');
    m.box(1.3, 0.1, 0.1, 0, 1.1, 0, 'dark');
    for (let i = 0; i < 4; i++) m.box(0.07, 1.6, 0.07, -0.48 + i * 0.32, 0.1, 0, i % 2 ? 0xb8c0c8 : 'wood', 3, new T.Euler(-0.08, 0, 0));
  },
  barrel: (m) => {
    m.round(0.34, 0.34, 0.9, 0, 0, 0, 'wood');
    for (const y of [0.18, 0.62]) m.round(0.365, 0.365, 0.07, 0, y, 0, IRON);
  },
  crate: (m) => m.box(0.75, 0.7, 0.75, 0, 0, 0, 'wood', 1.6),
  sacks: (m) => {
    for (const [x, y, z] of [[-0.28, 0.26, 0.1], [0.3, 0.26, 0.12], [0, 0.26, -0.3], [0, 0.66, 0]]) m.ball(0.33, x, y, z, STRAW); // prettier-ignore
  },
  cauldron: (m) => {
    m.ball(0.4, 0, 0.45, 0, 0x2a2a2e);
    m.round(0.33, 0.33, 0.04, 0, 0.72, 0, 0x5f7a3a);
  },
  altar: (m) => {
    m.box(1.5, 0.95, 0.8, 0, 0, 0, 'slab');
    m.box(0.5, 0.03, 0.84, 0, 0.95, 0, CLOTHS[0]);
  },
  throne: (m) => {
    m.box(1.3, 0.15, 1.2, 0, 0, 0, 'slab');
    m.box(0.8, 0.5, 0.7, 0, 0.15, 0, 0xc09a40);
    m.box(0.85, 1.9, 0.15, 0, 0.15, -0.35, 0xc09a40);
    m.box(0.6, 0.08, 0.55, 0, 0.65, 0.03, CLOTHS[0]);
  },
  statue: (m) => {
    m.box(0.9, 0.5, 0.9, 0, 0, 0, 'slab');
    m.round(0.34, 0.2, 1.3, 0, 0.5, 0, COPING);
    m.ball(0.2, 0, 1.98, 0, COPING);
  },
  well: (m) => {
    m.round(0.78, 0.74, 0.85, 0, 0, 0, 'grey', 20);
    m.round(0.55, 0.55, 0.02, 0, 0.85, 0, 0x1c3c4e, 20);
    for (const x of [-0.72, 0.72]) m.box(0.14, 2.2, 0.14, x, 0, 0, 'dark');
    for (const s of [-1, 1]) m.box(1.9, 0.1, 0.95, 0, 2.2, s * 0.38, 'dark', 3, new T.Euler(s * 0.6, 0, 0));
  },
  stairsup: (m) => stairs(m, true),
  stairsdown: (m) => stairs(m, false),
  cart: (m) => {
    m.box(1.3, 0.12, 2, 0, 0.6, 0, 'wood');
    for (const x of [-0.65, 0.65]) {
      m.box(0.08, 0.45, 2, x, 0.7, 0, 'dark');
      m.solid(
        new T.CylinderGeometry(0.55, 0.55, 0.1, 18),
        'dark',
        new T.Matrix4().makeTranslation(x * 1.15, 0.55, 0).multiply(new T.Matrix4().makeRotationZ(Math.PI / 2)),
      );
    }
  },
  counter: (m) => {
    m.box(R3, 0.9, 0.55, 0, 0, 0, 'dark');
    m.box(R3, 0.1, 0.7, 0, 0.9, 0, 'wood');
  },
  pew: (m) => {
    m.box(R3, 0.45, 0.4, 0, 0, 0, 'wood');
    m.box(R3, 0.9, 0.08, 0, 0, 0.22, 'dark');
  },
  stall: (m) => stall(m, CLOTHS[0]),
  stallblue: (m) => stall(m, CLOTHS[1]),
  stallgreen: (m) => stall(m, CLOTHS[2]),
  campfire: (m) => {
    for (let i = 0; i < 8; i++) m.ball(0.13, Math.cos(i * 0.785) * 0.5, 0.06, Math.sin(i * 0.785) * 0.5, 0x6c6a68);
    fire(m, 0.05, 0.26);
  },
  torch: (m) => {
    m.round(0.05, 0.07, 1.5, 0, 0, 0, 'dark', 6);
    fire(m, 1.45, 0.12);
  },
  lantern: (m) => m.box(0.24, 0.32, 0.24, 0, 0, 0, 'glow'),
  candle: (m) => {
    m.round(0.16, 0.05, 1, 0, 0, 0, 0xb08a40, 8);
    m.round(0.05, 0.01, 0.16, 0, 1, 0, 'glow', 6);
  },
  custom: (m) => m.box(0.8, 0.6, 0.8, 0, 0, 0, 'wood', 1.6),
};
/** How big a generated piece is: its model has that size in the world. */
const USUAL: Record<string, number> = {
  candle: 0.5,
  crate: 0.75,
  barrel: 0.75,
  forge: 1.25,
  workbench: 1.25,
  cart: 1.75,
  stairsup: 1.25,
  stairsdown: 1.25,
  chair: 0.5,
  torch: 0.75,
  lantern: 0.5,
  rug: 1.5,
};

export function buildFurniture(m: Mesher, f: Pick<Furniture, 'kind' | 'q' | 'r' | 'dx' | 'rot' | 'size'>): void {
  const model = MODELS[f.kind];
  if (!model) return; // an unseen light
  const { col, row } = axialToOffset(f.q, f.r);
  const [x, z] = hexAt(col, row);
  const s = Math.min(2, Math.max(0.5, f.size / (USUAL[f.kind] ?? 1)));
  const was = m.at.clone();
  m.at.multiply(
    new T.Matrix4().compose(
      new T.Vector3(x + (f.dx ?? 0) * R3, 0, z),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), (-f.rot * Math.PI) / 180),
      new T.Vector3(s, Math.min(1.3, s), s),
    ),
  );
  model(m);
  m.at.copy(was);
}
export const buildChest = (m: Mesher, q: number, r: number, opened: boolean): void => {
  const { col, row } = axialToOffset(q, r);
  const [x, z] = hexAt(col, row);
  m.box(0.8, 0.4, 0.5, x, 0, z, 'dark', 1.6);
  m.box(0.82, 0.18, 0.52, x, 0.4, opened ? z - 0.3 : z, 'wood', 1.6, opened ? new T.Euler(-1.2, 0, 0) : undefined);
  m.box(0.12, 0.16, 0.04, x, 0.3, z + 0.27, 0xd8b04a);
};
