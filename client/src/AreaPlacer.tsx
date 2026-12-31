import { useState, type PointerEvent, type ReactNode } from 'react';
import {
  AREA_KINDS,
  MAX_AREAS,
  areaFrame,
  areaKindById,
  fitArea,
  floorFrame,
  levelsOf,
  pictureCell,
  settleFloors,
  withFloor,
  type GenArea,
  type Level,
} from '@rpg/shared';

type Cell = { col: number; row: number };

/** The area a gesture makes: a drag gives its corners, a plain click one of the usual size around the cell. */
export function areaOf(kind: string, from: Cell, to: Cell, cols: number, rows: number): GenArea | null {
  const k = areaKindById(kind);
  if (!k) return null;
  const w = Math.abs(from.col - to.col) + 1;
  const h = Math.abs(from.row - to.row) + 1;
  if (w < 3 && h < 3) return fitArea({ kind, col: from.col - Math.floor(k.w / 2), row: from.row - Math.floor(k.h / 2), w: k.w, h: k.h }, cols, rows);
  return fitArea({ kind, col: Math.min(from.col, to.col), row: Math.min(from.row, to.row), w, h }, cols, rows);
}

/** A building with a floor put on or taken off (the second goes with the first); null when there is no room for it. */
export function floorSwitched(a: GenArea, level: Level, others: GenArea[], cols: number, rows: number): GenArea | null {
  if (!a.floors?.some((f) => f.level === level)) return withFloor(a, level, others, cols, rows);
  return fitArea({ ...a, floors: a.floors.filter((f) => f.level !== level) }, cols, rows);
}

/** Landscapes and buildings placed on the generator's preview (`children`): pick a kind, then click or drag on the picture. */
export function AreaPlacer({
  cols,
  rows,
  areas,
  onChange,
  children,
}: {
  cols: number;
  rows: number;
  areas: GenArea[];
  onChange: (areas: GenArea[]) => void;
  children: ReactNode;
}) {
  const [kind, setKind] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: Cell; to: Cell } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [noRoom, setNoRoom] = useState(''); // why the last floor asked for was not made
  const full = areas.length >= MAX_AREAS;
  const picked = kind ? areaKindById(kind) : null;
  const ghost = kind && drag ? areaOf(kind, drag.from, drag.to, cols, rows) : null;

  const cellOf = (e: PointerEvent<HTMLElement>): Cell => {
    const r = e.currentTarget.getBoundingClientRect();
    return pictureCell(cols, rows, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const frame = (a: GenArea) => {
    const f = areaFrame(a, cols, rows);
    return { left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` };
  };
  const chips = (building: boolean) =>
    AREA_KINDS.filter((k) => k.building === building).map((k) => (
      <button key={k.id} className={`chip ${kind === k.id ? 'on' : ''}`} aria-pressed={kind === k.id} onClick={() => setKind(kind === k.id ? null : k.id)}>
        {k.icon} {k.name}
      </button>
    ));

  return (
    <div className="area-placer">
      <div className="btn-row" role="group" aria-label="Lerakható tájak">
        <span className="muted small">Táj:</span>
        {chips(false)}
      </div>
      <div className="btn-row" role="group" aria-label="Lerakható épületek">
        <span className="muted small">Épület:</span>
        {chips(true)}
      </div>
      <p className="muted small">
        {full
          ? `Legfeljebb ${MAX_AREAS} terület rakható le.`
          : picked
            ? `${picked.icon} ${picked.name}: kattints a képre (${picked.w} × ${picked.h} mező), vagy húzd ki a méretét (legalább ${picked.minW} × ${picked.minH}).`
            : 'Válassz egy tájat vagy épületet, és rakd le a képen.'}
      </p>
      <div
        className={`area-canvas ${picked && !full ? 'placing' : ''}`}
        onPointerDown={(e) => {
          if (!picked || full || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const c = cellOf(e);
          setDrag({ from: c, to: c });
        }}
        onPointerMove={(e) => drag && setDrag({ from: drag.from, to: cellOf(e) })}
        onPointerUp={() => {
          if (ghost) onChange(settleFloors([...areas, ghost], cols, rows));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {children}
        {areas.map((a, i) => (
          <span key={i} className={`area-frame ${hover === i ? 'on' : ''}`} style={frame(a)} />
        ))}
        {areas.flatMap((a, i) =>
          (a.floors ?? []).map((f) => (
            <span key={`${i}:${f.level}`} className={`area-frame floor ${hover === i ? 'on' : ''}`} style={frame({ ...a, ...f, ...floorFrame(a.kind, a) })}>
              <b>{levelsOf(a.kind).find((l) => l.level === f.level)?.name}</b>
            </span>
          )),
        )}
        {ghost && <span className="area-frame on" style={frame(ghost)} />}
      </div>
      {noRoom && (
        <p className="error small" role="status">
          {noRoom}
        </p>
      )}
      {areas.length > 0 && (
        <ul className="list area-list">
          {areas.map((a, i) => {
            const k = areaKindById(a.kind)!;
            return (
              <li key={i} className="init-row" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                <span className="grow">
                  {k.icon} {k.name}{' '}
                  <span className="muted small">
                    {a.w} × {a.h}
                  </span>
                </span>
                {k.building && a.kind !== 'market' && (
                  <button
                    className="small"
                    title="A bejárat az épület másik (északi vagy déli) oldalára kerül"
                    onClick={() => onChange(areas.map((x, j) => (j === i ? { ...x, flip: !x.flip } : x)))}
                  >
                    ↕ Bejárat {a.flip ? 'északon' : 'délen'}
                  </button>
                )}
                {levelsOf(a.kind).map(({ level, name }) => {
                  const on = !!a.floors?.some((f) => f.level === level);
                  if (level === 2 && !on && !a.floors?.some((f) => f.level === 1)) return null; // first the floor below it
                  const toggle = () => {
                    const next = floorSwitched(
                      a,
                      level,
                      areas.filter((_, j) => j !== i),
                      cols,
                      rows,
                    );
                    const size = floorFrame(a.kind, a);
                    setNoRoom(
                      next ? '' : `${k.name}, ${name.toLowerCase()}: nincs neki szabad hely a pályán, ${size.w} × ${size.h} mező kell. Nagyobb pályán elfér.`,
                    );
                    if (next) onChange(areas.map((x, j) => (j === i ? next : x)));
                  };
                  return (
                    <button
                      key={level}
                      className={`small chip ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      title="A szint alaprajza a pálya egy szabad részére kerül, lépcső köti össze az épülettel"
                      onClick={toggle}
                    >
                      {level < 0 ? '⬇' : '⬆'} {name}
                    </button>
                  );
                })}
                <button
                  className="small"
                  aria-label={`${k.name} levétele`}
                  title="Levétel"
                  onClick={() => {
                    setHover(null);
                    onChange(areas.filter((_, j) => j !== i));
                  }}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
