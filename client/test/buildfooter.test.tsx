import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { expect, test } from 'vitest';
import { BuildFooter, buildLabel, formatBuildTime, type BuildInfo } from '../src/BuildFooter';

const info = (p: Partial<BuildInfo> = {}): BuildInfo => ({
  sha: null,
  builtAt: null,
  repo: null,
  startedAt: '2026-12-01T10:00:00.000Z',
  profile: 'full',
  ...p,
});

test("the build time is written the same way in every browser, in the reader's time zone", () => {
  expect(formatBuildTime(new Date(2026, 11, 1, 19, 40).toISOString())).toBe('2026. 12. 01. 19:40');
  expect(formatBuildTime(new Date(2026, 0, 9, 7, 5).toISOString())).toBe('2026. 01. 09. 07:05');
});

test('the label of an image build: the time and the short commit, linked to the commit when the repository is known', () => {
  const built = new Date(2026, 11, 1, 19, 40).toISOString();
  const sha = '0957e0900000000000000000000000000000abcd';
  const l = buildLabel(info({ sha, builtAt: built, repo: 'Meceron/rpg-sandbox', profile: 'framework' }));
  expect(l.text).toBe('Build: 2026. 12. 01. 19:40 · 0957e09');
  expect(l.href).toBe(`https://github.com/Meceron/rpg-sandbox/commit/${sha}`);
  expect(l.title).toContain(sha);
  expect(l.title).toContain('Profil: framework');
  expect(buildLabel(info({ sha, builtAt: built })).href).toBeNull(); // no repository: no link
  expect(buildLabel(info({ builtAt: built })).text).toBe('Build: 2026. 12. 01. 19:40'); // no commit: only the time
  expect(buildLabel(info({ sha })).text).toBe('Build: ismeretlen idő · 0957e09');
});

test('a server that is no image build says so, with when it started', () => {
  const l = buildLabel(info({ startedAt: new Date(2026, 11, 1, 8, 15).toISOString() }));
  expect(l.text).toBe('Fejlesztői példány · elindult: 2026. 12. 01. 08:15');
  expect(l.href).toBeNull();
});

test('the footer shows nothing until the version is known (the first render)', () => {
  expect(renderToStaticMarkup(createElement(BuildFooter))).toBe('');
});
