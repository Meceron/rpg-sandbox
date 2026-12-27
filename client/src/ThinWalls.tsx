import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { THIN_KINDS, THIN_NAMES, gridBox, isThinDoor, type BattleView, type ClientMsg, type ThinWall } from '@rpg/shared';
import { setWallTool, useWallTool } from './wallTool';

type Send = (m: ClientMsg) => void;
interface Point {
  x: number;
  y: number;
}

/** A new piece snaps to the end of another one this near (unit geometry), so the corners close. */
const SNAP = 0.3;

/** The thin walls and doors of the map (inside its svg), and the DM's tool for them. `size` = the corner radius of a hex on the map. */
export function ThinWalls({ battle, isDm, size, send }: { battle: BattleView; isDm: boolean; size: number; send: Send }) {
  const chosen = useWallTool();
  const tool = isDm ? chosen : null;
  const g = useRef<SVGGElement>(null);
  const [draft, setDraft] = useState<{ from: Point; to: Point } | null>(null);
  const walls = battle.walls ?? [];
  useEffect(() => () => setWallTool(null), []); // leaving the table puts the tool down

  const at = (e: PointerEvent): Point | null => {
    const m = g.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x / size, y: p.y / size };
  };
  const snapped = (p: Point): Point => {
    let best = p;
    let near = SNAP;
    for (const w of walls)
      for (const end of [
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
      ]) {
        const d = Math.hypot(end.x - p.x, end.y - p.y);
        if (d < near) [best, near] = [end, d];
      }
    return best;
  };
  const line = (w: Pick<ThinWall, 'x1' | 'y1' | 'x2' | 'y2'>) => ({ x1: w.x1 * size, y1: w.y1 * size, x2: w.x2 * size, y2: w.y2 * size });
  const box = gridBox(battle.cols, battle.rows);

  return (
    <g ref={g} className="thin-walls">
      {walls.map((w) => (
        <line key={w.id} {...line(w)} className={`thin ${w.kind}`} pointerEvents="none" />
      ))}
      {!tool &&
        walls
          .filter((w) => isThinDoor(w.kind))
          .map((w) => (
            // a wide, unseen line over the door: the door itself is too thin to hit
            <line
              key={w.id}
              {...line(w)}
              className="thin-hit"
              data-door={w.kind}
              onPointerDown={(e) => e.button === 2 && e.stopPropagation()} // else the map takes the pointer, and the right click with it
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                send({ type: 'toggleThinDoor', id: w.id, ...(isDm && e.shiftKey ? { lock: true } : {}) });
              }}
            >
              <title>{`${THIN_NAMES[w.kind]} – jobb klikk: nyit vagy csuk${isDm ? ', Shift + jobb klikk: retesz' : ''}`}</title>
            </line>
          ))}
      {tool && (
        <rect
          className="thin-board"
          x={box.minX * size}
          y={box.minY * size}
          width={box.width * size}
          height={box.height * size}
          onPointerDown={(e) => {
            if (e.button !== 0) return; // the other buttons still move the map
            e.stopPropagation();
            if (tool === 'erase') return;
            const p = at(e);
            if (!p) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDraft({ from: snapped(p), to: p });
          }}
          onPointerMove={(e) => {
            if (!draft) return;
            e.stopPropagation();
            const p = at(e);
            if (p) setDraft({ ...draft, to: snapped(p) });
          }}
          onPointerUp={(e) => {
            if (!draft || tool === 'erase') return;
            e.stopPropagation();
            setDraft(null);
            const { from, to } = draft;
            if (Math.hypot(to.x - from.x, to.y - from.y) < 0.2) return;
            send({ type: 'editWalls', add: [{ x1: from.x, y1: from.y, x2: to.x, y2: to.y, kind: tool }] });
          }}
          onPointerCancel={() => setDraft(null)}
        />
      )}
      {tool === 'erase' &&
        walls.map((w) => (
          <line
            key={w.id}
            {...line(w)}
            className="thin-hit erase"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              send({ type: 'editWalls', remove: [w.id] });
            }}
          />
        ))}
      {draft && tool && tool !== 'erase' && (
        <line {...line({ x1: draft.from.x, y1: draft.from.y, x2: draft.to.x, y2: draft.to.y })} className={`thin draft ${tool}`} pointerEvents="none" />
      )}
    </g>
  );
}

/** DM panel: the tool for the thin walls. `onStart`: another tool on the map (the brush) goes down. */
export function ThinWallTools({ onStart }: { onStart: () => void }) {
  const tool = useWallTool();
  const pick = (t: typeof tool) => {
    if (t) onStart();
    setWallTool(t);
  };
  return (
    <section className="panel thin-tools">
      <h3>Vékony falak</h3>
      <div className="chips">
        <button className={`chip ${tool === null ? 'on' : ''}`} onClick={() => pick(null)}>
          ✋ Nincs
        </button>
        {THIN_KINDS.filter((k) => k !== 'opendoor').map((k) => (
          <button key={k} className={`chip ${tool === k ? 'on' : ''}`} onClick={() => pick(k)}>
            {THIN_NAMES[k]}
          </button>
        ))}
        <button className={`chip ${tool === 'erase' ? 'on' : ''}`} onClick={() => pick('erase')}>
          🧽 Törlés
        </button>
      </div>
      <p className="muted small">
        {tool === 'erase'
          ? 'Kattints egy falra vagy ajtóra a térképen, és eltűnik.'
          : 'A mezők közé kerülnek, így nem foglalnak helyet: húzz egy vonalat a térképen. A végük a közeli falhoz igazodik. Ajtó: jobb klikk nyitja és csukja, Shift + jobb klikk reteszeli.'}
      </p>
    </section>
  );
}
