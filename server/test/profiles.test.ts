import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModuleError, validateModule } from '@rpg/shared';
import { MODULES_DIR, readModules } from '../src/modules';

const ids = (r: ReturnType<typeof readModules>) => r.loaded.map((m) => `${m.kind}:${m.id}`).sort();

test('a manifest may name its profiles; a bad list is refused, no list means every profile', () => {
  const base = { kind: 'world', id: 'x', name: 'X' };
  assert.deepEqual((validateModule({ ...base, profiles: ['full', 'framework'] }) as { profiles?: string[] }).profiles, ['full', 'framework']);
  assert.equal((validateModule(base) as { profiles?: string[] }).profiles, undefined);
  assert.equal((validateModule({ ...base, profiles: [] }) as { profiles?: string[] }).profiles, undefined, 'an empty list is no restriction');
  assert.throws(() => validateModule({ ...base, profiles: 'full' }), ModuleError);
  assert.throws(() => validateModule({ ...base, profiles: ['Not Valid'] }), ModuleError);
});

test('the full profile loads the WoW descriptors and the importer books, never the open framework preset', () => {
  const r = readModules(MODULES_DIR, 'full');
  const all = ids(r);
  for (const want of [
    'world:azeroth',
    'lexicon:wow',
    'lexicon:wc5e',
    'lexicon:phb',
    'lexicon:xphb',
    'lexicon:dmg',
    'lexicon:xdmg',
    'lexicon:xge',
    'lexicon:tce',
    'preset:dnd5e-wow',
    'preset:dnd5e',
    'rules:dnd5e',
    'world:sandbox',
  ])
    assert.ok(all.includes(want), `${want} is part of the full set`);
  assert.ok(!all.includes('preset:dnd5e-open') && !all.includes('preset:dnd5e-wow-open'));
  assert.deepEqual(r.hidden, ['preset:dnd5e-open', 'preset:dnd5e-wow-open']);
  assert.deepEqual(r.skipped, []);
});

test('the framework profile is the bare framework: the rule systems, the empty sandbox world, the open 5e preset and the dice-pool demo, nothing of the WoW', () => {
  const r = readModules(MODULES_DIR, 'framework');
  assert.deepEqual(ids(r), [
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
  assert.ok(r.hidden.includes('world:azeroth') && r.hidden.includes('preset:dnd5e-wow') && r.hidden.includes('lexicon:wow'));
  // everything a preset names exists: no broken reference, so the bare image logs no module problems
  const have = new Set(ids(r));
  for (const m of r.loaded) {
    if (m.kind !== 'preset') continue;
    assert.ok(have.has(`rules:${m.rules}`), `${m.id}: rules ${m.rules}`);
    if (m.world) assert.ok(have.has(`world:${m.world}`), `${m.id}: world ${m.world}`);
    for (const l of m.lexicons) assert.ok(have.has(`lexicon:${l.id}`), `${m.id}: lexicon ${l.id}`);
  }
});

test('an unknown profile loads only the modules that name no profile at all', () => {
  const r = readModules(MODULES_DIR, 'something-else');
  assert.deepEqual(
    ids(r),
    ['rules:dicepool', 'rules:dnd5e', 'rules:magus', 'preset:dicepool-demo', 'preset:dnd5e-2014', 'preset:dnd5e-2024', 'preset:magus', 'world:sandbox'].sort(),
  );
});
