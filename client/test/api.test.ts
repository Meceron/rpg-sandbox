import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Unauthorized, api, atlasEditorImageUrl, getAuth, setEditorWorld } from '../src/api';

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

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('requests carry the session token in the Authorization header, never in the address', async () => {
  store.set('rpg:auth', JSON.stringify({ token: 'TOK', user: { id: 'u', username: 'x' } }));
  const fetchMock = vi.fn(async () => json(200, []));
  vi.stubGlobal('fetch', fetchMock);
  await api.myCharacters();
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).not.toContain('TOK');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer TOK');
});

test("a 401 with a token becomes Unauthorized (the app logs out); other errors carry the server's message", async () => {
  store.set('rpg:auth', JSON.stringify({ token: 'TOK', user: { id: 'u', username: 'x' } }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(401, { error: 'A munkamenet lejárt.' })),
  );
  await expect(api.myRooms()).rejects.toBeInstanceOf(Unauthorized);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(409, { error: 'Már van ilyen.' })),
  );
  await expect(api.myRooms()).rejects.toThrow('Már van ilyen.');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<html>nem json</html>', { status: 502 })),
  );
  await expect(api.myRooms()).rejects.toThrow('Hiba (502)');
});

test('a broken or missing auth entry is no auth', () => {
  expect(getAuth()).toBeNull();
  store.set('rpg:auth', '{nem json');
  expect(getAuth()).toBeNull();
  store.set('rpg:auth', JSON.stringify({ token: 'T' }));
  expect(getAuth()).toBeNull();
});

test('the editor picture address names the world and carries the image key', () => {
  setEditorWorld('shadowlands');
  expect(atlasEditorImageUrl('m 1', 'a.jpg', 'KEY')).toBe('/api/atlas/maps/m%201/image?v=a.jpg&k=KEY&world=shadowlands');
  setEditorWorld('azeroth');
});
