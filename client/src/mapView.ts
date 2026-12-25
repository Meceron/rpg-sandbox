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
