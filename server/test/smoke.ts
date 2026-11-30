// End-to-end smoke test against a RUNNING server:  BASE=http://localhost:3001 tsx server/test/smoke.ts
// Two fresh accounts: a DM who creates an adventure and a player who joins it with the invite key and brings a character.
import WebSocket from 'ws';
import assert from 'node:assert/strict';
import type { RoomView } from '@rpg/shared';

const BASE = process.env.BASE ?? 'http://localhost:3001';
const suffix = Math.random().toString(36).slice(2, 7);

async function api<T = any>(url: string, token: string | null, body?: unknown, method = body ? 'POST' : 'GET'): Promise<{ status: number; data: T }> {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

function client(code: string, token: string) {
  const ws = new WebSocket(BASE.replace('http', 'ws') + `/ws?code=${code}&token=${token}`);
  let view: RoomView | null = null;
  const waiters: (() => void)[] = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.type === 'state') view = m.view;
    else console.log('  server error:', m.message);
    waiters.splice(0).forEach((w) => w());
  });
  const next = () => new Promise<void>((r) => waiters.push(r));
  return {
    ws,
    get view() {
      return view!;
    },
    send: async (msg: unknown) => {
      const p = next();
      ws.send(JSON.stringify(msg));
      await p;
      await new Promise((r) => setTimeout(r, 80));
    }, // let the broadcast reach the other clients
    ready: () => new Promise<void>((r) => ws.on('open', () => r())).then(() => (view ? undefined : next())),
  };
}

// accounts
const dmAcc = (await api('/api/auth/register', null, { username: `dm_${suffix}`, password: 'smoke-test-1' })).data;
const plAcc = (await api('/api/auth/register', null, { username: `pl_${suffix}`, password: 'smoke-test-2' })).data;
assert.ok(dmAcc.token && plAcc.token, 'registration works');
assert.equal((await api('/api/rooms', null, { name: 'anon' })).status, 401, 'anonymous users cannot create adventures');

// adventure + invite
const { code } = (await api('/api/rooms', dmAcc.token, { name: 'Smoke', rulesetId: 'dnd5e-wow' })).data;
assert.equal((await api(`/api/rooms/${code}/join`, null, {})).status, 401, 'joining needs an account');
assert.equal((await api(`/api/rooms/${code}/join`, plAcc.token, {})).data.role, 'player');
assert.equal((await api(`/api/rooms/${code}/join`, dmAcc.token, {})).data.role, 'dm');

// the player's character lives in the account
const sheet = (await api('/api/characters', plAcc.token, { rulesetId: 'dnd5e-wow', character: { name: 'Jaina', level: 3 } })).data;
assert.equal((await api('/api/characters', dmAcc.token)).data.length, 0, 'characters are private to their owner');

const dm = client(code, dmAcc.token);
const pl = client(code, plAcc.token);
await Promise.all([dm.ready(), pl.ready()]);
assert.equal(dm.view.you.role, 'dm');
assert.equal(pl.view.you.role, 'player');
assert.equal(pl.view.adventure, null, 'the adventure is DM-only');

await pl.send({ type: 'attachCharacter', characterId: sheet.id });
await pl.send({ type: 'spawnCharacter', id: sheet.id });
assert.equal(dm.view.characters.length, 1, 'the DM sees the brought character');
const hero = pl.view.battle.tokens[0];
assert.equal(hero.characterId, sheet.id);

await dm.send({ type: 'addToken', token: { name: 'Hidden Rogue', kind: 'npc', hidden: true, hp: 9 } });
await dm.send({ type: 'addToken', token: { name: 'Murloc', kind: 'npc', hp: 11, ac: 11 } });
assert.equal(pl.view.battle.tokens.length, 2, 'player must not see the hidden token');
assert.equal(pl.view.battle.tokens[1].hp, undefined, 'player must not see NPC hp');

await pl.send({ type: 'moveToken', id: hero.id, q: hero.q + 1, r: hero.r });
assert.equal(dm.view.battle.tokens[0].q, hero.q + 1, 'DM sees player move');

await dm.send({ type: 'rollInitiative' });
await dm.send({ type: 'startCombat' });
assert.ok(pl.view.battle.combat.active, 'combat should be active for the player');
await pl.send({ type: 'roll', expr: '2d6+3' });
assert.ok(dm.view.log.some((l) => l.text.includes('2d6+3')));

// a stranger gets nothing
const stranger = (await api('/api/auth/register', null, { username: `st_${suffix}`, password: 'smoke-test-3' })).data;
assert.equal((await api(`/api/rooms/${code}/items`, stranger.token)).status, 403, 'non-members cannot read the adventure data');

console.log('SMOKE OK, adventure', code, 'log lines:', dm.view.log.length);
dm.ws.close();
pl.ws.close();
