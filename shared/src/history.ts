// The change history of a character: who changed its money, XP or ability scores, from what to what, and when. Written by the server only.
import { ABILITIES, ABILITY_NAMES, type Character } from './character';
import { COINS, coinText } from './money';

export const HISTORY_MAX = 200;

export interface HistoryEntry {
  t: number;
  /** "DM", or the name of the user who made the change. */
  by: string;
  dm?: boolean;
  /** "+1000 xp", "+6 gp", "Erő +1" */
  change: string;
  from: string;
  to: string;
}

type Tracked = Pick<Character, 'coins' | 'xp' | 'abilities'>;

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

export function diffCharacter(before: Tracked, after: Tracked): Pick<HistoryEntry, 'change' | 'from' | 'to'>[] {
  const out: Pick<HistoryEntry, 'change' | 'from' | 'to'>[] = [];
  const coins = COINS.map((k) => ({ k, d: (after.coins?.[k] ?? 0) - (before.coins?.[k] ?? 0) })).filter((x) => x.d);
  if (coins.length) out.push({ change: coins.map((x) => `${signed(x.d)} ${x.k}`).join(' '), from: coinText(before.coins), to: coinText(after.coins) });
  if (after.xp !== before.xp) out.push({ change: `${signed(after.xp - before.xp)} xp`, from: `${before.xp} xp`, to: `${after.xp} xp` });
  for (const a of ABILITIES) {
    const d = after.abilities[a] - before.abilities[a];
    if (d) out.push({ change: `${ABILITY_NAMES[a]} ${signed(d)}`, from: String(before.abilities[a]), to: String(after.abilities[a]) });
  }
  return out;
}

/** The character after a change, carrying the history of the one before it plus what has just changed. */
export function withHistory(before: Character, after: Character, by: { name: string; dm?: boolean }, t = Date.now()): Character {
  const added = diffCharacter(before, after).map((e) => ({ t, by: by.name, ...(by.dm ? { dm: true } : {}), ...e }));
  const history = [...(before.history ?? []), ...added].slice(-HISTORY_MAX);
  return history.length ? { ...after, history } : after;
}

/** "2026.05.04. 14.12" */
export function historyTime(t: number): string {
  const d = new Date(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}. ${two(d.getHours())}.${two(d.getMinutes())}`;
}

/** The DM's change is enough by itself; anybody else's shows where it started too. */
export const historyLine = (e: HistoryEntry): string => `${e.by}, ${e.change}${e.dm ? '' : ` (${e.from} → ${e.to})`}, ${historyTime(e.t)}`;
