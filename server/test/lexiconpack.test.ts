import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { casterKind, getRuleset, modules, sanitizeClassDef, sanitizeRaceDef } from '@rpg/shared';
import '../src/modules';
import { loadCatalog } from '../src/catalog';
import { closeDb } from '../src/db';
import { catalogImagesDir } from '../src/images';
import { PackError, exportPack, installPack, packImages, readPack, removePack, updatePack } from '../src/packs';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'hexa-lexpack-'));
const done = (dir: string) => {
  modules.remove('lexicon', 'racebook');
  closeDb(dir);
  rmSync(dir, { recursive: true, force: true });
};
function png(w = 64): Uint8Array {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(48, 20);
  return new Uint8Array(b);
}
const json = (v: unknown) => strToU8(JSON.stringify(v));
const zip = (files: Record<string, unknown>) => {
  const z: Zippable = {};
  for (const [n, v] of Object.entries(files)) z[n] = v instanceof Uint8Array ? v : json(v);
  return zipSync(z);
};

const book = (extra: object = {}) => ({
  'pack.json': { format: 1, kind: 'lexicon', id: 'racebook', name: 'Faj-könyv', source: 'RCB', rules: ['dnd5e'] },
  'catalog.json': {
    races: [
      {
        name: 'Árnyékelf',
        speed: 35,
        size: 'M',
        abilityBonus: { dex: 2, cha: 1, str: 99, wis: 0 },
        traits: [{ name: 'Sötétlátás', text: '60 láb.' }, { name: '' }],
        evil: 'x',
      },
    ],
    classes: [
      {
        name: 'Árnyékvadász',
        hitDie: 10,
        saves: ['dex', 'wis', 'dex', 'nincs'],
        skillCount: 2,
        skillOptions: ['stealth', 'perception', 'nincs-ilyen'],
        spellcasting: 'wis',
        caster: 'half',
        features: [
          { name: 'Második', level: 5, text: 'b' },
          { name: 'Első', level: 1, text: 'a' },
          { name: 'Rossz szint', level: 99 },
        ],
      },
    ],
    monsters: [{ name: 'Árnyék-goblin', hp: 7, ac: 13, image: 'goblin.png' }],
    items: [{ name: 'Árnyékkard', category: 'weapon', image: 'kard.png' }, { name: 'Tárgy kép nélkül' }],
  },
  'images/goblin.png': png(64),
  'images/kard.png': png(32),
  ...extra,
});

test('races and classes of a lexicon pack are cleaned, prefixed and offered to the rule systems; a class says how it casts', () => {
  const dir = tmp();
  try {
    const info = installPack(dir, readPack(zip(book())), 'szerkeszto');
    assert.deepEqual(info.counts, { races: 1, classes: 1, monsters: 1, items: 2, spells: 0 });
    assert.deepEqual(modules.get('lexicon', 'racebook')!.provides, ['races', 'classes', 'monsters', 'items']);

    const cat = loadCatalog(dir);
    const race = cat.races.find((r) => r.id === 'pk-racebook-arnyekelf')!;
    assert.deepEqual([race.name, race.source, race.speed, race.size], ['Árnyékelf', 'RCB', 35, 'M']);
    assert.deepEqual(race.abilityBonus, { dex: 2, cha: 1, str: 5 }, 'zero dropped, the absurd 99 clamped to 5');
    assert.deepEqual(race.traits, [{ name: 'Sötétlátás', text: '60 láb.' }], 'a trait without a name is dropped');
    assert.ok(!('evil' in race));

    const cls = cat.classes.find((c) => c.id === 'pk-racebook-arnyekvadasz')!;
    assert.deepEqual(cls.saves, ['dex', 'wis'], 'duplicates and unknown abilities are gone');
    assert.deepEqual(cls.skillOptions, ['stealth', 'perception']);
    assert.equal(cls.hitDie, 10);
    assert.equal(cls.spellcasting, 'wis');
    assert.equal(cls.caster, 'half');
    assert.deepEqual(
      cls.features.map((f) => [f.name, f.level]),
      [
        ['Első', 1],
        ['Második', 5],
        ['Rossz szint', 20],
      ],
      'sorted by level, the level clamped to 20',
    );

    assert.ok(getRuleset('dnd5e-wow').sources.includes('RCB'), 'the preset offers the races and classes of the book');
    assert.ok(!getRuleset('dicepool-demo').sources.includes('RCB'));
    // the declared way of casting is believed; without one the guess from the id stays
    assert.equal(casterKind(cls.id, cls.spellcasting, cls.caster), 'half');
    assert.equal(casterKind('pk-x-hunter', 'wis'), 'full');
    assert.equal(casterKind('paladin', 'cha'), 'half');
    // a second book's class carries the book in its id (#22): the 2024 warlock has pact magic, not a full caster's slots
    assert.equal(casterKind('warlock-xphb', 'cha'), 'pact');
    assert.equal(casterKind('paladin-xphb', 'cha'), 'half');
    assert.equal(casterKind('warlockish', 'cha'), 'full');
    assert.equal(casterKind(cls.id, undefined, 'full'), 'none', 'no spellcasting ability: no magic, whatever it declares');
  } finally {
    done(dir);
  }
});

test('the pictures of items and monsters are checked, stored under server names, kept while the pack stands, and travel with an export', () => {
  const dir = tmp();
  try {
    installPack(dir, readPack(zip(book())));
    const cat = loadCatalog(dir);
    const goblin = cat.monsters.find((m) => m.source === 'RCB')!;
    const sword = cat.items.find((i) => i.name === 'Árnyékkard')!;
    assert.match(goblin.image!, /^[a-f0-9]{16}\.png$/);
    assert.match(sword.image!, /^[a-f0-9]{16}\.png$/);
    assert.notEqual(goblin.image, sword.image);
    assert.equal(cat.items.find((i) => i.name === 'Tárgy kép nélkül')!.image, undefined);
    const dirImages = catalogImagesDir(dir);
    assert.deepEqual(readdirSync(dirImages).sort(), [goblin.image, sword.image].sort());
    assert.deepEqual([...packImages(dir)].sort(), [goblin.image, sword.image].sort(), 'the sweep of catalog pictures knows these are in use');

    // export: the pictures are in the zip and the entries name them
    const out = readPack(exportPack(dir, 'lexicon', 'racebook', () => assert.fail('no atlas')));
    assert.equal(out.catalogImages.size, 2);
    assert.equal(out.catalog.monsters[0].image && out.catalogImages.has(out.catalog.monsters[0].image), true);

    // removed: no pack uses them any more (the server then sweeps the folder)
    removePack(dir, 'lexicon', 'racebook', () => false);
    assert.equal(packImages(dir).size, 0);
    assert.ok(existsSync(path.join(dirImages, goblin.image!)), 'the sweep, not removePack, deletes the files (the server knows every user of the folder)');
  } finally {
    done(dir);
  }
});

test('bad pictures and bad races or classes are refused', () => {
  const refuses = (files: Record<string, unknown>, match: RegExp, label: string) =>
    assert.throws(
      () => readPack(zip(files)),
      (e: unknown) => e instanceof PackError && match.test(e.message),
      label,
    );
  const withMonster = (m: object, extra: Record<string, unknown> = {}) => ({ 'pack.json': book()['pack.json'], 'catalog.json': { monsters: [m] }, ...extra });
  refuses(withMonster({ name: 'A', image: 'nincs.png' }), /nincs az images/, 'a picture that is not in the zip');
  refuses(withMonster({ name: 'A', image: '../x.png' }, { 'images/x.png': png() }), /nincs az images/, 'a path in the picture name');
  refuses(withMonster({ name: 'A', image: 'a.png' }, { 'images/a.png': strToU8('<html>nem kép</html>') }), /PNG, JPG/, 'not a picture');
  refuses(withMonster({ name: 'A', image: 'a.png' }, { 'images/a.png': png(30000) }), /túl nagy/, 'too big in pixels');
  const big = new Uint8Array(3 * 1024 * 1024);
  big.set(png(), 0);
  refuses(withMonster({ name: 'A', image: 'a.png' }, { 'images/a.png': big }), /bejegyzés-kép túl nagy/, 'above the 2 MB of an entry picture');
  refuses({ 'pack.json': book()['pack.json'], 'catalog.json': { races: [{ speed: 30 }] } }, /neve kell/, 'a race without a name');
  refuses({ 'pack.json': book()['pack.json'], 'catalog.json': { classes: 'nem lista' } }, /lista kell/, 'classes that are no list');
  refuses({ 'pack.json': book()['pack.json'], 'catalog.json': { races: [], classes: [] } }, /üres/, 'nothing in it');
  refuses(
    { 'pack.json': book()['pack.json'], 'catalog.json': { monsters: [{ name: 'A' }] }, 'evil.js': strToU8('x') },
    /nem lehet|nem engedélyezett/,
    'code next to the catalog',
  );
});

test('an update replaces races, classes and pictures; the entry ids that keep their name stay', () => {
  const dir = tmp();
  try {
    installPack(dir, readPack(zip(book())));
    const before = loadCatalog(dir);
    const raceId = before.races.find((r) => r.source === 'RCB')!.id;
    const oldPicture = before.monsters.find((m) => m.source === 'RCB')!.image!;

    const v2 = book();
    (v2['catalog.json'] as { races: { speed: number }[] }).races[0].speed = 25;
    const info = updatePack(dir, readPack(zip(v2)), { atlasOf: () => assert.fail('no atlas'), mapInUse: () => false });
    assert.equal(info.counts.races, 1);
    const after = loadCatalog(dir);
    const race = after.races.find((r) => r.source === 'RCB')!;
    assert.equal(race.id, raceId);
    assert.equal(race.speed, 25);
    const newPicture = after.monsters.find((m) => m.source === 'RCB')!.image!;
    assert.notEqual(newPicture, oldPicture, 'a fresh copy of the picture');
    assert.ok(packImages(dir).has(newPicture) && !packImages(dir).has(oldPicture), 'only the new one is in use: the server sweeps the old file');
  } finally {
    done(dir);
  }
});

test('sanitizers: junk in, a well-formed race or class out; not a race at all means null', () => {
  assert.equal(sanitizeRaceDef(null, 'x', 'S'), null);
  assert.equal(sanitizeRaceDef({ name: '  ' }, 'x', 'S'), null);
  assert.deepEqual(sanitizeRaceDef({ name: 'Törpe', speed: -5, abilityBonus: { con: 2 } }, 'pk-t', 'S'), {
    id: 'pk-t',
    name: 'Törpe',
    source: 'S',
    speed: 0,
    abilityBonus: { con: 2 },
    traits: [],
  });
  assert.equal(sanitizeClassDef(42, 'x', 'S'), null);
  const c = sanitizeClassDef({ name: 'Harcos', hitDie: 500, skillCount: -3, caster: 'full' }, 'pk-h', 'S')!;
  assert.deepEqual(
    [c.hitDie, c.skillCount, c.caster, c.spellcasting],
    [20, 0, undefined, undefined],
    'no spellcasting ability: the way of casting is dropped too',
  );
  assert.equal(sanitizeClassDef({ name: 'Varázsló', spellcasting: 'int', caster: 'bogus' }, 'pk-v', 'S')!.caster, undefined);
});

test('the built-in fallback races and classes are only there while nothing else brings any: a pack of races or classes replaces them, a pack of monsters does not', () => {
  const dir = tmp();
  try {
    // nothing installed: the fallback is the only book (the bare framework)
    const bare = loadCatalog(dir);
    assert.deepEqual(
      bare.races.map((r) => r.source),
      ['builtin', 'builtin', 'builtin', 'builtin'],
    );
    assert.equal(bare.classes.length, 4);

    // a pack with only monsters and items: the fallback stays, so a hero can still be made
    installPack(
      dir,
      readPack(
        zip(
          book({
            'pack.json': { format: 1, kind: 'lexicon', id: 'racebook', name: 'Szörnyek', source: 'RCB', rules: ['dnd5e'] },
            'catalog.json': { monsters: [{ name: 'Csak szörny', hp: 5, ac: 10 }] },
          }),
        ),
      ),
    );
    const monstersOnly = loadCatalog(dir);
    assert.equal(monstersOnly.races.filter((r) => r.source === 'builtin').length, 4, 'a pack of monsters has no races: the fallback is still needed');
    assert.ok(monstersOnly.monsters.some((m) => m.name === 'Csak szörny'));
    removePack(dir, 'lexicon', 'racebook', () => false);

    // a pack with races and classes: the fallback is gone, not mixed in
    installPack(dir, readPack(zip(book())));
    const full = loadCatalog(dir);
    assert.deepEqual(
      full.races.map((r) => r.id),
      ['pk-racebook-arnyekelf'],
    );
    assert.deepEqual(
      full.classes.map((c) => c.id),
      ['pk-racebook-arnyekvadasz'],
    );
    assert.ok(!full.races.some((r) => r.source === 'builtin') && !full.classes.some((c) => c.source === 'builtin'));

    // taken away again: the fallback is back
    removePack(dir, 'lexicon', 'racebook', () => false);
    assert.equal(loadCatalog(dir).races.length, 4);
  } finally {
    done(dir);
  }
});

test('an imported monster whose type is "one of several" (an older import kept the object) is read as text', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'catalog-type-'));
  try {
    mkdirSync(path.join(dir, 'catalog'));
    const monster = { id: 'empyrean-x', name: 'Empyrean', source: 'XMM', type: { choose: ['celestial', 'fiend'] } };
    writeFileSync(path.join(dir, 'catalog', 'bestiary.json'), JSON.stringify({ monsters: [monster] }));
    const cat = loadCatalog(dir);
    assert.equal(cat.monsters.find((m) => m.id === 'empyrean-x')?.type, 'celestial or fiend');
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
