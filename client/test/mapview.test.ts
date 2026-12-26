import { expect, test } from 'vitest';
import { centredOn, glide, offerMover, publishView, shiftBetween, showOnMap, visibleRect, watchView, zoomedAt, type MapRect } from '../src/mapView';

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

test('the drawn picture, moved and scaled, shows a point where the new view has it', () => {
  const drawn = { tx: 5, ty: 7, k: 1.5 };
  const now = { tx: -20, ty: 3, k: 2 };
  const pixel = (v: typeof drawn, x: number, y: number) => {
    const r = visibleRect(v, box, 400, 300)!;
    return [((x - r.x) / r.w) * 400, ((y - r.y) / r.h) * 300];
  };
  const s = shiftBetween(drawn, now, box, 400, 300);
  const [x, y] = pixel(drawn, 30, 40);
  const want = pixel(now, 30, 40);
  expect(x * s.k + s.x).toBeCloseTo(want[0]);
  expect(y * s.k + s.y).toBeCloseTo(want[1]);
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
