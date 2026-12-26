// What the DM's and the players' screens share: a button of a command card, the drawer with the panels, the turn order over the map.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { initiativeOrder, type RoomView } from '@rpg/shared';
import { IconPlate, type IconName, type Plate } from './icons';
import { TokenFace } from './Party';
import { SHOW_TOOL } from './showPanel';

/** One button of the command card. */
export function Command({
  icon,
  plate,
  name,
  title,
  on,
  badge,
  disabled,
  onClick,
}: {
  icon: IconName;
  plate: Plate;
  name: string;
  title?: string;
  on?: boolean;
  badge?: number | string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`command ${on ? 'on' : ''}`} aria-pressed={on} title={title ?? name} disabled={disabled} onClick={onClick}>
      <IconPlate name={icon} plate={plate} />
      <span className="command-name">{name}</span>
      {!!badge && (
        <span className="command-badge" aria-hidden>
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * A panel of the drawer. All of them stay mounted (what was typed in them is kept, and the action bar reaches the attack and the spell
 * panel whether they are open or not); a panel may have nothing to show for the selected creature, and says so to its button.
 */
function Tool({ open, onEmpty, onShow, children }: { open: boolean; onEmpty: (empty: boolean) => void; onShow: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef({ onEmpty, onShow });
  useEffect(() => {
    tell.current = { onEmpty, onShow };
  });
  useLayoutEffect(() => {
    const el = box.current!;
    const look = () => tell.current.onEmpty(!el.childElementCount);
    const show = () => tell.current.onShow();
    look();
    const watch = new MutationObserver(look);
    watch.observe(el, { childList: true });
    el.addEventListener(SHOW_TOOL, show);
    return () => {
      watch.disconnect();
      el.removeEventListener(SHOW_TOOL, show);
    };
  }, []);
  return (
    <div ref={box} className="tool" hidden={!open}>
      {children}
    </div>
  );
}

/** A panel of the drawer; `node` may have nothing to show for the creature it is about. */
export interface ToolPanel {
  id: string;
  name: string;
  node: ReactNode;
}

/** The drawer at the right edge of the map: one panel of `tools` at a time (`tool` is its id, null: closed). */
export function Drawer({
  tools,
  tool,
  setTool,
  empty,
  setEmpty,
  onShow = setTool,
}: {
  tools: ToolPanel[];
  tool: string | null;
  setTool: (id: string | null) => void;
  /** Which panels have nothing to show now. */
  empty: Record<string, boolean>;
  setEmpty: (change: (now: Record<string, boolean>) => Record<string, boolean>) => void;
  /** Something wants this panel in sight (see showPanel). */
  onShow?: (id: string) => void;
}) {
  const open = tools.find((t) => t.id === tool);
  return (
    <aside className="drawer" hidden={!open} aria-label={open?.name}>
      <button className="drawer-close" aria-label="Panel bezárása" title="Bezárás (Esc)" onClick={() => setTool(null)}>
        ✕
      </button>
      {tools.map((t) => (
        <Tool key={t.id} open={tool === t.id} onEmpty={(e) => setEmpty((m) => (!!m[t.id] === e ? m : { ...m, [t.id]: e }))} onShow={() => onShow(t.id)}>
          {t.node}
        </Tool>
      ))}
      {open && empty[open.id] && <p className="muted">Ennél a lénynél itt nincs mit mutatni.</p>}
    </aside>
  );
}

/** Is the keyboard busy: somebody is typing, or a window stands over the table. */
export const keysBusy = (e: KeyboardEvent): boolean =>
  !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]') || !!document.querySelector('.modal-back');

/** `run` for every key pressed at the table, not while typing nor behind a window. One listener, whatever `run` is in the latest render. */
export function useTableKey(run: (e: KeyboardEvent) => void): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => !keysBusy(e) && latest.current(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
}

/** Who comes in what order, over the map while a fight runs. */
export function TurnOrder({ view, selectedId, onSelect }: { view: RoomView; selectedId: string | null; onSelect: (id: string) => void }) {
  const { combat, tokens } = view.battle;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const center = () => {
      const now = el.querySelector<HTMLElement>('.turn');
      if (now) el.scrollLeft = now.offsetLeft - (el.clientWidth - now.offsetWidth) / 2;
    };
    center();
    const watch = new ResizeObserver(center); // also when a panel takes some of its place
    watch.observe(el);
    return () => watch.disconnect();
  }, [combat.turnTokenId, combat.active]);
  if (!combat.active) return null;
  return (
    <div className="turn-order">
      <span className="round-dial">
        <b>{combat.round}.</b> kör
      </span>
      <div className="turn-row" ref={row} role="list" aria-label="Kezdeményezési sorrend">
        {initiativeOrder([...tokens]).map((t) => (
          <div role="listitem" key={t.id}>
            <button
              className={`turn-face ${combat.turnTokenId === t.id ? 'turn' : ''} ${selectedId === t.id ? 'sel' : ''} ${t.hidden || t.down ? 'dim' : ''} ${t.kind}`}
              title={`${t.name}, kezdeményezés: ${t.initiative ?? '–'}${t.hidden ? ', rejtett' : ''}${t.down ? ', földön' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <TokenFace token={t} size={combat.turnTokenId === t.id ? 56 : 44} />
              <span className="ellipsis">{t.name}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
