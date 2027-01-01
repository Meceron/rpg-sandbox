import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getRuleset, hasRuleset, listRulesets, modules } from '@rpg/shared';
import { loadedModules, readModules } from '../src/modules';

test('the built-in modules load without problems', () => {
  assert.deepEqual(loadedModules.skipped, []);
  assert.deepEqual(loadedModules.problems, []);
  assert.ok(modules.get('rules', 'dnd5e'));
  assert.ok(modules.get('lexicon', 'wow'));
});

test('the old rulesets are now presets and read exactly as before', () => {
  const wow = getRuleset('dnd5e-wow');
  assert.equal(wow.name, 'D&D 5e – World of Warcraft');
  assert.equal(wow.hexFeet, 5);
  assert.equal(wow.initiativeDie, 20);
  assert.equal(wow.conditions.length, 15);
  assert.deepEqual(wow.sources, ['WoW', 'WC5E']);
  assert.deepEqual(wow.itemSources, ['WoW', 'XPHB', 'XDMG']); // the 2024 DMG brings magic items (the DM's rewards)
  assert.deepEqual(wow.spellSources, ['WoW', 'XPHB']);
  const base = getRuleset('dnd5e');
  assert.deepEqual(base.sources, ['XPHB', 'PHB', 'XGE', 'TCE']); // XGE and TCE bring feats and backgrounds too
  assert.deepEqual(base.itemSources, ['XPHB', 'PHB', 'XDMG', 'DMG', 'XGE', 'TCE']);
  assert.deepEqual(base.spellSources, ['XPHB', 'PHB', 'XGE', 'TCE']);
  assert.equal(getRuleset('nincs-ilyen').id, 'dnd5e-wow', 'an unknown id falls back to the default preset');
  assert.ok(hasRuleset('dnd5e') && !hasRuleset('nincs-ilyen'));
  assert.deepEqual(
    listRulesets()
      .map((r) => r.id)
      .sort(),
    ['dicepool-demo', 'dnd5e', 'dnd5e-2014', 'dnd5e-2024', 'dnd5e-wow', 'magus'],
  );
});

test('readModules: a broken or duplicate folder is skipped with a reason, the rest loads', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-mod-'));
  const put = (folder: string, content: string) => {
    mkdirSync(path.join(dir, folder));
    writeFileSync(path.join(dir, folder, 'module.json'), content);
  };
  put('a-good', JSON.stringify({ kind: 'world', id: 'w1', name: 'W1' }));
  put('b-json', '{ not json');
  put('c-kind', JSON.stringify({ kind: 'nope', id: 'x', name: 'X' }));
  put('d-dup', JSON.stringify({ kind: 'world', id: 'w1', name: 'W1 again' }));
  mkdirSync(path.join(dir, 'e-empty')); // no manifest: not a module
  const r = readModules(dir);
  assert.deepEqual(
    r.loaded.map((m) => m.id),
    ['w1'],
  );
  assert.deepEqual(
    r.skipped.map((s) => s.folder),
    ['b-json', 'c-kind', 'd-dup'],
  );
  assert.match(r.skipped[2].reason, /kétszer/);
});

import { ModuleRegistry, validateModule, BUILTIN_CATALOG } from '@rpg/shared';
import { lexiconStatus, planImports } from '../src/import/tools';

const lexOf = (id: string, source: string, extra: object = {}) =>
  validateModule({ kind: 'lexicon', id, name: id, source, provides: ['monsters', 'items'], ...extra });

test('planImports: the built-in lexicons give one 5etools, one wc5e and one wikidot step per edition; "via" is covered by its book', () => {
  const { steps, notes } = planImports(modules);
  assert.deepEqual(
    steps.map((s) => [s.lexicon, s.tool]),
    [
      ['dmg', 'wikidot'],
      ['wc5e', 'wc5e'],
      ['wow', '5etools'],
      ['xdmg', 'wikidot'],
    ],
  );
  // the 2014 books (PHB, DMG, XGE, TCE) all ask for the very same wiki import: it runs once
  assert.deepEqual(
    steps.filter((s) => s.tool === 'wikidot').map((s) => s.args),
    [
      ['--edition', '2014'],
      ['--edition', '2024'],
    ],
  );
  assert.deepEqual(steps.find((s) => s.tool === '5etools')!.args, [
    '--source',
    'WoW',
    '--items',
    'WoW,XPHB',
    '--spells',
    'WoW,XPHB',
    '--invocations',
    'WoW,XPHB',
    '--languages',
    'WoW',
  ]);
  assert.deepEqual(notes, [], 'every built-in lexicon has an importer');
  // asking for the XPHB book alone runs the WoW importer that brings it
  assert.deepEqual(
    planImports(modules, ['xphb']).steps.map((s) => s.lexicon),
    ['wow'],
  );
  assert.match(planImports(modules, ['nincs']).notes[0], /nincs "nincs" lexikon/);
});

test('planImports: unknown tools, loops and duplicate commands are handled', () => {
  const r = new ModuleRegistry();
  for (const m of [
    lexOf('a', 'A', { import: { tool: '5etools', args: ['--source', 'A'] } }),
    lexOf('b', 'B', { import: { tool: '5etools', args: ['--source', 'A'] } }),
    lexOf('c', 'C', { import: { tool: 'magic' } }),
    lexOf('d', 'D', { import: { via: 'e' } }),
    lexOf('e', 'E', { import: { via: 'd' } }),
  ])
    r.register(m);
  const { steps, notes } = planImports(r);
  assert.equal(steps.length, 1, 'a and b ask for the very same command: it runs once');
  assert.ok(notes.some((n) => /ismeretlen import-eszköz "magic"/.test(n)));
  assert.ok(notes.some((n) => /körkörös/.test(n)));
});

test('lexiconStatus: counts the entries of each book by its source code, case-insensitive', () => {
  const r = new ModuleRegistry();
  r.register(lexOf('book', 'Bk', { import: { tool: '5etools' } }));
  r.register(lexOf('none', 'Zz'));
  const cat = {
    ...BUILTIN_CATALOG,
    monsters: [{ source: 'bk' }, { source: 'BK' }, { source: 'Other' }],
    items: [{ source: 'Bk' }],
    races: [],
    classes: [],
    spells: [],
  } as never;
  const [book, none] = lexiconStatus(r, cat);
  assert.deepEqual(book.counts, { backgrounds: 0, feats: 0, languages: 0, races: 0, classes: 0, monsters: 2, items: 1, spells: 0 });
  assert.equal(book.importable, true);
  assert.equal(book.empty, false);
  assert.equal(none.importable, false);
  assert.equal(none.empty, true, 'it should hold monsters and items but has none yet');
});

import { mkdtempSync as mkTmp } from 'node:fs';
import { AtlasStore } from '../src/atlas';
import { Worlds } from '../src/worlds';
import { createRoom, setAtlas, worldOf, type Actor } from '../src/rooms';
import { buildView } from '../src/roomView';

test('the worlds: Azeroth is a world module and both presets play in it', () => {
  assert.ok(modules.get('world', 'azeroth'));
  assert.equal(getRuleset('dnd5e-wow').world, 'azeroth');
  assert.equal(getRuleset('dnd5e').world, 'azeroth');
});

test('every world has its own atlas; the default world keeps the old files', () => {
  const dir = mkTmp(path.join(tmpdir(), 'hexa-world-'));
  const worlds = new Worlds(dir);
  assert.ok(worlds.has('azeroth') && !worlds.has('nincs'));
  const az = worlds.atlas('azeroth');
  assert.equal(az.imageDir, path.join(dir, 'atlas'), 'the default world sits where the world-less atlas always was');
  assert.equal(worlds.atlas('nincs'), az, "an unknown world gives the default world's atlas");
  assert.equal(worlds.atlas('azeroth'), az, 'one store per world');
  // a second world is separate (registered here by hand: only the module registry knows worlds)
  modules.register(validateModule({ kind: 'world', id: 'test-world', name: 'Test' }));
  try {
    const other = worlds.atlas('test-world');
    assert.equal(other.worldId, 'test-world');
    assert.equal(other.imageDir, path.join(dir, 'worlds', 'test-world', 'atlas'));
    az.create({ name: 'Azeroth térkép', kind: 'free' });
    assert.equal(az.maps.length, 1);
    assert.equal(other.maps.length, 0, 'the other world does not see it');
    other.create({ name: 'Másik', kind: 'free' });
    az.flush();
    other.flush();
    assert.equal(new AtlasStore(dir, 'test-world').maps[0].name, 'Másik', 'and it was saved in its own folder');
    assert.equal(new AtlasStore(dir).maps[0].name, 'Azeroth térkép');
  } finally {
    modules.clear();
    for (const m of loadedModules.loaded) modules.register(m);
  }
});

test("a room plays in the world of its preset (an old room without a world too), and sees only that world's atlas", () => {
  const room = createRoom('WLD001', 'Teszt', 'dnd5e-wow', 'u-dm');
  assert.equal(room.worldId, 'azeroth');
  const legacy = { ...room, worldId: undefined };
  assert.equal(worldOf(legacy), 'azeroth');
  assert.equal(worldOf({ ...room, worldId: 'masik' }), 'masik');
  const maps: Record<string, { id: string; name: string }[]> = { azeroth: [{ id: 'a1', name: 'Azeroth' }], masik: [{ id: 'm1', name: 'Másik' }] };
  setAtlas((w) => (maps[w] ?? []) as never);
  try {
    const dm: Actor = { role: 'dm', playerId: null };
    assert.deepEqual(
      buildView(room, dm, new Set()).atlas.maps.map((m) => m.id),
      ['a1'],
    );
    assert.deepEqual(
      buildView({ ...room, worldId: 'masik' }, dm, new Set()).atlas.maps.map((m) => m.id),
      ['m1'],
    );
  } finally {
    setAtlas(() => []);
  }
});

test("a room can be started in another world when its rule system can play it; otherwise the preset's world stays", () => {
  modules.register(validateModule({ kind: 'world', id: 'free-world', name: 'Szabad világ' })); // plays with any rule system
  modules.register(validateModule({ kind: 'world', id: 'other-only', name: 'Csak más', rules: ['valami-mas'] }));
  try {
    assert.deepEqual(
      modules
        .worldsFor('dnd5e')
        .map((w) => w.id)
        .sort(),
      ['azeroth', 'free-world', 'sandbox'],
    );
    assert.equal(createRoom('WLD002', 'T', 'dnd5e-wow', 'u').worldId, 'azeroth', "no choice: the preset's world");
    assert.equal(createRoom('WLD003', 'T', 'dnd5e-wow', 'u', 'free-world').worldId, 'free-world');
    assert.equal(createRoom('WLD004', 'T', 'dnd5e-wow', 'u', 'other-only').worldId, 'azeroth', 'a world the system cannot play is ignored');
    assert.equal(createRoom('WLD005', 'T', 'dnd5e-wow', 'u', 'nincs').worldId, 'azeroth');
  } finally {
    modules.clear();
    for (const m of loadedModules.loaded) modules.register(m);
  }
});
