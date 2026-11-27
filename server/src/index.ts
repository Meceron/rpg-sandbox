import http from 'node:http';
import path from 'node:path';
import { existsSync, mkdirSync, watch } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_RULESET, RULESETS, type ClientMsg, type ServerMsg } from '@rpg/shared';
import { Store } from './store';
import { type Actor, type Room, UserError, addPlayer, buildView, createRoom, getCatalog, handleMessage, newCode, setCatalog } from './rooms';
import { loadCatalog } from './catalog';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = process.env.CLIENT_DIST ?? path.resolve(__dirname, '../../client/dist');

const store = new Store(DATA_DIR);
setCatalog(loadCatalog(DATA_DIR));

// Reload the rules catalog when the importer writes a new file into DATA_DIR/catalog.
const catalogDir = path.join(DATA_DIR, 'catalog');
mkdirSync(catalogDir, { recursive: true });
let reloadTimer: NodeJS.Timeout | undefined;
watch(catalogDir, () => {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => setCatalog(loadCatalog(DATA_DIR)), 400);
});
const app = express();
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: store.size() }));

app.get('/api/rulesets', (_req, res) =>
  res.json(Object.values(RULESETS).map((r) => ({ id: r.id, name: r.name, description: r.description }))),
);

// Races/classes for the character sheet; the (large) bestiary is served separately.
app.get('/api/catalog', (_req, res) => res.json({ ...getCatalog(), monsters: [] }));
// The bestiary is DM-only (stat blocks are spoilers): the DM token is sent as a Bearer header.
app.get('/api/rooms/:code/monsters', (req, res) => {
  const room = store.get(req.params.code);
  const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (!room || !token || token !== room.dmToken) return res.status(403).json({ error: 'Csak a DM láthatja a bestiaryt.' });
  res.json(getCatalog().monsters);
});

app.post('/api/rooms', (req, res) => {
  let code = newCode();
  while (store.get(code)) code = newCode();
  const room = createRoom(code, String(req.body?.name ?? ''), String(req.body?.rulesetId ?? DEFAULT_RULESET));
  store.put(room);
  res.json({ code: room.code, dmToken: room.dmToken });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen szoba.' });
  res.json({ code: room.code, name: room.name, rulesetId: room.rulesetId });
});

app.post('/api/rooms/:code/join', (req, res) => {
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen szoba.' });
  const existing = Object.values(room.players).find((p) => p.token === req.body?.playerToken);
  if (existing) return res.json({ playerId: existing.id, playerToken: existing.token });
  const name = String(req.body?.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Adj meg egy nevet.' });
  if (Object.keys(room.players).length >= 12) return res.status(400).json({ error: 'A szoba megtelt.' });
  const player = addPlayer(room, name);
  store.touch(room);
  broadcast(room);
  res.json({ playerId: player.id, playerToken: player.token });
});

// Static client (production build)
if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api|ws).*/, (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

interface Conn {
  ws: WebSocket;
  actor: Actor;
  alive: boolean;
}
const conns = new Map<string, Set<Conn>>(); // room code -> connections

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/ws') return socket.destroy();
  const room = store.get(url.searchParams.get('code') ?? '');
  const token = url.searchParams.get('token') ?? '';
  const actor = room ? authenticate(room, token) : null;
  if (!room || !actor) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => onConnect(room, actor, ws));
});

function authenticate(room: Room, token: string): Actor | null {
  if (token && token === room.dmToken) return { role: 'dm', playerId: null };
  const p = Object.values(room.players).find((x) => x.token === token);
  return p ? { role: 'player', playerId: p.id } : null;
}

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function onlinePlayers(code: string): Set<string> {
  const s = new Set<string>();
  for (const c of conns.get(code) ?? []) if (c.actor.playerId) s.add(c.actor.playerId);
  return s;
}

function broadcast(room: Room): void {
  const set = conns.get(room.code);
  if (!set) return;
  const online = onlinePlayers(room.code);
  for (const c of set) send(c.ws, { type: 'state', view: buildView(room, c.actor, online) });
}

function onConnect(room: Room, actor: Actor, ws: WebSocket): void {
  const conn: Conn = { ws, actor, alive: true };
  if (!conns.has(room.code)) conns.set(room.code, new Set());
  conns.get(room.code)!.add(conn);
  ws.on('pong', () => (conn.alive = true));
  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data.toString());
      if (!msg || typeof msg.type !== 'string') throw new Error('bad');
    } catch {
      return send(ws, { type: 'error', message: 'Érvénytelen üzenet.' });
    }
    try {
      handleMessage(room, actor, msg);
      store.touch(room);
      broadcast(room);
    } catch (e) {
      if (e instanceof UserError) send(ws, { type: 'error', message: e.message });
      else {
        console.error('handler error', e);
        send(ws, { type: 'error', message: 'Szerverhiba.' });
      }
      // Re-sync the client so its UI does not drift after a rejected action.
      send(ws, { type: 'state', view: buildView(room, actor, onlinePlayers(room.code)) });
    }
  });
  ws.on('close', () => {
    conns.get(room.code)?.delete(conn);
    broadcast(room);
  });
  broadcast(room);
}

setInterval(() => {
  for (const set of conns.values())
    for (const c of set) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
}, 30_000).unref();

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });

server.listen(PORT, () => console.log(`RPG server on :${PORT}  (data: ${DATA_DIR})`));
