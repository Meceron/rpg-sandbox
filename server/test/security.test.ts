import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { RateLimiter, limit, securityHeaders } from '../src/ratelimit';
import { newCode } from '../src/rooms';

test('RateLimiter: a burst, then the refill rate; keys are independent; a refusal takes nothing', () => {
  let now = 0;
  const l = new RateLimiter(3, 1, () => now); // 3 at once, 1 a second
  assert.deepEqual([l.take('a'), l.take('a'), l.take('a'), l.take('a')], [true, true, true, false], 'the fourth is over the burst');
  assert.equal(l.take('b'), true, 'another key has its own bucket');
  now = 999;
  assert.equal(l.take('a'), false, 'not a whole second yet (the refused tries took nothing)');
  now = 1000;
  assert.equal(l.take('a'), true, 'one token back after a second');
  assert.equal(l.take('a'), false);
  now = 60_000;
  assert.deepEqual(
    [l.take('a'), l.take('a'), l.take('a'), l.take('a')],
    [true, true, true, false],
    'a minute later the bucket is full, never fuller than the burst',
  );
});

test('RateLimiter: the cost can be more than one; a flood of keys is swept, not kept', () => {
  let now = 0;
  const l = new RateLimiter(10, 1, () => now);
  assert.equal(l.take('x', 6), true);
  assert.equal(l.take('x', 6), false, 'only 4 left');
  assert.equal(l.take('x', 4), true);
  for (let i = 0; i < 25; i++) l.take(`k${i}`);
  assert.ok(l.size() > 20);
  now = 3_600_000; // an hour: every bucket is full again
  l.sweep();
  assert.equal(l.size(), 0, 'full buckets behave like new ones and are forgotten');
});

test('limit(): answers 429 with Retry-After over the limit, counted per client key; every response carries the security headers', async () => {
  const app = express();
  app.use(securityHeaders());
  app.use(
    '/slow',
    limit(new RateLimiter(2, 0.0001), (req) => String(req.headers['x-client'] ?? 'anon')),
  );
  app.get('/slow', (_req, res) => res.json({ ok: true }));
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/slow`;
    const hit = (client: string) => fetch(base, { headers: { 'x-client': client } });
    assert.equal((await hit('one')).status, 200);
    assert.equal((await hit('one')).status, 200);
    const refused = await hit('one');
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get('retry-after'), '3600', 'the real wait (capped at an hour): a token takes 10000 s here');
    assert.match(((await refused.json()) as { error: string }).error, /Túl sok kérés/);
    assert.equal((await hit('two')).status, 200, 'somebody else is not affected');
    // the headers
    const h = (await hit('three')).headers;
    assert.match(h.get('content-security-policy') ?? '', /default-src 'self'.*frame-ancestors 'none'/);
    assert.match(h.get('content-security-policy') ?? '', /script-src 'self' 'wasm-unsafe-eval'/);
    const scripts = (h.get('content-security-policy') ?? '').split('; ').find((d) => d.startsWith('script-src'));
    assert.equal(scripts, "script-src 'self' 'wasm-unsafe-eval'", 'no inline scripts, no eval, only the WASM of the dice');
    assert.equal(h.get('x-content-type-options'), 'nosniff');
    assert.equal(h.get('x-frame-options'), 'DENY');
    assert.equal(h.get('referrer-policy'), 'no-referrer');
    assert.equal(h.get('strict-transport-security'), null, 'no HSTS over plain HTTP');
  } finally {
    server.close();
  }
});

test('room codes: 8 characters of the readable alphabet, no confusable letters, and they do not repeat', () => {
  const codes = Array.from({ length: 2000 }, () => newCode());
  assert.ok(codes.every((c) => /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/.test(c)));
  assert.equal(new Set(codes).size, codes.length, '2000 draws, no collision');
  // every character of the alphabet shows up (the draw has no dead spots)
  const seen = new Set(codes.join(''));
  assert.equal(seen.size, 31);
});

test('RateLimiter.retryAfter: the seconds until a token is back, nothing taken; limit() says it in Retry-After and can word the refusal itself', async () => {
  let now = 0;
  const l = new RateLimiter(2, 0.5, () => now); // 2 at once, one every 2 seconds
  assert.equal(l.retryAfter('a'), 0, 'an unknown key is let through at once');
  l.take('a');
  l.take('a');
  assert.equal(l.retryAfter('a'), 2, 'the bucket is empty: one token takes 2 seconds');
  assert.equal(l.retryAfter('a'), 2, 'asking takes nothing');
  now = 1000;
  assert.equal(l.retryAfter('a'), 1);
  now = 2000;
  assert.equal(l.retryAfter('a'), 0);
  assert.equal(l.retryAfter('a', 2), 2, 'two tokens need two more seconds');

  const app = express();
  app.use(limit(new RateLimiter(1, 1 / 600), undefined, (wait) => `várj ${wait} mp-et`));
  app.get('/', (_req, res) => res.json({ ok: true }));
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
    assert.equal((await fetch(url)).status, 200);
    const refused = await fetch(url);
    assert.equal(refused.status, 429);
    const wait = Number(refused.headers.get('retry-after'));
    assert.ok(wait > 500 && wait <= 600, `Retry-After is the real wait (${wait})`);
    assert.equal(((await refused.json()) as { error: string }).error, `várj ${wait} mp-et`);
  } finally {
    server.close();
  }
});
