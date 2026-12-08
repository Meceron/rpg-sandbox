import { expect, test } from 'vitest';
import { bookContents, moved, toggledKind } from '../src/WorldRulesTab';

test('bookContents: what a book holds; an empty one says so', () => {
  expect(bookContents({ counts: { races: 9, classes: 12, monsters: 0, items: 191, spells: 361, backgrounds: 0, feats: 0, languages: 0 } })).toBe(
    '9 faj · 12 osztály · 191 tárgy · 361 varázslat',
  );
  expect(bookContents({ counts: { races: 0, classes: 0, monsters: 0, items: 0, spells: 0, backgrounds: 0, feats: 0, languages: 0 } })).toBe('még üres');
});

test('moved: up and down within the list, never out of it', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  expect(moved(list, 2, -1).map((x) => x.id)).toEqual(['a', 'c', 'b']);
  expect(moved(list, 0, 1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
  expect(moved(list, 0, -1)).toBe(list);
  expect(moved(list, 2, 1)).toBe(list);
});

test('toggledKind: `only` names the taken kinds, it is absent when all are, and the last one cannot be switched off', () => {
  const provides = ['items' as const, 'spells' as const];
  const only = toggledKind({ id: 'x' }, provides, 'items');
  expect(only).toEqual({ id: 'x', only: ['spells'] });
  expect(toggledKind(only, provides, 'items')).toEqual({ id: 'x' });
  expect(toggledKind(only, provides, 'spells')).toBe(only);
});
