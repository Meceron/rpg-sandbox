import { useState, type DragEvent, type ReactNode } from 'react';

// The two columns of the adventure screen: the boxes can be dragged by their title lines, up and down and from one side to the other.
// The arrangement is the browser's (localStorage), one for every adventure.
export type Side = 'left' | 'right';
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
  const out: DockLayout = { left: [...(saved.left ?? [])], right: [...(saved.right ?? [])] };
  const known = new Set([...out.left, ...out.right]);
  for (const item of items) if (!known.has(item.id)) out[item.side].push(item.id);
  return out;
}

/** The box `id` put into `side`, before `before` (at the end when there is none). */
export function moveBox(layout: DockLayout, id: string, side: Side, before: string | null): DockLayout {
  const out: DockLayout = { left: layout.left.filter((x) => x !== id), right: layout.right.filter((x) => x !== id) };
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

/** The columns around the middle of the screen. `children` is the middle (the map). */
export function Dock({ items, children, onRef }: { items: DockItem[]; children: ReactNode; onRef: (el: HTMLElement | null) => void }) {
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
      before = box && e.clientY > box.top + box.height / 2 ? (shown[shown.indexOf(over) + 1] ?? null) : over;
    } else if (over === id) return;
    const next = moveBox(layout, id, side, before);
    setSaved(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };

  const column = (side: Side) => (
    <aside
      className={`${side === 'left' ? 'partybar' : 'sidebar'} ${dragging ? 'dropping' : ''}`}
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

  const left = dragging || layout.left.some((id) => byId.has(id));
  return (
    <main ref={onRef} className={`layout ${left ? 'has-party' : ''}`}>
      {left && column('left')}
      {children}
      {column('right')}
    </main>
  );
}
