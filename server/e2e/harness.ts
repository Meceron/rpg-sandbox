// End-to-end harness: a REAL server process (own data folder, free port), the demo seed run against it, and clients that talk to it the way
// the browser does (HTTP + WebSocket with a one-time ticket). Nothing here imports the server's code: if it works here it works for a player.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { writeCatalog } from './fixtures';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(here, '..');

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

/** The password of the demo accounts on the throw-away server (never the public demo one). */
export const PASSWORD = 'E2e-test-passw0rd';

export interface TestServer {
  base: string;
  port: number;
  dataDir: string;
  logs: string[];
  /** Kill the server; its data folder is deleted too, unless `keepData`. */
  stop: (keepData?: boolean) => Promise<void>;
}

function run(script: string, env: Record<string, string>, logs: string[]): ChildProcess {
  const child = spawn(process.execPath, ['--import', 'tsx', script], { cwd: SERVER_DIR, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout?.on('data', (d) => logs.push(String(d)));
  child.stderr?.on('data', (d) => logs.push(String(d)));
  return child;
}

/** Start the server on a free port with an empty data folder and wait until it answers. `bare`: no catalog is written (a fresh install); `env`: more environment (ADMIN_USERNAME ...). */
export async function startServer(
  again?: { dataDir: string; port: number; logs: string[] },
  opts: { bare?: boolean; env?: Record<string, string> } = {},
): Promise<TestServer> {
  const port = again?.port ?? (await freePort());
  const dataDir = again?.dataDir ?? mkdtempSync(path.join(tmpdir(), 'hexa-e2e-'));
  const logs = again?.logs ?? [];
  if (!again && !opts.bare) writeCatalog(dataDir);
  const child = run(
    'src/index.ts',
    { PORT: String(port), DATA_DIR: dataDir, BACKUP_DISABLED: '1', NODE_ENV: 'development', SIGNUP_BURST: '50', ...opts.env },
    logs,
  );
  const base = `http://127.0.0.1:${port}`;
  const started = Date.now();
  for (;;) {
    if (child.exitCode !== null) throw new Error(`a szerver kilépett indulás közben:\n${logs.join('')}`);
    try {
      if ((await fetch(`${base}/api/health`)).ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - started > 90_000) throw new Error(`a szerver nem indult el 90 mp alatt:\n${logs.join('')}`);
    await sleep(300);
  }
  return {
    base,
    port,
    dataDir,
    logs,
    stop: async (keepData = false) => {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r(null) : child.once('exit', r)));
      if (keepData) return;
      for (let i = 0; i < 20; i++) {
        try {
          rmSync(dataDir, { recursive: true, force: true });
          return;
        } catch {
          await sleep(250); // Windows: the database file is released a moment after the process ends
        }
      }
    },
  };
}

/** Run the demo seed against the server (accounts, characters, the adventure with maps, scenes, enemies); returns the adventure's invite key. */
export async function runSeed(server: TestServer): Promise<string> {
  const out: string[] = [];
  const child = run('src/seed/demo.ts', { BASE: server.base, DATA_DIR: server.dataDir, DEMO_PASSWORD: PASSWORD }, out);
  const code = await new Promise<number | null>((resolve) => child.once('exit', resolve));
  const text = out.join('');
  if (code !== 0) throw new Error(`a demó-seed hibával állt le (${code}):\n${text}`);
  const key = /meghívó kulcs: ([A-Z0-9]{8})/.exec(text)?.[1];
  if (!key) throw new Error(`a seed kimenetében nincs meghívó kulcs:\n${text}`);
  return key;
}

type Json = any;

/** One person at the table: a logged-in account with a WebSocket to the adventure, the latest view and the errors the server answered with. */
export class Client {
  view: Json = null;
  errors: string[] = [];
  private ws: WebSocket | null = null;
  private waiters: (() => void)[] = [];

  private constructor(
    readonly base: string,
    readonly name: string,
    readonly token: string,
    readonly userId: string,
  ) {}

  static async login(base: string, name: string, password = PASSWORD): Promise<Client> {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: name, password }),
    });
    const data = (await res.json()) as { token?: string; user?: { id: string }; error?: string };
    if (!res.ok || !data.token) throw new Error(`${name} bejelentkezése: ${data.error ?? res.status}`);
    return new Client(base, name, data.token, data.user!.id);
  }

  /** HTTP call with the session token. */
  async http<T = Json>(url: string, body?: unknown, method = body !== undefined ? 'POST' : 'GET'): Promise<{ status: number; data: T }> {
    const res = await fetch(this.base + url, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const ct = res.headers.get('content-type') ?? '';
    return { status: res.status, data: (ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer())) as T };
  }

  /** Join the adventure by its invite key (a player) and open the WebSocket with a one-time ticket. */
  async enter(code: string, joins = true): Promise<void> {
    if (joins) {
      const j = await this.http(`/api/rooms/${code}/join`, {});
      if (j.status !== 200) throw new Error(`${this.name} csatlakozása: ${JSON.stringify(j.data)}`);
    }
    await this.open(code);
  }

  async open(code: string): Promise<void> {
    const t = await this.http<{ ticket: string }>(`/api/rooms/${code}/ws-ticket`, {});
    if (t.status !== 200) throw new Error(`${this.name} ws-jegye: ${t.status}`);
    const ws = new WebSocket(`${this.base.replace(/^http/, 'ws')}/ws?code=${code}&ticket=${encodeURIComponent(t.data.ticket)}`);
    this.ws = ws;
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'error') this.errors.push(m.message);
      else if (m.type === 'state') {
        this.view = m.view;
        for (const w of this.waiters.splice(0)) w();
      }
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      this.waiters.push(resolve);
      setTimeout(() => reject(new Error(`${this.name}: nincs első állapot 10 mp alatt`)), 10_000);
    });
  }

  /** Send a message and wait for the server's answer (the next state: the new one, or the re-sync after a refusal). Returns the refusal, if any. */
  async send(msg: Json): Promise<string | null> {
    // let the broadcasts of what the others just did arrive first (else one of them would be taken for the answer to this message), and keep
    // the server's limit of ~20 messages a second
    await sleep(150);
    const before = this.errors.length;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: nincs válasz erre: ${JSON.stringify(msg).slice(0, 100)}`)), 8000);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
      this.ws!.send(JSON.stringify(msg));
    });
    return this.errors.length > before ? this.errors[this.errors.length - 1] : null;
  }

  /** Send raw text over the socket (not even JSON, maybe) and wait for the server's answer. */
  async raw(text: string): Promise<string | null> {
    await sleep(150);
    const before = this.errors.length;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: nincs válasz a nyers üzenetre`)), 8000);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve();
      });
      this.ws!.send(text);
      // a message that is not JSON gets an error and no new state: give it a moment
      setTimeout(() => {
        if (this.errors.length > before) {
          clearTimeout(timer);
          resolve();
        }
      }, 400);
    });
    return this.errors.length > before ? this.errors[this.errors.length - 1] : null;
  }

  /** Send a message that must go through. */
  async do(msg: Json): Promise<void> {
    const err = await this.send(msg);
    if (err) throw new Error(`${this.name}: ${msg.type} elutasítva: ${err}`);
  }

  /** Send a message that must be refused; the refusal text is returned (and checked against `match`). */
  async refused(msg: Json, match?: RegExp): Promise<string> {
    const err = await this.send(msg);
    if (!err) throw new Error(`${this.name}: ${msg.type} nem lett volna szabad, mégis átment`);
    if (match && !match.test(err)) throw new Error(`${this.name}: ${msg.type} elutasítása „${err}”, de ${match} kellett volna`);
    return err;
  }

  /** Wait until the view satisfies the condition (other people's actions arrive as broadcasts, a moment after they happen). */
  async until(what: string, cond: (view: Json) => boolean, ms = 5000): Promise<void> {
    const end = Date.now() + ms;
    while (!cond(this.view)) {
      if (Date.now() > end) throw new Error(`${this.name}: nem teljesült idővel: ${what}`);
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 200);
      });
    }
  }

  close(): void {
    this.ws?.close();
  }
}

/** Stop the server and start it again on the same port with the same data folder (what a restart of the process does). */
export async function restartServer(server: TestServer, opts: { env?: Record<string, string> } = {}): Promise<TestServer> {
  await server.stop(true);
  await sleep(500); // the database file is released a moment after the process ends
  return startServer({ dataDir: server.dataDir, port: server.port, logs: server.logs }, opts);
}
