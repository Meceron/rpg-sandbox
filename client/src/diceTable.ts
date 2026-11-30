// The felt dice table over the map: one shared store, so the dice tray and the attack panel throw on the same table.
// The 3D engine (physics, WebGL) is loaded on the first throw; without it a throw is a plain random one.
import { useSyncExternalStore } from 'react';

export type Group = { sides: number; values: number[] };

/** The felt table (px, rim included). */
export const TABLE_SIZE = { width: 520, height: 300 } as const;

export interface TableState {
  open: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  bubble: { title: string; text: string } | null;
}

// ---------- the 3D dice ----------

interface DiceBoxLike {
  init(): Promise<unknown>;
  roll(notation: unknown): Promise<unknown>;
  clear(): void;
}

let boxPromise: Promise<DiceBoxLike> | null = null;

function getBox(): Promise<DiceBoxLike> {
  boxPromise ??= (async () => {
    const [{ default: DiceBox }] = await Promise.all([import('@3d-dice/dice-box'), import('@3d-dice/dice-box/dist/style.css')]);
    const box = new DiceBox({
      container: '#dice-stage',
      assetPath: '/assets/dice-box/',
      theme: 'default',
      themeColor: '#a8261c',
      scale: 6,
      offscreen: true,
      enableShadows: true,
    }) as DiceBoxLike;
    await box.init();
    return box;
  })().catch((e) => {
    boxPromise = null; // try again next time
    throw e;
  });
  return boxPromise;
}

const sidesOf = (v: unknown): number => Number(String(v).replace(/^d/i, ''));

/**
 * The dice-box result -> what each die showed, per kind of die. Several dice of one kind come as a group (with a `rolls` list),
 * a single die comes as the die itself ({ sides, value }).
 */
export function groupsFrom(results: unknown): Group[] {
  const out = new Map<number, number[]>();
  const add = (sides: number, value: unknown) => {
    let v = Number(value);
    if (sides === 100 && v === 0) v = 100; // the tens die shows 00
    out.set(sides, [...(out.get(sides) ?? []), v]);
  };
  type Die = { sides?: unknown; value?: unknown; rolls?: Die[] };
  for (const g of (Array.isArray(results) ? results : []) as Die[]) {
    const sides = sidesOf(g.sides);
    if (Array.isArray(g.rolls)) for (const r of g.rolls) add(r.sides !== undefined ? sidesOf(r.sides) : sides, r.value);
    else add(sides, g.value);
  }
  return [...out].map(([sides, values]) => ({ sides, values }));
}

/** No WebGL (or the engine did not start): a plain random throw, so the roll still works. */
const randomGroups = (spec: { sides: number; qty: number }[]): Group[] => {
  const out = new Map<number, number[]>();
  for (const s of spec) out.set(s.sides, [...(out.get(s.sides) ?? []), ...Array.from({ length: s.qty }, () => 1 + Math.floor(Math.random() * s.sides))]);
  return [...out].map(([sides, values]) => ({ sides, values }));
};

// ---------- the table's state ----------

let state: TableState = { open: false, left: 0, top: 0, ...TABLE_SIZE, bubble: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<TableState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
let bubbleTimer: number | undefined;
let closeTimer: number | undefined;

export const useDiceTable = (): TableState =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );

const clearTimers = () => {
  window.clearTimeout(bubbleTimer);
  window.clearTimeout(closeTimer);
};

/** The felt table opens over the middle of the map (the centre column of the room). */
function openTable(): void {
  const r = document.querySelector('.center-col')?.getBoundingClientRect();
  // a fixed size: the physics walls are measured once, when the engine starts
  const { width, height } = TABLE_SIZE;
  const left = Math.max(8, (r ? r.left + r.width / 2 : window.innerWidth / 2) - width / 2);
  const top = Math.max(60, (r ? r.top + r.height * 0.5 : window.innerHeight / 2) - height / 2);
  set({ open: true, left, top, width, height });
}

export function closeTable(): void {
  clearTimers();
  set({ open: false, bubble: null });
  void getBox()
    .then((b) => b.clear())
    .catch(() => {});
}

/** A label over the table (the purpose and the result); the table folds away by itself a little later. */
export function showBubble(title: string, text: string, ms = 7000): void {
  clearTimers();
  set({ bubble: { title, text } });
  bubbleTimer = window.setTimeout(() => set({ bubble: null }), ms);
  closeTimer = window.setTimeout(closeTable, ms + 2000);
}

/**
 * Open the table and throw the dice on it; resolves with what each kind of die showed (in the order the dice were asked for).
 * `fallback` is true when the 3D engine did not work and the numbers are plain random ones.
 */
export async function throwDiceOnTable(spec: { sides: number; qty: number }[]): Promise<{ groups: Group[]; fallback: boolean }> {
  clearTimers();
  set({ bubble: null });
  openTable();
  try {
    const box = await getBox();
    box.clear();
    const results = await box.roll(spec.map((s) => ({ qty: s.qty, sides: s.sides })));
    const groups = groupsFrom(results);
    if (!groups.length) throw new Error('no dice in the result: ' + JSON.stringify(results).slice(0, 200));
    return { groups, fallback: false };
  } catch (e) {
    console.warn('3D dice unavailable, using a plain random throw:', e);
    return { groups: randomGroups(spec), fallback: true };
  }
}
