// A creature in the isometric view: its round picture standing on a small base, the rings around the base, and the way it moves, jumps and falls.
import * as T from 'three';
import { hexToPixel } from '@rpg/shared';
import { CRIT_SHAKE, LUNGE_MS, moveDuration, SHAKE, type MoveFx } from '../mapfx';

export interface IsoToken {
  id: string;
  name: string;
  q: number;
  r: number;
  color: string;
  /** The colour of its rim and base: a friend or a foe. */
  ring: string;
  face: string | null;
  faint: boolean;
  down: boolean;
  dead: boolean;
  turn: boolean;
  selected: boolean;
  target: boolean;
  /** In the template of the spell being aimed. */
  hit: boolean;
  /** The way it looks, in degrees from east towards south; null = not shown. */
  facing: number | null;
}

/** The round picture: its radius, and how high above its place on the screen the middle of it is (units). */
export const DISC = 0.807;
export const DISC_UP = 1.357;
const FOOT = 0.1;

/** A part of a movement: `p` goes from 0 to 1 in `ms` after `start`; before that it is at 0. */
interface Act {
  start: number;
  ms: number;
  play: (p: number, pose: Pose) => void;
  end?: () => void;
}
/** How a creature differs for a moment from just standing there. */
interface Pose {
  x: number;
  z: number;
  /** To the right on the screen, and up. */
  side: number;
  up: number;
  turn: number;
  scale: number;
  opacity: number;
}

const RINGS = { target: [0.82, 0.96], turn: [0.73, 0.83], selected: [0.66, 0.72], hit: [0.95, 1.02] } as const;
type RingName = keyof typeof RINGS;

/** A flat ring, whole or in dashes. */
function ringShape([inner, outer]: readonly [number, number], dashes: number): T.BufferGeometry {
  if (!dashes) return new T.RingGeometry(inner, outer, 40).rotateX(-Math.PI / 2);
  const p: number[] = [];
  const at = (r: number, a: number) => [Math.cos(a) * r, 0, Math.sin(a) * r];
  for (let i = 0; i < dashes; i++)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [k, k + 1].map((v) => ((i + (v / 3) * 0.6) / dashes) * Math.PI * 2);
      p.push(...at(inner, a), ...at(outer, a), ...at(outer, b), ...at(inner, a), ...at(outer, b), ...at(inner, b));
    }
  return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(p, 3));
}

export class Figure {
  group = new T.Group();
  /** Where it stands, and where it is drawn now. */
  to = new T.Vector3();
  private body = new T.Group();
  private canvas = Object.assign(document.createElement('canvas'), { width: 384, height: 480 });
  private map = new T.CanvasTexture(this.canvas);
  private cards: { mat: T.SpriteMaterial; sprite: T.Sprite; opacity: number }[];
  private base: T.Mesh<T.CylinderGeometry, T.MeshStandardMaterial>;
  private rings: Partial<Record<RingName | 'facing', T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>>> = {};
  private acts: Act[] = [];
  private walking: Act | null = null;
  private gliding = false;
  private face: HTMLImageElement | null = null;
  private faceUrl: string | null = null;
  private look = '';
  private gone = false;

  constructor(
    public token: IsoToken,
    private draw: () => void,
  ) {
    this.map.colorSpace = T.SRGBColorSpace;
    this.map.anisotropy = 4;
    this.base = new T.Mesh(new T.CylinderGeometry(0.62, 0.66, 0.12, 24), new T.MeshStandardMaterial({ roughness: 0.6, transparent: true }));
    this.base.position.y = 0.06;
    const card = (opacity: number, through: boolean) => {
      const mat = new T.SpriteMaterial({
        map: this.map,
        transparent: true,
        depthTest: !through,
        depthWrite: false,
        toneMapped: false,
        alphaTest: through ? 0 : 0.05,
      });
      const sprite = new T.Sprite(mat);
      sprite.center.set(0.5, 0);
      sprite.position.y = FOOT;
      sprite.renderOrder = through ? 4 : 5;
      return { mat, sprite, opacity };
    };
    // faintly through whatever is in front of it
    this.cards = [card(0.35, true), card(1, false)];
    this.body.add(this.base, ...this.cards.map((c) => c.sprite));
    this.group.add(this.body);
    this.set(token);
    this.group.position.copy(this.to);
  }

  /** Its state now. `glide`: it slides to another place (else it is there at once). */
  set(t: IsoToken, glide = false): void {
    this.token = t;
    const p = hexToPixel(t.q, t.r, 1);
    if (p.x !== this.to.x || p.y !== this.to.z) {
      this.to.set(p.x, 0, p.y);
      this.walking = null;
      this.gliding = glide;
    }
    const look = [t.name, t.color, t.ring, t.face, t.down, t.dead].join('|');
    if (look !== this.look) {
      this.look = look;
      if (t.face !== this.faceUrl) this.load(t.face);
      this.paint();
    }
    this.base.material.color.set(t.ring);
    this.mark('turn', t.turn, 0xffd100);
    this.mark('selected', t.selected, 0xff1f1f);
    this.mark('target', t.target, 0xff4438, 10);
    this.mark('hit', t.hit, 0xff5a1f, 14);
    this.mark('facing', t.facing !== null, 0xffffff);
    if (t.facing !== null) this.rings.facing!.rotation.y = (-t.facing * Math.PI) / 180;
    this.pose();
  }

  private mark(name: RingName | 'facing', on: boolean, color: number, dashes = 0): void {
    let m = this.rings[name];
    if (!on && !m) return;
    if (!m) {
      const shape =
        name === 'facing'
          ? new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([1.05, 0, 0, 0.74, 0, -0.24, 0.74, 0, 0.24], 3))
          : ringShape(RINGS[name], dashes);
      // over the ground and the walls, under the creatures: a ring is never lost behind a house
      m = new T.Mesh(shape, new T.MeshBasicMaterial({ color, toneMapped: false, transparent: true, depthTest: false, depthWrite: false, side: T.DoubleSide }));
      m.position.y = 0.07;
      m.renderOrder = 3;
      this.rings[name] = m;
      this.group.add(m);
    }
    m.visible = on;
  }

  private load(url: string | null): void {
    this.faceUrl = url;
    this.face = null;
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      if (this.gone || this.faceUrl !== url) return;
      this.face = img;
      this.paint();
    };
    img.src = url;
  }

  private paint(): void {
    const { token: t, face } = this;
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 192, 240);
    ctx.fillStyle = t.ring;
    ctx.beginPath();
    ctx.moveTo(74, 160);
    ctx.lineTo(118, 160);
    ctx.lineTo(96, 238);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(96, 92, 88, 0, 7);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(96, 92, 79, 0, 7);
    ctx.clip();
    if (t.down || t.dead) ctx.filter = 'grayscale(1)';
    ctx.fillStyle = t.dead ? '#3a3a3a' : t.color;
    ctx.fillRect(0, 0, 192, 192);
    if (face) {
      const s = Math.max(158 / face.naturalWidth, 158 / face.naturalHeight);
      ctx.drawImage(face, 96 - (face.naturalWidth * s) / 2, 92 - (face.naturalHeight * s) / 2, face.naturalWidth * s, face.naturalHeight * s);
    } else if (!t.dead) {
      ctx.fillStyle = '#fff';
      ctx.font = '700 64px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Array.from(t.name.trim()).slice(0, 2).join('').toUpperCase(), 96, 96);
    }
    ctx.restore();
    this.map.needsUpdate = true;
    this.draw();
  }

  // ---------- movements ----------

  private play(ms: number, delay: number, play: Act['play'], end?: () => void): Act {
    const act = { start: performance.now() + delay, ms, play, end };
    this.acts.push(act);
    this.draw();
    return act;
  }

  /** It comes along the way of a move to where it stands now. */
  walk(move: MoveFx, delay: number): void {
    const way = move.path.map((h) => hexToPixel(h.q, h.r, 1));
    if (way.length < 2) return;
    const end = way[way.length - 1];
    this.gliding = false;
    this.acts = this.acts.filter((a) => a !== this.walking);
    this.walking = this.play(moveDuration(move), delay, (p, pose) => {
      if (move.kind === 'teleport') {
        const from = p < 0.5 ? way[0] : end;
        const there = Math.min(1, Math.abs(p - 0.5) * 2.2);
        Object.assign(pose, { x: from.x - end.x, z: from.y - end.y, opacity: there, scale: 0.3 + 0.7 * there });
        return;
      }
      const at = (move.kind === 'push' ? 1 - (1 - p) ** 3 : p) * (way.length - 1);
      const i = Math.min(way.length - 2, Math.floor(at));
      const k = at - i;
      pose.x = way[i].x + (way[i + 1].x - way[i].x) * k - end.x;
      pose.z = way[i].y + (way[i + 1].y - way[i].y) * k - end.y;
      if (move.kind !== 'push') pose.up = Math.sin(k * Math.PI) * 0.22;
    });
  }
  /** It jumps at somebody and back (units). */
  lunge(dx: number, dz: number, delay: number): void {
    const far = Math.hypot(dx, dz) || 1;
    const reach = Math.min(far * 0.45, 0.9) / far;
    this.play(LUNGE_MS, delay, (p, pose) => {
      const k = (p < 0.45 ? p / 0.45 : (1 - p) / 0.55) * reach;
      pose.x += dx * k;
      pose.z += dz * k;
    });
  }
  shake(crit: boolean, delay: number): void {
    const steps = (crit ? CRIT_SHAKE : SHAKE).length - 1;
    this.play(320, delay, (p, pose) => void (pose.side += Math.sin(p * steps * Math.PI) * (1 - p) * (crit ? 0.3 : 0.16)));
  }
  /** It reels and drops back into place. */
  fall(delay: number): void {
    this.play(600, delay, (p, pose) => {
      pose.turn += Math.sin(p * Math.PI * 2) * 0.35 * (1 - p * 0.5);
      pose.scale *= 1 - Math.sin(p * Math.PI) * 0.15;
    });
  }
  appear(): void {
    this.play(320, 0, (p, pose) => {
      pose.opacity *= p;
      pose.scale *= 0.4 + 0.6 * p;
    });
  }
  leave(end: () => void): void {
    this.play(300, 0, (p, pose) => {
      pose.opacity *= 1 - p;
      pose.scale *= 1 - p / 2;
    }, end); // prettier-ignore
  }

  /** The next moment of it; `right` = the direction to the right of the screen. Is there more to come? */
  step(now: number, part: number, right: T.Vector3): boolean {
    const pose: Pose = { x: 0, z: 0, side: 0, up: 0, turn: 0, scale: 1, opacity: 1 };
    const over = this.acts.filter((a) => now >= a.start + a.ms);
    if (over.length) this.acts = this.acts.filter((a) => !over.includes(a));
    if (this.walking && over.includes(this.walking)) this.walking = null;
    for (const a of over) a.end?.();
    for (const a of this.acts) if (now >= a.start || a === this.walking) a.play(Math.max(0, (now - a.start) / a.ms), pose);
    const from = this.group.position;
    const walk = this.walking;
    if (!walk && this.gliding) {
      if (from.distanceTo(this.to) < 0.02) this.gliding = false;
      else from.lerp(this.to, part);
    }
    if (walk || !this.gliding) from.set(this.to.x + pose.x, 0, this.to.z + pose.z);
    this.body.position.copy(right).multiplyScalar(pose.side).setY(pose.up);
    this.pose(pose);
    return this.acts.length > 0 || this.gliding;
  }

  private pose({ opacity = 1, scale = 1, turn = 0 }: Partial<Pose> = {}): void {
    const t = this.token;
    const own = (t.dead ? 0.7 : t.down ? 0.85 : 1) * (t.faint ? 0.5 : 1) * opacity;
    for (const c of this.cards) {
      c.mat.opacity = c.opacity * own;
      c.mat.rotation = turn;
      c.sprite.scale.set(1.76 * scale, 2.2 * scale, 1);
    }
    this.base.material.opacity = own;
    this.base.scale.setScalar(scale);
  }

  dispose(): void {
    this.gone = true;
    this.map.dispose();
    for (const c of this.cards) c.mat.dispose();
    for (const m of [this.base, ...Object.values(this.rings)]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
