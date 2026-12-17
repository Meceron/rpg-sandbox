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
