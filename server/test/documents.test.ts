import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AtlasStore } from '../src/atlas';
import { backupData } from '../src/backup';
import { closeDb, openDb } from '../src/db';
import { Roles, listRoles, setRole } from '../src/roles';
import { WorldCatalog } from '../src/worldcatalog';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-docs-'));
const done = (dir: string) => {
  closeDb(dir);
  rmSync(dir, { recursive: true, force: true });
};
const put = (dir: string, rel: string, v: unknown) => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), JSON.stringify(v));
};

test('the JSON documents of the old data folder are copied into the database once', () => {
  const dir = tmp();
  try {
    const map = (id: string, name: string, parentId: string | null = null) => ({
      id,
      name,
      parentId,
      kind: 'free',
      description: '',
      file: null,
      pins: [],
      battle: null,
    });
    put(dir, 'atlas.json', { maps: [map('a1', 'Azeroth'), map('a2', 'Kalimdor', 'a1')] });
    put(dir, 'worlds/sandbox/atlas.json', { maps: [map('s1', 'Homokozó')] });
    put(dir, 'world-catalog.json', {
      items: [{ id: 'wx-kard-1', name: 'Kard' }],
      monsters: [{ id: 'wx-orc-1', name: 'Ork' }],
      removed: { items: ['xphb-dagger'], monsters: [] },
    });
    put(dir, 'roles.json', { worldEditor: ['Atlasz', 'masik'] });

    assert.deepEqual(
      new AtlasStore(dir).maps.map((m) => m.name),
      ['Azeroth', 'Kalimdor'],
      'the default world, in its old order',
    );
    assert.deepEqual(
      new AtlasStore(dir, 'sandbox').maps.map((m) => m.name),
      ['Homokozó'],
    );
    const wc = new WorldCatalog(dir).apply({ races: [], classes: [], spells: [], monsters: [], items: [{ id: 'xphb-dagger', name: 'Dagger' } as never] });
    assert.deepEqual(
      wc.items.map((i) => i.id),
      ['wx-kard-1'],
      "the editor's item is there, the removed one is hidden",
    );
    assert.deepEqual(
      wc.monsters.map((m) => m.id),
      ['wx-orc-1'],
    );
    assert.deepEqual(listRoles(dir), { worldEditor: ['atlasz', 'masik'], admin: [] });
    assert.equal(new Roles(dir).has('ATLASZ', 'worldEditor'), true);

    // once: the files are not read again, whatever happens to them
    put(dir, 'roles.json', { worldEditor: ['valaki-uj'] });
    closeDb(dir);
    assert.deepEqual(listRoles(dir), { worldEditor: ['atlasz', 'masik'], admin: [] });
  } finally {
    done(dir);
  }
});

test('an atlas writes only what changed and forgets what was deleted; worlds stay apart', () => {
  const dir = tmp();
  try {
    const a = new AtlasStore(dir);
    const one = a.create({ name: 'Egy' });
    const two = a.create({ name: 'Kettő', parentId: one.id });
    const other = new AtlasStore(dir, 'masvilag');
    other.create({ name: 'Más' });
    a.flush();
    other.flush();

    const db = openDb(dir);
    const rows = () => db.prepare('SELECT world_id AS w, id, position FROM atlas_maps ORDER BY world_id, position').all();
    assert.equal(rows().length, 3);

    const before = db.prepare('SELECT data FROM atlas_maps WHERE id = ?').get(one.id);
    a.update(two.id, { description: 'Új leírás' });
    a.flush();
    assert.equal(
      (db.prepare('SELECT data FROM atlas_maps WHERE id = ?').get(one.id) as { data: string }).data,
      (before as { data: string }).data,
      'the untouched map was not rewritten',
    );
    assert.match((db.prepare('SELECT data FROM atlas_maps WHERE id = ?').get(two.id) as { data: string }).data, /Új leírás/);

    a.remove(two.id);
    a.flush();
    assert.deepEqual(
      rows()
        .map((r: any) => `${r.w}:${r.id}`)
        .sort(),
      [`azeroth:${one.id}`, `masvilag:${other.maps[0].id}`].sort(),
    );

    // a removed world: nothing may bring its rows back, not even a save that was already waiting
    other.update(other.maps[0].id, { name: 'Még egyszer' }); // schedules a debounced save
    other.discard();
    AtlasStore.dropData(dir, 'masvilag');
    other.flush();
    assert.equal(AtlasStore.hasData(dir, 'masvilag'), false);
    assert.equal(AtlasStore.hasData(dir, 'azeroth'), true);
  } finally {
    done(dir);
  }
});

test("the editors' catalog changes survive a restart, in their order", () => {
  const dir = tmp();
  try {
    const w = new WorldCatalog(dir);
    const first = w.saveEntry('items', { name: 'Első' }, undefined);
    const second = w.saveEntry('items', { name: 'Második' }, undefined);
    w.remove('items', 'xphb-torch', new Set(['xphb-torch']));
    w.flush();
    closeDb(dir);
    const again = new WorldCatalog(dir);
    const view = again.apply({ races: [], classes: [], spells: [], monsters: [], items: [{ id: 'xphb-torch', name: 'Torch' } as never] });
    assert.deepEqual(
      view.items.map((i) => i.id),
      [first.id, second.id],
    );
  } finally {
    done(dir);
  }
});

test('a backup of a database holds the atlases and roles inside it, not as stale JSON files', async () => {
  const dir = tmp();
  try {
    put(dir, 'atlas.json', { maps: [] });
    put(dir, 'roles.json', { worldEditor: [] });
    put(dir, 'world-catalog.json', {});
    put(dir, 'worlds/sandbox/atlas.json', { maps: [] });
    setRole(dir, 'valaki', 'worldEditor', true);
    const r = backupData(dir, { now: new Date('2026-11-30T10:00:00Z') });
    for (const rel of ['atlas.json', 'roles.json', 'world-catalog.json', 'worlds/sandbox/atlas.json'])
      assert.ok(!existsSync(path.join(r.dir, rel)), `${rel} is not copied next to a database`);
    closeDb(dir);
    const Database = (await import('better-sqlite3')).default;
    const copy = new Database(path.join(r.dir, 'hexa.db'), { readonly: true });
    assert.equal((copy.prepare("SELECT COUNT(*) AS n FROM roles WHERE username_lower = 'valaki'").get() as { n: number }).n, 1);
    copy.close();
  } finally {
    done(dir);
  }
});
