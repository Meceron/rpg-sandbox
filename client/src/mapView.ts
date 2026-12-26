// What part of the battle map is on the screen. The map says it (on every frame of a pan, without rendering anything), the minimap
// draws its frame by it and asks the map to show another place.

/** A rectangle of the map, in map units. */
export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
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

/** How the picture drawn at one view has to be moved (in pixels, from its top left corner) and scaled to show another. */
export function shiftBetween(drawn: Pan, now: Pan, box: MapRect, width: number, height: number): { x: number; y: number; k: number } {
  const a = visibleRect(drawn, box, width, height);
  const b = visibleRect(now, box, width, height);
  if (!a || !b) return { x: 0, y: 0, k: 1 };
  return { x: ((a.x - b.x) / b.w) * width, y: ((a.y - b.y) / b.h) * height, k: now.k / drawn.k };
}

let rect: MapRect | null = null;
let mover: ((x: number, y: number) => void) | null = null;
const listeners = new Set<(r: MapRect | null) => void>();

export function publishView(r: MapRect | null): void {
  rect = r;
  listeners.forEach((l) => l(r));
}
/** Told of every change, and at once of what there is now. */
export function watchView(cb: (r: MapRect | null) => void): () => void {
  listeners.add(cb);
  cb(rect);
  return () => void listeners.delete(cb);
}
/** The map on the screen offers itself to be moved (until the returned function is called). */
export function offerMover(fn: (x: number, y: number) => void): () => void {
  mover = fn;
  return () => {
    if (mover !== fn) return;
    mover = null;
    publishView(null);
  };
}
export const showOnMap = (x: number, y: number): void => mover?.(x, y);
