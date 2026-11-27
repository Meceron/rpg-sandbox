import { useRef, useState } from 'react';
import { PIN_KINDS, atlasImageUrl, type ClientMsg, type RoomView } from '@rpg/shared';
import type { Session } from './api';

type Send = (m: ClientMsg) => void;

/** Where the party is in the atlas: the way down from the top (Azeroth > Kalimdor > ...) and, for the DM, where to go next. */
export function LocationBar({ view, send }: { view: RoomView; send: Send }) {
  const isDm = view.you.role === 'dm';
  const { path, location, maps } = view.atlas;
  if (!isDm && !location) return null;
  const parent = location?.parentId ?? null;
  return (
    <div className="location-bar">
      <span className="muted small">📍</span>
      {path.length === 0 && <span className="muted small">nincs hely kijelölve</span>}
      {path.map((m, i) => (
        <span key={m.id} className="crumb">
          {i > 0 && <span className="muted"> › </span>}
          {isDm && i < path.length - 1 ? (
            <button className="btn-link" onClick={() => send({ type: 'travel', mapId: m.id })}>
              {m.name}
            </button>
          ) : (
            <b>{m.name}</b>
          )}
        </span>
      ))}
      <span className="grow" />
      {isDm && (
        <>
          {parent && (
            <button onClick={() => send({ type: 'travel', mapId: parent })} title="Vissza a nagyobb térképre">
              ⬆ Fel
            </button>
          )}
          <select
            value=""
            onChange={(e) => e.target.value && send({ type: 'travel', mapId: e.target.value === '-' ? null : e.target.value })}
            title="Hová menjen a csapat?"
          >
            <option value="">Utazás…</option>
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.kind === 'battle' ? '⬡ ' : '🗺 '}
                {m.name}
              </option>
            ))}
            <option value="-">— (nincs hely: sima hexa pálya)</option>
          </select>
          {location?.id && view.atlas.maps.find((m) => m.id === location.id)?.kind === 'battle' && (
            <button
              title="A dungeon elölről: friss köd, a régi ellenségek eltűnnek, a csapat a bejáratnál"
              onClick={() => confirm('A dungeon elölről indul (köd, ellenségek, helyzet). Folytatod?') && send({ type: 'travel', mapId: location.id, fresh: true })}
            >
              ↺ Elölről
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** A free adventuring map: the big picture with its pins and the party marker (no hex grid, no fog). */
export function FreeMap({ view, send, session }: { view: RoomView; send: Send; session: Session }) {
  const isDm = view.you.role === 'dm';
  const loc = view.atlas.location!;
  const [pinId, setPinId] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const mark = view.atlas.marks[loc.id];
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const shown = drag ?? mark ?? null;
  const pin = loc.pins.find((p) => p.id === pinId) ?? null;

  const fraction = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  return (
    <div className="free-map">
      <div className="free-scroll">
        <div
          ref={box}
          className="free-canvas"
          onPointerMove={(e) => dragging.current && setDrag(fraction(e))}
          onPointerUp={(e) => {
            if (!dragging.current) return;
            dragging.current = false;
            const at = fraction(e);
            setDrag(null);
            send({ type: 'moveMarker', mapId: loc.id, ...at });
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget.querySelector('img')) setPinId(null);
          }}
        >
          {loc.image ? <img src={atlasImageUrl(session.code, loc.id, loc.image, session.token)} alt={loc.name} draggable={false} /> : <div className="free-empty muted">Ehhez a térképhez nincs kép.</div>}
          {/* the marker lies under the pins, so a pin can always be clicked */}
          <span
            className="party-marker"
            style={{ left: `${(shown?.x ?? 0.5) * 100}%`, top: `${(shown?.y ?? 0.5) * 100}%`, opacity: shown ? 1 : 0.45 }}
            title="A csapat – húzd a helyére"
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              dragging.current = true;
              setDrag(shown ?? { x: 0.5, y: 0.5 });
            }}
          >
            🧭
          </span>
          {loc.pins.map((p) => (
            <span
              key={p.id}
              className={`atlas-pin ${p.id === pinId ? 'sel' : ''} ${p.linkMapId ? 'linked' : ''}`}
              style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              title={p.title}
              onPointerDown={(e) => {
                e.stopPropagation();
                setPinId(p.id === pinId ? null : p.id);
              }}
            >
              {PIN_KINDS[p.kind].icon}
            </span>
          ))}
        </div>
      </div>
      {pin && (
        <div className="panel free-pin">
          <h3>
            {PIN_KINDS[pin.kind].icon} {pin.title}
          </h3>
          {pin.note && <p>{pin.note}</p>}
          {isDm && pin.linkMapId && (
            <button className="primary" onClick={() => send({ type: 'travel', mapId: pin.linkMapId! })}>
              ▶ Odamegyünk: {view.atlas.maps.find((m) => m.id === pin.linkMapId)?.name ?? 'térkép'}
            </button>
          )}
          {isDm && !pin.linkMapId && <p className="muted small">Ez a pin nem vezet másik térképre (a világszerkesztőben köthető be).</p>}
        </div>
      )}
      {loc.description && isDm && <p className="muted small free-desc">{loc.description}</p>}
    </div>
  );
}
