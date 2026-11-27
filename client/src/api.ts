export interface Session {
  code: string;
  role: 'dm' | 'player';
  token: string; // dmToken or playerToken
  name?: string;
}

const KEY = 'rpg:sessions';

export function loadSessions(): Record<string, Session> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function saveSession(s: Session): void {
  const all = loadSessions();
  all[s.code] = s;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function forgetSession(code: string): void {
  const all = loadSessions();
  delete all[code];
  localStorage.setItem(KEY, JSON.stringify(all));
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
  return data as T;
}

import type { Catalog, ItemDef, MonsterDef } from '@rpg/shared';

export const api = {
  items: (code: string, token: string) =>
    fetch(`/api/rooms/${encodeURIComponent(code)}/items`, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Hiba (${r.status})`);
      return (await r.json()) as ItemDef[];
    }),
  monsters: (code: string, dmToken: string) =>
    fetch(`/api/rooms/${encodeURIComponent(code)}/monsters`, { headers: { Authorization: `Bearer ${dmToken}` } }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Hiba (${r.status})`);
      return (await r.json()) as MonsterDef[];
    }),
  catalog: () => call<Catalog>('/api/catalog'),
  rulesets: () => call<{ id: string; name: string; description: string }[]>('/api/rulesets'),
  createRoom: (name: string, rulesetId: string) =>
    call<{ code: string; dmToken: string }>('/api/rooms', { name, rulesetId }),
  roomInfo: (code: string) => call<{ code: string; name: string }>(`/api/rooms/${encodeURIComponent(code)}`),
  join: (code: string, name: string, playerToken?: string) =>
    call<{ playerId: string; playerToken: string }>(`/api/rooms/${encodeURIComponent(code)}/join`, {
      name,
      playerToken,
    }),
};
