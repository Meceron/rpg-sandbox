import { memo, useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { TERRAINS, gridBox, hexToPixel, offsetToAxial, parseTerrainRows, pictureBox, hexKey, type BattleView, type GridBox, type Terrain } from '@rpg/shared';
import { showOnMap, watchView, type MapRect } from './mapView';

/** The same units as the big map's (the corner radius of a hex). */
const SIZE = 32;
/** The frame of what the big map shows is drawn this often while it moves. */
const FRAME_MS = 120;

/** The ground: one path per terrain type, drawn again only when the terrain changes; the box is the picture's place (numbers, so that memo sees no change). */
const Ground = memo(function Ground({
  terrainKey,
  cols,
  rows,
  viewBox,
  imageUrl,
  minX,
  minY,
  width,
  height,
}: Record<'terrainKey' | 'viewBox', string> & Size & { imageUrl: string | null } & GridBox) {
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
  return (
    <svg className={`minimap-ground ${imageUrl ? 'has-bg' : ''}`} viewBox={viewBox} aria-hidden>
      {imageUrl && <image href={imageUrl} x={minX * SIZE} y={minY * SIZE} width={width * SIZE} height={height * SIZE} preserveAspectRatio="none" />}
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
  const pointing = useRef(false); // the map moves because of a click here: the frame goes with the pointer at once
  useEffect(() => {
    // The frame follows a movement a few times a second: a change here makes the browser put the window together from the map down to the
    // console, not only the map, and doing that in every frame is what a movement can not afford.
    let seen: MapRect | null = null;
    let timer = 0;
    const draw = () => {
      const el = frame.current;
      if (!el) return;
      el.style.display = seen ? '' : 'none';
      if (!seen) return;
      el.setAttribute('x', String(seen.x));
      el.setAttribute('y', String(seen.y));
      el.setAttribute('width', String(seen.w));
      el.setAttribute('height', String(seen.h));
    };
    const stop = watchView((r) => {
      const first = !seen || !timer;
      seen = r;
      if (first || pointing.current) draw();
      timer ||= window.setTimeout(() => {
        timer = 0;
        draw();
      }, FRAME_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  const box = gridBox(cols, rows);
  const viewBox = `${box.minX * SIZE} ${box.minY * SIZE} ${box.width * SIZE} ${box.height * SIZE}`;
  const go = (e: PointerEvent) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    pointing.current = true;
    showOnMap(p.x, p.y);
    pointing.current = false;
  };
  const dot = Math.max(box.width, box.height) * SIZE * 0.022; // the same on the screen whatever the size of the map
  return (
    <div className="minimap" title="Kattints vagy húzd: oda ugrik a térkép">
      <Ground
        terrainKey={battle.terrainRows.join('\n')}
        cols={cols}
        rows={rows}
        viewBox={viewBox}
        imageUrl={imageUrl}
        {...pictureBox(cols, rows, battle.background?.frame)}
      />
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
