// Interactive WoW Classic world: loads the zone map pictures from a folder YOU saved them to into the atlas, with the towns,
// dungeons and neighbour links from zones.ts (see there). The pictures are not part of the repository.
//
//   BASE=http://localhost:5173 npm run import:zones -w server -- "C:\Users\Dream\Pictures\wow_maps"
//
// It signs in as the demo world editor (EDITOR_USER / EDITOR_PASSWORD, default Atlasz_Szerkeszto / User1234: run seed:demo first)
// and works through the real world-editor API. Running it again is safe: maps are found by name and parent, their pictures and
// pins are replaced; nothing is duplicated.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { AtlasMapView } from '@rpg/shared';
import { DUNGEONS } from './dungeons';
import { CONTINENTS, WORLD_FILE, ZONES, ZONE_BY_KEY, type ZonePin } from './zones';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const USER = process.env.EDITOR_USER ?? 'Atlasz_Szerkeszto';
const PASSWORD = process.env.EDITOR_PASSWORD ?? process.env.DEMO_PASSWORD ?? 'User1234';
const dir = process.argv[2];

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error('Használat: npm run import:zones -w server -- "<a térképképek mappája>"');
  process.exit(1);
}

const files = new Map(readdirSync(dir).map((f) => [f.toLowerCase(), path.join(dir, f)]));
const fileFor = (name: string) => files.get(name.toLowerCase());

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
let maps: AtlasMapView[];
try {
  maps = (await call<{ maps: AtlasMapView[] }>('/api/atlas')).maps;
} catch (e) {
  console.error(`${USER} nem világszerkesztő? (${(e as Error).message})  ->  npm run roles -w server -- grant ${USER} worldEditor`);
  process.exit(1);
}

const upload = async (id: string, file: string) => {
  const p = fileFor(file)!;
  await call(`/api/atlas/maps/${id}/image`, 'POST', undefined, {
    data: readFileSync(p),
    mime: MIME[path.extname(p).toLowerCase()] ?? 'application/octet-stream',
  });
};

/** Find a map by name (or alias) under a parent, else create it. */
async function ensure(name: string, aliases: readonly string[], parentId: string | null): Promise<AtlasMapView> {
  const names = [name, ...aliases].map((n) => n.toLowerCase());
  let map = maps.find((m) => m.parentId === parentId && names.includes(m.name.toLowerCase()));
  if (!map) {
    map = await call<AtlasMapView>('/api/atlas/maps', 'POST', { name, parentId, kind: 'free' });
    maps.push(map);
  }
  return map;
}

/** Replace all pins of a map; `link` turns a zone key into a map id. */
async function setPins(map: AtlasMapView, pins: (ZonePin & { to?: string })[], link: (key: string) => string | null) {
  const current = (await call<{ maps: AtlasMapView[] }>('/api/atlas')).maps.find((m) => m.id === map.id);
  for (const p of current?.pins ?? []) await call(`/api/atlas/maps/${map.id}/pins/${p.id}`, 'DELETE');
  for (const p of pins) {
    const pin = await call<{ id: string }>(`/api/atlas/maps/${map.id}/pins`, 'POST', { x: p.x, y: p.y, kind: p.kind });
    // a dungeon pin leads to the battle map of the same name below this zone (see dungeons.ts), when that exists
    const dungeon = p.to || p.kind !== 'dungeon' ? null : DUNGEONS.find((d) => d.parent === map.name && d.pin?.test(p.title));
    const target = p.to ? link(p.to) : dungeon ? (maps.find((m) => m.kind === 'battle' && m.name === dungeon.name && m.parentId === map.id)?.id ?? null) : null;
    await call(`/api/atlas/maps/${map.id}/pins/${pin.id}`, 'PUT', {
      title: p.title || (p.to ? (ZONE_BY_KEY.get(p.to)?.name ?? '') : ''),
      note: p.note ?? '',
      linkMapId: target,
    });
  }
}

const missing = [WORLD_FILE, ...ZONES.map((z) => z.file)].filter((f) => !fileFor(f));
if (missing.length) console.log(`Hiányzó képek (kihagyva): ${missing.join(', ')}`);

// ---- the world and the two continents
const azeroth = await ensure('Azeroth', [], null);
const world = fileFor(WORLD_FILE);
if (world) await upload(azeroth.id, WORLD_FILE);
const continentMaps = {} as Record<keyof typeof CONTINENTS, AtlasMapView>;
for (const [key, c] of Object.entries(CONTINENTS) as [keyof typeof CONTINENTS, (typeof CONTINENTS)[keyof typeof CONTINENTS]][]) {
  const m = await ensure(c.name, c.aliases, azeroth.id);
  if (world) await upload(m.id, WORLD_FILE); // the continent is a zoomed part of the same picture
  await call(`/api/atlas/maps/${m.id}`, 'PUT', { crop: c.crop, description: c.note });
  continentMaps[key] = m;
}

// ---- the zones
const zoneMaps = new Map<string, AtlasMapView>();
for (const z of ZONES) {
  if (!fileFor(z.file)) continue;
  const m = await ensure(z.name, z.aliases ?? [], continentMaps[z.continent].id);
  await upload(m.id, z.file);
  zoneMaps.set(z.key, m);
  console.log(`  ${z.name}`);
}
const deadmines = maps.find((m) => m.kind === 'battle' && /Halottb|Deadmines/i.test(m.name));
const link = (key: string) => (key === 'deadmines' ? (deadmines?.id ?? null) : (zoneMaps.get(key)?.id ?? null));

// ---- pins last: they point to maps that now all exist
await setPins(
  azeroth,
  (Object.keys(CONTINENTS) as (keyof typeof CONTINENTS)[]).map((k) => ({
    ...CONTINENTS[k].at,
    kind: 'place' as const,
    title: CONTINENTS[k].name,
    note: CONTINENTS[k].note,
    to: `continent:${k}`,
  })),
  (key) => continentMaps[key.slice(10) as keyof typeof CONTINENTS]?.id ?? null,
);
for (const [key, c] of Object.entries(CONTINENTS) as [keyof typeof CONTINENTS, (typeof CONTINENTS)[keyof typeof CONTINENTS]][]) {
  const pins: ZonePin[] = ZONES.filter((z) => z.continent === key && zoneMaps.has(z.key)).map((z) => ({ ...z.at, kind: 'place', title: z.name, to: z.key }));
  await setPins(continentMaps[key], pins, link);
  void c;
}
for (const z of ZONES) {
  const m = zoneMaps.get(z.key);
  if (m) await setPins(m, z.pins, link);
}
console.log(`\nKész: ${zoneMaps.size} zóna, ${Object.keys(CONTINENTS).length} kontinens, a világtérkép (Azeroth).`);
