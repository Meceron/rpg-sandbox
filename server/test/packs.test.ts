import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { getRuleset, modules, type AtlasBattle } from '@rpg/shared';
import '../src/modules';
import { AtlasStore } from '../src/atlas';
import { loadCatalog } from '../src/catalog';
import { closeDb } from '../src/db';
import { PackError, createWorld, exportPack, installPack, listPacks, loadPacks, readPack, removePack } from '../src/packs';
import { saveWorldBooks } from '../src/worldbooks';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-pack-'));

/** A picture that passes the checks: the PNG signature and a header that claims w x h pixels. */
function png(w = 64, h = 48): Uint8Array {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return new Uint8Array(b);
}

const json = (v: unknown) => strToU8(JSON.stringify(v));
function zip(files: Record<string, unknown>): Uint8Array {
  const z: Zippable = {};
  for (const [name, v] of Object.entries(files)) z[name] = v instanceof Uint8Array ? v : json(v);
  return zipSync(z);
}

const worldManifest = (id = 'testland', extra: object = {}) => ({
  format: 1,
  kind: 'world',
  id,
  name: 'Testland',
  description: 'Teszt világ',
  author: 'Teszt Elek',
  ...extra,
});

/** Child listed before its parent, a battle map with a terrain, two pins that link, one picture used twice. */
const worldFiles = (id = 'testland') => ({
  'pack.json': worldManifest(id),
  'atlas.json': {
    maps: [
      {
        key: 'town',
        name: 'Város',
        parentKey: 'region',
        kind: 'free',
        description: 'Egy város',
        image: 'town.png',
        pins: [{ x: 0.2, y: 0.3, kind: 'place', title: 'Kocsma', note: 'Itt kezdődik', link: 'cellar' }],
      },
      {
        key: 'region',
        name: 'Vidék',
        parentKey: null,
        kind: 'free',
        image: 'town.png',
        crop: { x: 0, y: 0, w: 0.5, h: 0.5 },
        pins: [{ x: 0.9, y: 0.9, kind: 'poi', title: 'Város', link: 'town' }],
      },
      {
        key: 'cellar',
        name: 'Pince',
        parentKey: 'town',
        kind: 'battle',
        battle: {
          cols: 8,
          rows: 6,
          feetPerHex: 5,
          terrain: ['########', '#......#', '#......#', '#..~...#', '#......#', '########'],
          entrance: { x: 0.2, y: 0.8 },
        },
        pins: [],
      },
    ],
  },
  'images/town.png': png(),
});

test('a world pack installs: maps, parents, links, battle terrain and pictures come through', () => {
  const dir = tmp();
  try {
    const pack = readPack(zip(worldFiles()));
    const info = installPack(dir, pack, 'editor');
    assert.deepEqual(info.counts, { maps: 3, pins: 2 });
    assert.equal(info.author, 'Teszt Elek');
    assert.ok(modules.get('world', 'testland') && modules.isPack('world', 'testland'));
    assert.ok(
      modules.worldsFor('dnd5e').some((w) => w.id === 'testland'),
      'a room can pick the new world',
    );

    const atlas = new AtlasStore(dir, 'testland');
    const by = (name: string) => atlas.maps.find((m) => m.name === name)!;
    const [town, region, cellar] = [by('Város'), by('Vidék'), by('Pince')];
    assert.equal(town.parentId, region.id);
    assert.equal(cellar.parentId, town.id);
    assert.equal(region.parentId, null);
    assert.deepEqual(region.crop, { x: 0, y: 0, w: 0.5, h: 0.5 });
    assert.equal(town.pins[0].linkMapId, cellar.id, 'the pin link follows the new ids');
    assert.equal(region.pins[0].linkMapId, town.id);
    assert.equal(cellar.battle?.cols, 8);
    assert.equal(cellar.battle?.terrain[3], '#..~...#');
    assert.match(town.file!, /^[a-f0-9]{16}\.png$/, 'the picture is stored under a name the server made');
    assert.equal(town.file, region.file, 'the same picture is stored once');
    assert.ok(existsSync(path.join(atlas.imageDir, town.file!)));

    assert.deepEqual(
      listPacks(dir).map((p) => [p.kind, p.id, p.installedBy]),
      [['world', 'testland', 'editor']],
    );

    // export and read back: the same world
    const out = readPack(exportPack(dir, 'world', 'testland', () => atlas));
    assert.equal(out.maps.length, 3);
    assert.equal(out.manifest.id, 'testland');
    assert.equal(out.maps.find((m) => m.name === 'Város')!.pins[0].link, out.maps.find((m) => m.name === 'Pince')!.key);

    // an adventure plays here: it cannot be removed; free again, it can
    assert.throws(
      () => removePack(dir, 'world', 'testland', () => true),
      (e: PackError) => e.status === 409,
    );
    removePack(dir, 'world', 'testland', () => false);
    assert.equal(modules.get('world', 'testland'), undefined);
    assert.ok(!existsSync(path.join(dir, 'worlds', 'testland')) && !existsSync(path.join(dir, 'packs', 'testland')));
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a world pack carries what the editors put on a battle map, with the pictures of its furniture', () => {
  const dir = tmp();
  const { 'pack.json': manifest, 'atlas.json': atlasFile } = worldFiles('bereland');
  const maps = atlasFile.maps.map((m) =>
    m.key !== 'cellar'
      ? m
      : {
          ...m,
          battle: {
            ...m.battle,
            furniture: [{ id: 'f1', q: 2, r: 2, kind: 'custom', image: 'aaaaaaaaaaaaaaaa.png' }],
            tokens: [{ name: 'Patkány', q: 3, r: 2, hp: 3, maxHp: 3 }],
          },
          furnitureImages: [{ file: 'aaaaaaaaaaaaaaaa.png', name: 'Oltár' }],
        },
  );
  try {
    const files = { 'pack.json': manifest, 'atlas.json': { maps }, 'images/town.png': png(), 'images/aaaaaaaaaaaaaaaa.png': png(96) };
    installPack(dir, readPack(zip(files)), 'editor');
    const atlas = new AtlasStore(dir, 'bereland');
    const cellar = atlas.maps.find((m) => m.name === 'Pince')!;
    const [own] = cellar.furnitureImages!;
    assert.equal(own!.name, 'Oltár');
    assert.notEqual(own!.file, 'aaaaaaaaaaaaaaaa.png', 'stored under a name the server made');
    assert.equal(cellar.battle!.furniture![0]!.image, own!.file, 'the piece shows the stored picture');
    assert.equal(cellar.battle!.tokens![0]!.name, 'Patkány');
    const out = readPack(exportPack(dir, 'world', 'bereland', () => atlas)).maps.find((m) => m.name === 'Pince')!;
    assert.equal(out.furnitureImages.length, 1);
    const battle = out.battle as AtlasBattle;
    assert.equal(battle.furniture![0]!.image, out.furnitureImages[0]!.file);
    assert.equal(battle.tokens![0]!.name, 'Patkány');
    removePack(dir, 'world', 'bereland', () => false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

const lexFiles = (id = 'testbook', source = 'TBK') => ({
  'pack.json': { format: 1, kind: 'lexicon', id, name: 'Teszt könyv', source, rules: ['dnd5e'], import: { tool: 'rm-rf' }, provides: ['races'] },
  'catalog.json': {
    monsters: [
      {
        name: 'Teszt Goblin',
        size: 'S',
        type: 'humanoid',
        cr: '1/4',
        ac: 15,
        hp: 7,
        speed: 30,
        abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
        actions: [{ name: 'Scimitar', text: 'Melee Weapon Attack: +4 to hit' }],
        id: 'wc5e-goblin',
        source: 'XPHB',
      },
      { name: 'Teszt Goblin' },
    ],
    items: [{ name: 'Teszt Kard', category: 'weapon', damage: '1d8 slashing', rarity: 'rare', text: 'Csillog.' }],
    spells: [
      {
        name: 'Teszt Láng',
        level: 1,
        school: 'v',
        damage: [{ dice: '2d6', flat: 0, type: 'fire' }],
        save: { ability: 'dex', half: true },
        area: { shape: 'sphere', size: 10 },
        text: 'Tűz.',
        evil: 'x',
      },
    ],
  },
});

test("a lexicon pack installs: ids and source are the pack's own, the importer tool is dropped, presets offer it", () => {
  const dir = tmp();
  try {
    const info = installPack(dir, readPack(zip(lexFiles())), 'editor');
    assert.deepEqual(info.counts, { races: 0, classes: 0, monsters: 2, items: 1, spells: 1 });
    const lex = modules.get('lexicon', 'testbook')!;
    assert.deepEqual(lex.provides, ['monsters', 'items', 'spells'], 'what the book provides comes from the content, not the manifest');
    assert.equal(lex.import, undefined);

    const cat = loadCatalog(dir);
    const goblin = cat.monsters.find((m) => m.id === 'pk-testbook-teszt-goblin')!;
    assert.ok(goblin, 'the id is prefixed, the "wc5e-goblin" the pack claimed was ignored');
    assert.equal(goblin.source, 'TBK', "the source is the book's, whatever the entry said");
    assert.ok(
      cat.monsters.some((m) => m.id === 'pk-testbook-teszt-goblin-2'),
      'a repeated name gets a number',
    );
    assert.equal(cat.items.find((i) => i.name === 'Teszt Kard')?.source, 'TBK');
    const spell = cat.spells.find((s) => s.name === 'Teszt Láng')!;
    assert.equal(spell.school, 'V');
    assert.deepEqual(spell.save, { ability: 'dex', half: true });
    assert.ok(!('evil' in spell), 'unknown fields are dropped');

    for (const preset of ['dnd5e-wow', 'dnd5e']) {
      const rs = getRuleset(preset);
      assert.ok(rs.sources.includes('TBK') && rs.itemSources.includes('TBK') && rs.spellSources.includes('TBK'), `${preset} offers the installed book`);
    }
    assert.ok(!getRuleset('dicepool-demo').sources.includes('TBK'), 'a book written for 5e is not offered to another system');

    // restart: the registry forgets, the folder brings it back
    modules.remove('lexicon', 'testbook');
    assert.deepEqual(loadPacks(dir).loaded, ['lexicon:testbook']);
    assert.equal(
      loadCatalog(dir).monsters.some((m) => m.id === 'pk-testbook-teszt-goblin'),
      true,
    );

    // a second book with the same source code is refused
    assert.throws(
      () => installPack(dir, readPack(zip(lexFiles('other', 'tbk')))),
      (e: PackError) => e.status === 409 && /forráskód/.test(e.message),
    );
    // exported again, it is the same book
    const again = readPack(
      exportPack(dir, 'lexicon', 'testbook', () => {
        throw new Error('no atlas');
      }),
    );
    assert.equal(again.catalog.monsters.length, 2);
    removePack(dir, 'lexicon', 'testbook', () => false);
    assert.equal(
      loadCatalog(dir).monsters.some((m) => m.source === 'TBK'),
      false,
    );
    assert.equal(getRuleset('dnd5e-wow').sources.includes('TBK'), false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

const refuses = (files: Record<string, unknown>, match: RegExp, label: string) =>
  assert.throws(
    () => readPack(zip(files)),
    (e: unknown) => e instanceof PackError && match.test(e.message),
    label,
  );

test('a malicious or broken archive is refused before anything is installed', () => {
  const base = worldFiles();
  refuses({ ...base, '../evil.json': {} }, /nem engedélyezett/, 'path traversal');
  refuses({ ...base, 'images/../../evil.png': png() }, /nem engedélyezett/, 'traversal in the pictures folder');
  refuses({ ...base, 'images/sub/x.png': png() }, /nem engedélyezett/, 'a folder inside images');
  refuses({ ...base, '/etc/passwd': {} }, /nem engedélyezett/, 'absolute path');
  refuses({ ...base, 'images\\x.png': png() }, /nem engedélyezett/, 'backslash');
  refuses({ ...base, 'images/x.svg': strToU8('<svg onload="alert(1)"/>') }, /nem engedélyezett/, 'svg');
  refuses({ ...base, 'engine.ts': strToU8('process.exit(1)') }, /nem engedélyezett/, 'code');
  refuses({ ...base, 'catalog.json': {} }, /nem lehet/, 'a lexicon file in a world pack');
  refuses({ 'pack.json': { format: 1, kind: 'rules', id: 'r', name: 'R', engine: 'x' } }, /kód/, 'a rule system cannot come in a pack');
  refuses({ 'pack.json': { format: 2, kind: 'world', id: 'w', name: 'W' } }, /formátum/, 'unknown format');
  refuses({ 'pack.json': { format: 1, kind: 'world', id: 'Bad Id', name: 'W' } }, /azonosító/, 'bad id');
  refuses({ 'atlas.json': { maps: [] } }, /pack\.json/, 'no manifest');
  refuses({ ...base, 'pack.json': { format: 1, kind: 'preset', id: 'p', name: 'P' } }, /world|lexicon/, 'a preset');

  const withMaps = (maps: unknown[], extra: Record<string, unknown> = {}) => ({
    'pack.json': worldManifest(),
    'atlas.json': { maps },
    'images/town.png': png(),
    ...extra,
  });
  refuses(
    withMaps([
      { key: 'a', name: 'A' },
      { key: 'a', name: 'B' },
    ]),
    /kétszer/,
    'duplicate map key',
  );
  refuses(withMaps([{ key: 'a', name: 'A', parentKey: 'x' }]), /szülője/, 'missing parent');
  refuses(withMaps([{ key: 'a', name: 'A', pins: [{ x: 0, y: 0, link: 'x' }] }]), /nem létező/, 'pin to nowhere');
  refuses(withMaps([{ key: 'a', name: 'A', image: 'nincs.png' }]), /nincs az images/, 'missing picture');
  refuses(withMaps([{ key: '../a', name: 'A' }]), /key/, 'bad key');
  refuses(withMaps([{ key: 'a', name: 'A', image: 'town.png' }], { 'images/town.png': strToU8('<html>nem kép</html>') }), /PNG, JPG/, 'not a picture');
  refuses(withMaps([{ key: 'a', name: 'A', image: 'town.png' }], { 'images/town.png': png(30000, 30000) }), /túl nagy/, 'a picture too big in pixels');
});

test('size limits: too many entries, one file too big, everything together too big, not a zip', () => {
  const many: Zippable = { 'pack.json': json(worldManifest()) };
  for (let i = 0; i < 2001; i++) many[`images/i${i}.png`] = new Uint8Array(1);
  assert.throws(
    () => readPack(zipSync(many)),
    (e: unknown) => e instanceof PackError && /Túl sok fájl/.test(e.message),
  );

  const big = new Uint8Array(17 * 1024 * 1024); // 17 MB of zeros: a few KB zipped
  const bomb = zipSync({ 'pack.json': json(worldManifest()), 'images/a.png': [big, { level: 1 }] });
  assert.ok(bomb.length < 100_000, 'the archive is small, the content is not');
  assert.throws(
    () => readPack(bomb),
    (e: unknown) => e instanceof PackError && /túl nagy/.test(e.message),
  );

  const chunk = new Uint8Array(15 * 1024 * 1024);
  const files: Zippable = { 'pack.json': json(worldManifest()) };
  for (let i = 0; i < 14; i++) files[`images/p${i}.png`] = [chunk, { level: 1 }]; // 14 x 15 MB = 210 MB
  assert.throws(
    () => readPack(zipSync(files)),
    (e: unknown) => e instanceof PackError && /kicsomagolt csomag túl nagy/.test(e.message),
  );

  assert.throws(
    () => readPack(new Uint8Array(1000)),
    (e: unknown) => e instanceof PackError && /nem zip/.test(e.message),
  );
  const good = zip(worldFiles());
  assert.throws(
    () => readPack(good.subarray(0, good.length - 40)),
    (e: unknown) => e instanceof PackError,
    'a truncated archive',
  );
  const flipped = new Uint8Array(good);
  for (let i = 40; i < 80; i++) flipped[i] ^= 0xff;
  assert.throws(
    () => readPack(flipped),
    (e: unknown) => e instanceof PackError,
    'a damaged archive',
  );
});

test('an archive whose headers understate the size is still bounded by what the headers claim', () => {
  const big = new Uint8Array(3 * 1024 * 1024);
  big.set(png(), 0);
  const z = zipSync({
    'pack.json': json(worldManifest()),
    'atlas.json': json({ maps: [{ key: 'a', name: 'A', image: 'a.png' }] }),
    'images/a.png': [big, { level: 1 }],
  });
  // patch the "uncompressed size" of images/a.png (in its local header and in the central directory) down to 100 bytes
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const name = strToU8('images/a.png');
  let patched = 0;
  for (let i = 0; i + name.length < z.length; i++) {
    if (
      z.subarray(i + 30 > z.length ? i : i, i + 4).join() === '80,75,3,4' &&
      Buffer.from(z.subarray(i + 30, i + 30 + name.length)).equals(Buffer.from(name))
    ) {
      dv.setUint32(i + 22, 100, true); // local header: uncompressed size
      patched++;
    }
    if (z.subarray(i, i + 4).join() === '80,75,1,2' && Buffer.from(z.subarray(i + 46, i + 46 + name.length)).equals(Buffer.from(name))) {
      dv.setUint32(i + 24, 100, true); // central directory: uncompressed size
      patched++;
    }
  }
  assert.equal(patched, 2);
  let size: number;
  try {
    size = readPack(z).images.get('images/a.png')?.data.length ?? -1;
  } catch (e) {
    assert.ok(e instanceof PackError, 'refused with a readable error');
    return;
  }
  assert.ok(size <= 100, `the picture came out ${size} bytes, never more than the 100 the header claimed`);
});

test('a pack that fails half way leaves nothing behind', () => {
  const dir = tmp();
  try {
    // two maps that are each other's parent: the atlas refuses the second assignment
    const files = {
      'pack.json': worldManifest('loopland'),
      'atlas.json': {
        maps: [
          { key: 'a', name: 'A', parentKey: 'b' },
          { key: 'b', name: 'B', parentKey: 'a' },
        ],
      },
    };
    assert.throws(
      () => installPack(dir, readPack(zip(files))),
      (e: unknown) => e instanceof PackError,
    );
    assert.equal(modules.get('world', 'loopland'), undefined);
    assert.ok(!existsSync(path.join(dir, 'worlds', 'loopland')) && !existsSync(path.join(dir, 'packs', 'loopland')));
    assert.deepEqual(listPacks(dir), []);
    // and the id is free again
    installPack(dir, readPack(zip({ 'pack.json': worldManifest('loopland'), 'atlas.json': { maps: [{ key: 'a', name: 'A' }] } })));
    removePack(dir, 'world', 'loopland', () => false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack cannot take the place of a module that exists, nor install twice', () => {
  const dir = tmp();
  try {
    assert.throws(
      () => installPack(dir, readPack(zip({ 'pack.json': worldManifest('azeroth'), 'atlas.json': { maps: [] } }))),
      (e: PackError) => e.status === 409,
    );
    assert.ok(!existsSync(path.join(dir, 'atlas.json')) && !existsSync(path.join(dir, 'packs', 'azeroth')), "the old world's files are untouched");
    installPack(dir, readPack(zip(worldFiles('twice'))));
    assert.throws(
      () => installPack(dir, readPack(zip(worldFiles('twice')))),
      (e: PackError) => e.status === 409,
    );
    // the repository's modules cannot be removed through the pack route
    assert.throws(
      () => removePack(dir, 'world', 'azeroth', () => false),
      (e: PackError) => e.status === 404,
    );
    assert.throws(
      () => removePack(dir, 'lexicon', 'wow', () => false),
      (e: PackError) => e.status === 404,
    );
    removePack(dir, 'world', 'twice', () => false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an unfinished install is cleaned away at startup, the finished ones load', () => {
  const dir = tmp();
  try {
    installPack(dir, readPack(zip(worldFiles('keepme'))));
    mkdirSync(path.join(dir, 'packs', 'halfway'), { recursive: true });
    mkdirSync(path.join(dir, 'worlds', 'halfway', 'atlas'), { recursive: true });
    modules.remove('world', 'keepme');
    const r = loadPacks(dir);
    assert.deepEqual(r.loaded, ['world:keepme']);
    assert.equal(r.skipped.length, 1);
    assert.deepEqual(readdirSync(path.join(dir, 'packs')), ['keepme']);
    assert.ok(!existsSync(path.join(dir, 'worlds', 'halfway')));
    assert.ok(readFileSync(path.join(dir, 'packs', 'keepme', 'module.json'), 'utf8').includes('"keepme"'));
    removePack(dir, 'world', 'keepme', () => false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a world made in the editor: empty, playable, exported with its books, back after a restart, removable; its id comes from its name', () => {
  const dir = tmp();
  const made: string[] = [];
  const make = (input: object) => {
    const w = createWorld(dir, input, 'Teszt');
    made.push(w.id);
    return w;
  };
  try {
    const w = make({ name: ' Árnyékföldek ', description: 'Köd.', rules: ['dnd5e'] });
    assert.deepEqual([w.id, w.name, w.description, w.rules, w.counts.maps], ['arnyekfoldek', 'Árnyékföldek', 'Köd.', ['dnd5e'], 0]);
    assert.ok(modules.worldsFor('dnd5e').some((x) => x.id === w.id));
    assert.ok(!modules.worldsFor('dicepool').some((x) => x.id === w.id));
    assert.equal(make({ name: 'Árnyék-földek!' }).id, 'arnyek-foldek');
    assert.equal(make({ name: 'Árnyék földek' }).id, 'arnyek-foldek-2', 'the id is taken: the next one');
    assert.equal(make({ name: '魔界' }).id, 'vilag', 'a name with no letters for an id');

    for (const bad of [{}, { name: '  ' }, { name: 'árnyékföldek' }, { name: 'X', rules: ['nincs-ilyen'] }, { name: 'X', rules: [7] }])
      assert.throws(() => createWorld(dir, bad), PackError);

    // the books the editor put together travel with the export
    saveWorldBooks(dir, w.id, [{ id: 'phb' }]);
    const zipped = readPack(exportPack(dir, 'world', w.id, (id) => new AtlasStore(dir, id)));
    assert.deepEqual((zipped.manifest as { lexicons?: unknown }).lexicons, [{ id: 'phb' }]);

    modules.remove('world', w.id); // a restart: the registry forgets, the folder does not
    assert.ok(loadPacks(dir).loaded.includes(`world:${w.id}`));
    removePack(dir, 'world', w.id, () => false);
    assert.equal(modules.get('world', w.id), undefined);
    assert.equal(make({ name: 'Árnyékföldek' }).id, 'arnyekfoldek', 'the name is free again');
  } finally {
    for (const id of made) {
      modules.setWorldBooks(id, null);
      modules.remove('world', id);
    }
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
