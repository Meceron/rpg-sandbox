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
