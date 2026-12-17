import { useEffect, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';

// The two columns of the adventure screen and the strip under the map: the boxes can be dragged by their title lines, up and down, from one
// side to the other and down to the strip.
// The arrangement is the browser's (localStorage), one for every adventure.
export type Side = 'left' | 'right' | 'bottom';
export interface DockItem {
  id: string;
  /** Where it stands until somebody moves it. */
  side: Side;
  node: ReactNode;
}
export type DockLayout = Record<Side, string[]>;

const KEY = 'rpg:dock';
const TYPE = 'text/x-rpg-panel';

/**
 * The columns for the boxes there are now: the saved order, a box the saved order does not know at the end of its own side, and the
 * saved names of boxes that are not here (a DM tool at a player's screen) kept out of sight.
 */
export function arrange(items: Pick<DockItem, 'id' | 'side'>[], saved: Partial<DockLayout>): DockLayout {
  const out: DockLayout = { left: [...(saved.left ?? [])], right: [...(saved.right ?? [])], bottom: [...(saved.bottom ?? [])] };
  const known = new Set([...out.left, ...out.right, ...out.bottom]);
  for (const item of items) if (!known.has(item.id)) out[item.side].push(item.id);
  return out;
}

/** The box `id` put into `side`, before `before` (at the end when there is none). */
export function moveBox(layout: DockLayout, id: string, side: Side, before: string | null): DockLayout {
  const without = (s: Side) => layout[s].filter((x) => x !== id);
  const out: DockLayout = { left: without('left'), right: without('right'), bottom: without('bottom') };
  const at = before ? out[side].indexOf(before) : -1;
  out[side].splice(at < 0 ? out[side].length : at, 0, id);
  return out;
}

const read = (): Partial<DockLayout> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DockLayout>;
  } catch {
    return {};
  }
};

// The widths of the two columns in pixels, the browser's own like the arrangement.
type Column = 'left' | 'right';
type Widths = Record<Column, number>;
const WKEY = 'rpg:dock-w';
const DEFAULT_W: Widths = { left: 230, right: 360 };
const MIN_W = 180;
const MIN_MAP = 320;

/** A column's width kept between the minimum and what leaves the map its own minimum next to the other column. */
export function clampWidth(want: number, total: number, other: number): number {
  const max = Math.max(MIN_W, total - other - MIN_MAP);
  return Math.round(Math.min(max, Math.max(MIN_W, want)));
}

const readWidths = (): Widths => {
  try {
    const w = JSON.parse(localStorage.getItem(WKEY) ?? '{}') as Partial<Widths>;
    const ok = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= MIN_W && v <= 1200 ? v : d);
    return { left: ok(w.left, DEFAULT_W.left), right: ok(w.right, DEFAULT_W.right) };
  } catch {
    return DEFAULT_W;
  }
};

/** The columns around the middle of the screen. `children` is the middle (the map); the strip of boxes lies under it. */
export function Dock({
  items,
  children,
  onRef,
  onLeft,
}: {
  items: DockItem[];
  children: ReactNode;
  onRef: (el: HTMLElement | null) => void;
  /** Told whether the left column holds a box (the dice button stands in the action bar when it does not). */
  onLeft?: (has: boolean) => void;
}) {
  const [saved, setSaved] = useState<Partial<DockLayout>>(read);
  const [dragging, setDragging] = useState(false);
  const layout = arrange(items, saved);
  const byId = new Map(items.map((i) => [i.id, i]));

  const drop = (e: DragEvent, side: Side) => {
    const id = e.dataTransfer.getData(TYPE);
    if (!id) return;
    e.preventDefault();
    setDragging(false);
    // over a box: before it in its upper half, after it in the lower one
    const target = e.target as HTMLElement;
    const over = target.closest<HTMLElement>('[data-dock]')?.dataset.dock;
    const box = target.closest('.panel')?.getBoundingClientRect();
    let before: string | null = null;
    if (over && over !== id) {
      const shown = layout[side].filter((x) => byId.has(x));
      // the strip's boxes stand side by side
      const past = box && (side === 'bottom' ? e.clientX > box.left + box.width / 2 : e.clientY > box.top + box.height / 2);
      before = past ? (shown[shown.indexOf(over) + 1] ?? null) : over;
    } else if (over === id) return;
    const next = moveBox(layout, id, side, before);
    setSaved(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };

  const column = (side: Side) => (
    <aside
      className={`${side === 'left' ? 'partybar' : side === 'right' ? 'sidebar' : 'footbar'} ${dragging ? 'dropping' : ''}`}
      aria-label={side === 'bottom' ? 'A térkép alatti sáv' : undefined}
      onDragOver={(e) => e.dataTransfer.types.includes(TYPE) && e.preventDefault()}
      onDrop={(e) => drop(e, side)}
    >
      {layout[side]
        .map((id) => byId.get(id))
        .filter((i): i is DockItem => !!i)
        .map((i) => (
          <div
            key={i.id}
            className="dock-item"
            data-dock={i.id}
            onDragStart={(e) => {
              e.dataTransfer.setData(TYPE, i.id);
              e.dataTransfer.effectAllowed = 'move';
              // the empty column appears as a place to drop; not during dragstart itself, which a changing page cancels
              setTimeout(() => setDragging(true));
            }}
            onDragEnd={() => setDragging(false)}
          >
            {i.node}
          </div>
        ))}
    </aside>
  );

  const hasLeft = layout.left.some((id) => byId.has(id));
  const left = dragging || hasLeft;
  useEffect(() => onLeft?.(hasLeft), [hasLeft, onLeft]);
  const [widths, setWidths] = useState<Widths>(readWidths);
  const style = { '--dock-left': `${widths.left}px`, '--dock-right': `${widths.right}px` } as CSSProperties;

  /** The handle at the inner edge of a column: dragging it sets the column's width, the map takes the rest. */
  const handle = (side: Column) => (
    <div
      className={`dock-resizer ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? 'A bal oldalsáv szélessége' : 'A jobb oldalsáv szélessége'}
      tabIndex={0}
      title="Húzással átméretezhető (dupla kattintás: alaphelyzet)"
      onPointerDown={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const box = el.parentElement!.getBoundingClientRect();
        const other = side === 'left' ? widths.right : widths.left;
        let last = widths;
        const move = (ev: PointerEvent) => {
          const raw = side === 'left' ? ev.clientX - box.left : box.right - ev.clientX;
          last = { ...last, [side]: clampWidth(raw, box.width, other) };
          setWidths(last);
        };
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
          localStorage.setItem(WKEY, JSON.stringify(last));
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => {
        const next = { ...widths, [side]: DEFAULT_W[side] };
        setWidths(next);
        localStorage.setItem(WKEY, JSON.stringify(next));
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        // the arrow points where the edge moves: the left column grows to the right, the right one to the left
        const grow = (e.key === 'ArrowRight') === (side === 'left') ? 20 : -20;
        const box = e.currentTarget.parentElement!.getBoundingClientRect();
        const next = { ...widths, [side]: clampWidth(widths[side] + grow, box.width, side === 'left' ? widths.right : widths.left) };
        setWidths(next);
        localStorage.setItem(WKEY, JSON.stringify(next));
      }}
    />
  );

  return (
    <main ref={onRef} className={`layout ${left ? 'has-party' : ''}`} style={style}>
      {left && column('left')}
      <div className="dock-middle">
        {children}
        {(dragging || layout.bottom.some((id) => byId.has(id))) && column('bottom')}
      </div>
      {column('right')}
      {left && handle('left')}
      {handle('right')}
    </main>
  );
}
