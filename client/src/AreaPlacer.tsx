import { useState, type PointerEvent, type ReactNode } from 'react';
import {
  AREA_KINDS,
  SHAPE_NAMES,
  GRID_LIMITS,
  MAX_AREAS,
  areaFrame,
  areaKindById,
  areaParts,
  fitArea,
  floorFrame,
  layOut,
  levelsOf,
  nextVariant,
  shapesOf,
  pictureCell,
  switchExtra,
  switchFloor,
  townById,
  townLeast,
  windRiver,
  type AreaKind,
  type BuildingShape,
  type GenArea,
  type TownExtras,
} from '@rpg/shared';

type Cell = { col: number; row: number };

/** The area a gesture makes: a drag gives its corners, a plain click one of the usual size around the cell. */
export function areaOf(kind: string, from: Cell, to: Cell, cols: number, rows: number): GenArea | null {
  const k = areaKindById(kind);
  if (!k) return null;
  const extra = k.group === 'town' ? { plan: 2 as const, roads: true, winding: true } : {};
  const done = (a: GenArea | null) => (a?.kind === 'river' ? windRiver(a) : a);
  const w = Math.abs(from.col - to.col) + 1;
  const h = Math.abs(from.row - to.row) + 1;
  if (w < 3 && h < 3)
    return done(fitArea({ kind, col: from.col - Math.floor(k.w / 2), row: from.row - Math.floor(k.h / 2), w: k.w, h: k.h, ...extra }, cols, rows));
  return done(fitArea({ kind, col: Math.min(from.col, to.col), row: Math.min(from.row, to.row), w, h, ...extra }, cols, rows));
}

const GROUPS: { group: AreaKind['group']; label: string; aria: string }[] = [
  { group: 'town', label: 'Település:', aria: 'Lerakható települések' },
  { group: 'land', label: 'Táj:', aria: 'Lerakható tájak' },
  { group: 'road', label: 'Út, folyó, fal:', aria: 'Lerakható utak, folyók, falak, szántóföldek' },
  { group: 'building', label: 'Épület:', aria: 'Lerakható épületek' },
];

type Side = 's' | 'n' | 'e' | 'w';
const SIDES: [Side, string][] = [
  ['s', 'délen'],
  ['n', 'északon'],
  ['e', 'keleten'],
  ['w', 'nyugaton'],
];
const sideOf = (a: GenArea): Side => a.door ?? (a.flip ? 'n' : 's');

/** The building with its entrance on another side. It stays where it is, and grows when the plan needs more; null when the landscape is too small. */
export function withEntrance({ door: _, flip: __, ...a }: GenArea, side: Side, land: { cols: number; rows: number }): GenArea | null {
  return fitArea({ ...a, ...(side === 'n' ? { flip: true } : side === 's' ? {} : { door: side }) }, land.cols, land.rows);
}
/** The same with another ground plan ('' = a rectangle). */
export function withShape({ shape: _, ...a }: GenArea, shape: BuildingShape | '', land: { cols: number; rows: number }): GenArea | null {
  return fitArea({ ...a, ...(shape ? { shape } : {}) }, land.cols, land.rows);
}

/** What a settlement can have, as the buttons of the list name it. */
const EXTRAS: { id: keyof TownExtras; label: (a: GenArea) => string; title: string }[] = [
  { id: 'winding', label: () => '〰 Kanyargós utcák', title: 'Az utcák hajlanak, a házak követik őket' },
  {
    id: 'river',
    label: () => '🏞 Folyó',
    title: 'Folyó folyik át rajta északról délre, a pálya két széléig; az utcák hídon mennek át fölötte',
  },
  {
    id: 'wall',
    label: (a) => (a.kind === 'village' ? '🪵 Cölöpfal' : '🏯 Városfal'),
    title: 'Fal a házak körül, kapukkal ott, ahol út vezet ki',
  },
  { id: 'fields', label: () => '🌾 Szántóföldek', title: 'Szántóföldek a házak körül. A magas búza nehéz terep, a többin szabadon lehet járni' },
];

/** What the hint says of the kind picked. */
function hintOf(k: AreaKind, cols: number, rows: number): string {
  const least = `legalább ${k.minW} × ${k.minH}`;
  if (cols < k.minW || rows < k.minH) return `${k.icon} ${k.name}: ${least} mezős pálya kell hozzá, ez csak ${cols} × ${rows}.`;
  if (k.id === 'river')
    return `${k.icon} ${k.name}: húzd ki a képen, hol folyjon; kattintásra a pálya tetejétől az aljáig ér. Az utat utána rakd le, az lesz a híd.`;
  if (k.id === 'field') return `${k.icon} ${k.name}: kattints a képre, vagy húzd ki a méretét (${least}). A helye dönti el, mi terem rajta.`;
  if (k.id === 'palisade' || k.id === 'townwall')
    return `${k.icon} ${k.name}: húzd körbe, amit bekerítsen (${least}). Ahol út megy át rajta, ott kapu lesz; út nélkül délen kap egyet.`;
  if (k.group === 'road')
    return `${k.icon} ${k.name}: húzd végig a képen, keletre–nyugatra vagy északra–délre. Víz fölött híd lesz belőle, épületen nem megy át.`;
  const size = `kattints a képre (${Math.min(cols, k.w)} × ${Math.min(rows, k.h)} mező), vagy húzd ki a méretét (${least})`;
  if (k.group === 'town')
    return `${k.icon} ${k.name}: ${size}. Utcák, piactér, fogadó, bolt, kovácsműhely, templom és házak kerülnek rá egyszerre; lerakás után a listában kaphat folyót, falat és szántóföldeket is.`;
  return `${k.icon} ${k.name}: ${size}.`;
}

/** Landscapes, roads, buildings and settlements placed on the generator's preview (`children`): pick a kind, then click or drag on the picture. */
export function AreaPlacer({
  cols,
  rows,
  land,
  areas,
  onChange,
  children,
}: {
  /** The size of the whole picture, and the landscape's part of it: the rest is the strip of the floors, nothing is placed there. */
  cols: number;
  rows: number;
  land: { cols: number; rows: number };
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
  const ghost = kind && drag ? areaOf(kind, drag.from, drag.to, land.cols, land.rows) : null;

  const cellOf = (e: PointerEvent<HTMLElement>): Cell => {
    const r = e.currentTarget.getBoundingClientRect();
    return pictureCell(cols, rows, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const frame = (a: GenArea) => {
    const f = areaFrame(a, cols, rows);
    return { left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` };
  };
  const parts = (a: GenArea) => areaParts(a, land.cols, land.rows);
  /** Another entrance or shape: its floors may need another place. */
  const reshape = (i: number, by: GenArea | null) => {
    if (!by) return;
    const next = areas.map((x, j) => (j === i ? by : x));
    const room = !!layOut(next, land);
    setNoRoom(
      room
        ? ''
        : `${areaKindById(by.kind)!.name}: így a szintjei nem férnek el, a pálya legfeljebb ${GRID_LIMITS.maxCols} × ${GRID_LIMITS.maxRows} mezős lehet.`,
    );
    if (room) onChange(next);
  };
  const replace = (i: number, by: GenArea[]) => onChange([...areas.slice(0, i), ...by, ...areas.slice(i + 1)]);

  return (
    <div className="area-placer">
      {GROUPS.map((g) => (
        <div key={g.group} className="btn-row" role="group" aria-label={g.aria}>
          <span className="muted small">{g.label}</span>
          {AREA_KINDS.filter((k) => k.group === g.group).map((k) => (
            <button
              key={k.id}
              className={`chip ${kind === k.id ? 'on' : ''}`}
              aria-pressed={kind === k.id}
              onClick={() => setKind(kind === k.id ? null : k.id)}
            >
              {k.icon} {k.name}
            </button>
          ))}
        </div>
      ))}
      <p className="muted small">
        {full
          ? `Legfeljebb ${MAX_AREAS} terület rakható le.`
          : picked
            ? hintOf(picked, land.cols, land.rows)
            : 'Válassz egy települést, tájat, utat vagy épületet, és rakd le a képen.'}
      </p>
      <div
        className={`area-canvas ${picked && !full ? 'placing' : ''}`}
        onPointerDown={(e) => {
          if (!picked || full || e.button !== 0) return;
          const c = cellOf(e);
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          if (c.col >= land.cols || c.row >= land.rows) return;
          setDrag({ from: c, to: c });
        }}
        onPointerMove={(e) => drag && setDrag({ from: drag.from, to: cellOf(e) })}
        onPointerUp={() => {
          if (ghost) onChange([...areas, ghost]);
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
            <span key={`${i}:${f.level}`} className={`area-frame floor ${hover === i ? 'on' : ''}`} style={frame({ ...a, ...f, ...floorFrame(a) })}>
              <b>{levelsOf(a.kind).find((l) => l.level === f.level)?.name}</b>
            </span>
          )),
        )}
        {ghost && <span className="area-frame on" style={frame(ghost)} />}
      </div>
      {(cols > land.cols || rows > land.rows) && (
        <p className="muted small">
          A szintek a tájon kívül, külön sávban vannak: a táj {land.cols} × {land.rows} mező marad, a pálya vele együtt {cols} × {rows}.
        </p>
      )}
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
                {k.group === 'building' && a.kind !== 'market' && (
                  <select
                    className="small"
                    aria-label={`${k.name}: bejárat`}
                    title="Az épület melyik oldalán legyen a bejárat"
                    value={sideOf(a)}
                    onChange={(e) => reshape(i, withEntrance(a, e.target.value as Side, land))}
                  >
                    {SIDES.map(([side, name]) => (
                      <option key={side} value={side} disabled={!withEntrance(a, side, land)}>
                        Bejárat {name}
                      </option>
                    ))}
                  </select>
                )}
                {shapesOf(a.kind).length > 0 && (
                  <select
                    className="small"
                    aria-label={`${k.name}: alaprajz`}
                    title="Az épület alakja; a szárnyakhoz szükség esetén nagyobb lesz a helye"
                    value={a.shape ?? ''}
                    onChange={(e) => reshape(i, withShape(a, e.target.value as BuildingShape | '', land))}
                  >
                    <option value="">Téglalap</option>
                    {shapesOf(a.kind).map((shape) => (
                      <option key={shape} value={shape} disabled={!withShape(a, shape, land)}>
                        {SHAPE_NAMES[shape]}
                      </option>
                    ))}
                  </select>
                )}
                {levelsOf(a.kind).map(({ level, name }) => {
                  const on = !!a.floors?.some((f) => f.level === level);
                  if (level === 2 && !on && !a.floors?.some((f) => f.level === 1)) return null; // first the floor below it
                  return (
                    <button
                      key={level}
                      className={`small chip ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      title="A szint alaprajza a tájon kívülre, a pálya szélén egy külön sávba kerül, lépcső köti össze az épülettel"
                      onClick={() => {
                        const next = areas.map((x, j) => (j === i ? switchFloor(x, level) : x));
                        const room = !!layOut(next, land);
                        setNoRoom(
                          room
                            ? ''
                            : `${k.name}, ${name.toLowerCase()}: nem fér el, a pálya legfeljebb ${GRID_LIMITS.maxCols} × ${GRID_LIMITS.maxRows} mezős lehet.`,
                        );
                        if (room) onChange(next);
                      }}
                    >
                      {level < 0 ? '⬇' : '⬆'} {name}
                    </button>
                  );
                })}
                {k.group === 'town' && (
                  <>
                    {EXTRAS.map(({ id, label, title }) => {
                      const next = switchExtra(a, id, land.cols, land.rows);
                      const least = townLeast(townById(a.kind)!, { ...a, [id]: true });
                      return (
                        <button
                          key={id}
                          className={`small chip ${a[id] ? 'on' : ''}`}
                          aria-pressed={!!a[id]}
                          disabled={!next}
                          title={next ? title : `Nem fér el: így legalább ${least.w} × ${least.h} mezős táj kell hozzá`}
                          onClick={() => next && replace(i, [next])}
                        >
                          {label(a)}
                        </button>
                      );
                    })}
                    <button
                      className="small"
                      title="Ugyanitt, ugyanekkora településnek más utcái és házai lesznek"
                      onClick={() => replace(i, [nextVariant(a)])}
                    >
                      🎲 Másik elrendezés
                    </button>
                    <button
                      className="small"
                      aria-pressed={!!a.roads}
                      title="A főutca (és a déli utca) folytatódjon-e a pálya széléig"
                      onClick={() => replace(i, [{ ...a, roads: !a.roads }])}
                    >
                      🛣 Kivezető utak: {a.roads ? 'igen' : 'nem'}
                    </button>
                    <button
                      className="small"
                      disabled={areas.length - 1 + parts(a).length > MAX_AREAS}
                      title="A település külön utcákra és épületekre esik szét: egyenként levehetők, megfordíthatók, és pincét, emeletet kaphatnak"
                      onClick={() => {
                        setHover(null);
                        replace(i, parts(a));
                      }}
                    >
                      🧩 Szétszedés
                    </button>
                  </>
                )}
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
