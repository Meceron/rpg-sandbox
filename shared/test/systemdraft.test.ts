import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RESERVED,
  cleanSheet,
  columnId,
  diceOdds,
  formulaProblem,
  formulaToText,
  isRaw,
  namesAt,
  starterSystem,
  storeFormula,
  systemId,
  systemIds,
  systemProblems,
  textToFormula,
  tryAction,
  validateModule,
  type FormulaPlace,
  type RuleSystem,
} from '../src/index';

const starter = (): RuleSystem => ({ ...starterSystem(), id: 'proba', name: 'Próba', description: '' });
const magus = (): RuleSystem =>
  validateModule(JSON.parse(readFileSync(new URL('../../modules/rules-magus/module.json', import.meta.url), 'utf8'))) as RuleSystem;

test('formulas read by names: every formula of both systems comes back as it was', () => {
  for (const m of [starter(), magus()]) {
    const d = m.system;
    const all: [string, FormulaPlace][] = [
      ...d.derived.map((x, index): [string, FormulaPlace] => [x.formula, { at: 'derived', index }]),
      ...d.tracks.map((t): [string, FormulaPlace] => [t.max, { at: 'sheet' }]),
      ...d.actions.flatMap((a, action): [string, FormulaPlace][] => [
        [a.bonus, { at: 'mine' }],
        [a.against, { at: 'theirs' }],
        [a.range, { at: 'mine' }],
        ...a.values.map((v, index): [string, FormulaPlace] => [v.formula, { at: 'value', action, index }]),
        ...a.outcomes.flatMap((o): [string, FormulaPlace][] => [
          ...(o.when ? [[o.when, { at: 'outcome', action }] as [string, FormulaPlace]] : []),
          ...o.effects.map((e): [string, FormulaPlace] => [e.amount, { at: 'outcome', action }]),
        ]),
      ]),
    ];
    for (const [src, place] of all) {
      const names = namesAt(d, place);
      assert.equal(textToFormula(formulaToText(src, names), names).replace(/\s/g, ''), src.replace(/\s/g, ''));
      assert.equal(formulaProblem(src, names), null);
    }
  }
});

test('formulas written by people: names, Hungarian words, signs, decimal commas; what is not one is kept but refused', () => {
  const d = starter().system;
  const names = namesAt(d, { at: 'outcome', action: 0 });
  assert.equal(formulaToText('max(0, damage - target.pancel) / 2', names), 'legnagyobb(0; [Sebzésdobás] − [Célpont: Páncél]) ÷ 2');
  assert.equal(formulaToText('-ero * -(2 + 3)', names), '−[Erő] × −(2 + 3)');
  assert.equal(formulaToText('not (ero > 1) and 1', names), 'nem ([Erő] > 1) és 1');
  assert.equal(textToFormula('ha([Különbség] ≥ 10; Erő × 1,5; 0)', names), 'if(margin >= 10, ero * 1.5, 0)');
  assert.equal(textToFormula('erő > 2 és nem (kitartás = 3)', names), 'ero > 2 and not (kitartas == 3)');
  assert.throws(() => textToFormula('[Bátorság] + 1', names), /Nincs ilyen érték: Bátorság/);
  const half = storeFormula('Erő +', names);
  assert.ok(isRaw(half));
  assert.equal(formulaToText(half, names), 'Erő +');
  assert.match(formulaProblem(half, names)!, /Befejezetlen/);
  assert.equal(formulaToText('ero + torolt', names), '[Erő] + [?torolt]');
  assert.equal(textToFormula('[Erő] + [?torolt]', names), 'ero + torolt', 'a lost value stays lost, not another one');
  assert.match(formulaProblem('ero + torolt', names)!, /torolt/);
});

test('names: a value counted later is not offered, and two of the same name are told apart', () => {
  const m = magus();
  const { system: d } = m;
  assert.ok(!namesAt(d, { at: 'derived', index: 0 }).some((n) => n.id === 'te'));
  assert.ok(namesAt(d, { at: 'derived', index: 2 }).some((n) => n.id === 'te'));
  d.fields[3].name = 'Szint';
  const labels = namesAt(d, { at: 'sheet' }).map((n) => n.label);
  assert.ok(labels.includes('Szint #2'));
  assert.equal(new Set(labels).size, labels.length);
});

test('ids from names: without accents, never a word of the formulas, never one that is taken', () => {
  assert.equal(systemId('Célzó érték', []), 'celzo_ertek');
  assert.equal(systemId('Erő', ['ero', 'ero_2']), 'ero_3');
  assert.equal(systemId('2. kör', []), 'x_2_kor');
  assert.equal(systemId('★', []), 'ertek');
  for (const word of RESERVED) assert.notEqual(systemId(word, []), word);
  assert.equal(columnId('Name', []), 'name_2');
});

test('problems: none in what the editor starts with, and each one names its page', () => {
  assert.deepEqual(systemProblems(starter()), []);
  assert.deepEqual(systemProblems(magus()), []);
  const pages = (change: (m: RuleSystem) => void) => {
    const m = starter();
    change(m);
    const found = systemProblems(m);
    assert.throws(() => validateModule(m), 'the server refuses it too');
    return [...new Set(found.map((p) => p.page))];
  };
  assert.deepEqual(
    pages((m) => (m.system.fields = m.system.fields.filter((f) => f.id !== 'ero'))),
    ['derived', 'actions'],
  );
  assert.deepEqual(
    pages((m) => (m.system.tracks[0].main = false)),
    ['tracks'],
  );
  assert.deepEqual(
    pages((m) => (m.system.actions[0].dice = '1d7')),
    ['actions'],
  );
  assert.deepEqual(
    pages((m) => (m.system.initiative.bonus = '~Ügyesség +')),
    ['basics'],
  );
  assert.deepEqual(
    pages((m) => (m.system.lists[0].columns = m.system.lists[0].columns.filter((c) => c.id !== 'sebzes'))),
    ['actions'],
  );
  assert.deepEqual(
    pages((m) => (m.name = ' ')),
    ['basics'],
  );
  assert.deepEqual(
    pages((m) => {
      m.system.tracks[0].overflow = 'masik';
      m.system.tracks.push({ id: 'masik', name: 'Másik', short: 'M', color: '#ffffff', max: '1', overflow: 'eletero' });
    }),
    ['tracks'],
  );
  assert.equal(new Set(systemIds(magus().system)).size, systemIds(magus().system).length);
});

test('the trial: how often an outcome comes and what is lost on the average', () => {
  const d = starter().system;
  const sheet = cleanSheet(d, {});
  const sword = sheet.items.fegyverek[0];
  // 1d20 + 4 against 13: 9 or more is a hit, 60%; 1d8 + 3 is 7.5 on the average
  const r = tryAction(d, d.actions[0], { sheet, item: sword }, { sheet, item: sword });
  assert.deepEqual(
    r.shares.map((s) => s.name),
    ['találat', 'mellé'],
  );
  assert.ok(Math.abs(r.shares[0].share - 0.6) < 1e-9, String(r.shares[0].share));
  assert.ok(Math.abs(r.losses[0].amount - 4.5) < 1e-9, String(r.losses[0].amount));
  const two = new Map(diceOdds({ count: 2, sides: 6, plus: 1 }));
  assert.ok(Math.abs(two.get(8)! - 6 / 36) < 1e-9 && two.size === 11);
  // no outcome fits: it is told
  d.actions[0].outcomes.pop();
  assert.equal(tryAction(d, d.actions[0], { sheet, item: sword }, { sheet, item: sword }, -100).shares.at(-1)!.name, 'nincs hatása');
});
