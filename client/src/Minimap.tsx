import { memo, useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { TERRAINS, gridBox, hexToPixel, offsetToAxial, parseTerrainRows, hexKey, type BattleView, type Terrain } from '@rpg/shared';
import { showOnMap, watchView } from './mapView';

/** The same units as the big map's (the corner radius of a hex). */
const SIZE = 32;

/** The ground: one path per terrain type, drawn again only when the terrain changes. */
const Ground = memo(function Ground({
  terrainKey,
  cols,
  rows,
  viewBox,
  imageUrl,
}: Record<'terrainKey' | 'viewBox', string> & Size & { imageUrl: string | null }) {
  const parts = useMemo(() => {
    const terrain = parseTerrainRows(terrainKey ? terrainKey.split('\n') : [], cols, rows);
    const out = {} as Record<Terrain, string>;
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const { q, r } = offsetToAxial(col, row);
        const p = hexToPixel(q, r, SIZE);
        const t = terrain[hexKey(q, r)] ?? 'floor';
        // a box is enough at this size; a little too wide, so no gaps show between them
        out[t] = `${out[t] ?? ''}M${Math.round(p.x - 28.5)} ${Math.round(p.y - 25)}h57v50h-57z`;
      }
    return out;
  }, [terrainKey, cols, rows]);
  const box = gridBox(cols, rows);
  return (
    <svg className={`minimap-ground ${imageUrl ? 'has-bg' : ''}`} viewBox={viewBox} aria-hidden>
      {imageUrl && (
        <image href={imageUrl} x={box.minX * SIZE} y={box.minY * SIZE} width={box.width * SIZE} height={box.height * SIZE} preserveAspectRatio="none" />
      )}
      {(Object.keys(parts) as Terrain[]).map((t) => (
        <path key={t} d={parts[t]} fill={TERRAINS[t].color} className={`hex t-${t}`} />
      ))}
    </svg>
  );
});
interface Size {
  cols: number;
  rows: number;
}

/** The whole battle map small, with the creatures on it and the frame of what the big map shows; a click or a drag moves the big map there. */
export function Minimap({ battle, imageUrl, selectedId }: { battle: BattleView; imageUrl: string | null; selectedId: string | null }) {
  const { cols, rows, tokens } = battle;
  const svg = useRef<SVGSVGElement>(null);
  const frame = useRef<SVGRectElement>(null);
  useEffect(
    () =>
      watchView((r) => {
        const el = frame.current;
        if (!el) return;
        el.style.display = r ? '' : 'none';
        if (!r) return;
        el.setAttribute('x', String(r.x));
        el.setAttribute('y', String(r.y));
        el.setAttribute('width', String(r.w));
        el.setAttribute('height', String(r.h));
      }),
    [],
  );
  const box = gridBox(cols, rows);
  const viewBox = `${box.minX * SIZE} ${box.minY * SIZE} ${box.width * SIZE} ${box.height * SIZE}`;
  const go = (e: PointerEvent) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    showOnMap(p.x, p.y);
  };
  const dot = Math.max(box.width, box.height) * SIZE * 0.022; // the same on the screen whatever the size of the map
  return (
    <div className="minimap" title="Kattints vagy húzd: oda ugrik a térkép">
      <Ground terrainKey={battle.terrainRows.join('\n')} cols={cols} rows={rows} viewBox={viewBox} imageUrl={imageUrl} />
      <svg
        ref={svg}
        className="minimap-marks"
        viewBox={viewBox}
        role="img"
        aria-label="Minitérkép"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          go(e);
        }}
        onPointerMove={(e) => e.buttons & 1 && go(e)}
      >
        {tokens
          .filter((t) => !t.dead)
          .map((t) => {
            const p = hexToPixel(t.q, t.r, SIZE);
            return <circle key={t.id} cx={p.x} cy={p.y} r={t.id === selectedId ? dot * 1.5 : dot} className={`${t.kind} ${t.hidden ? 'dim' : ''}`} />;
          })}
        <rect ref={frame} className="minimap-frame" />
      </svg>
    </div>
  );
}
