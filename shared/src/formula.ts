// The formulas of a rule system described as data ("te_alap + max(0, ero - 10)"): parsed into a tree and evaluated here, never run as code.
// Numbers, names (letters, digits, _ and a dotted prefix: target.ve), + - * /, comparisons (1 / 0), and / or / not, and a few functions.

export class FormulaError extends Error {}

type Node =
  | { t: 'num'; v: number }
  | { t: 'id'; name: string }
  | { t: 'neg' | 'not'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'call'; fn: string; args: Node[] };

const FUNCS: Record<string, { min: number; max: number; run: (a: number[]) => number }> = {
  min: { min: 1, max: 10, run: (a) => Math.min(...a) },
  max: { min: 1, max: 10, run: (a) => Math.max(...a) },
  floor: { min: 1, max: 1, run: ([a]) => Math.floor(a) },
  ceil: { min: 1, max: 1, run: ([a]) => Math.ceil(a) },
  round: { min: 1, max: 1, run: ([a]) => Math.round(a) },
  abs: { min: 1, max: 1, run: ([a]) => Math.abs(a) },
  if: { min: 3, max: 3, run: ([c, a, b]) => (c ? a : b) },
};

export const FORMULA_MAX = 300;
const MAX_DEPTH = 40;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)|(>=|<=|==|!=|[-+*/(),<>]))/iy;
/** From the loosest to the tightest. */
const LEVELS: string[][] = [['or'], ['and'], ['>=', '<=', '==', '!=', '>', '<'], ['+', '-'], ['*', '/']];
const WORDS = new Set(['and', 'or', 'not']);

function tokenize(src: string): string[] {
  const out: string[] = [];
  const text = src.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) throw new FormulaError(`Érthetetlen jel a képletben: „${text.slice(at, at + 10).trim()}”`);
    out.push(m[1] ?? m[2]?.toLowerCase() ?? m[3]);
  }
  return out;
}

function parse(src: string): Node {
  if (!src.trim()) throw new FormulaError('Üres képlet.');
  if (src.length > FORMULA_MAX) throw new FormulaError(`A képlet legfeljebb ${FORMULA_MAX} karakter lehet.`);
  const toks = tokenize(src);
  let i = 0;
  let depth = 0;
  const expect = (s: string) => {
    if (toks[i] !== s) throw new FormulaError(`Hiányzó „${s}” a képletben: ${src}`);
    i += 1;
  };
  const unary = (): Node => {
    if (++depth > MAX_DEPTH) throw new FormulaError('Túl mélyen egymásba ágyazott képlet.');
    try {
      const tok = toks[i++];
      if (tok === undefined) throw new FormulaError(`Befejezetlen képlet: ${src}`);
      if (tok === '-') return { t: 'neg', a: unary() };
      if (tok === 'not') return { t: 'not', a: unary() };
      if (tok === '(') {
        const inner = level(0);
        expect(')');
        return inner;
      }
      if (/^\d/.test(tok)) return { t: 'num', v: Number(tok) };
      if (!/^[a-z_]/.test(tok) || WORDS.has(tok)) throw new FormulaError(`Váratlan „${tok}” a képletben: ${src}`);
      if (toks[i] !== '(') return { t: 'id', name: tok };
      const fn = Object.hasOwn(FUNCS, tok) ? FUNCS[tok] : undefined;
      if (!fn) throw new FormulaError(`Nincs ilyen függvény: ${tok}`);
      i += 1;
      const args = [level(0)];
      while (toks[i] === ',') {
        i += 1;
        args.push(level(0));
      }
      expect(')');
      if (args.length < fn.min || args.length > fn.max) throw new FormulaError(`A(z) ${tok} függvény nem ennyi értéket vár: ${src}`);
      return { t: 'call', fn: tok, args };
    } finally {
      depth -= 1;
    }
  };
  const level = (n: number): Node => {
    if (n === LEVELS.length) return unary();
    let a = level(n + 1);
    while (LEVELS[n].includes(toks[i])) {
      const op = toks[i++];
      a = { t: 'bin', op, a, b: level(n + 1) };
    }
    return a;
  };
  const tree = level(0);
  if (i < toks.length) throw new FormulaError(`Váratlan „${toks[i]}” a képletben: ${src}`);
  return tree;
}

function run(n: Node, get: (name: string) => number): number {
  switch (n.t) {
    case 'num':
      return n.v;
    case 'id':
      return get(n.name);
    case 'neg':
      return -run(n.a, get);
    case 'not':
      return run(n.a, get) ? 0 : 1;
    case 'call':
      return FUNCS[n.fn].run(n.args.map((a) => run(a, get)));
    case 'bin': {
      const a = run(n.a, get);
      const b = run(n.b, get);
      switch (n.op) {
        case '+':
          return a + b;
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return b === 0 ? 0 : a / b; // a table is never stopped by a division by zero
        case '>=':
          return +(a >= b);
        case '<=':
          return +(a <= b);
        case '>':
          return +(a > b);
        case '<':
          return +(a < b);
        case '==':
          return +(a === b);
        case '!=':
          return +(a !== b);
        case 'and':
          return +(!!a && !!b);
        default:
          return +(!!a || !!b);
      }
    }
  }
}

const cache = new Map<string, Node>();
function compiled(src: string): Node {
  let tree = cache.get(src);
  if (!tree) {
    tree = parse(src);
    if (cache.size > 2000) cache.clear();
    cache.set(src, tree);
  }
  return tree;
}

/** The names a formula reads; throws a FormulaError when it is not a formula. */
export function formulaNames(src: string): string[] {
  const out = new Set<string>();
  const walk = (n: Node): void => {
    if (n.t === 'id') out.add(n.name);
    else if (n.t === 'call') n.args.forEach(walk);
    else if (n.t === 'bin') {
      walk(n.a);
      walk(n.b);
    } else if (n.t !== 'num') walk(n.a);
  };
  walk(compiled(src));
  return [...out];
}

/** The value of a formula; a name that `scope` does not know counts as 0 (validateSystem has refused those beforehand). */
export function evalFormula(src: string, scope: Record<string, number>): number {
  const v = run(compiled(src), (name) => (Object.hasOwn(scope, name) ? scope[name] : 0));
  return Number.isFinite(v) ? v : 0;
}
