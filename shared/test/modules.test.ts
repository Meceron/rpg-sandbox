import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModuleError, ModuleRegistry, validateModule, type Module } from '../src/index';

const rules = { kind: 'rules', id: 'toy', name: 'Toy', engine: 'toy', hexFeet: 2, initiativeDie: 6, conditions: [{ id: 'dazed', name: 'Kábult', short: 'Kb', icon: '💫' }] };
const lex = (id: string, source: string, provides: string[], extra: object = {}) => ({ kind: 'lexicon', id, name: id, source, provides, ...extra });
const make = (list: unknown[]): ModuleRegistry => {
  const r = new ModuleRegistry();
  for (const m of list) r.register(validateModule(m));
  return r;
};

test('validateModule: cleans a manifest, drops unknown fields, rejects bad ones', () => {
  const m = validateModule({ ...rules, secret: 'x', name: '  Toy  ' }) as Module;
  assert.equal(m.kind, 'rules');
  assert.equal(m.name, 'Toy');
  assert.equal('secret' in m, false);
  assert.throws(() => validateModule(null), ModuleError);
  assert.throws(() => validateModule({ ...rules, kind: 'plugin' }), /kind/);
  assert.throws(() => validateModule({ ...rules, id: 'Big Letters' }), /azonosító/);
  assert.throws(() => validateModule({ ...rules, hexFeet: 0 }), /hexFeet/);
  assert.throws(() => validateModule({ ...rules, engine: '' }), /engine/);
  assert.deepEqual((validateModule(lex('a', 'A', ['items', 'bogus', 'items'])) as { provides: string[] }).provides, ['items']);
});

test('a preset resolves to the thin ruleset the engine reads: the scale and conditions of its rule system, the books by kind', () => {
  const r = make([
    rules,
    lex('base', 'Base', ['races', 'classes', 'monsters', 'items', 'spells']),
    lex('gear', 'Gear', ['items', 'spells']),
    lex('beasts', 'Beasts', ['monsters']),
    { kind: 'preset', id: 'table', name: 'Table', rules: 'toy', world: null, lexicons: ['base', { id: 'gear', only: ['items'] }, 'beasts'] },
  ]);
  const rs = r.ruleset('table')!;
  assert.equal(rs.hexFeet, 2);
  assert.equal(rs.initiativeDie, 6);
  assert.deepEqual(rs.conditions.map((c) => c.id), ['dazed']);
  assert.deepEqual(rs.sources, ['Base', 'Beasts']);
  assert.deepEqual(rs.itemSources, ['Base', 'Gear']);
  assert.deepEqual(rs.spellSources, ['Base'], '"only items" keeps the gear lexicon\'s spells out');
  assert.equal(rs.engine, 'toy');
  assert.equal(r.ruleset('nothing'), null);
});

test('problems: a preset naming something missing or built for another rule system is reported', () => {
  const r = make([
    rules,
    { kind: 'rules', id: 'other', name: 'Other', engine: 'o', hexFeet: 1, initiativeDie: 10, conditions: [] },
    lex('toybook', 'T', ['monsters'], { rules: ['toy'] }),
    { kind: 'world', id: 'only-other', name: 'W', rules: ['other'] },
    { kind: 'preset', id: 'ok', name: 'Ok', rules: 'toy', world: null, lexicons: ['toybook'] },
    { kind: 'preset', id: 'bad-rules', name: 'B', rules: 'ghost', world: null, lexicons: [] },
    { kind: 'preset', id: 'bad-lex', name: 'B', rules: 'other', world: null, lexicons: ['toybook', 'missing'] },
    { kind: 'preset', id: 'bad-world', name: 'B', rules: 'toy', world: 'only-other', lexicons: [] },
  ]);
  const p = r.problems().join('\n');
  assert.match(p, /bad-rules: nincs "ghost"/);
  assert.match(p, /bad-lex: a "toybook" lexikon nem a "other"/);
  assert.match(p, /bad-lex: nincs "missing" lexikon/);
  assert.match(p, /bad-world: a "only-other" világ nem játszható a "toy"/);
  assert.doesNotMatch(p, /preset ok/);
  assert.equal(r.ruleset('bad-rules'), null, 'a preset of a missing rule system does not resolve');
});
