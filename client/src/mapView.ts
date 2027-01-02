// What part of the battle map is on the screen (as it is shown there: a map with flat-top hexes lies turned in the game's own geometry). The map says it (on every frame of a pan, without rendering anything), the minimap
// draws its frame by it and asks the map to show another place.

/** The size of a hex (its corner radius) in map units. */
export const MAP_CELL = 32;

/** A rectangle of the map, in map units. */
export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A rectangle of the grid as the screen shows it, and back (see PictureFrame.turned). */
export const rectOnScreen = (r: MapRect, turned: boolean): MapRect => (turned ? { x: -(r.y + r.h), y: r.x, w: r.h, h: r.w } : r);
export const rectOffScreen = (r: MapRect, turned: boolean): MapRect => (turned ? { x: r.y, y: -(r.x + r.w), w: r.h, h: r.w } : r);
/** What turns a drawing of the grid the way the screen shows it, and what turns an upright thing (a face, a word) back in it. */
export const TURN = 'rotate(90)';
export const UPRIGHT = 'rotate(-90)';

/** The map's pan and zoom, as the transform of its drawing. */
export interface Pan {
  tx: number;
  ty: number;
  k: number;
}

/** The part of the map seen through a `width` x `height` pixel window that fits `box` whole at zoom 1. */
export function visibleRect(v: Pan, box: MapRect, width: number, height: number): MapRect | null {
  const scale = Math.min(width / box.w, height / box.h);
  if (!(scale > 0)) return null;
  const w = width / scale;
  const h = height / scale;
  const left = box.x + (box.w - w) / 2;
  const top = box.y + (box.h - h) / 2;
  return { x: (left - v.tx) / v.k, y: (top - v.ty) / v.k, w: w / v.k, h: h / v.k };
}

/** The same zoom with the point (x, y) of the map in the middle of the window. */
export const centredOn = (v: Pan, box: MapRect, x: number, y: number): Pan => ({
  k: v.k,
  tx: box.x + box.w / 2 - x * v.k,
  ty: box.y + box.h / 2 - y * v.k,
});

/** Zoom `k` with the point (x, y) of the map staying where it is on the screen. */
export const zoomedAt = (v: Pan, k: number, x: number, y: number): Pan => ({ k, tx: v.tx + x * (v.k - k), ty: v.ty + y * (v.k - k) });

/** How hard the glide is pulled to its goal (1/ms): most of the way is done in a fifth of a second. */
const PULL = 0.02;
/**
 * The next view, `ms` later, on the way to another one; at the end it is `to` itself. The zoom moves like a damped spring: it keeps its
 * `speed` (change of ln k per ms) when the next notch of the wheel moves the goal further, so many notches are one even movement.
 */
export function glide(v: Pan, to: Pan, ms: number, speed: number): { view: Pan; speed: number } {
  const far = Math.log(v.k / to.k);
  if (Math.abs(far) < 0.003) return { view: to, speed: 0 };
  const from = speed * far < 0 ? speed : 0; // a turn back starts from rest
  const t = Math.max(0, ms);
  const push = from + PULL * far;
  const left = (far + push * t) * Math.exp(-PULL * t);
  if (left * far <= 0) return { view: to, speed: 0 };
  const k = to.k * Math.exp(left);
  // the same point stays in place all the way
  const part = (k - v.k) / (to.k - v.k);
  return {
    view: { k, tx: v.tx + (to.tx - v.tx) * part, ty: v.ty + (to.ty - v.ty) * part },
    speed: (from - PULL * push * t) * Math.exp(-PULL * t),
  };
}

/** On the whole of a big map the cells are only dots: under FAINT pixels a cell, the view goes closer, to CLEAR pixels. */
const FAINT = 28;
const CLEAR = 44;
/** The same place, but a creature in a cell can be seen. */
function closeEnough(v: Pan, box: MapRect, width: number, height: number, maxK: number): Pan {
  const cell = Math.sqrt(3) * MAP_CELL * Math.min(width / box.w, height / box.h);
  return cell > 0 && cell * v.k < FAINT ? { ...v, k: Math.max(v.k, Math.min(maxK, CLEAR / cell)) } : v;
}

/** How a place opens: whole, or when that is too small to see the player's hero (`at`), closer, with the hero in the middle. */
export function openingView(box: MapRect, width: number, height: number, at: { x: number; y: number } | null, maxK: number): Pan {
  const whole = { tx: 0, ty: 0, k: 1 };
  const close = at ? closeEnough(whole, box, width, height, maxK) : whole;
  return at && close !== whole ? centredOn(close, box, at.x, at.y) : whole;
}

/** The view for a creature that got far away at once: the same one while it is well on the screen (not under the panels at its edges). */
export function broughtInto(v: Pan, box: MapRect, width: number, height: number, at: { x: number; y: number }, maxK: number): Pan {
  const r = visibleRect(v, box, width, height);
  if (!r) return v;
  const close = closeEnough(v, box, width, height, maxK);
  const inside = (p: number, from: number, size: number) => p > from + size * 0.2 && p < from + size * 0.8;
  return close === v && inside(at.x, r.x, r.w) && inside(at.y, r.y, r.h) ? v : centredOn(close, box, at.x, at.y);
}

let rect: MapRect | null = null;
/** Moves the map to a point of the grid; `gently`: only when that is not well on the screen. */
type Mover = (x: number, y: number, gently?: boolean) => void;
let mover: Mover | null = null;
const listeners = new Set<(r: MapRect | null) => void>();

export function publishView(r: MapRect | null): void {
  rect = r;
  listeners.forEach((l) => l(r));
}
/** The middle of what the map shows (map units), when that is a part of it and not the whole. */
export function closeCentre(cols: number, rows: number): [number, number] | null {
  if (!rect || (rect.w > 0.75 * Math.sqrt(3) * cols * MAP_CELL && rect.h > 0.75 * 1.5 * rows * MAP_CELL)) return null;
  return [rect.x + rect.w / 2, rect.y + rect.h / 2];
}
/** Told of every change, and at once of what there is now. */
export function watchView(cb: (r: MapRect | null) => void): () => void {
  listeners.add(cb);
  cb(rect);
  return () => void listeners.delete(cb);
}
/** The map on the screen offers itself to be moved (until the returned function is called). */
export function offerMover(fn: Mover): () => void {
  mover = fn;
  return () => {
    if (mover !== fn) return;
    mover = null;
    publishView(null);
  };
}
export const showOnMap = (x: number, y: number): void => mover?.(x, y);
/** The same, but the map stays where it is while the point is well on the screen, and goes closer when it is too small to see there. */
export const showIfAway = (x: number, y: number): void => mover?.(x, y, true);
