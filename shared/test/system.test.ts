import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ModuleError,
  cleanSheet,
  evalFormula,
  formulaNames,
  modules,
  readDice,
  registerModules,
  sheetNumbers,
  sheetSummary,
  systemLine,
  tokenTracks,
  validateModule,
  validateSystem,
  type RulesModule,
} from '../src/index';

test('formulas: precedence, functions, comparisons, dotted names', () => {
  const v = (s: string, scope = {}) => evalFormula(s, scope);
  assert.equal(v('2 + 3 * 4'), 14);
  assert.equal(v('(2 + 3) * -4'), -20);
  assert.equal(v('10 - 3 - 2'), 5, 'from the left');
  assert.equal(v('max(0, ero - 10) + item.te', { ero: 14, 'item.te': 8 }), 12);
  assert.equal(v('if(margin >= 50, 2, 1)', { margin: 50 }), 2);
  assert.equal(v('1 < 2 and not (3 == 4) or 0'), 1);
  assert.equal(v('5 / 0'), 0, 'a division by zero stops nothing');
  assert.deepEqual(formulaNames('Te + max(a, target.ve)').sort(), ['a', 'target.ve', 'te']);
});

test('formulas: what is not a formula is refused, and nothing of the language it runs in can be reached', () => {
  for (const bad of [
    '',
    '2 +',
    '(1',
    '1 2',
    'max()',
    'if(1, 2)',
    'constructor(1)',
    'tostring(1)',
    'a.b.c',
    'a[0]',
    '"x"',
    'a = 1',
    '1;2',
    '('.repeat(60) + '1',
  ])
    assert.throws(() => formulaNames(bad), /./, bad);
  assert.equal(evalFormula('constructor + __proto__', {}), 0);
});

test("dice: the table's dice, the Hungarian k too", () => {
  assert.deepEqual(readDice('2k6+3'), { count: 2, sides: 6, plus: 3 });
  assert.deepEqual(readDice('d10-1'), { count: 1, sides: 10, plus: -1 });
  for (const bad of ['', '0d6', '21d6', '1d7', 'x', 4, null]) assert.equal(readDice(bad), null);
});

const small = () => ({
  fields: [
    { id: 'faj', name: 'Faj', type: 'text' },
    { id: 'ero', name: 'Erő', min: 1, max: 20, default: 10 },
  ],
  derived: [{ id: 'te', name: 'TÉ', formula: 'ero * 2 + item.te' }],
  tracks: [
    { id: 'fp', name: 'Fp', max: 'ero + 5', main: true, overflow: 'ep' },
    { id: 'ep', name: 'Ép', max: '7', deadly: true },
  ],
  lists: [
    {
      id: 'fegyver',
      name: 'Fegyver',
      columns: [
        { id: 'te', name: 'TÉ', default: 0 },
        { id: 'seb', name: 'Seb', type: 'dice', default: '1d6' },
      ],
      start: [{ id: 'kard', name: 'Kard', te: 3, seb: '1k10' }],
    },
  ],
  actions: [
    {
      id: 'ut',
      name: 'Ütés',
      list: 'fegyver',
      dice: '1d20',
      bonus: 'te',
      against: 'te',
      damage: 'item.seb',
      outcomes: [{ name: 'talál', hit: true, effects: [{ track: 'fp', amount: 'damage' }] }],
    },
  ],
  initiative: { dice: '1d10', bonus: 'ero' },
  summary: ['faj', 'ero'],
});

test('a system is checked when it is loaded: unknown names, tracks, dice and loops are told with their place', () => {
  assert.ok(validateSystem(small()));
  const broken = (change: (s: any) => void, reason: RegExp) => {
    const s = small() as any;
    change(s);
    assert.throws(() => validateSystem(s), reason);
  };
  broken((s) => (s.derived[0].formula = 'ero + nincs'), /derived\[0\] \(te\).*nincs/);
  broken((s) => (s.derived[0].formula = 'te + 1'), /nem ismert név: te/);
  broken((s) => (s.actions[0].against = 'target.te'), /against/);
  broken((s) => (s.actions[0].damage = 'item.te'), /kocka/);
  broken((s) => (s.actions[0].outcomes[0].effects[0].track = 'mana'), /nincs ilyen sáv: mana/);
  broken((s) => (s.tracks[1].overflow = 'fp'), /körbe érő/);
  broken((s) => delete s.tracks[0].main, /egy fő sáv/);
  broken((s) => (s.fields[1].id = 'item'), /rossz azonosító/);
  broken((s) => (s.fields[1].id = 'faj'), /kétszer/);
  broken((s) => (s.summary = ['x']), /summary/);
  const manifest = { kind: 'rules', id: 'x', name: 'X', engine: 'generic' };
  assert.throws(() => validateModule(manifest), ModuleError, 'the generic engine needs a description');
  assert.throws(() => validateModule({ ...manifest, system: {} }), ModuleError);
  assert.equal((validateModule({ ...manifest, engine: '5e' }) as RulesModule).system, undefined);
});

test('a sheet is cleaned to the fields of the system, its numbers are counted in order', () => {
  const def = validateSystem(small());
  const blank = cleanSheet(def, undefined);
  assert.deepEqual(blank.values, { faj: '', ero: 10 });
  assert.equal(blank.items.fegyver[0].seb, '1d10');
  const s = cleanSheet(def, {
    values: { faj: 'Elf', ero: 99, mas: 1 },
    items: { fegyver: [{ id: 'a', name: '', te: 'x', seb: '99d99' }, 5, { id: 'a', te: 4 }] },
  });
  assert.deepEqual(s.values, { faj: 'Elf', ero: 20 });
  assert.deepEqual(s.items.fegyver[0], { id: 'a', name: 'Névtelen', te: 0, seb: '1d6' });
  assert.notEqual(s.items.fegyver[1].id, 'a', 'every row has an id of its own');
  assert.equal(sheetNumbers(def, s).te, 40);
  assert.equal(sheetNumbers(def, s, s.items.fegyver[1]).te, 44);
  assert.deepEqual(cleanSheet(def, { ...s, items: { fegyver: [] } }).items.fegyver, [], 'an emptied list stays empty');
  assert.equal(sheetSummary(def, s), 'Elf · Erő: 20');
  assert.deepEqual(
    tokenTracks(def, { hp: 3, maxHp: 15, ext: { sheet: s, tracks: { ep: 99 } } }).map((t) => [t.track.id, t.value, t.max]),
    [
      ['fp', 3, 15],
      ['ep', 7, 7],
    ],
  );
});

test('the line of a character: from its system, null where race, class and level tell it', () => {
  registerModules([
    validateModule({ kind: 'rules', id: 'sys', name: 'S', engine: 'generic', system: small() }),
    validateModule({ kind: 'rules', id: 'five', name: '5', engine: '5e' }),
    validateModule({ kind: 'preset', id: 'p', name: 'P', rules: 'sys' }),
    validateModule({ kind: 'preset', id: 'q', name: 'Q', rules: 'five' }),
  ]);
  assert.equal(systemLine({ rulesetId: 'p', ext: { values: { faj: 'Törpe', ero: 12 } } }), 'Törpe · Erő: 12');
  assert.equal(systemLine({ rulesetId: 'q' }), null);
  modules.clear();
});
