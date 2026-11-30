// The WoW book's dungeons as battle maps of the atlas (Blackfathom Deeps, Dire Maul, Onyxia's Lair, Scarlet Monastery,
// Shadowfang Keep, Azjol-Nerub), each below its zone, with the grid, the terrain, the entrance and the pin that leads in.
//
//   docker compose exec server npm run import:maps -w server       (the pictures, once)
//   docker compose exec server npm run import:dungeons -w server   (this; add "-- --update" to reset the grid and terrain)
//
// It signs in as the demo world editor (EDITOR_USER / EDITOR_PASSWORD, default Atlasz_Szerkeszto / User1234) and works
// through the real world-editor API. Safe to run again: maps are found by name and parent, nothing is duplicated, and a map
// whose terrain a world editor already painted is left alone unless --update is given.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { AtlasMapView } from '@rpg/shared';
import { cachedMapPath } from '../import/maps';
import { DUNGEONS, dungeonImage, dungeonLayout } from './dungeons';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const USER = process.env.EDITOR_USER ?? 'Atlasz_Szerkeszto';
const PASSWORD = process.env.EDITOR_PASSWORD ?? process.env.DEMO_PASSWORD ?? 'User1234';
const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const update = process.argv.includes('--update');

let token = '';
async function call<T = any>(url: string, method = 'GET', body?: unknown, raw?: { data: Buffer; mime: string }): Promise<T> {
  const res = await fetch(BASE + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(raw ? { 'Content-Type': raw.mime } : {}),
    },
    body: raw ? raw.data : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(`${method} ${url}: ${(data as { error?: string }).error ?? res.status}`);
  return data;
}

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: USER, password: PASSWORD }),
});
if (!login.ok) {
  console.error(`A belépés nem sikerült (${USER}). Futtasd előbb a demó adatokat (seed:demo), vagy add meg az EDITOR_USER / EDITOR_PASSWORD értéket.`);
  process.exit(1);
}
token = ((await login.json()) as { token: string }).token;
const maps = (await call<{ maps: AtlasMapView[] }>('/api/atlas')).maps;

let made = 0;
/** Nothing painted yet: only floor (a new map starts with an all-floor default grid). */
const unpainted = (m: AtlasMapView) => !/[^.]/.test((m.battle?.terrain ?? []).join(''));
for (const d of DUNGEONS) {
  const parent = maps.find((m) => m.name === d.parent);
  if (!parent) {
    console.log(`  kihagyva (nincs "${d.parent}" térkép az atlaszban): ${d.name}`);
    continue;
  }
  const picture = cachedMapPath(dataDir, dungeonImage(d));
  let map = maps.find((m) => m.name === d.name && m.parentId === parent.id);
  if (!map) {
    if (!existsSync(picture)) {
      console.log(`  kihagyva (nincs kép, futtasd: npm run import:maps): ${d.name}`);
      continue;
    }
    map = await call<AtlasMapView>('/api/atlas/maps', 'POST', { name: d.name, parentId: parent.id, kind: 'battle' });
    await call(`/api/atlas/maps/${map.id}/image`, 'POST', undefined, { data: readFileSync(picture), mime: 'image/webp' });
    made++;
  }
  const layout = dungeonLayout(d);
  if (update || unpainted(map)) {
    map = await call<AtlasMapView>(`/api/atlas/maps/${map.id}`, 'PUT', {
      description: d.description,
      battle: { cols: layout.cols, rows: layout.rows, feetPerHex: layout.feetPerHex, terrain: layout.terrain, entrance: layout.entrance },
    });
  }
  // the pin on the zone that leads in
  if (d.pin) {
    const fresh = (await call<{ maps: AtlasMapView[] }>('/api/atlas')).maps.find((m) => m.id === parent.id)!;
    let pin: { id: string; linkMapId?: string | null } | undefined = fresh.pins.find((p) => d.pin!.test(p.title));
    if (!pin && d.pinAt) {
      pin = await call<{ id: string }>(`/api/atlas/maps/${parent.id}/pins`, 'POST', { x: d.pinAt.x, y: d.pinAt.y, kind: 'dungeon' });
      await call(`/api/atlas/maps/${parent.id}/pins/${pin.id}`, 'PUT', { title: d.name, note: d.pinAt.note });
    }
    if (pin && pin.linkMapId !== map.id) await call(`/api/atlas/maps/${parent.id}/pins/${pin.id}`, 'PUT', { linkMapId: map.id });
  }
  console.log(`  ${d.name} (${parent.name}): ${layout.cols} x ${layout.rows}, ${layout.feetPerHex} láb / mező`);
}
console.log(`\nKész (${made} új harci térkép).`);
