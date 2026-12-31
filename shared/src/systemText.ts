// The formulas of a rule system as a person reads and writes them: the names of the sheet in brackets instead of ids ("[TÉ alap] +
// legnagyobb(0; [Erő] − 10)"), Hungarian words for the functions, a decimal comma. The rules editor shows and takes this form; what is stored
// is the formula of formula.ts.
import { FormulaError, formulaNames } from './formula';
import type { SystemDef } from './system';

/** A value a formula may read, with what it is called for people. */
export interface FormulaName {
  id: string;
  label: string;
  group: string;
}

/** Where a formula stands: it says which values are known there. */
export type FormulaPlace =
  | { at: 'derived'; index: number }
  | { at: 'sheet' } // tracks, initiative, movement
  | { at: 'mine' } // an action's bonus, range, number in a turn
  | { at: 'theirs' } // what the action is rolled against: the target's own numbers
  | { at: 'value'; action: number; index: number }
  | { at: 'outcome'; action: number };

const TARGET = 'A célpont értékei';

/** The values known at a place, in the order they are offered; no two of them have the same label. */
export function namesAt(def: SystemDef, place: FormulaPlace): FormulaName[] {
  const theirs = place.at === 'theirs';
  const whose = (label: string) => (theirs ? `Célpont: ${label}` : label);
  const fields = def.fields.filter((f) => f.type === 'number').map((f) => ({ id: f.id, label: whose(f.name), group: f.group }));
  const columns = new Map<string, FormulaName>();
  for (const l of def.lists)
    for (const c of l.columns)
      if (c.type === 'number' && !columns.has(c.id))
        columns.set(c.id, { id: `item.${c.id}`, label: whose(`${l.name}: ${c.name}`), group: 'Ami a kezében van' });
  const counted = def.derived
    .slice(0, place.at === 'derived' ? place.index : undefined)
    .map((d) => ({ id: d.id, label: whose(d.name), group: 'Számolt értékek' }));
  const own = [...counted, ...fields, ...columns.values()];
  const out: FormulaName[] = [];
  if (place.at === 'value' || place.at === 'outcome') {
    const action = def.actions[place.action];
    const values = action?.values.slice(0, place.at === 'value' ? place.index : undefined) ?? [];
    out.push(
      { id: 'margin', label: 'Különbség', group: 'A dobás' },
      { id: 'roll', label: 'Dobott szám', group: 'A dobás' },
      ...(action?.damage !== undefined ? [{ id: 'damage', label: 'Sebzésdobás', group: 'A dobás' }] : []),
      ...values.map((v) => ({ id: v.id, label: v.name, group: 'A dobás' })),
      { id: 'mod', label: 'Helyzeti módosító', group: 'A dobás' },
      ...[...counted, ...fields].map((n) => ({ id: `target.${n.id}`, label: `Célpont: ${n.label}`, group: TARGET })),
    );
  } else if (place.at === 'mine') out.push({ id: 'mod', label: 'Helyzeti módosító', group: 'A dobás' });
  out.push(...own);
  const seen = new Set<string>();
  return out.map((n) => {
    const plain = n.label.replace(/\[/g, '(').replace(/\]/g, ')');
    let label = plain;
    for (let k = 2; seen.has(label.toLowerCase()); k++) label = `${plain} #${k}`;
    seen.add(label.toLowerCase());
    return { ...n, label };
  });
}

/** The functions as they are called in the editor. */
export const FORMULA_WORDS: Record<string, string> = {
  max: 'legnagyobb',
  min: 'legkisebb',
  if: 'ha',
  floor: 'lefelé',
  ceil: 'felfelé',
  round: 'kerekítve',
  abs: 'abszolút',
  and: 'és',
  or: 'vagy',
  not: 'nem',
};
const WORD_IDS = new Map(Object.entries(FORMULA_WORDS).flatMap(([id, word]) => [[word, id] as const, [id, id] as const]));
const JOINERS = new Set(['and', 'or', 'not']);
const SIGNS: Record<string, string> = { '*': '×', '/': '÷', '-': '−', '>=': '≥', '<=': '≤', '!=': '≠', '==': '=', ',': ';' };
const SIGN_IDS: Record<string, string> = { ...Object.fromEntries(Object.entries(SIGNS).map(([id, sign]) => [sign, id])), ':': '/' };

/** A text that is no formula (yet) is kept as it was typed, behind this mark: it cannot be saved, but it is not lost either. */
const RAW = '~';
export const isRaw = (src: string): boolean => src.startsWith(RAW);

export interface FormulaPiece {
  /** `lost`: a value that is not there (deleted, or not known at this place). */
  kind: 'name' | 'lost' | 'number' | 'word' | 'sign' | 'raw';
  text: string;
}

const PIECE = /\s*(?:(\d+(?:\.\d+)?)|([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)|(>=|<=|==|!=|[-+*/(),<>]))/iy;

/** Is the next thing after `at` an opening bracket? */
function opensCall(text: string, at: number): boolean {
  while (at < text.length && text[at].trim() === '') at++;
  return text[at] === '(';
}

/** A stored formula cut into what the editor draws. */
export function formulaPieces(src: string, names: FormulaName[]): FormulaPiece[] {
  if (isRaw(src)) return [{ kind: 'raw', text: src.slice(RAW.length) }];
  const text = src.trim();
  const out: FormulaPiece[] = [];
  PIECE.lastIndex = 0;
  while (PIECE.lastIndex < text.length) {
    const m = PIECE.exec(text);
    if (!m) return [{ kind: 'raw', text }];
    if (m[1]) out.push({ kind: 'number', text: m[1].replace('.', ',') });
    else if (m[3]) out.push({ kind: 'sign', text: SIGNS[m[3]] ?? m[3] });
    else {
      const id = m[2].toLowerCase();
      if (JOINERS.has(id) || (Object.hasOwn(FORMULA_WORDS, id) && opensCall(text, PIECE.lastIndex))) out.push({ kind: 'word', text: FORMULA_WORDS[id] });
      else {
        const name = names.find((n) => n.id === id);
        out.push(name ? { kind: 'name', text: name.label } : { kind: 'lost', text: id });
      }
    }
  }
  return out;
}

/** Is there a gap between two neighbouring pieces? (A sign at the beginning of a value belongs to it: "−2".) */
export function gapBefore(pieces: FormulaPiece[], i: number): boolean {
  if (i === 0) return false;
  const [now, last] = [pieces[i], pieces[i - 1]];
  if (now.text === ')' || now.text === ';' || last.text === '(') return false;
  if (now.text === '(')
    return last.kind === 'sign' ? !isSignOfValue(pieces, i - 1) : [FORMULA_WORDS.and, FORMULA_WORDS.or, FORMULA_WORDS.not].includes(last.text);
  return !isSignOfValue(pieces, i - 1);
}
function isSignOfValue(pieces: FormulaPiece[], i: number): boolean {
  if (pieces[i].kind !== 'sign' || pieces[i].text !== SIGNS['-']) return false;
  const last = pieces[i - 1];
  return !last || last.kind === 'word' || (last.kind === 'sign' && last.text !== ')');
}

/** A stored formula as the editor's text box shows it. */
export function formulaToText(src: string, names: FormulaName[]): string {
  const pieces = formulaPieces(src, names);
  return pieces.map((p, i) => (gapBefore(pieces, i) ? ' ' : '') + (p.kind === 'name' ? `[${p.text}]` : p.kind === 'lost' ? `[?${p.text}]` : p.text)).join('');
}

const TYPED = /\s*(?:(\d+(?:[.,]\d+)?)|\[([^[\]]*)\]|([\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)|(>=|<=|==|!=|[-+*/(),<>;=×÷−≥≤≠:]))/uy;

/** What was typed as a formula to store; throws a FormulaError that says what is wrong with it. */
export function textToFormula(text: string, names: FormulaName[]): string {
  const src = text.trim();
  if (!src) throw new FormulaError('Üres képlet.');
  const byLabel = (label: string) => names.find((n) => n.label.toLowerCase() === label.trim().toLowerCase())?.id;
  const out: string[] = [];
  TYPED.lastIndex = 0;
  while (TYPED.lastIndex < src.length) {
    const at = TYPED.lastIndex;
    const m = TYPED.exec(src);
    if (!m) throw new FormulaError(`Érthetetlen jel: „${src.slice(at, at + 10).trim()}”`);
    if (m[1]) out.push(m[1].replace(',', '.'));
    else if (m[4]) out.push(SIGN_IDS[m[4]] ?? m[4]);
    else if (m[2] !== undefined) {
      const id = byLabel(m[2]) ?? (/^\?[a-z0-9_.]+$/.test(m[2]) ? m[2].slice(1) : undefined);
      if (!id) throw new FormulaError(`Nincs ilyen érték: ${m[2] || '[]'}`);
      out.push(id);
    } else {
      const word = m[3].toLowerCase();
      const known = WORD_IDS.get(word);
      const id = known && (JOINERS.has(known) || opensCall(src, TYPED.lastIndex)) ? known : (byLabel(m[3]) ?? names.find((n) => n.id === word)?.id);
      if (!id) throw new FormulaError(`Nincs ilyen érték: ${m[3]}. Válaszd ki a listából.`);
      out.push(id);
    }
  }
  const formula = out
    .join(' ')
    .replace(/ ,/g, ',')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .replace(/\b(min|max|if|floor|ceil|round|abs) \(/g, '$1(');
  formulaNames(formula); // is it a formula at all?
  return formula;
}

/** What is typed, stored: the formula, or (while it is not one) the text itself behind a mark. */
export function storeFormula(text: string, names: FormulaName[]): string {
  try {
    return textToFormula(text, names);
  } catch {
    return RAW + text;
  }
}

/** What is wrong with a stored formula at its place; null = nothing. */
export function formulaProblem(src: string, names: FormulaName[]): string | null {
  try {
    if (isRaw(src)) {
      textToFormula(src.slice(RAW.length), names);
      return 'Kattints a képletbe, és hagyd jóvá.'; // it was wrong when it was typed, and what it names has come back since
    }
    const known = new Set(names.map((n) => n.id));
    const lost = formulaNames(src).filter((n) => !known.has(n));
    return lost.length ? `Olyan értéket használ, ami itt nincs meg (törölted, vagy csak később számolódik ki): ${lost.join(', ')}` : null;
  } catch (e) {
    if (e instanceof FormulaError) return e.message;
    throw e;
  }
}
