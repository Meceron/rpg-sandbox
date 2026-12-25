import { FURNITURE, type Furniture } from '@rpg/shared';
import { expect, test } from 'vitest';
import { pieceAt } from '../src/Furniture';
import { DRAWN_KINDS } from '../src/FurnitureIcon';

test('every built-in piece has a drawing, and no drawing is left over', () => {
  expect([...DRAWN_KINDS].sort()).toEqual(FURNITURE.map((f) => f.id).sort());
});

test('the pointer finds the piece it is over: the small one on the rug, else the rug', () => {
  const piece = (id: string, size: number, q: number): Furniture => ({ id, kind: 'rug', q, r: 0, rot: 0, size, effect: 'free' });
  const list = [piece('chair', 0.5, 0), piece('rug', 2.5, 0)];
  expect(pieceAt(list, 0, 0, 32)?.id).toBe('chair');
  expect(pieceAt(list, 50, 0, 32)?.id).toBe('rug');
  expect(pieceAt(list, 300, 0, 32)).toBeNull();
});
