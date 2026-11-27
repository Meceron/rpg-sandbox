// Dice expression parser: "d20+5", "2d6+1d4+3", "2d20kh1" (advantage), "2d20kl1" (disadvantage)

export interface RollPart {
  label: string;
  rolls: number[];
  kept: number[];
  sum: number;
}

export interface RollResult {
  expr: string;
  total: number;
  parts: RollPart[];
}

const TERM = /^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i;

export function rollDice(input: string, rng: () => number = Math.random): RollResult {
  const expr = input.replace(/\s+/g, '');
  if (!expr || expr.length > 60) throw new Error('Érvénytelen dobás');
  const tokens = expr.split(/(?=[+-])/); // keeps the sign on each term
  const parts: RollPart[] = [];
  let total = 0;
  let dice = 0;
  for (const raw of tokens) {
    const sign = raw.startsWith('-') ? -1 : 1;
    const body = raw.replace(/^[+-]/, '');
    if (!body) throw new Error('Érvénytelen dobás');
    const m = TERM.exec(body);
    if (m) {
      const count = m[1] === '' ? 1 : parseInt(m[1], 10);
      const sides = parseInt(m[2], 10);
      if (count < 1 || count > 100 || sides < 2 || sides > 1000) throw new Error('Érvénytelen kocka');
      dice += count;
      if (dice > 200) throw new Error('Túl sok kocka');
      const rolls = Array.from({ length: count }, () => 1 + Math.floor(rng() * sides));
      let kept = rolls;
      if (m[3]) {
        const n = parseInt(m[4], 10);
        const sorted = [...rolls].sort((a, b) => a - b);
        kept = m[3].toLowerCase() === 'kh' ? sorted.slice(-n) : sorted.slice(0, n);
      }
      const sum = kept.reduce((a, b) => a + b, 0);
      parts.push({ label: `${sign < 0 ? '-' : ''}${body}`, rolls, kept, sum: sign * sum });
      total += sign * sum;
    } else if (/^\d+$/.test(body)) {
      const n = parseInt(body, 10);
      parts.push({ label: `${sign < 0 ? '-' : '+'}${n}`, rolls: [], kept: [], sum: sign * n });
      total += sign * n;
    } else {
      throw new Error(`Érvénytelen tag: ${body}`);
    }
  }
  return { expr, total, parts };
}

export function formatRoll(r: RollResult): string {
  const detail = r.parts
    .map((p) => (p.rolls.length ? `${p.label} [${p.rolls.join(', ')}]` : p.label))
    .join(' ');
  return `${r.expr} → ${r.total}  (${detail})`;
}
