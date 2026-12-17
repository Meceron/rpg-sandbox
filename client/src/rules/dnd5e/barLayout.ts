// How a player arranged the action bar of a creature: the order and the hidden actions, kept in the browser.
export interface BarLayout {
  order: string[];
  hidden: string[];
}

const KEY = 'rpg:bar:';

export const readLayout = (who: string): BarLayout => {
  try {
    const l = JSON.parse(localStorage.getItem(KEY + who) ?? '{}') as Partial<BarLayout>;
    return { order: Array.isArray(l.order) ? l.order : [], hidden: Array.isArray(l.hidden) ? l.hidden : [] };
  } catch {
    return { order: [], hidden: [] };
  }
};

export const writeLayout = (who: string, layout: BarLayout): void => localStorage.setItem(KEY + who, JSON.stringify(layout));

/** The actions in the saved order (one the order does not know at the end), split into the shown and the hidden ones. */
export function arrangeBar<T extends { key: string }>(slots: T[], layout: BarLayout): { shown: T[]; hidden: T[] } {
  const at = (key: string) => {
    const i = layout.order.indexOf(key);
    return i < 0 ? layout.order.length : i;
  };
  const sorted = [...slots].sort((a, b) => at(a.key) - at(b.key));
  const hidden = new Set(layout.hidden);
  return { shown: sorted.filter((s) => !hidden.has(s.key)), hidden: sorted.filter((s) => hidden.has(s.key)) };
}

/** The order with `key` moved before `before` (to the end when null). */
export function moveSlot(keys: string[], key: string, before: string | null): string[] {
  const out = keys.filter((k) => k !== key);
  const at = before ? out.indexOf(before) : -1;
  out.splice(at < 0 ? out.length : at, 0, key);
  return out;
}

// ---------- the height of the bar: its slots, between 50 and 75 pixels, kept in the browser ----------

export const BAR_SIZE = { min: 50, max: 75, initial: 62 } as const;
const SIZE_KEY = 'rpg:bar-size';

/** A height in range (whole pixels); anything that is not a number is the initial one. */
export const clampBarSize = (n: number): number => (Number.isFinite(n) ? Math.max(BAR_SIZE.min, Math.min(BAR_SIZE.max, Math.round(n))) : BAR_SIZE.initial);

export const readBarSize = (): number => {
  const raw = localStorage.getItem(SIZE_KEY);
  return raw === null ? BAR_SIZE.initial : clampBarSize(Number(raw));
};

export const writeBarSize = (n: number): void => localStorage.setItem(SIZE_KEY, String(clampBarSize(n)));
