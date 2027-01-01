import { expect, test } from 'vitest';
import { broughtInto, centredOn, glide, offerMover, openingView, publishView, showOnMap, visibleRect, watchView, zoomedAt, type MapRect } from '../src/mapView';

const box = { x: -10, y: -20, w: 200, h: 100 };

test('at zoom 1 the window shows the whole map, with the spare room shared between the two sides', () => {
  expect(visibleRect({ tx: 0, ty: 0, k: 1 }, box, 400, 200)).toEqual(box);
  // a taller window: more is seen above and below
  expect(visibleRect({ tx: 0, ty: 0, k: 1 }, box, 400, 400)).toEqual({ x: -10, y: -70, w: 200, h: 200 });
  expect(visibleRect({ tx: 0, ty: 0, k: 1 }, box, 0, 0)).toBeNull();
});

test('a zoomed view centred on a point has that point in the middle', () => {
  const v = centredOn({ tx: 5, ty: 7, k: 4 }, box, 30, 40);
  expect(v.k).toBe(4);
  const r = visibleRect(v, box, 400, 200)!;
  expect([r.w, r.h]).toEqual([50, 25]);
  expect(r.x + r.w / 2).toBeCloseTo(30);
  expect(r.y + r.h / 2).toBeCloseTo(40);
});

test('the minimap hears the view at once and after changes, moves the map, and hears when the map is gone', () => {
  const seen: (MapRect | null)[] = [];
  publishView(box);
  const stop = watchView((r) => seen.push(r));
  let at: number[] = [];
  const gone = offerMover((x, y) => (at = [x, y]));
  showOnMap(1, 2);
  expect(at).toEqual([1, 2]);
  gone();
  showOnMap(3, 4);
  expect(at).toEqual([1, 2]);
  expect(seen).toEqual([box, null]);
  stop();
});

test('a zoom keeps the point under the pointer in place, all the way of the glide, and ends exactly at its goal', () => {
  const from = { tx: 5, ty: 7, k: 1.5 };
  const to = zoomedAt(from, 3, 30, 40);
  const place = (v: typeof from) => [v.tx + 30 * v.k, v.ty + 40 * v.k];
  expect(place(to)).toEqual(place(from));
  let v = from;
  let speed = 0;
  let frames = 0;
  while (v !== to && frames < 200) {
    const step = glide(v, to, 16, speed);
    const next = step.view;
    speed = step.speed;
    expect(next.k).toBeGreaterThan(v.k);
    place(next).forEach((c, i) => expect(c).toBeCloseTo(place(from)[i]));
    v = next;
    frames++;
  }
  expect(v).toBe(to);
  expect(frames).toBeGreaterThan(8); // it is seen as a movement
  expect(frames).toBeLessThan(40); // and does not lag behind the wheel
});

test('notches of the wheel one after the other are one even movement: the speed never jumps', () => {
  let v = { tx: 0, ty: 0, k: 1 };
  let to = v;
  let speed = 0;
  const steps: number[] = [];
  for (let f = 0; f < 60; f++) {
    if (f % 6 === 0 && f < 36) to = zoomedAt(v, to.k * 1.12, 30, 40); // ten notches a second
    const next = glide(v, to, 16, speed);
    steps.push(Math.log(next.view.k / v.k));
    v = next.view;
    speed = next.speed;
  }
  expect(v.k).toBeCloseTo(1.12 ** 6);
  const running = steps.slice(12, 36);
  expect(Math.max(...running)).toBeLessThan(Math.min(...running) * 2);
  expect(Math.max(...steps.map((s, i) => Math.abs(s - (steps[i - 1] ?? 0))))).toBeLessThan(0.013);
});

const big = { x: 0, y: 0, w: 4000, h: 2000 }; // in a window of 1000 x 500 a cell of 55 units is 14 pixels wide
const middleOf = (v: { tx: number; ty: number; k: number }, b: MapRect) => {
  const r = visibleRect(v, b, 1000, 500)!;
  return [Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2)];
};
const cellWidth = (v: { tx: number; ty: number; k: number }, b: MapRect) => (1000 / visibleRect(v, b, 1000, 500)!.w) * 32 * Math.sqrt(3);

test('a new place opens whole, whatever part of the old one was looked at', () => {
  expect(openingView(big, 1000, 500, null, 15)).toEqual({ tx: 0, ty: 0, k: 1 });
});

test('a player opens a big map at the hero, close enough to see it; a small map whole', () => {
  const hero = { x: 3000, y: 300 };
  const v = openingView(big, 1000, 500, hero, 15);
  expect(middleOf(v, big)).toEqual([3000, 300]);
  expect(cellWidth(v, big)).toBeCloseTo(44);
  expect(openingView(big, 1000, 500, hero, 2).k).toBe(2); // never closer than the wheel goes
  expect(openingView({ x: 0, y: 0, w: 1000, h: 500 }, 1000, 500, hero, 15)).toEqual({ tx: 0, ty: 0, k: 1 });
});

test('whoever jumps to the edge of the screen or beyond is brought into the middle, one well on it leaves the map still', () => {
  const near = centredOn({ tx: 0, ty: 0, k: 4 }, big, 1000, 1000); // 1000 x 500 units are seen
  expect(broughtInto(near, big, 1000, 500, { x: 1100, y: 950 }, 15)).toBe(near);
  const edge = broughtInto(near, big, 1000, 500, { x: 1480, y: 1000 }, 15); // on the screen, but at its very edge: under the buttons
  expect(edge.k).toBe(4);
  expect(middleOf(edge, big)).toEqual([1480, 1000]);
  // the whole of a big map on the screen: the creature is there, but too small to find
  const far = broughtInto({ tx: 0, ty: 0, k: 1 }, big, 1000, 500, { x: 2000, y: 1900 }, 15);
  expect(middleOf(far, big)).toEqual([2000, 1900]);
  expect(cellWidth(far, big)).toBeCloseTo(44);
});
