// Starts what the browser tests need, once: a real server process (own data folder, free port) with a main admin from the environment and
// the demo adventure seeded into it, and two zips (a world and a rules pack) built from a second data folder for the install test.
// The address and the invite key reach the tests through the environment.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import '../server/src/modules';
import { AtlasStore } from '../server/src/atlas';
import { loadCatalog } from '../server/src/catalog';
import { closeDb } from '../server/src/db';
import { buildLexiconPack, buildWorldPack } from '../server/src/pack-build';
import { writeCatalog } from '../server/e2e/fixtures';
import { PASSWORD, runSeed, startServer } from '../server/e2e/harness';

export const ADMIN = 'Hexa_Admin';
export const ADMIN_PASSWORD = 'Admin-passw0rd-for-browser';

export default async function globalSetup(): Promise<() => Promise<void>> {
  const src = mkdtempSync(path.join(tmpdir(), 'hexa-browser-src-'));
  writeCatalog(src);
  const atlas = new AtlasStore(src, 'azeroth');
  const land = atlas.create({ name: 'A vidék', kind: 'free' });
  atlas.create({ name: 'A barlang', kind: 'battle', parentId: land.id });
  atlas.flush();
  const world = buildWorldPack(src, 'azeroth', () => atlas, { id: 'browser-world', name: 'Böngésző-világ', description: 'Két térkép.', version: '1.0' });
  const rules = buildLexiconPack(src, loadCatalog(src), 'dnd5e-wow', {
    id: 'browser-rules',
    name: 'Böngésző-szabályok',
    description: 'A fixture katalógus.',
    source: 'BROWSERRULES',
    rules: ['dnd5e'],
  });
  closeDb(src);
  rmSync(src, { recursive: true, force: true });
  const zips = mkdtempSync(path.join(tmpdir(), 'hexa-browser-zips-'));
  writeFileSync(path.join(zips, world.file), world.zip);
  writeFileSync(path.join(zips, rules.file), rules.zip);

  const server = await startServer(undefined, {
    env: {
      ADMIN_USERNAME: ADMIN,
      ADMIN_PASSWORD,
      // the whole suite comes from one address, quicker than people click: at the default limit a fast machine is refused (429) near the end
      API_BURST: process.env.API_BURST ?? '10000',
      LOOKUP_BURST: process.env.LOOKUP_BURST ?? '1000',
      HEXA_BUILD_SHA: '0957e0900000000000000000000000000000abcd',
      HEXA_BUILD_TIME: '2026-12-01T18:40:00Z',
      HEXA_BUILD_REPO: 'Meceron/rpg-sandbox',
    },
  });
  const key = await runSeed(server);
  process.env.HEXA_BASE = server.base;
  process.env.HEXA_KEY = key;
  process.env.HEXA_ZIPS = zips;
  process.env.HEXA_DEMO_PASSWORD = PASSWORD;

  return async () => {
    await server.stop();
    rmSync(zips, { recursive: true, force: true });
  };
}
