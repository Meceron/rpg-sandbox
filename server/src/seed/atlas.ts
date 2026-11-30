// Demo atlas: the shared world (Azeroth > Kalimdor / Eastern Kingdoms > regions > the Deadmines), made through the real
// world-editor API by the demo world editor. Official WoW book maps are used where they were imported (see import:maps),
// the other regions get generated placeholder pictures - a world editor replaces them with real ones.
import { existsSync, readFileSync } from 'node:fs';
import type { AtlasMapView, PinKind } from '@rpg/shared';
import { WOW_MAPS, cachedMapPath } from '../import/maps';
import { DEADMINES_GRID, DEADMINES_TERRAIN } from './deadmines-terrain';
import { DEADMINES_ENTRANCE } from './content';
import { elwynnMap, kingdomsMap } from './maps';

interface PinSpec {
  x: number;
  y: number;
  kind: PinKind;
  title: string;
  note: string;
  link?: string; // key of the map the pin leads to
}

interface MapSpec {
  key: string;
  name: string;
  parent: string | null;
  kind: 'free' | 'battle';
  description: string;
  /** The official picture (a WOW_MAPS key), else a generated stand-in; a map with neither is not made. */
  real?: string;
  stand?: 'kingdoms' | 'elwynn';
  pins: PinSpec[];
}

const PLACEHOLDER = 'Helyőrző kép: a világszerkesztőben cserélheted valódi térképre.';

export const ATLAS: MapSpec[] = [
  {
    key: 'azeroth',
    name: 'Azeroth',
    parent: null,
    kind: 'free',
    real: 'azeroth-player',
    stand: 'kingdoms',
    description: 'A világ két nagy kontinense: Kalimdor (nyugaton) és a Keleti Királyságok.',
    pins: [
      { x: 0.2, y: 0.5, kind: 'place', title: 'Kalimdor', note: 'A nyugati kontinens: erdők, sivatagok, a Barrens.', link: 'kalimdor' },
      { x: 0.76, y: 0.5, kind: 'castle', title: 'Keleti Királyságok', note: 'Stormwind, Elwynn, Westfall és a többi emberi föld.', link: 'eastern' },
    ],
  },
  {
    key: 'kalimdor',
    name: 'Kalimdor',
    parent: 'azeroth',
    kind: 'free',
    stand: 'kingdoms',
    description: PLACEHOLDER,
    pins: [
      { x: 0.45, y: 0.55, kind: 'place', title: 'The Barrens', note: 'Végtelen szavanna, vándorló karavánok.', link: 'barrens' },
      { x: 0.65, y: 0.4, kind: 'mountain', title: 'Durotar', note: 'Az orkok vörös sziklás hazája.', link: 'durotar' },
    ],
  },
  {
    key: 'eastern',
    name: 'Keleti Királyságok',
    parent: 'azeroth',
    kind: 'free',
    stand: 'kingdoms',
    description: PLACEHOLDER,
    pins: [
      { x: 0.55, y: 0.72, kind: 'forest', title: 'Elwynn-erdő', note: 'Stormwind védett erdeje, Goldshire faluval.', link: 'elwynn' },
      { x: 0.4, y: 0.78, kind: 'place', title: 'Westfall', note: 'Aranyló mezők, a Defias Testvériség földje.', link: 'westfall' },
    ],
  },
  {
    key: 'barrens',
    name: 'The Barrens',
    parent: 'kalimdor',
    kind: 'free',
    stand: 'elwynn',
    description: PLACEHOLDER,
    pins: [{ x: 0.5, y: 0.5, kind: 'town', title: 'Crossroads', note: 'A kereszteződés erődítménye.' }],
  },
  {
    key: 'durotar',
    name: 'Durotar',
    parent: 'kalimdor',
    kind: 'free',
    stand: 'elwynn',
    description: PLACEHOLDER,
    pins: [{ x: 0.5, y: 0.5, kind: 'town', title: 'Orgrimmar felé', note: 'Az orkok fővárosa északra.' }],
  },
  {
    key: 'elwynn',
    name: 'Elwynn-erdő',
    parent: 'eastern',
    kind: 'free',
    stand: 'elwynn',
    description: PLACEHOLDER,
    pins: [
      { x: 0.5, y: 0.45, kind: 'town', title: 'Goldshire', note: 'Az Oroszlán Pihenője fogadóval.' },
      { x: 0.08, y: 0.55, kind: 'place', title: 'Westfall felé', note: 'Nyugatra vezet az út a gabonaföldek közé.', link: 'westfall' },
    ],
  },
  {
    key: 'westfall',
    name: 'Westfall',
    parent: 'eastern',
    kind: 'free',
    stand: 'elwynn',
    description: PLACEHOLDER,
    pins: [
      {
        x: 0.45,
        y: 0.55,
        kind: 'dungeon',
        title: 'Moonbrook – a Halottbánya',
        note: 'A Defias Testvériség elhagyott bányája, a bejárat a hegy oldalában.',
        link: 'deadmines',
      },
    ],
  },
  {
    key: 'deadmines',
    name: 'A Halottbánya',
    parent: 'westfall',
    kind: 'battle',
    real: 'deadmines-player',
    description: 'A Defias Testvériség búvóhelye: bányaalagutak, gépműhely, a kalózhajó és VanCleef kabinja. 10 láb / mező.',
    pins: [],
  },
];

export interface AtlasSeedEnv {
  base: string;
  token: string; // the world editor's session token
  dataDir: string;
  update: boolean;
  log: (...a: unknown[]) => void;
}

/** Make the demo atlas (idempotent: maps that exist by name and parent are kept; `update` rebuilds all). Returns key -> map id. */
export async function seedAtlas(env: AtlasSeedEnv): Promise<Record<string, string>> {
  const { base, token, log } = env;
  const call = async <T>(url: string, method: string, body?: unknown, raw?: { data: Buffer; mime: string }): Promise<T> => {
    const res = await fetch(base + url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(raw ? { 'Content-Type': raw.mime } : {}),
      },
      body: raw ? raw.data : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(`${method} ${url}: ${(data as { error?: string }).error ?? res.status}`);
    return data;
  };

  let maps = (await call<{ maps: AtlasMapView[] }>('/api/atlas', 'GET')).maps;
  if (env.update) {
    // leaves first: a map with children cannot be deleted
    const depth = (m: AtlasMapView): number => (m.parentId ? 1 + depth(maps.find((x) => x.id === m.parentId) ?? { ...m, parentId: null }) : 0);
    for (const m of [...maps].sort((a, b) => depth(b) - depth(a))) await call(`/api/atlas/maps/${m.id}`, 'DELETE');
    maps = [];
  }

  const ids: Record<string, string> = {};
  for (const spec of MAP_ORDER()) {
    const real = WOW_MAPS.find((w) => w.key === spec.real);
    const realPath = real ? cachedMapPath(env.dataDir, real) : null;
    let image: { data: Buffer; mime: string; origin: string } | null = null;
    if (realPath && existsSync(realPath)) image = { data: readFileSync(realPath), mime: 'image/webp', origin: 'hivatalos WoW térkép' };
    else if (spec.stand) image = { data: spec.stand === 'kingdoms' ? kingdomsMap() : elwynnMap(), mime: 'image/png', origin: 'generált helyőrző kép' };
    if (!image) {
      log(`  atlasz: kihagyva (nincs kép hozzá, futtasd: npm run import:maps): ${spec.name}`);
      continue;
    }
    const parentId = spec.parent ? (ids[spec.parent] ?? null) : null;
    if (spec.parent && !parentId) continue; // the parent was skipped
    let map = maps.find((m) => m.name === spec.name && m.parentId === parentId);
    if (!map) {
      map = await call<AtlasMapView>('/api/atlas/maps', 'POST', { name: spec.name, parentId, kind: spec.kind });
      await call(`/api/atlas/maps/${map.id}/image`, 'POST', undefined, { data: image.data, mime: image.mime });
      const patch: Record<string, unknown> = { description: spec.description };
      if (spec.key === 'deadmines') patch.battle = { ...DEADMINES_GRID, terrain: DEADMINES_TERRAIN, entrance: DEADMINES_ENTRANCE };
      await call(`/api/atlas/maps/${map.id}`, 'PUT', patch);
      log(`  atlasz: ${spec.name} (${spec.kind === 'battle' ? 'harci' : 'szabad'} térkép) – ${image.origin}`);
    }
    ids[spec.key] = map.id;
  }

  // pins last: they may point to maps made later in the list
  maps = (await call<{ maps: AtlasMapView[] }>('/api/atlas', 'GET')).maps;
  for (const spec of ATLAS) {
    const id = ids[spec.key];
    const map = maps.find((m) => m.id === id);
    if (!id || !map || map.pins.length) continue;
    for (const p of spec.pins) {
      const pin = await call<{ id: string }>(`/api/atlas/maps/${id}/pins`, 'POST', { x: p.x, y: p.y, kind: p.kind });
      const link = p.link ? (ids[p.link] ?? null) : null;
      await call(`/api/atlas/maps/${id}/pins/${pin.id}`, 'PUT', { title: p.title, note: p.note, linkMapId: link });
    }
  }
  return ids;
}

/** Parents before children. */
const MAP_ORDER = (): MapSpec[] => {
  const out: MapSpec[] = [];
  const add = (parent: string | null) => {
    for (const s of ATLAS.filter((x) => x.parent === parent)) {
      out.push(s);
      add(s.key);
    }
  };
  add(null);
  return out;
};
