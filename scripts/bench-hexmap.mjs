/* global window, requestAnimationFrame */
// Frame-time benchmark of the battle map (HexMap) on a big grid, zoomed far in.
// Starts the client's Vite dev server on client/bench/hexmap.html, drives it with Playwright (Chromium) and prints
// the frame times while panning, wheel-zooming and moving the pointer.
//   node scripts/bench-hexmap.mjs [--cols 150] [--rows 150] [--cpu 4] [--fog 1] [--bg 1] [--runs 3] [--json out.json]
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const cols = Number(arg('cols', 150));
const rows = Number(arg('rows', 150));
const cpu = Number(arg('cpu', 4));
const runs = Number(arg('runs', 3));
const zoomSteps = Number(arg('zoom', 40)); // wheel steps in at the start (40 reaches the maximum zoom)
const query = `cols=${cols}&rows=${rows}&fog=${arg('fog', 1)}&bg=${arg('bg', 1)}&dm=${arg('dm', 0)}&sel=${arg('sel', 1)}`;

const root = fileURLToPath(new URL('../client', import.meta.url));
const server = await createServer({ root, configFile: `${root}/vite.config.ts`, server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();

const W = 1600;
const H = 900;
// like the browser tests: your own Chrome (PW_CHANNEL=msedge, chromium ...), or a browser binary given by PW_EXECUTABLE
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : channel === 'chromium' ? {} : { channel });
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const pick = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return {
    frames: s.length,
    mean: +mean.toFixed(1),
    p50: +pick(0.5).toFixed(1),
    p95: +pick(0.95).toFixed(1),
    max: +(s.at(-1) ?? 0).toFixed(1),
    over50: s.filter((x) => x > 50).length,
  };
};

async function once() {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const cdp = await page.context().newCDPSession(page);
  await page.goto(`http://localhost:5199/bench/hexmap.html?${query}`);
  await page.waitForSelector('svg.map');
  await page.waitForTimeout(500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

  // zoom in at the centre (the wheel listener clamps at the map's maximum zoom)
  await page.mouse.move(W / 2, H / 2);
  for (let i = 0; i < zoomSteps; i++) await page.mouse.wheel(0, -120);
  await page.waitForTimeout(800);

  // the frame recorder: every animation frame's distance from the previous one
  const start = () =>
    page.evaluate(() => {
      const w = window;
      w.__frames = [];
      w.__rec = true;
      let last = performance.now();
      const tick = (t) => {
        if (!w.__rec) return;
        w.__frames.push(t - last);
        last = t;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  const stop = () =>
    page.evaluate(() => {
      window.__rec = false;
      return window.__frames.slice(1);
    });

  const result = {};
  // 1. pan: drag across the screen and back
  await start();
  let t0 = Date.now();
  await page.mouse.move(W / 2, H / 2);
  await page.mouse.down();
  for (let i = 0; i < 60; i++) await page.mouse.move(W / 2 - i * 8, H / 2 - i * 4);
  for (let i = 60; i > 0; i--) await page.mouse.move(W / 2 - i * 8, H / 2 - i * 4);
  await page.mouse.up();
  await page.waitForTimeout(100);
  result.pan = { ...stats(await stop()), ms: Date.now() - t0 };

  // 2. wheel zoom out and in again at high zoom
  await start();
  t0 = Date.now();
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(16);
  }
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(100);
  result.zoom = { ...stats(await stop()), ms: Date.now() - t0 };

  // 3. hover: the pointer moves over the map without a button
  await start();
  t0 = Date.now();
  for (let i = 0; i < 120; i++) await page.mouse.move(400 + i * 7, 300 + (i % 20) * 9);
  await page.waitForTimeout(100);
  result.hover = { ...stats(await stop()), ms: Date.now() - t0 };

  await page.close();
  return result;
}

const all = [];
for (let i = 0; i < runs; i++) all.push(await once());
const merged = {};
for (const k of Object.keys(all[0])) {
  merged[k] = {
    msTotal: Math.round(all.reduce((a, r) => a + r[k].ms, 0) / runs),
    meanFrame: +(all.reduce((a, r) => a + r[k].mean, 0) / runs).toFixed(1),
    p95Frame: +(all.reduce((a, r) => a + r[k].p95, 0) / runs).toFixed(1),
    maxFrame: Math.max(...all.map((r) => r[k].max)),
    framesOver50ms: Math.round(all.reduce((a, r) => a + r[k].over50, 0) / runs),
  };
}
console.log(`HexMap ${cols}x${rows}, CPU x${cpu}, ${zoomSteps} zoom steps, ${runs} runs (${query})`);
console.table(merged);
const out = arg('json', null);
if (out) writeFileSync(out, JSON.stringify({ query, cpu, runs, merged, all }, null, 2));
await browser.close();
await server.close();
