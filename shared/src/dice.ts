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

// ---------- physical dice: the table's 3D dice report what they landed on ----------

/** The dice that can be thrown as 3D dice (d100 is the tens die: 10..100). */
export const PHYSICAL_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;

export interface DiceGroup {
  sides: number;
  /** What each die of the group showed. */
  values: number[];
}

export const DICE_ROLL_LIMITS = { groups: 8, dice: 30, purpose: 60, mod: 99 } as const;

export interface DiceRollSummary {
  total: number;
  /** "d20 [17, 4] ↑17 +5 -> 22"-like description of the throw (without the purpose). */
  text: string;
}

/**
 * Check a throw reported by the roller's dice and add it up. `keep` ('kh' / 'kl') keeps the highest / lowest die of the
 * FIRST group only (advantage / disadvantage on a pair of d20). Throws an Error with a message for the user when it is not a real throw.
 */
export function summarizeDiceRoll(dice: unknown, mod: unknown, keep?: unknown): DiceRollSummary {
  if (!Array.isArray(dice) || !dice.length || dice.length > DICE_ROLL_LIMITS.groups) throw new Error('Érvénytelen dobás');
  let count = 0;
  const groups: DiceGroup[] = dice.map((g: any) => {
    const sides = Number(g?.sides);
    if (!(PHYSICAL_SIDES as readonly number[]).includes(sides)) throw new Error('Ilyen kockával nem lehet dobni');
    const values = Array.isArray(g?.values) ? g.values.map(Number) : [];
    if (!values.length) throw new Error('Üres dobás');
    count += values.length;
    if (count > DICE_ROLL_LIMITS.dice) throw new Error('Túl sok kocka');
    for (const v of values) if (!Number.isInteger(v) || v < 1 || v > sides) throw new Error('Érvénytelen kockaérték');
    return { sides, values };
  });
  const m = Math.max(-DICE_ROLL_LIMITS.mod, Math.min(DICE_ROLL_LIMITS.mod, Math.round(Number(mod) || 0)));
  const mode = keep === 'kh' || keep === 'kl' ? keep : undefined;
  let total = m;
  const parts: string[] = [];
  groups.forEach((g, i) => {
    let kept = g.values;
    if (mode && i === 0 && g.values.length > 1) {
      const sorted = [...g.values].sort((a, b) => a - b);
      kept = mode === 'kh' ? [sorted[sorted.length - 1]] : [sorted[0]];
    }
    total += kept.reduce((a, b) => a + b, 0);
    parts.push(`${g.values.length > 1 ? g.values.length : ''}d${g.sides} [${g.values.join(', ')}]${kept !== g.values ? ` → ${kept[0]}` : ''}`);
  });
  const text = `${parts.join(' + ')}${m ? ` ${m > 0 ? '+' : '-'}${Math.abs(m)}` : ''} → ${total}`;
  return { total, text };
}
