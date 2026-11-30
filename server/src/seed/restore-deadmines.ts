// Put the Deadmines atlas map back to its baked layout (61 x 45 hexes, 10 ft, the tested terrain, the entrance):
//   BASE=http://localhost:5173 npx tsx src/seed/restore-deadmines.ts      (from the server folder; signs in as the demo world editor)
// Useful after the grid was refitted or the terrain was painted over by mistake.
import type { AtlasMapView } from '@rpg/shared';
import { DEADMINES_ENTRANCE } from './content';
import { DEADMINES_GRID, DEADMINES_TERRAIN } from './deadmines-terrain';

const BASE = (process.env.BASE ?? 'http://localhost:3001').replace(/\/$/, '');
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: process.env.EDITOR_USER ?? 'Atlasz_Szerkeszto',
    password: process.env.EDITOR_PASSWORD ?? process.env.DEMO_PASSWORD ?? 'User1234',
  }),
});
if (!login.ok) throw new Error('A belépés nem sikerült (futtasd a seed:demo-t, vagy add meg az EDITOR_USER / EDITOR_PASSWORD értéket).');
const { token } = (await login.json()) as { token: string };
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const { maps } = (await (await fetch(`${BASE}/api/atlas`, { headers })).json()) as { maps: AtlasMapView[] };
const map = maps.find((m) => m.kind === 'battle' && /Halottb|Deadmines/i.test(m.name));
if (!map) throw new Error('Nincs Halottbánya harci térkép az atlaszban.');
const res = await fetch(`${BASE}/api/atlas/maps/${map.id}`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({ battle: { ...DEADMINES_GRID, terrain: DEADMINES_TERRAIN, entrance: DEADMINES_ENTRANCE } }),
});
if (!res.ok) throw new Error(`Sikertelen: HTTP ${res.status}`);
const back = (await res.json()) as AtlasMapView;
console.log(`${back.name}: ${back.battle?.cols} x ${back.battle?.rows}, ${back.battle?.feetPerHex} láb / mező – visszaállítva`);
