import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { atlasImageUrl, catalogImageUrl, mapImageUrl, portraitUrl } from '@rpg/shared';
import { getImageKey, refreshImageKey } from '../src/imageKey';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const login = () => store.set('rpg:auth', JSON.stringify({ token: 'SESSION-TOKEN', user: { id: 'u1', username: 'Alfa' } }));

test('the image key is fetched with the session token in the header, and the key (not the token) is what pictures use', async () => {
  login();
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ key: 'sid.123.sig', expiresAt: 123 }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  await refreshImageKey();
  expect(getImageKey()).toBe('sid.123.sig');
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('/api/auth/image-key');
  expect(init.method).toBe('POST');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer SESSION-TOKEN');

  for (const u of [
    portraitUrl('a.png', getImageKey()),
    catalogImageUrl('a.png', getImageKey()),
    mapImageUrl('ABC', 'm1', 'a.png', getImageKey()),
    atlasImageUrl('ABC', 'm1', 'a.png', getImageKey()),
  ]) {
    expect(u).toContain('k=sid.123.sig');
    expect(u).not.toContain('SESSION-TOKEN');
    expect(u).not.toContain('t=');
  }
});

test('a failed renewal keeps the old key; logging out (no auth) clears it', async () => {
  login();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ key: 'k1.1.s' }), { status: 200 })),
  );
  await refreshImageKey();
  expect(getImageKey()).toBe('k1.1.s');

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 401 })),
  );
  await refreshImageKey();
  expect(getImageKey()).toBe('k1.1.s');

  store.clear();
  await refreshImageKey();
  expect(getImageKey()).toBe('');
});
