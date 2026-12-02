import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { expect, test } from 'vitest';
import { BUILTIN_CATALOG, emptyCharacter } from '@rpg/shared';
import { FeatField } from '../src/rules/dnd5e/BackgroundFields';

const catalog = {
  ...BUILTIN_CATALOG,
  backgrounds: [{ id: 'guard', name: 'Guard', source: 'X', abilities: [], skills: [], feat: 'Alert', text: '' }],
  feats: [
    { id: 'al', name: 'Alert', source: 'X', text: '' },
    { id: 'lu', name: 'Lucky', source: 'X', text: '' },
  ],
};

test('the feat of the background is listed on the sheet by itself, and is not offered a second time', () => {
  const draft = { ...emptyCharacter('c', null), backgroundId: 'guard' };
  const html = renderToStaticMarkup(createElement(FeatField, { catalog, draft, onChange: () => {} }));
  expect(html).toContain('a háttérből (Guard)');
  expect(html).not.toContain('value="al"');
  expect(html).toContain('value="lu"');
});
