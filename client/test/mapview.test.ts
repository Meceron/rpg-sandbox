import { expect, test } from 'vitest';
import { centredOn, offerMover, publishView, showOnMap, visibleRect, watchView, type MapRect } from '../src/mapView';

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
