import { useEffect, useRef, useState } from 'react';
import { useImageKey } from './imageKey';
import { PIN_KINDS, mapImageUrl, type ClientMsg, type PinKind, type PinView, type RoomView, type WorldMapView } from '@rpg/shared';
import type { Session } from './api';
import { applyAsBattleMap } from './BattleTools';
import { AtlasImportModal, kindIcon } from './AtlasImport';

type Send = (m: ClientMsg) => void;

async function upload(session: Session, file: File, params: Record<string, string>): Promise<void> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/rooms/${encodeURIComponent(session.code)}/maps?${qs}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` },
    body: file,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Hiba (${res.status})`);
}

export function WorldMapModal({ view, send, session, onClose }: { view: RoomView; send: Send; session: Session; onClose: () => void }) {
  const isDm = view.you.role === 'dm';
  const imageKey = useImageKey();
  const world = view.world;
  const [mapId, setMapId] = useState<string | null>(world.focusMapId ?? world.maps[0]?.id ?? null);
  const [pinId, setPinId] = useState<string | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragInfo = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null);
  const awaitingNewPin = useRef(false);

  const map: WorldMapView | undefined = world.maps.find((m) => m.id === mapId) ?? world.maps[0];
  const pin: PinView | undefined = map?.pins.find((p) => p.id === pinId);

  // When the DM shows a map to the table, jump to it.
  useEffect(() => {
    if (world.focusMapId) {
      setMapId(world.focusMapId);
      setPinId(null);
    }
  }, [world.focusMapId]);

  // Select a freshly added pin (the server assigns the id, so pick the newest one).
  useEffect(() => {
    if (awaitingNewPin.current && map?.pins.length) {
      awaitingNewPin.current = false;
      setPinId(map.pins[map.pins.length - 1].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new pin (the length) selects it
  }, [map?.pins.length]);

  const doUpload = async (file: File | undefined, params: Record<string, string>) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await upload(session, file, params);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rel = (e: { clientX: number; clientY: number }) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const onImageClick = (e: React.MouseEvent) => {
    if (!isDm || !pinMode || !map || map.atlasId) return;
    awaitingNewPin.current = true;
    send({ type: 'addPin', mapId: map.id, ...rel(e) });
  };

  const onPinDown = (e: React.PointerEvent, p: PinView) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragInfo.current = { id: p.id, sx: e.clientX, sy: e.clientY, moved: false };
  };
  const onPinMove = (e: React.PointerEvent) => {
    const d = dragInfo.current;
    if (!d || !isDm || map?.atlasId) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
    d.moved = true;
    setDrag({ id: d.id, ...rel(e) });
  };
  const onPinUp = (e: React.PointerEvent, p: PinView) => {
    const d = dragInfo.current;
    dragInfo.current = null;
    if (!d || !map) return;
    if (d.moved && isDm && !map.atlasId) send({ type: 'updatePin', mapId: map.id, pinId: p.id, patch: rel(e) });
    else setPinId(p.id === pinId ? null : p.id);
    setDrag(null);
  };

  const patchPin = (patch: Record<string, unknown>) => map && pin && send({ type: 'updatePin', mapId: map.id, pinId: pin.id, patch });
  const scenes = view.adventure?.scenes ?? [];

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>🗺 Világtérkép</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            {world.maps.map((m) => (
              <button
                key={m.id}
                className={`char-item ${map?.id === m.id ? 'sel' : ''}`}
                onClick={() => {
                  setMapId(m.id);
                  setPinId(null);
                }}
              >
                <b>
                  {world.focusMapId === m.id ? '✨ ' : ''}
                  {m.atlasId ? '🌍 ' : ''}
                  {m.name}
                </b>
                <span className="muted small">
                  {isDm ? (m.shared ? 'megosztva' : 'rejtett') + ' · ' : ''}
                  {m.atlasId && m.atlasKind ? `${kindIcon(m.atlasKind)} atlasz · ` : ''}
                  {m.pins.length} pin
                </span>
              </button>
            ))}
            {isDm && (
              <label className="primary-btn">
                {busy ? 'Feltöltés…' : '+ Térkép feltöltése'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    void doUpload(f, { name: f?.name.replace(/\.[^.]+$/, '') ?? '' });
                  }}
                />
              </label>
            )}
            {isDm && (
              <button title="Térkép a globális atlaszból, a pinjeivel együtt (a pinek nem módosíthatók, csak elrejthetők)" onClick={() => setImportOpen(true)}>
                🌍 Import az atlaszból
              </button>
            )}
            {!world.maps.length && (
              <p className="muted small">{isDm ? 'Tölts fel egy térképképet (PNG, JPG, GIF, WebP, max 8 MB).' : 'A DM még nem osztott meg térképet.'}</p>
            )}
            {error && <p className="error small">{error}</p>}
          </nav>

          <div className="world-main">
            {!map ? (
              <p className="muted pad">Nincs megnyitható térkép.</p>
            ) : (
              <>
                <div className="world-toolbar">
                  {isDm ? (
                    <>
                      <input
                        key={map.id + map.name}
                        defaultValue={map.name}
                        onBlur={(e) => e.target.value !== map.name && send({ type: 'updateMap', id: map.id, patch: { name: e.target.value } })}
                      />
                      <label className="inline">
                        <input
                          type="checkbox"
                          checked={map.shared}
                          onChange={(e) => send({ type: 'updateMap', id: map.id, patch: { shared: e.target.checked } })}
                        />{' '}
                        megosztva
                      </label>
                      {!map.atlasId && (
                        <button className={pinMode ? 'primary' : ''} onClick={() => setPinMode((v) => !v)} title="Kattints a térképre új pin letételéhez">
                          📍 Pin mód
                        </button>
                      )}
                      <button
                        className={world.focusMapId === map.id ? 'primary' : ''}
                        onClick={() => send({ type: 'focusMap', mapId: world.focusMapId === map.id ? null : map.id })}
                        title="Megmutatja a térképet a játékosoknak"
                      >
                        ✨ Mutasd az asztalnak
                      </button>
                      {map.atlasId ? (
                        <button
                          disabled={view.atlas.locationId === map.atlasId}
                          title={
                            map.atlasKind === 'battle' ? 'A csapat a harci térképre megy (rács, terep és köd betöltődik)' : 'A csapat erre a térképre megy'
                          }
                          onClick={() => send({ type: 'travel', mapId: map.atlasId! })}
                        >
                          {view.atlas.locationId === map.atlasId ? '📍 A csapat itt van' : '🧭 Odautazás'}
                        </button>
                      ) : (
                        <>
                          <button
                            title="A harci pálya alá teszi ezt a képet (rács, mezőtípusok), hogy a kalandozók a térképen járjanak"
                            disabled={!map.image}
                            onClick={() => map.image && void applyAsBattleMap(send, session, map, 40, view.battle.feetPerHex ?? 5)}
                          >
                            🎮 Játék ezen a térképen
                          </button>
                          <label className="primary-btn small-btn">
                            Kép cseréje
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/gif,image/webp"
                              hidden
                              disabled={busy}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void doUpload(f, { mapId: map.id });
                              }}
                            />
                          </label>
                        </>
                      )}
                      <button className="danger" onClick={() => confirm(`Törlöd a térképet: ${map.name}?`) && send({ type: 'deleteMap', id: map.id })}>
                        Törlés
                      </button>
                    </>
                  ) : (
                    <b>{map.name}</b>
                  )}
                  <span className="grow" />
                  <label className="inline small">
                    Nagyítás
                    <input type="range" min={1} max={4} step={0.25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
                  </label>
                </div>

                <div className="world-viewer">
                  {map.image ? (
                    <div ref={wrapRef} className={`world-wrap ${isDm && pinMode ? 'pinning' : ''}`} style={{ width: `${zoom * 100}%` }} onClick={onImageClick}>
                      <img src={mapImageUrl(session.code, map.id, map.image, imageKey)} alt={map.name} draggable={false} />
                      {map.pins.map((p) => {
                        const pos = drag?.id === p.id ? drag : p;
                        return (
                          <button
                            key={p.id}
                            className={`pin ${p.id === pinId ? 'sel' : ''} ${isDm && !p.revealed ? 'unrevealed' : ''}`}
                            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                            title={p.title}
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => onPinDown(e, p)}
                            onPointerMove={onPinMove}
                            onPointerUp={(e) => onPinUp(e, p)}
                          >
                            <span className="pin-icon">{PIN_KINDS[p.kind]?.icon ?? '📍'}</span>
                            <span className="pin-label">{p.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="muted pad">{map.atlasId ? 'Az atlaszból ez a térkép vagy a képe már eltűnt.' : 'Ehhez a térképhez még nincs kép.'}</p>
                  )}
                </div>

                <div className="world-detail">
                  {!pin && map.atlasId && (
                    <p className="muted small">
                      {isDm
                        ? 'Az atlaszból importált térkép: a pinjei nem módosíthatók (a világszerkesztőben igen), itt csak elrejthetők a játékosok elől.'
                        : 'Kattints egy pinre a részletekért.'}
                    </p>
                  )}
                  {!pin && !map.atlasId && (
                    <p className="muted small">
                      {isDm ? 'Kapcsold be a Pin módot, és kattints a térképre; a pineket húzással mozgathatod.' : 'Kattints egy pinre a részletekért.'}
                    </p>
                  )}
                  {pin && !isDm && (
                    <>
                      <h3>
                        {PIN_KINDS[pin.kind]?.icon} {pin.title}
                      </h3>
                      <p className="pre">{pin.publicNote || 'Nincs több információ.'}</p>
                    </>
                  )}
                  {pin && isDm && map.atlasId && (
                    <div className="pin-edit">
                      <div className="row">
                        <h3 className="grow">
                          {PIN_KINDS[pin.kind]?.icon} {pin.title}
                        </h3>
                        <button
                          className={pin.revealed ? 'primary' : ''}
                          title="A pin az atlaszé, itt nem módosítható; a játékosok elől elrejthető"
                          onClick={() => send({ type: 'setPinHidden', mapId: map.atlasId!, pinId: pin.id, hidden: !!pin.revealed })}
                        >
                          {pin.revealed ? '👁 Látható a játékosoknak' : '🙈 Elrejtve'}
                        </button>
                      </div>
                      <p className="pre">{pin.publicNote || 'Nincs szöveg.'}</p>
                    </div>
                  )}
                  {pin && isDm && !map.atlasId && (
                    <div className="pin-edit">
                      <div className="row">
                        <select value={pin.kind} onChange={(e) => patchPin({ kind: e.target.value as PinKind })}>
                          {(Object.keys(PIN_KINDS) as PinKind[]).map((k) => (
                            <option key={k} value={k}>
                              {PIN_KINDS[k].icon} {PIN_KINDS[k].label}
                            </option>
                          ))}
                        </select>
                        <input
                          className="grow"
                          key={pin.id + pin.title}
                          defaultValue={pin.title}
                          onBlur={(e) => e.target.value !== pin.title && patchPin({ title: e.target.value })}
                        />
                        <button className={pin.revealed ? 'primary' : ''} onClick={() => patchPin({ revealed: !pin.revealed })}>
                          {pin.revealed ? '👁 Felfedve' : '🙈 Rejtett'}
                        </button>
                        {!view.battle.background?.atlas && view.battle.background?.mapId === map.id && (
                          <button
                            title="Az összes játékos tokent ennek a pinnek a közelébe viszi"
                            onClick={() => send({ type: 'gatherParty', x: pin.x, y: pin.y })}
                          >
                            👥 Csapat ide
                          </button>
                        )}
                        <button
                          className="danger"
                          onClick={() => {
                            send({ type: 'deletePin', mapId: map.id, pinId: pin.id });
                            setPinId(null);
                          }}
                        >
                          ✕
                        </button>
                      </div>
                      <div className="grid2">
                        <label>
                          Nyilvános szöveg (játékosoknak, felfedés után)
                          <textarea
                            className="area"
                            rows={3}
                            key={pin.id + '|' + pin.publicNote}
                            defaultValue={pin.publicNote}
                            onBlur={(e) => e.target.value !== pin.publicNote && patchPin({ publicNote: e.target.value })}
                          />
                        </label>
                        <label>
                          DM jegyzet (titkos)
                          <textarea
                            className="area"
                            rows={3}
                            key={pin.id + '#' + pin.note}
                            defaultValue={pin.note}
                            onBlur={(e) => e.target.value !== pin.note && patchPin({ note: e.target.value })}
                          />
                        </label>
                      </div>
                      {scenes.length > 0 && (
                        <label className="inline">
                          Kaland-jelenet
                          <select value={pin.sceneId ?? ''} onChange={(e) => patchPin({ sceneId: e.target.value || null })}>
                            <option value="">– nincs –</option>
                            {scenes.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {importOpen && (
        <AtlasImportModal
          title="Térkép az atlaszból"
          intro="A kijelölt térképek bekerülnek a Világtérképbe a pinjeikkel együtt. Élő hivatkozás: a kép és a pinek az atlaszban maradnak (ott módosíthatók), itt a pineket csak elrejtheted a játékosok elől."
          takenLabel="már importálva"
          maps={view.atlas.maps}
          taken={new Set(world.maps.map((m) => m.atlasId).filter((x): x is string => !!x))}
          onImport={(picked) => send({ type: 'importAtlasMaps', atlasIds: picked.map((m) => m.id) })}
          onClose={() => setImportOpen(false)}
        />
      )}
    </div>
  );
}
