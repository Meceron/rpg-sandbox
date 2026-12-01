import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInfo } from '../src/buildinfo';

const STARTED = '2026-12-01T10:00:00.000Z';

test('buildInfo: the commit, the build time and the repository of an image build; the profile and the start of the process', () => {
  const sha = '0123456789ABCDEF0123456789abcdef01234567';
  const info = buildInfo(
    { HEXA_BUILD_SHA: sha, HEXA_BUILD_TIME: '2026-12-01T18:40:00Z', HEXA_BUILD_REPO: 'Meceron/rpg-sandbox', HEXA_PROFILE: 'framework' },
    STARTED,
  );
  assert.deepEqual(info, {
    sha: sha.toLowerCase(),
    builtAt: '2026-12-01T18:40:00.000Z',
    repo: 'Meceron/rpg-sandbox',
    startedAt: STARTED,
    profile: 'framework',
  });
  assert.equal(buildInfo({ HEXA_BUILD_SHA: 'abc1234' }, STARTED).sha, 'abc1234', 'a short hash is fine');
});

test('buildInfo: a server that is no image build has none of it; values that are not what they should be are dropped, never shown', () => {
  assert.deepEqual(buildInfo({}, STARTED), { sha: null, builtAt: null, repo: null, startedAt: STARTED, profile: 'full' });
  // an empty build argument (an image built by hand) is the same as none
  assert.deepEqual(buildInfo({ HEXA_BUILD_SHA: '', HEXA_BUILD_TIME: '', HEXA_BUILD_REPO: '' }, STARTED), buildInfo({}, STARTED));
  for (const bad of ['nem-hash', 'g'.repeat(40), '12345', '<script>', `${'a'.repeat(41)}`])
    assert.equal(buildInfo({ HEXA_BUILD_SHA: bad }, STARTED).sha, null, bad);
  for (const bad of ['tegnap', '<b>', '2026-13-45']) assert.equal(buildInfo({ HEXA_BUILD_TIME: bad }, STARTED).builtAt, null, bad);
  for (const bad of ['egy szó', 'a/b/c', '../x', 'x', 'a b/c']) assert.equal(buildInfo({ HEXA_BUILD_REPO: bad }, STARTED).repo, null, bad);
  assert.equal(buildInfo({ HEXA_PROFILE: '  ' }, STARTED).profile, 'full');
});
