// End-to-end smoke test against a RUNNING server:  BASE=http://localhost:3001 tsx server/test/smoke.ts
import WebSocket from 'ws';
import assert from 'node:assert/strict';
import type { RoomView } from '@rpg/shared';

const BASE = process.env.BASE ?? 'http://localhost:3001';
const post = async (url: string, body: unknown) => (await fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json() as any;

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
    get view() { return view!; },
    next,
    send: async (msg: unknown) => { const p = next(); ws.send(JSON.stringify(msg)); await p; await new Promise((r) => setTimeout(r, 80)); }, // let the broadcast reach the other clients
    ready: () => new Promise<void>((r) => ws.on('open', () => r())).then(() => (view ? undefined : next())),
  };
}

const { code, dmToken } = await post('/api/rooms', { name: 'Smoke', rulesetId: 'dnd5e-wow' });
const { playerToken } = await post(`/api/rooms/${code}/join`, { name: 'Jaina' });
const dm = client(code, dmToken);
const pl = client(code, playerToken);
await Promise.all([dm.ready(), pl.ready()]);

assert.equal(dm.view.you.role, 'dm');
assert.equal(pl.view.battle.tokens.length, 1);
const pc = pl.view.battle.tokens[0];

await dm.send({ type: 'addToken', token: { name: 'Hidden Rogue', kind: 'npc', hidden: true, hp: 9 } });
await dm.send({ type: 'addToken', token: { name: 'Murloc', kind: 'npc', hp: 11, ac: 11 } });
await new Promise((r) => setTimeout(r, 100));
assert.equal(pl.view.battle.tokens.length, 2, 'player must not see the hidden token');
assert.equal(pl.view.battle.tokens[1].hp, undefined, 'player must not see NPC hp');
assert.equal(dm.view.battle.tokens.length, 3);

await pl.send({ type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r });
assert.equal(dm.view.battle.tokens[0].q, pc.q + 1, 'DM sees player move');

await dm.send({ type: 'rollInitiative' });
await dm.send({ type: 'startCombat' });
await new Promise((r) => setTimeout(r, 100));
assert.ok(pl.view.battle.combat.active, 'combat should be active for the player');
await dm.send({ type: 'nextTurn' });
await pl.send({ type: 'roll', expr: '2d6+3' });
assert.ok(dm.view.log.some((l) => l.text.includes('2d6+3')));
console.log('SMOKE OK, room', code, 'log lines:', dm.view.log.length);
dm.ws.close(); pl.ws.close();
