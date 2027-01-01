// Passages between the scenes of an adventure (a cave entrance, a city gate): the DM makes them by picking a cell on the map of both
// scenes, and sends the party through when a hero stands on one.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  PASSAGE_KINDS,
  PASSAGE_LIMITS,
  atlasImageUrl,
  gridBox,
  hexCorners,
  hexKey,
  hexToPixel,
  offsetToAxial,
  inBounds,
  mapImageUrl,
  parseTerrainRows,
  pictureBox,
  pixelToHex,
  terrainAt,
  type ClientMsg,
  type Passage,
  type PassageEnd,
  type PassageKind,
  type PictureFrame,
  type RoomView,
  type Scene,
  type TokenView,
} from '@rpg/shared';
import { api } from './api';
import { useImageKey } from './imageKey';
import { Ground } from './Minimap';
import { MAP_CELL, TURN, rectOnScreen } from './mapView';

type Send = (m: ClientMsg) => void;
type Cell = { q: number; r: number };

/** The map of a scene, as the server sends it for picking a cell. */
export interface SceneMapView {
  mapId: string;
  atlas: boolean;
  cols: number;
  rows: number;
  frame?: PictureFrame;
  terrain: string[];
  entrance: Cell | null;
  image: string | null;
}

/** A passage can only open onto a map. */
export const hasMap = (view: RoomView, s: Scene): boolean => !!s.battle || view.atlas.maps.some((m) => m.id === s.atlasMapId && m.kind === 'battle');

const points = (c: Cell, grow = 0): string => {
  const p = hexToPixel(c.q, c.r, MAP_CELL);
  return hexCorners(p.x, p.y, MAP_CELL + grow);
};

/** The map of a scene to pick a cell on: it zooms, and scrolls when it is bigger than its place. */
function CellPicker({
  code,
  sceneId,
  label,
  cell,
  taken,
  icon,
  onPick,
}: {
  code: string;
  sceneId: string;
  label: string;
  cell: Cell | null;
  /** The other passages on this map. */
  taken: (Cell & { name: string })[];
  icon: string;
  onPick: (c: Cell) => void;
}) {
  const imageKey = useImageKey();
  const [map, setMap] = useState<SceneMapView | null>(null);
  const [error, setError] = useState('');
  const [hover, setHover] = useState<Cell | null>(null);
  const [zoom, setZoom] = useState(1);
  const frame = useRef<HTMLDivElement>(null);
  const grid = useRef<SVGGElement>(null);
  const first = useRef(cell);

  useEffect(() => {
    let gone = false;
    api
      .sceneMap(code, sceneId)
      .then((m) => {
        if (gone) return;
        setMap(m);
        // a big map opens so close that its cells can be hit
        const across = m.frame?.turned ? m.rows : m.cols;
        setZoom(Math.min(6, Math.max(1, Math.ceil((across * 15) / (frame.current?.clientWidth || 440)))));
      })
      .catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
    };
  }, [code, sceneId]);

  // what is in the middle stays there when the zoom changes; the first time it is the picked cell, else where the party starts
  const middle = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el || !map) return;
    if (!middle.current) {
      const at = first.current ?? map.entrance;
      const m = at && grid.current?.getScreenCTM();
      if (at && m) {
        const p = hexToPixel(at.q, at.r, MAP_CELL);
        const s = new DOMPoint(p.x, p.y).matrixTransform(m);
        const box = el.getBoundingClientRect();
        middle.current = { x: (s.x - box.left + el.scrollLeft) / el.scrollWidth, y: (s.y - box.top + el.scrollTop) / el.scrollHeight };
      } else middle.current = { x: 0.5, y: 0.5 };
    }
    el.scrollTo(middle.current.x * el.scrollWidth - el.clientWidth / 2, middle.current.y * el.scrollHeight - el.clientHeight / 2);
  }, [map, zoom]);

  const lines = useMemo(() => {
    let d = '';
    for (let row = 0; row < (map?.rows ?? 0); row++)
      for (let col = 0; col < map!.cols; col++) {
        const c = offsetToAxial(col, row);
        d += `M${points(c).replaceAll(' ', 'L')}Z`;
      }
    return d;
  }, [map]);

  const turned = !!map?.frame?.turned;
  const box = gridBox(map?.cols ?? 4, map?.rows ?? 4);
  const shown = rectOnScreen({ x: box.minX * MAP_CELL, y: box.minY * MAP_CELL, w: box.width * MAP_CELL, h: box.height * MAP_CELL }, turned);
  const viewBox = `${shown.x} ${shown.y} ${shown.w} ${shown.h}`;
  const cellAt = (e: MouseEvent): Cell | null => {
    const m = grid.current?.getScreenCTM();
    if (!m || !map) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const h = pixelToHex(p.x, p.y, MAP_CELL);
    return inBounds(map.cols, map.rows, h.q, h.r) ? { q: h.q, r: h.r } : null;
  };
  const pick = (e: MouseEvent) => {
    const at = cellAt(e);
    if (!at || !map) return;
    if (terrainAt(parseTerrainRows(map.terrain, map.cols, map.rows), at.q, at.r) === 'wall')
      return setError('Ez fal: válaszd a mellette lévő szabad mezőt, ahová a hősök oda tudnak állni.');
    const there = taken.find((t) => t.q === at.q && t.r === at.r);
    if (there) return setError(`Ezen a mezőn már van egy átjáró: ${there.name}.`);
    setError('');
    onPick(at);
  };
  const url = !map?.image ? null : (map.atlas ? atlasImageUrl : mapImageUrl)(code, map.mapId, map.image, imageKey);
  const mark = (c: Cell, text: string) => {
    const p = hexToPixel(c.q, c.r, MAP_CELL);
    return (
      <text transform={`translate(${p.x} ${p.y})${turned ? ' rotate(-90)' : ''}`} y={12} textAnchor="middle" fontSize={34}>
        {text}
      </text>
    );
  };
  return (
    <div className="cell-picker">
      <div className="cell-picker-frame" ref={frame} role="group" aria-label={label}>
        {map && (
          <div className="cell-picker-map" style={{ width: `${zoom * 100}%`, aspectRatio: `${shown.w} / ${shown.h}` }}>
            <Ground
              terrainKey={map.terrain.join('\n')}
              cols={map.cols}
              rows={map.rows}
              viewBox={viewBox}
              turned={turned}
              imageUrl={url}
              fogKey={null}
              {...pictureBox(map.cols, map.rows, map.frame)}
            />
            <svg viewBox={viewBox} onClick={pick} onMouseMove={(e) => setHover(cellAt(e))} onMouseLeave={() => setHover(null)}>
              <g ref={grid} transform={turned ? TURN : undefined}>
                <path d={lines} className="cell-lines" />
                {taken.map((t) => (
                  <g key={hexKey(t.q, t.r)} className="passage-mark other">
                    <polygon points={points(t)} />
                    <title>{t.name}</title>
                  </g>
                ))}
                {hover && <polygon points={points(hover)} className="cell-hover" />}
                {cell && (
                  <g className="passage-mark">
                    <polygon points={points(cell, 4)} />
                    {mark(cell, icon)}
                  </g>
                )}
              </g>
            </svg>
          </div>
        )}
        {!map && !error && <p className="muted">A pálya betöltése…</p>}
      </div>
      <div className="row">
        <span className="btn-row">
          {[['−', 'Távolabb', Math.max(1, zoom - 1)] as const, ['+', 'Közelebb', Math.min(8, zoom + 1)] as const].map(([sign, name, to]) => (
            <button
              key={sign}
              type="button"
              aria-label={`${label}: ${name.toLowerCase()}`}
              title={name}
              disabled={!map || to === zoom}
              onClick={() => {
                const el = frame.current!;
                middle.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
                setZoom(to);
              }}
            >
              {sign}
            </button>
          ))}
        </span>
        <span className={error ? 'error small' : 'muted small'} role="status">
          {error || (cell ? 'Kijelölve; másik mezőre kattintva áthelyezed.' : 'Kattints arra a mezőre, ahol az átjáró van.')}
        </span>
      </div>
    </div>
  );
}

/** A new passage from a scene, or an old one to change. */
export function PassageDialog({
  view,
  send,
  sceneId,
  cell,
  passage,
  onClose,
}: {
  view: RoomView;
  send: Send;
  /** This side: the scene the DM is at. */
  sceneId: string;
  /** The cell already picked on the map. */
  cell?: Cell;
  passage?: Passage;
  onClose: () => void;
}) {
  const scenes = view.adventure?.scenes ?? [];
  const mine = passage?.ends.find((e) => e.sceneId === sceneId);
  const far = passage?.ends.find((e) => e.sceneId !== sceneId);
  const [kind, setKind] = useState<PassageKind>(passage?.kind ?? 'cave');
  const [name, setName] = useState(passage && passage.name !== PASSAGE_KINDS[passage.kind].name ? passage.name : '');
  const [secret, setSecret] = useState(!!passage?.secret);
  const [here, setHere] = useState<Cell | null>(mine ?? cell ?? null);
  const [to, setTo] = useState(far?.sceneId ?? '');
  const [there, setThere] = useState<Cell | null>(far ?? null);
  const taken = (id: string) =>
    (view.adventure?.passages ?? [])
      .filter((p) => p.id !== passage?.id)
      .flatMap((p) => p.ends.filter((e) => e.sceneId === id).map((e) => ({ ...e, name: p.name })));
  const others = scenes.filter((s) => s.id !== sceneId);
  const title = scenes.find((s) => s.id === sceneId)?.title ?? '';
  const missing = !here ? 'Jelöld ki az átjáró helyét ezen a pályán.' : !to ? 'Válaszd ki, hová vezet.' : !there ? 'Jelöld ki a túloldali helyét is.' : '';
  return (
    <div className="modal-back top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal home-dialog passage-dialog"
        role="dialog"
        aria-label={passage ? 'Átjáró módosítása' : 'Új átjáró'}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (missing) return;
          const end = (id: string, c: Cell): PassageEnd => ({ sceneId: id, q: c.q, r: c.r });
          send({
            type: 'savePassage',
            passage: {
              ...(passage ? { id: passage.id } : {}),
              kind,
              name: name.trim(),
              ...(secret ? { secret } : {}),
              ends: [end(sceneId, here!), end(to, there!)],
            },
          });
          onClose();
        }}
      >
        <div className="modal-head">
          <h2>{passage ? 'Átjáró módosítása' : 'Új átjáró'}</h2>
          <button type="button" aria-label="Bezár" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="home-dialog-body">
          <div className="passage-fields">
            <label>
              Fajtája
              <select autoFocus value={kind} onChange={(e) => setKind(e.target.value as PassageKind)}>
                {(Object.keys(PASSAGE_KINDS) as PassageKind[]).map((k) => (
                  <option key={k} value={k}>
                    {PASSAGE_KINDS[k].icon} {PASSAGE_KINDS[k].name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Neve (a játékosok is látják)
              <input maxLength={PASSAGE_LIMITS.name} value={name} placeholder={PASSAGE_KINDS[kind].name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="inline">
              <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Titkos: a játékosok csak az átlépés után látják
            </label>
          </div>
          <div className="passage-sides">
            <section>
              <h3>Innen: {title}</h3>
              <CellPicker
                code={view.code}
                sceneId={sceneId}
                label={`Hely itt: ${title}`}
                cell={here}
                taken={taken(sceneId)}
                icon={PASSAGE_KINDS[kind].icon}
                onPick={setHere}
              />
            </section>
            <section>
              <h3>
                <label className="inline">
                  Ide:{' '}
                  <select
                    aria-label="Hová vezet"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setThere(null);
                    }}
                  >
                    <option value="">Válassz jelenetet…</option>
                    {others.map((s) => (
                      <option key={s.id} value={s.id} disabled={!hasMap(view, s)}>
                        {s.title}
                        {hasMap(view, s) ? '' : ' (még nincs pályája)'}
                      </option>
                    ))}
                  </select>
                </label>
              </h3>
              {to ? (
                <CellPicker
                  key={to}
                  code={view.code}
                  sceneId={to}
                  label="Hely a túloldalon"
                  cell={there}
                  taken={taken(to)}
                  icon={PASSAGE_KINDS[kind].icon}
                  onPick={setThere}
                />
              ) : (
                <p className="muted small">
                  {others.length
                    ? 'A túloldali jelenet térképén is kijelölöd a helyét: a csapat ott lép ki, és onnan jöhet vissza.'
                    : 'Ehhez legalább két jelenet kell.'}
                </p>
              )}
            </section>
          </div>
          <div className="btn-row">
            <button className="primary" disabled={!!missing}>
              {passage ? 'Mentés' : 'Átjáró létrehozása'}
            </button>
            <button type="button" onClick={onClose}>
              Mégse
            </button>
            <span className="muted small">{missing || 'Visszafelé is működik.'}</span>
          </div>
        </div>
      </form>
    </div>
  );
}

/** The passages of a scene. On the adventure's own table (`live`) the DM can send the party through any of them. */
export function PassageList({ view, send, sceneId, live }: { view: RoomView; send: Send; sceneId: string; live?: boolean }) {
  const [editing, setEditing] = useState<Passage | 'new' | null>(null);
  const { scenes = [], passages = [] } = view.adventure ?? {};
  const fight = view.battle.combat.active;
  return (
    <>
      {passages.flatMap((p) => {
        const far = p.ends.find((e) => e.sceneId !== sceneId);
        if (!far || !p.ends.some((e) => e.sceneId === sceneId)) return [];
        return [
          <div key={p.id} className="equip-row passage-row">
            <span>{PASSAGE_KINDS[p.kind].icon}</span>
            <span className="grow">
              <b>{p.name}</b> → {scenes.find((s) => s.id === far.sceneId)?.title}
              {p.secret && <span className="muted small"> (titkos)</span>}
            </span>
            {live && (
              <button
                disabled={fight}
                title={fight ? 'Harc közben nem lehet átmenni' : 'Az egész csapat átmegy, akkor is, ha senki nem áll az átjárón'}
                onClick={() => send({ type: 'usePassage', id: p.id })}
              >
                Átlépés
              </button>
            )}
            <button aria-label={`${p.name}: módosítás`} title="Módosítás" onClick={() => setEditing(p)}>
              ✏️
            </button>
            <button
              className="danger"
              aria-label={`${p.name}: törlés`}
              title="Törlés"
              onClick={() => confirm(`Törlöd az átjárót: ${p.name}? A túloldaláról is eltűnik.`) && send({ type: 'removePassage', id: p.id })}
            >
              ✕
            </button>
          </div>,
        ];
      })}
      <div className="btn-row">
        <button onClick={() => setEditing('new')}>+ Átjáró</button>
      </div>
      {editing && (
        <PassageDialog view={view} send={send} sceneId={sceneId} passage={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

const heroesAt = (view: RoomView, c: Cell): TokenView[] => view.battle.tokens.filter((t) => t.kind === 'pc' && t.q === c.q && t.r === c.r);

/** A hero stands on a passage: the DM sends the party through. */
export function PassageButtons({ view, send }: { view: RoomView; send: Send }) {
  const fight = view.battle.combat.active;
  return (
    <>
      {view.battle.passages
        .filter((p) => heroesAt(view, p).length)
        .map((p) => (
          <button
            key={p.id}
            className="stairs-button"
            disabled={fight}
            title={fight ? 'Harc közben nem lehet átmenni' : 'Az egész csapat átmegy; ez a hely úgy marad, ahogy most van'}
            onClick={() => send({ type: 'usePassage', id: p.id })}
          >
            {PASSAGE_KINDS[p.kind].icon} Átlépés: {p.to}
            <small>{fight ? 'a harc után' : p.name}</small>
          </button>
        ))}
    </>
  );
}

/** The player whose hero stands on a passage learns that the DM takes them on. */
export function PassageNote({ view, token }: { view: RoomView; token: TokenView | null }) {
  const at = token && view.battle.passages.find((p) => p.q === token.q && p.r === token.r);
  if (!at) return null;
  return (
    <p className="small passage-note" role="status">
      {PASSAGE_KINDS[at.kind].icon} {at.name}: itt tovább lehet menni. Az átlépést a DM indítja.
    </p>
  );
}
