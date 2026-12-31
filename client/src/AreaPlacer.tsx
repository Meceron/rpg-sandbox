import { useState, type PointerEvent, type ReactNode } from 'react';
import { AREA_KINDS, MAX_AREAS, areaFrame, areaKindById, areaParts, fitArea, nextVariant, pictureCell, type AreaKind, type GenArea } from '@rpg/shared';

type Cell = { col: number; row: number };

/** The area a gesture makes: a drag gives its corners, a plain click one of the usual size around the cell. */
export function areaOf(kind: string, from: Cell, to: Cell, cols: number, rows: number): GenArea | null {
  const k = areaKindById(kind);
  if (!k) return null;
  const extra = k.group === 'town' ? { roads: true } : {};
  const w = Math.abs(from.col - to.col) + 1;
  const h = Math.abs(from.row - to.row) + 1;
  if (w < 3 && h < 3) return fitArea({ kind, col: from.col - Math.floor(k.w / 2), row: from.row - Math.floor(k.h / 2), w: k.w, h: k.h, ...extra }, cols, rows);
  return fitArea({ kind, col: Math.min(from.col, to.col), row: Math.min(from.row, to.row), w, h, ...extra }, cols, rows);
}

const GROUPS: { group: AreaKind['group']; label: string; aria: string }[] = [
  { group: 'town', label: 'Település:', aria: 'Lerakható települések' },
  { group: 'land', label: 'Táj:', aria: 'Lerakható tájak' },
  { group: 'road', label: 'Út:', aria: 'Lerakható utak' },
  { group: 'building', label: 'Épület:', aria: 'Lerakható épületek' },
];

/** What the hint says of the kind picked. */
function hintOf(k: AreaKind, cols: number, rows: number): string {
  const least = `legalább ${k.minW} × ${k.minH}`;
  if (cols < k.minW || rows < k.minH) return `${k.icon} ${k.name}: ${least} mezős pálya kell hozzá, ez csak ${cols} × ${rows}.`;
  if (k.group === 'road')
    return `${k.icon} ${k.name}: húzd végig a képen, keletre–nyugatra vagy északra–délre. Víz fölött híd lesz belőle, épületen nem megy át.`;
  const size = `kattints a képre (${Math.min(cols, k.w)} × ${Math.min(rows, k.h)} mező), vagy húzd ki a méretét (${least})`;
  if (k.group === 'town') return `${k.icon} ${k.name}: ${size}. Utcák, piactér, fogadó, bolt, templom és házak kerülnek rá egyszerre.`;
  return `${k.icon} ${k.name}: ${size}.`;
}

/** Landscapes, roads, buildings and settlements placed on the generator's preview (`children`): pick a kind, then click or drag on the picture. */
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
  const parts = (a: GenArea) => areaParts(a, cols, rows);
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
            ? hintOf(picked, cols, rows)
            : 'Válassz egy települést, tájat, utat vagy épületet, és rakd le a képen.'}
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
          if (ghost) onChange([...areas, ghost]);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {children}
        {areas.map((a, i) => (
          <span key={i} className={`area-frame ${hover === i ? 'on' : ''}`} style={frame(a)} />
        ))}
        {ghost && <span className="area-frame on" style={frame(ghost)} />}
      </div>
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
                  <button
                    className="small"
                    title="A bejárat az épület másik (északi vagy déli) oldalára kerül"
                    onClick={() => replace(i, [{ ...a, flip: !a.flip }])}
                  >
                    ↕ Bejárat {a.flip ? 'északon' : 'délen'}
                  </button>
                )}
                {k.group === 'town' && (
                  <>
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
                      title="A település külön utcákra és épületekre esik szét: egyenként levehetők, megfordíthatók"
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
