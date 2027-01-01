// A fresh install, end to end: the bare framework in a real server process with a main admin from the environment, who installs a world
// zip and a rules zip (built by pack:build from another server's data), gives a role to a player, and plays on what the zips brought.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import '../src/modules'; // the module folders (rules, presets) the builder reads
import { AtlasStore } from '../src/atlas';
import { loadCatalog } from '../src/catalog';
import { buildLexiconPack, buildWorldPack } from '../src/pack-build';
import { closeDb } from '../src/db';
import { exportAdventure } from '../src/adventure-io';
import { createRoom, handleMessage } from '../src/rooms';
import { writeCatalog } from './fixtures';
import { Client, restartServer, startServer, type TestServer } from './harness';

const ADMIN = 'Hexa_Admin';
const ADMIN_PASSWORD = 'Admin-passw0rd-for-e2e';
const PLAYER = 'Jatekos_Teszt';
const PLAYER_PASSWORD = 'Player-passw0rd-for-e2e';

type Json = any;

async function post(server: TestServer, token: string, url: string, body: Buffer | object, method = 'POST') {
  const raw = Buffer.isBuffer(body);
  const res = await fetch(server.base + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(raw ? {} : { 'content-type': 'application/json' }) },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Json };
}

test('a fresh install: the admin comes from the environment, installs the world and the rules zips, and hands out a role', async (t) => {
  // --- the zips: built from a source server's data (a catalog and an atlas), the way `npm run pack:build` does it
  const src = mkdtempSync(path.join(tmpdir(), 'hexa-pack-src-'));
  writeCatalog(src);
  const atlas = new AtlasStore(src, 'azeroth');
  const land = atlas.create({ name: 'A vidék', kind: 'free' });
  const cave = atlas.create({ name: 'A barlang', kind: 'battle', parentId: land.id });
  const pin = atlas.addPin(land.id, { x: 0.4, y: 0.4, kind: 'place' });
  atlas.updatePin(land.id, pin.id, { title: 'A bejárat', linkMapId: cave.id });
  atlas.flush();
  const world = buildWorldPack(src, 'azeroth', () => atlas, {
    id: 'e2e-world',
    aliases: ['azeroth'],
    name: 'Teszt-világ',
    description: 'Két térkép.',
    version: '1.0',
  });
  const rules = buildLexiconPack(src, loadCatalog(src), 'dnd5e-wow', {
    id: 'e2e-rules',
    name: 'Teszt-szabályok',
    description: 'A fixture katalógus.',
    source: 'E2ERULES',
    rules: ['dnd5e'],
  });
  closeDb(src);
  const srcForAdventure = src; // (the catalog files stay until the test is over: an adventure file is made from them)
  assert.deepEqual([world.counts.maps, world.counts.pins], [2, 1]);
  assert.ok(rules.counts.monsters >= 1 && rules.counts.classes >= 1 && rules.counts.races >= 1 && rules.counts.spells >= 1, 'the lexicon holds the book');

  // --- the bare framework: no catalog, no packs, an admin named in the environment
  const env = {
    ADMIN_USERNAME: ADMIN,
    ADMIN_PASSWORD,
    HEXA_PROFILE: 'framework', // the profile of the production image
    HEXA_BUILD_SHA: '0957e0900000000000000000000000000000abcd', // and the build arguments the CI gives it
    HEXA_BUILD_TIME: '2026-12-01T18:40:00Z',
    HEXA_BUILD_REPO: 'Meceron/rpg-sandbox',
  };
  let server = await startServer(undefined, { bare: true, env });
  try {
    let admin = await Client.login(server.base, ADMIN, ADMIN_PASSWORD);

    await t.test('the admin exists from the first start, with the admin role (and so the editor role), and an ordinary account has neither', async () => {
      // which build runs: public, no sign-in needed
      const version = (await (await fetch(`${server.base}/api/version`)).json()) as Record<string, unknown>;
      assert.deepEqual(
        { ...version, startedAt: typeof version.startedAt },
        {
          sha: '0957e0900000000000000000000000000000abcd',
          builtAt: '2026-12-01T18:40:00.000Z',
          repo: 'Meceron/rpg-sandbox',
          startedAt: 'string',
          profile: 'framework',
        },
      );
      assert.match((await fetch(`${server.base}/api/version`)).headers.get('cache-control') ?? '', /no-store/);
      const me = (await admin.http('/api/auth/me')).data;
      assert.deepEqual([...me.roles].sort(), ['admin', 'worldEditor']);
      await fetch(`${server.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: PLAYER, password: PLAYER_PASSWORD }),
      });
      const player = await Client.login(server.base, PLAYER, PLAYER_PASSWORD);
      assert.deepEqual((await player.http('/api/auth/me')).data.roles, []);
      assert.equal((await player.http('/api/packs')).status, 403, 'a player cannot even list the packs');
      assert.equal((await player.http('/api/world-books')).status, 403, 'nor see or change what a world is made of');
      assert.equal((await post(server, player.token, '/api/world-books/sandbox', { books: [] }, 'PUT')).status, 403);
      assert.equal((await player.http('/api/admin/users')).status, 403);
      assert.equal((await post(server, player.token, '/api/packs', Buffer.from(world.zip))).status, 403, 'nor install one');
      assert.equal((await post(server, player.token, '/api/worlds', { name: 'Játékosé' })).status, 403, 'nor make a world');
      assert.equal((await fetch(`${server.base}/api/admin/users`)).status, 401);
    });

    await t.test('nothing of the game system is there yet; the admin installs the world and the rules', async () => {
      const before = (await admin.http('/api/modules')).data as Json[];
      assert.ok(!before.some((m) => m.id === 'e2e-world' || m.id === 'e2e-rules'));
      // the bare framework: no trace of the WoW descriptors, the rule systems, the empty world and the open presets are there
      assert.deepEqual(before.map((m) => `${m.kind}:${m.id}`).sort(), [
        'preset:dicepool-demo',
        'preset:dnd5e-2014',
        'preset:dnd5e-2024',
        'preset:dnd5e-open',
        'preset:dnd5e-wow-open',
        'preset:magus',
        'rules:dicepool',
        'rules:dnd5e',
        'rules:magus',
        'world:sandbox',
      ]);
      const presets = ((await admin.http('/api/rulesets')).data as Json[]).map((r) => r.id).sort();
      assert.deepEqual(presets, ['dicepool-demo', 'dnd5e-2014', 'dnd5e-2024', 'dnd5e-open', 'dnd5e-wow-open', 'magus']);
      // a request that names no rule set gets the open 5e one (the WoW preset the default used to be is not there)
      assert.deepEqual(
        (await admin.http('/api/catalog')).data.races.map((r: Json) => r.id).sort(),
        (await admin.http('/api/catalog?ruleset=dnd5e-open')).data.races.map((r: Json) => r.id).sort(),
      );
      assert.deepEqual((await admin.http('/api/packs')).data.packs, []);

      const w = await post(server, admin.token, '/api/packs', Buffer.from(world.zip));
      assert.equal(w.status, 200, JSON.stringify(w.data));
      const r = await post(server, admin.token, '/api/packs', Buffer.from(rules.zip));
      assert.equal(r.status, 200, JSON.stringify(r.data));
      const after = (await admin.http('/api/modules')).data as Json[];
      assert.ok(after.some((m) => m.kind === 'world' && m.id === 'e2e-world'));
      assert.ok(after.some((m) => m.kind === 'lexicon' && m.id === 'e2e-rules'));
      assert.deepEqual(((await admin.http('/api/packs')).data.packs as Json[]).map((p) => p.id).sort(), ['e2e-rules', 'e2e-world']);
      // the rules zip is offered to the rule set it was written for, with no preset of its own
      const catalog = (await admin.http('/api/catalog?ruleset=dnd5e-open')).data;
      assert.ok(
        catalog.classes.some((c: Json) => /^pk-e2e-rules-/.test(c.id)),
        'the classes of the rules zip',
      );
      assert.ok(
        catalog.races.some((c: Json) => /^pk-e2e-rules-/.test(c.id)),
        'the races of the rules zip',
      );
    });

    await t.test('an adventure in the installed world, with a monster and a class from the installed rules', async () => {
      const room = await admin.http<{ code: string }>('/api/rooms', { name: 'Első kaland', rulesetId: 'dnd5e-open', worldId: 'e2e-world' });
      assert.equal(room.status, 200, JSON.stringify(room.data));
      await admin.open(room.data.code);
      const monsters = (await admin.http(`/api/rooms/${room.data.code}/monsters`)).data as Json[];
      assert.ok(monsters.length > 0, 'the bestiary of the zip');
      await admin.do({ type: 'spawnMonster', monsterId: monsters[0].id });
      assert.ok(
        admin.view.battle.tokens.some((x: Json) => x.monsterId === monsters[0].id),
        'the monster stands on the map',
      );
      const atlas = (await admin.http(`/api/atlas?world=e2e-world`)).data;
      assert.ok(JSON.stringify(atlas).includes('A barlang') && JSON.stringify(atlas).includes('A vidék'), 'the maps of the world zip');
    });

    await t.test('the admin gives a role, the role works at once and is taken away again; the last admin cannot be removed', async () => {
      const users = (await admin.http('/api/admin/users')).data;
      assert.deepEqual(users.roles, ['worldEditor', 'admin']);
      assert.deepEqual(users.users.map((u: Json) => u.username).sort(), [ADMIN, PLAYER].sort());
      const player = await Client.login(server.base, PLAYER, PLAYER_PASSWORD);
      const give = await post(server, admin.token, '/api/admin/roles', { username: PLAYER, role: 'worldEditor', on: true }, 'PUT');
      assert.equal(give.status, 200, JSON.stringify(give.data));
      assert.equal((await player.http('/api/packs')).status, 200, 'an editor lists the packs');
      assert.equal((await player.http('/api/admin/users')).status, 403, 'but is no admin');
      assert.equal(
        (await post(server, player.token, '/api/admin/roles', { username: PLAYER, role: 'admin', on: true }, 'PUT')).status,
        403,
        'and cannot make themself one',
      );
      await post(server, admin.token, '/api/admin/roles', { username: PLAYER, role: 'worldEditor', on: false }, 'PUT');
      assert.equal((await player.http('/api/packs')).status, 403);
      // refused: nonsense, an unknown account, an unknown role, the last admin
      assert.equal((await post(server, admin.token, '/api/admin/roles', { username: 'Nincs_Ilyen', role: 'admin', on: true }, 'PUT')).status, 404);
      assert.equal((await post(server, admin.token, '/api/admin/roles', { username: PLAYER, role: 'owner', on: true }, 'PUT')).status, 400);
      assert.equal((await post(server, admin.token, '/api/admin/roles', { username: PLAYER, role: 'admin' }, 'PUT')).status, 400);
      const last = await post(server, admin.token, '/api/admin/roles', { username: ADMIN, role: 'admin', on: false }, 'PUT');
      assert.equal(last.status, 409, 'the last admin stays');
      // a second admin: now the first may step down
      await post(server, admin.token, '/api/admin/roles', { username: PLAYER, role: 'admin', on: true }, 'PUT');
      assert.equal((await post(server, admin.token, '/api/admin/roles', { username: ADMIN, role: 'admin', on: false }, 'PUT')).status, 200);
      assert.equal((await admin.http('/api/admin/users')).status, 403, 'no longer an admin');
      await post(
        server,
        (await Client.login(server.base, PLAYER, PLAYER_PASSWORD)).token,
        '/api/admin/roles',
        { username: ADMIN, role: 'admin', on: true },
        'PUT',
      );
    });

    await t.test(
      'an adventure file made on a server with the full books opens here: the rule book of the same system, the world pack, the monsters by name',
      async () => {
        // the file: an adventure of the "dnd5e-wow" preset in the world "azeroth", with an encounter of a monster of the source catalog
        const source = loadCatalog(srcForAdventure).monsters[0];
        const dir = mkdtempSync(path.join(tmpdir(), 'hexa-adv-e2e-'));
        let file: Buffer;
        try {
          const made = createRoom('E2EADV01', 'Hozott kaland', 'dnd5e-wow', 'u-dm');
          handleMessage(
            made,
            { role: 'dm', playerId: null },
            {
              type: 'saveAdventure',
              adventure: {
                title: 'Hozott',
                backstory: '',
                currentSceneId: null,
                scenes: [
                  {
                    id: 's1',
                    title: 'Harc',
                    story: '',
                    readAloud: '',
                    hints: [],
                    encounters: [{ monsterId: source.id, count: 1, hidden: false }],
                    loot: [],
                    done: false,
                  },
                ],
              } as never,
            },
          );
          file = exportAdventure(made, dir);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
        const res = await post(server, admin.token, '/api/rooms/import', file);
        assert.equal(res.status, 200, JSON.stringify(res.data));
        const notes = (res.data.notes as string[]).join(' | ');
        assert.match(notes, /dnd5e-wow szabálykönyv nincs a szerveren.*dnd5e-open.*ugyanaz a szabályrendszer/);
        assert.match(notes, /azeroth világ nincs a szerveren.*Teszt-világ.*mása/);
        assert.match(notes, /1 szörny-hivatkozás/);
        await admin.open(res.data.code);
        assert.equal(admin.view.rulesetId, 'dnd5e-open');
        const monsterId = admin.view.adventure.scenes[0].encounters[0].monsterId as string;
        assert.match(monsterId, /^pk-e2e-rules-/, 'the monster of the installed pack');
        const monsters = (await admin.http(`/api/rooms/${res.data.code}/monsters`)).data as Json[];
        assert.equal(monsters.find((m) => m.id === monsterId)?.name, source.name);
      },
    );

    await t.test('after a restart the zips are still installed, and the admin variables change nothing (the password stays)', async () => {
      server = await restartServer(server, { env: { ...env, ADMIN_PASSWORD: 'A-different-passw0rd' } });
      admin = await Client.login(server.base, ADMIN, ADMIN_PASSWORD); // the old password still works: an existing account is not touched
      assert.deepEqual(((await admin.http('/api/packs')).data.packs as Json[]).map((p) => p.id).sort(), ['e2e-rules', 'e2e-world']);
      assert.ok((await admin.http('/api/auth/me')).data.roles.includes('admin'));
      await assert.rejects(Client.login(server.base, ADMIN, 'A-different-passw0rd'));
    });

    await t.test('the server logged no error', () => {
      const bad = server.logs.filter((l) =>
        /\[modul\] (hiba|kihagyva)|handler error|Save failed|Szerverhiba|Unhandled|TypeError|ReferenceError|SqliteError|\[admin\] a\(z\) .* nem állítható/i.test(
          l,
        ),
      );
      assert.deepEqual(bad, []);
    });
  } finally {
    await server.stop();
    rmSync(src, { recursive: true, force: true });
  }
});
