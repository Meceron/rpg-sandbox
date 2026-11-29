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
  assert.deepEqual(wow.itemSources, ['WoW', 'XPHB']);
  assert.deepEqual(wow.spellSources, ['WoW', 'XPHB']);
  const base = getRuleset('dnd5e');
  assert.deepEqual(base.sources, ['XPHB', 'PHB']);
  assert.deepEqual(base.itemSources, ['XPHB', 'PHB']);
  assert.equal(getRuleset('nincs-ilyen').id, 'dnd5e-wow', 'an unknown id falls back to the default preset');
  assert.ok(hasRuleset('dnd5e') && !hasRuleset('nincs-ilyen'));
  assert.deepEqual(listRulesets().map((r) => r.id).sort(), ['dnd5e', 'dnd5e-wow']);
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
  assert.deepEqual(r.loaded.map((m) => m.id), ['w1']);
  assert.deepEqual(r.skipped.map((s) => s.folder), ['b-json', 'c-kind', 'd-dup']);
  assert.match(r.skipped[2].reason, /kétszer/);
});

import { ModuleRegistry, validateModule, BUILTIN_CATALOG } from '@rpg/shared';
import { lexiconStatus, planImports } from '../src/import/tools';

const lexOf = (id: string, source: string, extra: object = {}) => validateModule({ kind: 'lexicon', id, name: id, source, provides: ['monsters', 'items'], ...extra });

test('planImports: the built-in lexicons give one 5etools step and one wc5e step; "via" is covered by its book', () => {
  const { steps, notes } = planImports(modules);
  assert.deepEqual(steps.map((s) => [s.lexicon, s.tool]), [['wc5e', 'wc5e'], ['wow', '5etools']]);
  assert.deepEqual(steps.find((s) => s.tool === '5etools')!.args, ['--source', 'WoW', '--items', 'WoW,XPHB', '--spells', 'WoW,XPHB']);
  assert.ok(notes.some((n) => /phb: nincs importere/.test(n)));
  // asking for the XPHB book alone runs the WoW importer that brings it
  assert.deepEqual(planImports(modules, ['xphb']).steps.map((s) => s.lexicon), ['wow']);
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
  ]) r.register(m);
  const { steps, notes } = planImports(r);
  assert.equal(steps.length, 1, 'a and b ask for the very same command: it runs once');
  assert.ok(notes.some((n) => /ismeretlen import-eszköz "magic"/.test(n)));
  assert.ok(notes.some((n) => /körkörös/.test(n)));
});

test('lexiconStatus: counts the entries of each book by its source code, case-insensitive', () => {
  const r = new ModuleRegistry();
  r.register(lexOf('book', 'Bk', { import: { tool: '5etools' } }));
  r.register(lexOf('none', 'Zz'));
  const cat = { ...BUILTIN_CATALOG, monsters: [{ source: 'bk' }, { source: 'BK' }, { source: 'Other' }], items: [{ source: 'Bk' }], races: [], classes: [], spells: [] } as never;
  const [book, none] = lexiconStatus(r, cat);
  assert.deepEqual(book.counts, { races: 0, classes: 0, monsters: 2, items: 1, spells: 0 });
  assert.equal(book.importable, true);
  assert.equal(book.empty, false);
  assert.equal(none.importable, false);
  assert.equal(none.empty, true, 'it should hold monsters and items but has none yet');
});
