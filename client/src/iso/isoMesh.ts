// Gathers the many small solids of a scene into one mesh for every material: a village of a thousand pieces is then a dozen drawings.
import * as T from 'three';

export type Mat = 'plaster' | 'wood' | 'dark' | 'slab' | 'grey' | 'thatch' | 'tile' | 'slate' | 'paint' | 'glow';
/** A material, or the plain paint in a colour. */
export type Skin = Mat | number;

interface Bucket {
  p: number[];
  n: number[];
  u: number[];
  c: number[];
  i: number[];
}

export class Mesher {
  private buckets = new Map<Mat, Bucket>();
  /** Everything added is moved by this. */
  at = new T.Matrix4();

  private add(g: T.BufferGeometry, skinOf: (face: number) => Skin, place: T.Matrix4): void {
    const m = new T.Matrix4().multiplyMatrices(this.at, place);
    const normals = new T.Matrix3().getNormalMatrix(m);
    const [pos, nor, uv] = [g.attributes.position, g.attributes.normal, g.attributes.uv];
    const index = g.index ? [...g.index.array] : Array.from({ length: pos.count }, (_, i) => i);
    const v = new T.Vector3();
    const moved = new Map<string, number>();
    const color = new T.Color();
    for (const i of index) {
      const skin = skinOf(i);
      const mat = typeof skin === 'number' ? 'paint' : skin;
      let b = this.buckets.get(mat);
      if (!b) this.buckets.set(mat, (b = { p: [], n: [], u: [], c: [], i: [] }));
      const key = `${mat}:${i}`;
      let to = moved.get(key);
      if (to === undefined) {
        to = b.p.length / 3;
        moved.set(key, to);
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        b.p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(nor, i).applyMatrix3(normals).normalize();
        b.n.push(v.x, v.y, v.z);
        b.u.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
        color.set(typeof skin === 'number' ? skin : 0xffffff);
        b.c.push(color.r, color.g, color.b);
      }
      b.i.push(to);
    }
    g.dispose();
  }

  /** A box standing on `y`; its faces: east, west, top, bottom, south, north. `unit` = how much of the world one picture covers. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, skin: Skin | Skin[], unit = 3, turn?: T.Euler): void {
    const g = new T.BoxGeometry(w, h, d);
    const { uv, normal: n, position: p } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      const sideways = Math.abs(n.getX(i)) > 0.5;
      const up = Math.abs(n.getY(i)) > 0.5;
      uv.setXY(i, (sideways ? p.getZ(i) + d / 2 : p.getX(i) + w / 2) / unit, (up ? p.getZ(i) + d / 2 : p.getY(i) + h / 2) / unit);
    }
    const place = new T.Matrix4().compose(new T.Vector3(x, y + h / 2, z), new T.Quaternion().setFromEuler(turn ?? new T.Euler()), new T.Vector3(1, 1, 1));
    this.add(g, Array.isArray(skin) ? (i) => skin[Math.floor(i / 4)] : () => skin, place);
  }

  /** A round thing standing on `y`: `r` at the bottom, `top` at the top. */
  round(r: number, top: number, h: number, x: number, y: number, z: number, skin: Skin, n = 14): void {
    this.add(new T.CylinderGeometry(top, r, h, n), () => skin, new T.Matrix4().makeTranslation(x, y + h / 2, z));
  }
  ball(r: number, x: number, y: number, z: number, skin: Skin): void {
    this.add(new T.SphereGeometry(r, 10, 8), () => skin, new T.Matrix4().makeTranslation(x, y, z));
  }
  solid(g: T.BufferGeometry, skin: Skin, place: T.Matrix4): void {
    this.add(g, () => skin, place);
  }

  into(group: T.Group, materials: Record<Mat, T.Material>): void {
    for (const [mat, b] of this.buckets) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(b.u, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
      g.setIndex(b.i);
      const mesh = new T.Mesh(g, materials[mat]);
      mesh.castShadow = mat !== 'glow';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}
