// The isometric view of a generated map: one scene in space, looked at from one of its four corners. It is only drawn when something changed.
// This file brings three.js with it, so it is loaded when the view is first asked for (see IsoMap.tsx).
import * as T from 'three';
import {
  axialToOffset,
  type Ambient,
  type ChestView,
  type Furniture,
  type Hex,
  inBounds,
  isThinDoor,
  offsetToAxial,
  pixelToHex,
  type ThinWall,
} from '@rpg/shared';
import { shotColor, type Burst, type Timeline } from '../mapfx';
import { MAP_CELL, offerMover, publishView } from '../mapView';
import { DISC, DISC_UP, Figure, type IsoToken } from './isoFigure';
import { BACK, depthOf, GroundPicture, LEFT, paintFog, widthOf } from './isoGround';
import { buildChest, buildFurniture, buildRoof, buildWall } from './isoHouses';
import { Mesher, type Mat } from './isoMesh';
import { Marks, type Mark } from './isoMarks';
import { type Cells, entered, R3, readPlan, roofs, type Side, SIDES, TILT, wallPieces, wallZ, wholeHeight, type Plan, type WallPiece } from './isoPlan';
import { Wilds } from './isoWild';

export type { IsoToken, Mark };
export interface IsoMapData extends Plan {
  furniture: Furniture[];
  chests: ChestView[];
  walls: ThinWall[];
  /** What the landscape's impassable and difficult cells look like (a biome's wall and difficult kind). */
  wall?: string;
  rough?: string;
}

/** The closest view: this many units (a hex is 1.7 wide) fit in the window's height. */
const CLOSEST = 7;
const OPENING = 24;
const UP = new T.Vector3(0, 1, 0);

/** What the pointer can take hold of above the ground: a door, standing between two walls. `place` puts its box (half its sizes) into the world. */
interface Door {
  place: T.Matrix4;
  half: T.Vector3;
  open: boolean;
  /** The cell of a door of a house at a point along it, or the door between two cells. */
  cell?: (x: number, z: number) => Hex;
  thin?: string;
}
/** What is under the pointer. */
export interface Spot {
  hex: Hex | null;
  thin: string | null;
}

export class IsoScene {
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 900);
  private sun = new T.DirectionalLight(0xffe9c8, 3.1);
  private sky = new T.HemisphereLight(0xcfe2ff, 0x7a6a4c, 1.9);
  private groundMat = new T.MeshStandardMaterial({ roughness: 1 });
  private mapSize = { value: new T.Vector2(1, 1) };
  private ground: T.Mesh | null = null;
  private block: T.Mesh | null = null;
  private picture: GroundPicture | null = null;
  private fog: { mesh: T.Mesh; canvas: HTMLCanvasElement; map: T.CanvasTexture } | null = null;
  private wild = new T.Group();
  private things = new T.Group();
  private houses = new T.Group();
  private wilds = new Wilds();
  private materials: Record<Mat, T.MeshStandardMaterial | T.MeshBasicMaterial>;
  private textures: T.Texture[] = [];
  private figures = new Map<string, Figure>();
  private leaving = new Set<Figure>();
  private marks = new Marks();
  private doors: Door[] = [];
  private tokensSet = false;
  private cells: Cells | null = null;
  private data: IsoMapData | null = null;
  private tokens: IsoToken[] = [];
  private bare = '';
  private size = { cols: 1, rows: 1 };
  private side: Side = 'sw';
  private roofsOn = true;
  // the view: where it looks, how much of the world fits in the window's height, and from where
  private at = new T.Vector3();
  private high = OPENING;
  private azimuth = -45;
  private zoom: { to: number; x: number; y: number } | null = null;
  private frame = 0;
  private last = 0;
  private gone = false;
  private stopMover: () => void;
  private watcher: ResizeObserver;

  /** `onFrame`: a picture was drawn, what lies over it has to follow. */
  constructor(
    private holder: HTMLElement,
    private onFrame: () => void = () => undefined,
  ) {
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    holder.prepend(this.renderer.domElement);
    this.scene.background = new T.Color(0x07080b);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(Math.min(4096, this.renderer.capabilities.maxTextureSize));
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target, this.sky, this.wild, this.things, this.houses, this.marks.group);
    this.materials = this.paints();
    this.hexLines();
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(holder);
    this.stopMover = offerMover((x, y, gently) => this.lookAt(x / MAP_CELL, y / MAP_CELL, gently));
    this.resize();
  }

  /** The hexes are drawn by the ground itself, so their lines are thin and sharp from everywhere. */
  private hexLines(): void {
    this.groundMat.onBeforeCompile = (s) => {
      s.uniforms.mapSize = this.mapSize;
      s.fragmentShader = `uniform vec2 mapSize;\n${s.fragmentShader}`.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 p = vec2(vMapUv.x * mapSize.x - 0.8660254, (1.0 - vMapUv.y) * mapSize.y - 1.0);
        vec2 cell = vec2(1.7320508, 3.0);
        vec2 a = mod(p + cell * 0.5, cell) - cell * 0.5;
        vec2 b = mod(p, cell) - cell * 0.5;
        vec2 g = abs(dot(a, a) < dot(b, b) ? a : b);
        float edge = 0.8660254 - max(g.x, dot(g, vec2(0.5, 0.8660254)));
        float soft = fwidth(p.x) + fwidth(p.y);
        diffuseColor.rgb *= 1.0 - 0.3 * (1.0 - smoothstep(0.015, 0.02 + soft, edge)) * (1.0 - smoothstep(0.1, 0.35, soft));`,
      );
    };
  }

  private paints(): Record<Mat, T.MeshStandardMaterial | T.MeshBasicMaterial> {
    const load = (file: string) => {
      const t = new T.TextureLoader().load(`/textures/map/${file}.jpg`, () => this.draw());
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 4;
      this.textures.push(t);
      return t;
    };
    const drawn = (paint: (ctx: CanvasRenderingContext2D, size: number, rnd: () => number) => void) => {
      const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
      let seed = 7;
      paint(c.getContext('2d')!, 512, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
      const t = new T.CanvasTexture(c);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 8;
      this.textures.push(t);
      return t;
    };
    const plaster = drawn((x, w, rnd) => {
      x.fillStyle = '#d9c9a6';
      x.fillRect(0, 0, w, w);
      for (let i = 0; i < 4000; i++) {
        x.fillStyle = `rgba(${rnd() < 0.5 ? '110,85,50' : '255,245,220'},${rnd() * 0.09})`;
        const s = 3 + rnd() * 26;
        x.fillRect(rnd() * w, rnd() * w, s, s * 0.5);
      }
      x.strokeStyle = '#4b3220';
      const beam = (a: number, b: number, c: number, d: number, thick: number) => {
        x.lineWidth = thick;
        x.beginPath();
        x.moveTo(a, b);
        x.lineTo(c, d);
        x.stroke();
      };
      beam(0, 16, w, 16, 40);
      beam(0, w - 20, w, w - 20, 48);
      beam(0, w / 2, w, w / 2, 26);
      beam(0, 0, 0, w, 44);
      beam(w, 0, w, w, 44);
      beam(w / 2, 0, w / 2, w, 28);
      beam(30, w - 40, w / 2 - 14, w / 2 + 8, 24);
      beam(w - 30, w - 40, w / 2 + 14, w / 2 + 8, 24);
      x.fillStyle = '#2c2119';
      x.fillRect(w * 0.13, w * 0.13, w * 0.24, w * 0.27);
      x.fillStyle = '#c9a45a';
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) x.fillRect(w * 0.145 + a * w * 0.11, w * 0.147 + b * w * 0.125, w * 0.095, w * 0.11); // prettier-ignore
    });
    const shingles = ([hue, sat, light]: number[], under: string) =>
      drawn((x, w, rnd) => {
        x.fillStyle = under;
        x.fillRect(0, 0, w, w);
        for (let r = 0; r < 12; r++)
          for (let c = -1; c < 13; c++) {
            const v = rnd();
            x.fillStyle = `hsl(${hue + v * 8}, ${sat}%, ${light + v * 12}%)`;
            const [px, py] = [((c + (r & 1) * 0.5) * w) / 12, (r * w) / 12];
            x.fillRect(px + 1, py, w / 12 - 2.5, w / 12 - 3);
            x.fillStyle = 'rgba(0,0,0,.28)';
            x.fillRect(px + 1, py, w / 12 - 2.5, 6);
          }
      });
    const wood = load('wood');
    const grey = load('grey');
    const s = (o: T.MeshStandardMaterialParameters) => new T.MeshStandardMaterial({ roughness: 0.9, ...o });
    return {
      plaster: s({ map: plaster }),
      wood: s({ map: wood, color: 0xffc896 }),
      dark: s({ map: wood, color: 0xb07a52 }),
      slab: s({ map: grey, color: 0xdcdde2 }),
      grey: s({ map: grey, color: 0xbdb9b4 }),
      thatch: s({ map: shingles([26, 38, 33], '#3a2416') }),
      tile: s({ map: shingles([12, 45, 33], '#3c1a12') }),
      slate: s({ map: shingles([215, 12, 34], '#22262c') }),
      paint: s({ vertexColors: true }),
      glow: new T.MeshBasicMaterial({ color: 0xffa030 }),
    };
  }

  // ---------- what is on the map ----------

  /** The picture of the ground and the size of the grid: another map. `hero` = where the view opens (else the whole map is seen). */
  setPicture(img: HTMLImageElement, cols: number, rows: number, hero: [number, number] | null): void {
    const other = !this.picture || this.size.cols !== cols || this.size.rows !== rows;
    this.size = { cols, rows };
    this.picture = new GroundPicture(img, cols, rows, Math.min(8192, this.renderer.capabilities.maxTextureSize));
    this.cells = null;
    this.groundMat.map?.dispose();
    const map = new T.CanvasTexture(this.picture.canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 8;
    this.groundMat.map = map;
    this.groundMat.needsUpdate = true;
    this.mapSize.value.set(widthOf(cols), depthOf(rows));
    if (!other) return;
    const [w, d] = [widthOf(cols), depthOf(rows)];
    for (const old of [this.ground, this.block]) {
      if (!old) continue;
      old.geometry.dispose();
      this.scene.remove(old);
    }
    const g = new T.PlaneGeometry(w, d, Math.round(w * 2), Math.round(d * 2));
    g.rotateX(-Math.PI / 2);
    g.translate(LEFT + w / 2, 0, BACK + d / 2);
    this.ground = new T.Mesh(g, this.groundMat);
    this.ground.receiveShadow = true;
    // the block of earth the map is cut out of
    this.block = new T.Mesh(new T.BoxGeometry(w, 2, d), new T.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }));
    this.block.position.set(LEFT + w / 2, -1.46, BACK + d / 2);
    this.scene.add(this.ground, this.block);
    const middle = new T.Vector3(LEFT + w / 2, 0, BACK + d / 2);
    this.sun.position.copy(middle).add(new T.Vector3(-0.57, 0.69, -0.45).multiplyScalar(150));
    this.sun.target.position.copy(middle);
    const reach = Math.hypot(w, d) / 2 + 3;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 300 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.at.copy(middle);
    this.high = this.most();
    this.zoom = null;
    if (hero && this.high > OPENING * 1.6) {
      this.high = OPENING;
      this.at.set(hero[0], 0, hero[1]);
    }
  }

  setMap(data: IsoMapData): void {
    if (!this.picture) return;
    const was = this.data;
    const first = !this.cells;
    this.data = data;
    this.cells = readPlan(data);
    const rough = data.rough === 'bush' || data.rough === 'reeds' || data.rough === 'marram';
    if (this.picture.cover(this.cells, rough)) this.groundMat.map!.needsUpdate = true;
    const terrain = was?.terrain.join() !== data.terrain.join();
    if (first || terrain || was?.built !== data.built) {
      this.dip();
      empty(this.wild);
      this.wilds.grow(this.wild, this.cells, this.picture.colour, data.wall, data.rough);
    }
    empty(this.things);
    const m = new Mesher();
    for (const f of data.furniture) buildFurniture(m, f);
    for (const c of data.chests) buildChest(m, c.q, c.r, c.opened);
    m.into(this.things, this.materials);
    this.veil(data.fog);
    this.build();
  }

  /** Water lies lower than the land. */
  private dip(): void {
    const cells = this.cells!;
    const p = this.ground!.geometry.attributes.position;
    const wet = (x: number, z: number): number => {
      const h = pixelToHex(x, z, 1);
      const { col, row } = axialToOffset(h.q, h.r);
      return cells.ch(col, row) === '~' && !cells.part(col, row) ? 1 : 0;
    };
    const any = cells.terrainHas('~');
    for (let i = 0; i < p.count; i++) {
      let deep = 0;
      if (any) for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) deep += wet(p.getX(i) + dx, p.getZ(i) + dz); // prettier-ignore
      p.setY(i, -0.085 * deep);
    }
    p.needsUpdate = true;
    this.ground!.geometry.computeVertexNormals();
  }

  private veil(fog: string[] | null): void {
    this.block!.visible = !fog; // the edge of the map is nothing a player knows either
    if (!fog) {
      if (this.fog) this.fog.mesh.visible = false;
      return;
    }
    const { cols, rows } = this.size;
    if (!this.fog) {
      const canvas = document.createElement('canvas');
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      map.generateMipmaps = false;
      map.minFilter = T.LinearFilter;
      const mesh = new T.Mesh(
        new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
      );
      this.fog = { mesh, canvas, map };
      this.scene.add(mesh);
    }
    const { mesh, canvas, map } = this.fog;
    paintFog(fog, cols, rows, canvas);
    map.dispose(); // its size may be another one
    map.needsUpdate = true;
    mesh.visible = true;
    mesh.scale.set(widthOf(cols) + 0.1, 1, depthOf(rows) + 0.1);
    mesh.position.set(LEFT + widthOf(cols) / 2, 0.03, BACK + depthOf(rows) / 2);
  }

  /** The houses as they are seen from this side: the roofs of those somebody is in are off. */
  private build(): void {
    if (!this.cells) return;
    const bare = this.roofless();
    this.bare = [...bare].sort().join();
    empty(this.houses);
    const m = new Mesher();
    this.doors = [];
    for (const w of wallPieces(this.cells, this.side, bare)) {
      buildWall(m, w);
      if (w.what === 'door' || w.what === 'open') this.doors.push(doorOf(w));
    }
    for (const w of this.data?.walls ?? []) {
      const door = buildThin(m, w);
      if (door) this.doors.push(door);
    }
    for (const r of roofs(this.cells, bare)) buildRoof(m, r);
    m.into(this.houses, this.materials);
    this.renderer.shadowMap.needsUpdate = true;
    this.draw();
  }
  private roofless(): Set<number> {
    if (!this.roofsOn) return new Set(this.cells!.built.map((p) => p.n));
    return entered(
      this.cells!,
      this.tokens.map((t) => axialToOffset(t.q, t.r)),
    );
  }

  setRoofs(on: boolean): void {
    this.roofsOn = on;
    this.build();
  }
  setLight(ambient: Ambient | undefined): void {
    const k = ambient === 'dark' ? 0.16 : ambient === 'dim' ? 0.42 : 1;
    this.sun.intensity = 3.1 * k;
    this.sky.intensity = 1.9 * (ambient ? k + 0.12 : 1);
    this.draw();
  }

  /** The creatures now. `animate`: they slide, show up and leave softly; `delay` = when the blow that strikes one down lands. */
  setTokens(tokens: IsoToken[], animate = false, delay: (id: string) => number = () => 0): void {
    this.tokens = tokens;
    const there = new Set(tokens.map((t) => t.id));
    for (const [id, f] of this.figures)
      if (!there.has(id)) {
        this.figures.delete(id);
        if (!animate) this.drop(f);
        else {
          this.leaving.add(f);
          f.leave(() => {
            this.leaving.delete(f);
            this.drop(f);
          });
        }
      }
    for (const t of tokens) {
      const f = this.figures.get(t.id);
      if (f) {
        const fell = (t.dead && !f.token.dead) || (t.down && !f.token.down);
        f.set(t, animate);
        if (fell && animate) f.fall(delay(t.id));
        continue;
      }
      const made = new Figure(t, () => this.draw());
      if (animate && this.tokensSet) made.appear();
      this.figures.set(t.id, made);
      this.scene.add(made.group);
    }
    this.tokensSet = true;
    if (this.cells && [...this.roofless()].sort().join() !== this.bare) this.build();
    this.draw();
  }
  private drop(f: Figure): void {
    this.scene.remove(f.group);
    f.dispose();
  }

  setMarks(marks: readonly Mark[], animate: boolean): void {
    this.marks.set(marks, animate);
    this.draw();
  }
  burst(b: Burst): void {
    this.marks.burst(b, shotColor(b.damageType));
    this.draw();
  }

  /** What just happened, played by the creatures. */
  act({ moves, strikes, hits }: Timeline): void {
    for (const [id, { move, delay }] of moves) this.figures.get(id)?.walk(move, delay);
    for (const s of strikes) {
      const [from, to] = [this.figures.get(s.id), this.figures.get(s.targetId)];
      if (s.style === 'melee' && from && to) from.lunge(to.to.x - from.to.x, to.to.z - from.to.z, s.delay);
    }
    for (const h of hits) if (h.kind === 'damage') this.figures.get(h.id)?.shake(h.crit, h.delay);
    this.draw();
  }

  // ---------- between the window and the world ----------

  /** Pixels for one unit. */
  private get grain(): number {
    return Math.max(1, this.holder.clientHeight) / this.high;
  }
  /** Where a place of the world is in the window (pixels from its upper left corner). */
  private onWindow(p: T.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.holder.clientWidth, y: ((1 - v.y) / 2) * this.holder.clientHeight };
  }
  /** A place on the ground in the window, and how big the disc of a creature (radius `R` of its marks) is drawn there. */
  spot(x: number, z: number, R: number): { x: number; y: number; k: number } {
    return { ...this.onWindow(new T.Vector3(x, 0.1, z)), k: (DISC * this.grain) / R };
  }
  /** The middle of a creature's picture over its place. */
  get rise(): number {
    return DISC_UP * this.grain;
  }
  /** Where a creature is drawn now (units). */
  placeOf(id: string): [number, number] | null {
    const f = this.figures.get(id);
    return f ? [f.group.position.x, f.group.position.z] : null;
  }

  /** What is at a place of the window (pixels from its upper left corner): the creature in front, a door, or the ground. `doors`: open ones too. */
  pick(x: number, y: number, doors = false): Spot {
    const g = this.grain;
    let best: { f: Figure; near: number } | null = null;
    const toViewer = this.camera.position.clone().sub(this.at);
    for (const f of this.figures.values()) {
      const at = this.onWindow(f.group.position.clone().setY(0.1));
      const [dx, dy] = [(x - at.x) / g, (at.y - y) / g];
      const on = Math.hypot(dx, dy - DISC_UP) < DISC || (dy > 0 && dy < DISC_UP && Math.abs(dx) < 0.2);
      const near = f.group.position.dot(toViewer);
      if (on && (!best || near > best.near)) best = { f, near };
    }
    if (best) return { hex: { q: best.f.token.q, r: best.f.token.r }, thin: null };
    const caster = new T.Raycaster();
    caster.setFromCamera(new T.Vector2((x / this.holder.clientWidth) * 2 - 1, 1 - (y / Math.max(1, this.holder.clientHeight)) * 2), this.camera);
    const door = this.doorAt(caster, doors);
    if (door) return door;
    const ground = caster.ray.intersectPlane(new T.Plane(UP, 0), new T.Vector3());
    if (!ground) return { hex: null, thin: null };
    const h = pixelToHex(ground.x, ground.z, 1);
    return { hex: inBounds(this.size.cols, this.size.rows, h.q, h.r) ? h : null, thin: null };
  }
  private doorAt(caster: T.Raycaster, openToo: boolean): Spot | null {
    let best: { d: Door; at: T.Vector3; far: number } | null = null;
    for (const d of this.doors) {
      if (d.open && !openToo) continue; // one sees through it: the ground behind is meant
      const ray = caster.ray.clone().applyMatrix4(d.place.clone().invert());
      const at = ray.intersectBox(new T.Box3(d.half.clone().negate(), d.half), new T.Vector3())?.applyMatrix4(d.place);
      const far = at?.distanceTo(caster.ray.origin) ?? Infinity;
      if (at && far < (best?.far ?? Infinity)) best = { d, at, far };
    }
    if (!best) return null;
    const [front] = caster.intersectObjects(this.houses.children, false);
    if (front && front.distance < best.far - 0.4) return null; // behind a roof or another wall
    return { hex: best.d.cell?.(best.at.x, best.at.z) ?? null, thin: best.d.thin ?? null };
  }

  // ---------- the view ----------

  /** Where it looks (map units); null = the whole map is seen. */
  get centre(): [number, number] | null {
    return !this.picture || this.high > this.most() * 0.7 ? null : [this.at.x * MAP_CELL, this.at.z * MAP_CELL];
  }
  private get aspect(): number {
    return Math.max(0.2, this.holder.clientWidth / Math.max(1, this.holder.clientHeight));
  }
  private most(): number {
    return wholeHeight(widthOf(this.size.cols), depthOf(this.size.rows), this.aspect);
  }
  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.holder;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.high = Math.min(this.high, this.most());
    this.draw();
  }

  /** The directions of the window on the ground: to its right, and away from the viewer. */
  private axes(): [T.Vector3, T.Vector3] {
    const a = (this.azimuth * Math.PI) / 180;
    return [new T.Vector3(Math.cos(a), 0, -Math.sin(a)), new T.Vector3(-Math.sin(a), 0, -Math.cos(a))];
  }
  /** From a place in the window (pixels from its middle, up is positive) to the ground, as the way from the middle of the view. */
  private reach(x: number, y: number): T.Vector3 {
    const k = this.high / Math.max(1, this.holder.clientHeight);
    const [right, away] = this.axes();
    return right.multiplyScalar(x * k).addScaledVector(away, (y * k) / Math.sin(TILT));
  }
  private bound(): void {
    this.at.x = Math.max(LEFT, Math.min(LEFT + widthOf(this.size.cols), this.at.x));
    this.at.z = Math.max(BACK, Math.min(BACK + depthOf(this.size.rows), this.at.z));
  }
  pan(dx: number, dy: number): void {
    this.zoom = null;
    this.at.sub(this.reach(dx, -dy));
    this.bound();
    this.draw();
  }
  /** Zoom by a factor around a place in the window (pixels from its middle). */
  zoomBy(k: number, x: number, y: number, atOnce = false): void {
    const to = Math.max(CLOSEST, Math.min(this.most(), (this.zoom?.to ?? this.high) * k));
    if (atOnce || window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.zoomTo(to, x, y);
    else this.zoom = { to, x, y };
    this.draw();
  }
  private zoomTo(high: number, x: number, y: number): void {
    this.at.add(this.reach(x, y));
    this.high = high;
    this.at.sub(this.reach(x, y));
    this.bound();
  }
  /** The whole map in the window. */
  whole(): void {
    this.zoom = null;
    this.high = this.most();
    this.at.set(LEFT + widthOf(this.size.cols) / 2, 0, BACK + depthOf(this.size.rows) / 2);
    this.draw();
  }
  /** Another place in the middle; `gently`: only when that is not well in the window. */
  lookAt(x: number, z: number, gently = false): void {
    if (gently) {
      const at = this.onWindow(new T.Vector3(x, 0, z));
      const inside = (v: number, size: number) => v > size * 0.2 && v < size * 0.8;
      if (inside(at.x, this.holder.clientWidth) && inside(at.y, this.holder.clientHeight)) return;
    }
    this.zoom = null;
    this.at.set(x, 0, z);
    this.bound();
    this.draw();
  }
  setSide(side: Side): void {
    if (side === this.side) return;
    this.side = side;
    const to = SIDES.find((s) => s.id === side)!.azimuth;
    this.azimuth = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? to : to + turnFrom(this.azimuth, to);
    this.build();
  }

  /** Asks for a frame. */
  draw(): void {
    if (this.gone || this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      this.show(now);
    });
  }
  private show(now: number): void {
    const ms = Math.min(60, this.last ? now - this.last : 16);
    let moving = false;
    const part = 1 - Math.exp(-ms * 0.012);
    const to = SIDES.find((s) => s.id === this.side)!.azimuth;
    if (this.azimuth !== to) {
      const left = this.azimuth - to;
      this.azimuth = Math.abs(left) < 0.2 ? to : this.azimuth - left * part;
      moving = true;
    }
    if (this.zoom) {
      const { to: high, x, y } = this.zoom;
      const near = Math.abs(Math.log(this.high / high)) < 0.004;
      this.zoomTo(near ? high : this.high * Math.exp(Math.log(high / this.high) * part), x, y);
      if (near) this.zoom = null;
      moving = true;
    }
    const [right] = this.axes();
    for (const f of [...this.figures.values(), ...this.leaving]) if (f.step(now, part, right)) moving = true;
    const away = (id: string) => {
      const f = this.figures.get(id);
      return f ? f.group.position.clone().sub(f.to) : null;
    };
    if (this.marks.step(now, away)) moving = true;
    const half = this.high / 2;
    Object.assign(this.camera, { left: -half * this.aspect, right: half * this.aspect, top: half, bottom: -half });
    const a = (this.azimuth * Math.PI) / 180;
    this.camera.position
      .set(Math.sin(a) * Math.cos(TILT), Math.sin(TILT), Math.cos(a) * Math.cos(TILT))
      .multiplyScalar(400)
      .add(this.at);
    this.camera.up.copy(UP);
    this.camera.lookAt(this.at);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    this.onFrame();
    const wide = ((half * this.aspect + half / Math.sin(TILT)) / Math.SQRT2) * 0.8 * MAP_CELL;
    publishView({ x: this.at.x * MAP_CELL - wide, y: this.at.z * MAP_CELL - wide, w: wide * 2, h: wide * 2 });
    this.last = moving ? now : 0;
    if (moving) this.draw();
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    this.stopMover();
    this.watcher.disconnect();
    for (const f of [...this.figures.values(), ...this.leaving]) this.drop(f);
    this.marks.dispose();
    for (const g of [this.wild, this.things, this.houses]) empty(g);
    this.wilds.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    for (const t of this.textures) t.dispose();
    this.ground?.geometry.dispose();
    this.block?.geometry.dispose();
    this.groundMat.map?.dispose();
    this.groundMat.dispose();
    this.fog?.map.dispose();
    this.fog?.mesh.geometry.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // a browser keeps only a few of them
    this.renderer.domElement.remove();
  }
}

/** The door (or the doors beside each other) in a wall of a house, to be pointed at. */
function doorOf(w: WallPiece): Door {
  const flat = w.along === 'x';
  const [mid, long] = [(w.from + w.to) / 2, (w.to - w.from) / 2];
  const line = Math.round(flat ? w.at / wallZ(1) : w.at / R3 - 0.25);
  const along = (v: number) => {
    const at = Math.max(w.from + 0.1, Math.min(w.to - 0.1, v));
    return Math.round(flat ? at / R3 - 0.25 : at / wallZ(1));
  };
  return {
    place: new T.Matrix4().makeTranslation(flat ? mid : w.at, w.height / 2, flat ? w.at : mid),
    half: new T.Vector3(flat ? long : w.half + 0.1, w.height / 2, flat ? w.half + 0.1 : long),
    open: w.what === 'open',
    cell: (x, z) => (flat ? offsetToAxial(along(x), line) : offsetToAxial(line, along(z))),
  };
}

/** A wall or a door the DM drew between the cells: low, so it hides nobody. */
function buildThin(m: Mesher, w: ThinWall): Door | null {
  const long = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const door = isThinDoor(w.kind);
  const open = w.kind === 'opendoor';
  const high = door ? 1.5 : 1.1;
  const turn = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
  const place = new T.Matrix4().makeRotationY(turn).setPosition((w.x1 + w.x2) / 2, high / 2, (w.y1 + w.y2) / 2);
  const was = m.at.clone();
  m.at.multiply(new T.Matrix4().makeRotationY(turn).setPosition(w.x1, 0, w.y1));
  if (open) m.at.multiply(new T.Matrix4().makeRotationY(1.35));
  m.box(long, high, door ? 0.12 : 0.2, long / 2, 0, 0, door ? 'dark' : 'grey', door ? 2.2 : 4);
  m.at.copy(was);
  return door ? { place, half: new T.Vector3(long / 2, high / 2, 0.2), open, thin: w.id } : null;
}

/** The shorter way round. */
const turnFrom = (from: number, to: number): number => ((((from - to + 180) % 360) + 360) % 360) - 180;

function empty(g: T.Group): void {
  for (const o of [...g.children]) {
    g.remove(o);
    if (o instanceof T.InstancedMesh) o.dispose();
    else if (o instanceof T.Mesh) o.geometry.dispose();
  }
}
