// The felt dice table over the map: one shared store, so the dice tray and the attack panel throw on the same table.
// The 3D engine (physics, WebGL) is loaded on the first throw; without it a throw is a plain random one.
import { useSyncExternalStore } from 'react';

export type Group = { sides: number; values: number[] };

/** The felt table (px, rim included). */
export const TABLE_SIZE = { width: 520, height: 300 } as const;
/** The title bar over the table, by which the whole window is moved. */
export const BAR_HEIGHT = 36;

/** The dice window: a title bar, the controls (which fold) and the felt table. It hangs by its bottom, so the controls open upwards. */
export interface TableState {
  open: boolean;
  /** The user opened it (or works in it): it stays until they close it. A throw from elsewhere folds away by itself. */
  pinned: boolean;
  /** The dice picker over the table is open. */
  controls: boolean;
  left: number;
  bottom: number;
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

let state: TableState = { open: false, pinned: false, controls: false, left: 0, bottom: 0, bubble: null };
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

// ---------- where the window is ----------

export interface Place {
  left: number;
  bottom: number;
}
type Viewport = { width: number; height: number };

const PLACE_KEY = 'rpg:diceTable';
const EDGE = 14; // the corner the dice button sits in
const BUTTON = 44 + 8; // the dice button and the room over it
const HEADER = 60;
/** The window with the controls folded. */
const FOLDED = BAR_HEIGHT + TABLE_SIZE.height;

/** A place that keeps a window of this height on the screen (and below the header). */
export function clampPlace({ left, bottom }: Place, view: Viewport, height = FOLDED): Place {
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));
  return { left: clamp(left, 8, view.width - TABLE_SIZE.width - 8), bottom: clamp(bottom, 8, view.height - height - HEADER) };
}

/** Where it opens unless it was moved: the bottom left corner, above the dice button; beside it when the screen is too low. */
export function defaultPlace(view: Viewport): Place {
  const fitsAbove = view.height - HEADER - FOLDED >= EDGE + BUTTON;
  return clampPlace(fitsAbove ? { left: EDGE, bottom: EDGE + BUTTON } : { left: EDGE + BUTTON, bottom: EDGE }, view);
}

const viewport = (): Viewport => ({ width: window.innerWidth, height: window.innerHeight });

/** Where the user put it (this browser remembers it), or the corner. */
function place(): Place {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null') as Place | null;
    if (p && Number.isFinite(p.left) && Number.isFinite(p.bottom)) return clampPlace(p, viewport());
  } catch {
    /* no storage, or rubbish in it */
  }
  return defaultPlace(viewport());
}

let held = false;

/** The label goes after `ms`; a table nobody asked for folds away two seconds later. */
function armTimers(ms: number): void {
  clearTimers();
  bubbleTimer = window.setTimeout(() => set({ bubble: null }), ms);
  if (!state.pinned) closeTimer = window.setTimeout(closeTable, ms + 2000);
}

/** The window stays from now on (and the label on it still goes away). */
function pin(patch: Partial<TableState>): void {
  clearTimers();
  set({ ...patch, pinned: true });
  if (state.bubble) armTimers(5000);
}

/** The dice button: opens the window with its controls, or closes the one it opened. */
export function toggleDiceWindow(): void {
  if (state.open && state.pinned) return closeTable();
  pin({ open: true, controls: true, ...(state.open ? {} : place()) });
}

export const toggleControls = (): void => pin({ controls: !state.controls });

/** The window grew (the controls opened): it slides down as far as it has to, to stay on the screen. */
export function fitTable(height: number): void {
  const fit = clampPlace(state, viewport(), height);
  if (fit.left !== state.left || fit.bottom !== state.bottom) set(fit);
}

/** The window is picked up: it does not fold away in the hand. */
export function holdTable(): void {
  held = true;
  clearTimers();
}

export function moveTable(to: Place, height: number): void {
  set(clampPlace(to, viewport(), height));
}

/** Put down where it is now; it stays there the next time too. */
export function dropTable(): void {
  held = false;
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify({ left: state.left, bottom: state.bottom }));
  } catch {
    /* no storage: for this visit only */
  }
  if (state.bubble) armTimers(5000);
}

/** Back to the corner. */
export function resetTablePlace(): void {
  try {
    localStorage.removeItem(PLACE_KEY);
  } catch {
    /* nothing was saved */
  }
  set(defaultPlace(viewport()));
}

export function closeTable(): void {
  clearTimers();
  set({ open: false, pinned: false, bubble: null });
  void getBox()
    .then((b) => b.clear())
    .catch(() => {});
}

/** Close a table that only showed up for a throw; a window the user opened stays. */
export function foldTable(): void {
  if (!state.pinned) closeTable();
}

/** A label on the table (the purpose and the result). */
export function showBubble(title: string, text: string, ms = 7000): void {
  clearTimers();
  set({ bubble: { title, text } });
  if (!held) armTimers(ms);
}

/**
 * Open the table and throw the dice on it; resolves with what each kind of die showed (in the order the dice were asked for).
 * `fallback` is true when the 3D engine did not work and the numbers are plain random ones.
 */
export async function throwDiceOnTable(spec: { sides: number; qty: number }[]): Promise<{ groups: Group[]; fallback: boolean }> {
  clearTimers();
  set({ bubble: null });
  if (!state.open) set({ open: true, controls: false, ...place() }); // a throw from elsewhere brings up the table alone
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
