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

// ---------- where the table is ----------

export interface Place {
  left: number;
  top: number;
}
type Viewport = { width: number; height: number };

const PLACE_KEY = 'rpg:diceTable';
const EDGE = 14; // the corner the dice button sits in
const GAP = 16; // room for the grip that sticks out of the rim
const HEADER = 60;

/** A place that keeps the whole table on the screen (and below the header). */
export function clampPlace({ left, top }: Place, view: Viewport): Place {
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));
  return { left: clamp(left, 8, view.width - TABLE_SIZE.width - 8), top: clamp(top, HEADER, view.height - TABLE_SIZE.height - 8) };
}

/** Where the table opens unless it was moved: the bottom left corner, above the dice controls; beside them when the screen is too low. */
export function defaultPlace(controls: { top: number; right: number } | null, view: Viewport): Place {
  const above = (controls ? controls.top - GAP : view.height - EDGE) - TABLE_SIZE.height;
  if (above >= HEADER) return clampPlace({ left: EDGE, top: above }, view);
  return clampPlace({ left: controls ? controls.right + GAP : EDGE, top: view.height - TABLE_SIZE.height - EDGE }, view);
}

const viewport = (): Viewport => ({ width: window.innerWidth, height: window.innerHeight });
const homePlace = (): Place => defaultPlace(document.querySelector('.dice-dock')?.getBoundingClientRect() ?? null, viewport());

/** Where the user put the table (this browser remembers it), or null. */
function savedPlace(): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null') as Place | null;
    return p && Number.isFinite(p.left) && Number.isFinite(p.top) ? p : null;
  } catch {
    return null;
  }
}

function openTable(): void {
  const saved = savedPlace();
  set({ open: true, ...(saved ? clampPlace(saved, viewport()) : homePlace()) });
}

let held = false;

/** The table is picked up: it does not fold away in the hand. */
export function holdTable(): void {
  held = true;
  clearTimers();
}

export function moveTable(place: Place): void {
  set(clampPlace(place, viewport()));
}

/** Put down where it is now; it stays there the next time too. */
export function dropTable(): void {
  held = false;
  try {
    localStorage.setItem(PLACE_KEY, JSON.stringify({ left: state.left, top: state.top }));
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
  set(homePlace());
}

export function closeTable(): void {
  clearTimers();
  set({ open: false, bubble: null });
  void getBox()
    .then((b) => b.clear())
    .catch(() => {});
}

/** The label goes after `ms`, the table two seconds later. */
function armTimers(ms: number): void {
  clearTimers();
  bubbleTimer = window.setTimeout(() => set({ bubble: null }), ms);
  closeTimer = window.setTimeout(closeTable, ms + 2000);
}

/** A label over the table (the purpose and the result); the table folds away by itself a little later. */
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
