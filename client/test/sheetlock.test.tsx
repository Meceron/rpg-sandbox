import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { expect, test } from 'vitest';
import { BUILTIN_CATALOG, emptyCharacter } from '@rpg/shared';
import { CharacterSheet } from '../src/rules/dnd5e/CharacterSheet';

test('the base ability scores of a sheet are locked: no editing and no standard array until opened on purpose', () => {
  const html = renderToStaticMarkup(
    createElement(CharacterSheet, { draft: emptyCharacter('c', null), catalog: BUILTIN_CATALOG, items: [], onChange: () => {} }),
  );
  expect(html).toMatch(/<input[^>]*disabled[^>]*aria-label="Erő alapérték"/);
  expect(html).toContain('Képességek módosítása');
  expect(html).not.toContain('Standard tömb');
});
