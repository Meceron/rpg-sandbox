import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { modules } from '@rpg/shared';
import '../src/modules';
import { AtlasStore } from '../src/atlas';
import { loadCatalog } from '../src/catalog';
import { closeDb } from '../src/db';
import { PackError, exportPack, installPack, listPacks, readPack, removePack, updatePack } from '../src/packs';
import { createRoom, roomUsesAtlasMap } from '../src/rooms';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-packup-'));
const done = (dir: string) => {
  closeDb(dir);
  rmSync(dir, { recursive: true, force: true });
};

function png(w: number, h = 48): Uint8Array {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return new Uint8Array(b);
}
const json = (v: unknown) => strToU8(JSON.stringify(v));
const zip = (files: Record<string, unknown>) => {
  const z: Zippable = {};
  for (const [n, v] of Object.entries(files)) z[n] = v instanceof Uint8Array ? v : json(v);
  return zipSync(z);
};
const manifest = (extra: object = {}) => ({ format: 1, kind: 'world', id: 'upland', name: 'Frissföld', version: '1', ...extra });
const ctx = (dir: string, inUse: (mapId: string) => boolean = () => false) => ({
  atlasOf: (id: string) => new AtlasStore(dir, id),
  mapInUse: (_w: string, mapId: string) => inUse(mapId),
  by: 'szerkeszto',
});
const noKey = () => assert.fail('no atlas');

const v1 = () => ({
  'pack.json': manifest(),
  'atlas.json': {
    maps: [
      {
        key: 'region',
        name: 'Vidék',
        image: 'a.png',
        pins: [
          { key: 'p-town', x: 0.2, y: 0.2, kind: 'place', title: 'Város', note: 'régi', link: 'town' },
          { key: 'p-old', x: 0.5, y: 0.5, title: 'Törlendő' },
        ],
      },
      { key: 'town', name: 'Város', parentKey: 'region', image: 'a.png', pins: [] },
      { key: 'cellar', name: 'Pince', parentKey: 'town', kind: 'battle', battle: { cols: 6, rows: 6, terrain: [], feetPerHex: 5 }, pins: [] },
    ],
  },
  'images/a.png': png(64),
});

test('a world update keeps the ids of maps and pins, changes what changed, adds and drops the rest, and replaces the pictures', () => {
  const dir = tmp();
  try {
    installPack(dir, readPack(zip(v1())), 'elso');
    const before = new AtlasStore(dir, 'upland');
    const id = (key: string) => before.maps.find((m) => m.packKey === key)!.id;
    const [region, town, cellar] = [id('region'), id('town'), id('cellar')];
    const pinTown = before.get(region)!.pins.find((p) => p.packKey === 'p-town')!.id;
    const oldPicture = before.get(region)!.file!;
    assert.ok(existsSync(path.join(before.imageDir, oldPicture)));

    const v2 = {
      'pack.json': manifest({ version: '2', name: 'Frissföld II', description: 'Új' }),
      'atlas.json': {
        maps: [
          {
            key: 'region',
            name: 'Nagy vidék',
            image: 'b.png',
            pins: [
              { key: 'p-town', x: 0.3, y: 0.3, kind: 'castle', title: 'Nagyváros', note: 'új', link: 'harbor' },
              { key: 'p-new', x: 0.8, y: 0.8, title: 'Új hely' },
            ],
          },
          { key: 'town', name: 'Városka', parentKey: 'harbor', pins: [] }, // moved under the new map, no picture: keeps its own
          { key: 'harbor', name: 'Kikötő', parentKey: 'region', image: 'b.png', pins: [] },
        ],
      },
      'images/b.png': png(96),
    };
    const info = updatePack(dir, readPack(zip(v2)), ctx(dir));
    assert.equal(info.version, '2');
    assert.equal(info.name, 'Frissföld II');
    assert.equal(info.installedBy, 'elso');
    assert.ok(info.updatedAt);
    assert.deepEqual(info.counts, { maps: 3, pins: 2 });

    const after = new AtlasStore(dir, 'upland');
    const by = (key: string) => after.maps.find((m) => m.packKey === key)!;
    assert.equal(by('region').id, region, 'the id of a map that stays does not change');
    assert.equal(by('town').id, town);
    assert.equal(by('region').name, 'Nagy vidék');
    assert.equal(by('town').name, 'Városka');
    assert.equal(by('town').parentId, by('harbor').id, 'moved under the new map');
    assert.equal(by('harbor').parentId, region);
    assert.equal(after.get(cellar), undefined, 'the dropped map is gone');
    assert.equal(after.maps.length, 3);
    // the pin that stays keeps its id and gets the new values and the new link; the dropped pin is gone, the new one is there
    const pins = by('region').pins;
    assert.deepEqual(pins.map((p) => p.packKey).sort(), ['p-new', 'p-town']);
    const kept = pins.find((p) => p.packKey === 'p-town')!;
    assert.equal(kept.id, pinTown);
    assert.deepEqual([kept.title, kept.note, kept.kind, kept.x, kept.linkMapId], ['Nagyváros', 'új', 'castle', 0.3, by('harbor').id]);
    // pictures: replaced where the pack gives one, kept where it does not, the old file deleted
    assert.notEqual(by('region').file, oldPicture);
    assert.ok(
      !existsSync(path.join(after.imageDir, oldPicture)) || by('town').file === oldPicture,
      'the old picture is only kept where something still uses it',
    );
    assert.equal(by('town').file, oldPicture, 'the map without a new picture keeps its old one');
    assert.deepEqual(readdirSync(after.imageDir).sort(), [...after.usedFiles()].sort(), 'no unused picture is left');
    assert.equal((modules.get('world', 'upland') as { name: string }).name, 'Frissföld II');
    assert.deepEqual(
      listPacks(dir).map((p) => p.version),
      ['2'],
    );

    // an update of an update, from an export: nothing changes
    const exported = readPack(exportPack(dir, 'world', 'upland', () => after));
    const again = updatePack(dir, exported, ctx(dir));
    assert.deepEqual(again.counts, { maps: 3, pins: 2 });
    assert.equal(new AtlasStore(dir, 'upland').maps.find((m) => m.packKey === 'region')!.id, region);
    removePack(dir, 'world', 'upland', () => false);
  } finally {
    modules.remove('world', 'upland');
    done(dir);
  }
});

test('an update that drops a map an adventure uses is refused and changes nothing; so does one that fails half way', () => {
  const dir = tmp();
  try {
    installPack(dir, readPack(zip(v1())));
    const atlas = new AtlasStore(dir, 'upland');
    const snapshot = JSON.stringify(atlas.maps);
    const files = readdirSync(atlas.imageDir).sort();
    const cellar = atlas.maps.find((m) => m.packKey === 'cellar')!;

    const without = {
      'pack.json': manifest({ version: '2' }),
      'atlas.json': {
        maps: [
          { key: 'region', name: 'Vidék' },
          { key: 'town', name: 'Város', parentKey: 'region' },
        ],
      },
    };
    assert.throws(
      () =>
        updatePack(
          dir,
          readPack(zip(without)),
          ctx(dir, (mapId) => mapId === cellar.id),
        ),
      (e: PackError) => e.status === 409 && /Pince/.test(e.message),
    );
    assert.equal(JSON.stringify(new AtlasStore(dir, 'upland').maps), snapshot, 'the atlas is as it was');
    assert.equal((modules.get('world', 'upland') as { version?: string }).version, '1');

    // not in use: the same update goes through
    updatePack(dir, readPack(zip(without)), ctx(dir));
    assert.equal(new AtlasStore(dir, 'upland').maps.length, 2);
    closeDb(dir);
    modules.remove('world', 'upland'); // the registry is the process's: the second install below starts clean

    // a failure in the middle (two maps that are each other's parent): everything is put back, the new picture is not left behind
    const dir2 = tmp();
    try {
      installPack(dir2, readPack(zip(v1())));
      const a2 = new AtlasStore(dir2, 'upland');
      const before2 = JSON.stringify(a2.maps);
      const pictures = readdirSync(a2.imageDir).sort();
      const loop = {
        'pack.json': manifest({ version: '3' }),
        'atlas.json': {
          maps: [
            { key: 'region', name: 'A', parentKey: 'town', image: 'z.png' },
            { key: 'town', name: 'B', parentKey: 'region' },
          ],
        },
        'images/z.png': png(80),
      };
      assert.throws(() => updatePack(dir2, readPack(zip(loop)), { ...ctx(dir2), atlasOf: () => a2 }), PackError);
      assert.equal(JSON.stringify(a2.maps), before2);
      assert.deepEqual(readdirSync(a2.imageDir).sort(), pictures);
      assert.equal((modules.get('world', 'upland') as { version?: string }).version, '1');
    } finally {
      done(dir2);
    }
    assert.ok(files.length >= 1);
  } finally {
    modules.remove('world', 'upland');
    done(dir);
  }
});

const lex = (monsters: object[], extra: object = {}) => ({
  'pack.json': { format: 1, kind: 'lexicon', id: 'upbook', name: 'Frissítős könyv', source: 'UPB', ...extra },
  'catalog.json': { monsters, items: [{ name: 'Kard' }] },
});

test('a lexicon update replaces the entries, entries that keep their name keep their id; the source code cannot change', () => {
  const dir = tmp();
  try {
    installPack(
      dir,
      readPack(
        zip(
          lex([
            { name: 'Goblin', hp: 7 },
            { name: 'Ork', hp: 15 },
          ]),
        ),
      ),
    );
    const ids = (cat = loadCatalog(dir)) =>
      cat.monsters
        .filter((m) => m.source === 'UPB')
        .map((m) => m.id)
        .sort();
    assert.deepEqual(ids(), ['pk-upbook-goblin', 'pk-upbook-ork']);

    const info = updatePack(
      dir,
      readPack(
        zip(
          lex(
            [
              { name: 'Goblin', hp: 9 },
              { name: 'Troll', hp: 40 },
            ],
            { version: '2' },
          ),
        ),
      ),
      ctx(dir),
    );
    assert.deepEqual(info.counts, { races: 0, classes: 0, monsters: 2, items: 1, spells: 0 });
    const cat = loadCatalog(dir);
    assert.deepEqual(ids(cat), ['pk-upbook-goblin', 'pk-upbook-troll']);
    assert.equal(cat.monsters.find((m) => m.id === 'pk-upbook-goblin')!.hp, 9, 'the Goblin has the new values under the same id');
    assert.equal((modules.get('lexicon', 'upbook') as { version?: string }).version, '2');

    assert.throws(
      () => updatePack(dir, readPack(zip(lex([{ name: 'X' }], { source: 'NEW' }))), ctx(dir)),
      (e: PackError) => e.status === 409 && /forráskód/.test(e.message),
    );
    assert.deepEqual(ids(loadCatalog(dir)), ['pk-upbook-goblin', 'pk-upbook-troll'], 'a refused update changes nothing');
    removePack(dir, 'lexicon', 'upbook', () => false);
  } finally {
    done(dir);
  }
});

test("only an installed pack can be updated; the repository's modules and strangers cannot", () => {
  const dir = tmp();
  try {
    assert.throws(
      () => updatePack(dir, readPack(zip({ 'pack.json': manifest({ id: 'azeroth' }), 'atlas.json': { maps: [] } })), ctx(dir, noKey as never)),
      (e: PackError) => e.status === 404,
    );
    assert.throws(
      () => updatePack(dir, readPack(zip({ 'pack.json': manifest({ id: 'nem-telepitett' }), 'atlas.json': { maps: [] } })), ctx(dir)),
      (e: PackError) => e.status === 404,
    );
    assert.throws(
      () => updatePack(dir, readPack(zip(lex([{ name: 'X' }], { id: 'wow', source: 'WoW' }))), ctx(dir)),
      (e: PackError) => e.status === 404,
    );
  } finally {
    done(dir);
  }
});

test('pin keys: two pins with the same key are refused; a pin without a key is known by its place', () => {
  assert.throws(
    () =>
      readPack(
        zip({
          'pack.json': manifest(),
          'atlas.json': {
            maps: [
              {
                key: 'a',
                name: 'A',
                pins: [
                  { key: 'k', x: 0, y: 0 },
                  { key: 'k', x: 1, y: 1 },
                ],
              },
            ],
          },
        }),
      ),
    (e: PackError) => /kulcsa/.test(e.message),
  );
  const p = readPack(
    zip({
      'pack.json': manifest(),
      'atlas.json': {
        maps: [
          {
            key: 'a',
            name: 'A',
            pins: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
            ],
          },
        ],
      },
    }),
  );
  assert.deepEqual(
    p.maps[0].pins.map((x) => x.key),
    ['pin-1', 'pin-2'],
  );
});

test('which maps an adventure refers to: its location, a map window, the background, a scene', () => {
  const room = createRoom('USE00001', 'T', 'dnd5e-wow', 'u');
  assert.equal(roomUsesAtlasMap(room, 'm1'), false);
  room.atlas.locationId = 'm1';
  assert.equal(roomUsesAtlasMap(room, 'm1'), true);
  room.atlas.locationId = null;
  room.atlas.visited = ['m2'];
  assert.equal(roomUsesAtlasMap(room, 'm2'), true);
  room.atlas.visited = [];
  room.world.maps.push({ id: 'w', name: 'W', file: null, shared: false, pins: [], atlasId: 'm3' });
  assert.equal(roomUsesAtlasMap(room, 'm3'), true);
  room.adventure.scenes.push({ id: 's', title: 'S', story: '', readAloud: '', hints: [], encounters: [], loot: [], done: false, atlasMapId: 'm4' });
  assert.equal(roomUsesAtlasMap(room, 'm4'), true);
  assert.equal(roomUsesAtlasMap(room, 'm5'), false);
});
