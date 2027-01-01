import { expect, test } from 'vitest';
import { TOWN, type RoomView } from '@rpg/shared';
import { foeLandOf, landOf } from '../src/FoeIdeas';

const view = {
  atlas: {
    maps: [
      { id: 'a1', land: 'snow', town: true },
      { id: 'a2', land: 'snow' },
    ],
  },
} as unknown as RoomView;

test('the foes of a settlement are townsfolk, while the picture keeps its landscape for the generator', () => {
  const village = { mapId: 'm1', land: 'meadow', town: true };
  expect(foeLandOf(view, village)).toBe(TOWN);
  expect(landOf(view, village)).toBe('meadow');
  expect(foeLandOf(view, { mapId: 'm1', land: 'meadow' })).toBe('meadow');
});

test('a map of the world tells it itself', () => {
  expect(foeLandOf(view, { mapId: 'a1', atlas: true })).toBe(TOWN);
  expect(foeLandOf(view, { mapId: 'a2', atlas: true })).toBe('snow');
  expect(foeLandOf(view, null)).toBeUndefined();
});
