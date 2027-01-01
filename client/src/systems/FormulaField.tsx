// A formula written with the names of the sheet: at rest it is drawn in pieces, under the pointer it is a text box with everything that can
// stand in it at that place offered below.
import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FORMULA_WORDS as W,
  damageDice,
  evalFormula,
  formulaPieces,
  formulaProblem,
  formulaToText,
  gapBefore,
  heldItem,
  isRaw,
  namesAt,
  readDice,
  sheetNumbers,
  storeFormula,
  type DiceSpec,
  type FormulaPlace,
  type SystemDef,
  type SystemSheet,
} from '@rpg/shared';

/** The system being edited and the two creatures of the trial: the formulas show what they give for them. */
export interface Bench {
  def: SystemDef;
  attacker: SystemSheet;
  target: SystemSheet;
}
export const BenchContext = createContext<Bench | null>(null);

const middle = (d: DiceSpec | null): number => (d ? Math.round((d.count * (d.sides + 1)) / 2 + d.plus) : 0);

/** The numbers a formula would read at its place, with the middle of every throw; null while something before it is wrong. */
function numbersAt({ def, attacker, target }: Bench, place: FormulaPlace): Record<string, number> | null {
  try {
    const known = place.at === 'derived' ? { ...def, derived: def.derived.slice(0, place.index) } : def;
    const theirs = sheetNumbers(known, target, heldItem(def, target));
    if (place.at === 'theirs') return theirs;
    const action = place.at === 'value' || place.at === 'outcome' ? def.actions[place.action] : undefined;
    const item = action?.list ? attacker.items[action.list]?.[0] : heldItem(def, attacker);
    const mine: Record<string, number> = { ...sheetNumbers(known, attacker, item), mod: 0 };
    if (!action) return mine;
    const scope = { ...mine, roll: middle(readDice(action.dice)), damage: middle(damageDice(action, item)) } as Record<string, number>;
    scope.margin = scope.roll + evalFormula(action.bonus, mine) - evalFormula(action.against, theirs);
    for (const [k, v] of Object.entries(theirs)) scope[`target.${k}`] = v;
    for (const v of action.values.slice(0, place.at === 'value' ? place.index : undefined)) scope[v.id] = evalFormula(v.formula, scope);
    return scope;
  } catch {
    return null;
  }
}

const TOOLS: { text: string; title: string; back?: number }[] = [
  { text: '+', title: 'meg' },
  { text: '−', title: 'mínusz' },
  { text: '×', title: 'szorozva' },
  { text: '÷', title: 'osztva' },
  { text: '(', title: 'zárójel nyit' },
  { text: ')', title: 'zárójel zár' },
  { text: '≥', title: 'legalább' },
  { text: '>', title: 'több, mint' },
  { text: '≤', title: 'legfeljebb' },
  { text: '<', title: 'kevesebb, mint' },
  { text: '=', title: 'egyenlő' },
  { text: W.and, title: 'mindkettő igaz' },
  { text: W.or, title: 'legalább az egyik igaz' },
  { text: `${W.max}(; )`, title: 'a felsorolt értékek közül a legnagyobb: legnagyobb(0; [Erő])', back: 3 },
  { text: `${W.min}(; )`, title: 'a felsorolt értékek közül a legkisebb', back: 3 },
  { text: `${W.if}(; ; )`, title: 'ha(feltétel; ennyi, ha igaz; ennyi, ha nem)', back: 5 },
  { text: `${W.floor}()`, title: 'lefelé kerekít', back: 1 },
  { text: `${W.ceil}()`, title: 'felfelé kerekít', back: 1 },
];

export function FormulaField({
  label,
  value,
  place,
  condition = false,
  onChange,
}: {
  label: string;
  value: string;
  place: FormulaPlace;
  /** It is true or false, not a number. */
  condition?: boolean;
  onChange: (src: string) => void;
}) {
  const bench = useContext(BenchContext)!;
  const id = useId();
  const [text, setText] = useState<string | null>(null); // what is typed while the box is open
  const [at, setAt] = useState(0); // where the caret stands
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const names = useMemo(() => namesAt(bench.def, place), [bench.def, place]);
  const problem = formulaProblem(value, names);
  const scope = problem ? null : numbersAt(bench, place);
  const example = scope ? Math.round(evalFormula(value, scope) * 100) / 100 : null;
  const shown = example === null ? '' : condition ? (example ? 'igaz' : 'nem igaz') : String(example).replace('.', ',');
  const rolled = place.at === 'value' || place.at === 'outcome';
  const editing = text !== null;

  useLayoutEffect(() => {
    if (caret.current === null || !box.current) return;
    box.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const open = () => {
    const all = formulaToText(value, names);
    caret.current = all.length; // what is chosen first goes to the end
    setAt(all.length);
    setText(all);
  };
  const type = (next: string) => {
    setText(next);
    onChange(storeFormula(next, names));
  };
  /** The word being typed before the caret: the list below is narrowed to it, and choosing a name takes its place. */
  const word = editing ? (/[\p{L}_][\p{L}\d_]*$/u.exec(text.slice(0, at))?.[0] ?? '') : '';
  const insert = (piece: string, back = 0, overWord = false) => {
    if (text === null) return;
    const from = (box.current?.selectionStart ?? text.length) - (overWord ? word.length : 0);
    const to = box.current?.selectionEnd ?? text.length;
    const before = text.slice(0, from);
    const gap = before && !/[\s(]$/.test(before) && piece !== ')' ? ' ' : '';
    const next = `${before}${gap}${piece}${text.slice(to)}`;
    caret.current = before.length + gap.length + piece.length - back;
    type(next);
  };
  const fitting = names.filter((n) => n.label.toLowerCase().includes(word.toLowerCase()));
  const offered = word && fitting.length ? fitting : names;
  const groups = [...new Set(offered.map((n) => n.group))];
  const pieces = formulaPieces(value, names);

  return (
    <div className={`fx ${problem ? 'wrong' : ''}`}>
      <span className="fx-label" id={id}>
        {label}
      </span>
      {editing ? (
        <div className="fx-edit">
          <textarea
            ref={box}
            aria-labelledby={id}
            autoFocus
            rows={Math.max(1, Math.ceil(text.length / 90))}
            maxLength={600}
            value={text}
            onChange={(e) => type(e.target.value.replace(/\n/g, ' '))}
            onSelect={(e) => setAt(e.currentTarget.selectionStart)}
            onBlur={() => setText(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
          {/* the box keeps the focus while something is chosen here */}
          <div className="fx-palette" role="group" aria-label="Beszúrható értékek" onMouseDown={(e) => e.preventDefault()}>
            <p className={`fx-state small ${problem ? 'error' : ''}`} role="status">
              {problem ?? (example === null ? 'Rendben.' : `Rendben. A próba lapjával${rolled ? ', közepes dobásnál' : ''}: ${shown}`)}
            </p>
            <div className="fx-tools">
              {TOOLS.map((t) => (
                <button key={t.text} type="button" tabIndex={-1} title={t.title} onClick={() => insert(t.text, t.back)}>
                  {t.text.replace(/\(.+\)$|\(\)$/, '(…)')}
                </button>
              ))}
            </div>
            {groups.map((g) => (
              <div key={g} className="fx-names">
                <span className="muted small">{g}</span>
                {offered
                  .filter((n) => n.group === g)
                  .map((n) => (
                    <button key={n.id} type="button" tabIndex={-1} className="fx-name" onClick={() => insert(`[${n.label}]`, 0, true)}>
                      {n.label}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <button type="button" className="fx-view" aria-labelledby={`${id} ${id}-v`} onClick={open}>
            <span id={`${id}-v`}>
              {pieces.map((p, i) => (
                <span key={i}>
                  {gapBefore(pieces, i) && ' '}
                  <span className={`fx-${p.kind}`}>{p.text}</span>
                </span>
              ))}
              {isRaw(value) && !pieces[0].text && <span className="muted">(üres)</span>}
            </span>
            {example !== null && (
              <span className="fx-example" title={`A próba lapjával${rolled ? ', közepes dobásnál' : ''}`}>
                {condition ? shown : `= ${shown}`}
              </span>
            )}
          </button>
          {problem && <p className="error small">{problem}</p>}
        </>
      )}
    </div>
  );
}
