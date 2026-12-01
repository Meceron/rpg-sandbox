import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModuleError, ModuleRegistry, validateModule, type Module } from '../src/index';

const rules = {
  kind: 'rules',
  id: 'toy',
  name: 'Toy',
  engine: 'toy',
  hexFeet: 2,
  initiativeDie: 6,
  conditions: [{ id: 'dazed', name: 'Kábult', short: 'Kb', icon: '💫' }],
};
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
  assert.deepEqual(
    rs.conditions.map((c) => c.id),
    ['dazed'],
  );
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

import { cleanExt, EXT_LIMIT, sanitizeBasicCharacter } from '../src/index';

test("cleanExt: only a plain JSON object of limited size gets through; sanitizeBasicCharacter keeps a system's own data in ext", () => {
  assert.deepEqual(cleanExt({ edge: 3, skills: { a: 1 } }), { edge: 3, skills: { a: 1 } });
  assert.equal(cleanExt([1, 2]), undefined);
  assert.equal(cleanExt('x'), undefined);
  assert.equal(cleanExt(null), undefined);
  assert.equal(cleanExt({ big: 'x'.repeat(EXT_LIMIT) }), undefined);
  const cyc: Record<string, unknown> = {};
  cyc.self = cyc;
  assert.equal(cleanExt(cyc), undefined, 'a cyclic object is refused, not thrown');
  assert.deepEqual(cleanExt({ f: () => 1, u: undefined, n: 1 }), { n: 1 }, 'functions and undefined are dropped by the JSON round trip');
  const c = sanitizeBasicCharacter(
    { name: '  Runner  ', notes: 'x', ext: { nuyen: 500 }, level: 99, classId: 'wizard' },
    { id: 'c1', ownerId: 'u', rulesetId: 'toy-table', portrait: 'p.png' },
  );
  assert.equal(c.name, 'Runner');
  assert.deepEqual(c.ext, { nuyen: 500 });
  assert.equal(c.level, 1, 'the 5e fields are not taken from the client');
  assert.equal(c.classId, '');
  assert.equal(c.portrait, 'p.png');
});

test('a preset with a packPrefix offers only the installed packs of its edition (the others stay out of its sources); without it, every pack for its rules that no other preset claims', () => {
  const r = new ModuleRegistry();
  r.register(validateModule({ kind: 'rules', id: 'dnd5e', name: 'r', engine: 'dnd5e', hexFeet: 5, initiativeDie: 20, conditions: [] }));
  r.register(validateModule({ kind: 'preset', id: 'p2014', name: 'p', rules: 'dnd5e', world: null, lexicons: [], packPrefix: 'dnd5e-2014-' }));
  r.register(validateModule({ kind: 'preset', id: 'pall', name: 'p', rules: 'dnd5e', world: null, lexicons: [] }));
  for (const [id, source] of [
    ['dnd5e-2014-phb', 'PHB14'],
    ['dnd5e-2024-phb', 'PHB24'],
  ])
    r.registerPack(validateModule({ kind: 'lexicon', id, name: id, source, provides: ['spells'], rules: ['dnd5e'] }));
  assert.deepEqual(r.ruleset('p2014')!.spellSources, ['PHB14']);
  // the packs another preset claims with its prefix are not offered to the general one (a rulebook has its own spells and items)
  assert.deepEqual(r.ruleset('pall')!.spellSources, ['PHB24']);
  r.registerPack(validateModule({ kind: 'lexicon', id: 'my-pack', name: 'm', source: 'MY', provides: ['spells'], rules: ['dnd5e'] }));
  assert.deepEqual(r.ruleset('pall')!.spellSources, ['PHB24', 'MY'], 'an unclaimed pack is offered to the general preset');
  assert.deepEqual(r.ruleset('p2014')!.spellSources, ['PHB14']);
  // a preset that shares its packs (the WoW door to packs an older table plays with) does not take them away from the general preset
  r.register(validateModule({ kind: 'preset', id: 'pwow', name: 'p', rules: 'dnd5e', world: null, lexicons: [], packPrefix: 'wow-', sharePacks: true }));
  r.registerPack(validateModule({ kind: 'lexicon', id: 'wow-rules', name: 'w', source: 'WOW5', provides: ['spells'], rules: ['dnd5e'] }));
  assert.deepEqual(r.ruleset('pwow')!.spellSources, ['WOW5']);
  assert.deepEqual(r.ruleset('pall')!.spellSources, ['PHB24', 'MY', 'WOW5']);
  assert.throws(() => validateModule({ kind: 'preset', id: 'bad', name: 'p', rules: 'dnd5e', world: null, lexicons: [], packPrefix: '../x' }), ModuleError);
});
