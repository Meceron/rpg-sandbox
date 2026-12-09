import { useEffect, useMemo, useRef, useState } from 'react';
import { BIOMES, type MapStyle, GEN_LIMITS, SQRT3, biomeById, generateTerrain, renderMap, type AtlasMapView, type BiomeDef } from '@rpg/shared';
import { api } from './api';
import { NumInput } from './Panels';

const randomSeed = (): string => String(Math.floor(Math.random() * 1_000_000));
const pct = (v: number): number => Math.round(v * 100);

/** The hex size (px) of the playing picture: big enough to look good when zoomed, small enough for the browser and the 8 MB upload limit. */
export function playHexPx(cols: number, rows: number): number {
  const area = SQRT3 * (cols + 0.5) * (1.5 * rows + 0.5); // picture area in hex sizes squared
  return Math.max(10, Math.min(26, Math.floor(Math.sqrt(12_000_000 / area))));
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('A kép nem menthető.'))), 'image/jpeg', quality));
}

/**
 * The map generator of the world editor: pick a biome, size and seed, see the map, and put it on this battle map
 * (picture + hex layout + entrance in one go). Every biome is painted by the same renderer, so the maps look alike.
 */
export function MapGenerator({
  map,
  run,
  onReload,
}: {
  map: AtlasMapView;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onReload: () => Promise<unknown> | void;
}) {
  const [biomeId, setBiomeId] = useState(BIOMES[0].id);
  const biome: BiomeDef = biomeById(biomeId) ?? BIOMES[0];
  const [cols, setCols] = useState(map.battle?.cols ?? 40);
  const [rows, setRows] = useState(map.battle?.rows ?? 30);
  const [feet, setFeet] = useState(map.battle?.feetPerHex ?? 5);
  const [seed, setSeed] = useState(randomSeed);
  const [wall, setWall] = useState<number | null>(null); // null = the biome's default
  const [difficult, setDifficult] = useState<number | null>(null);
  const [water, setWater] = useState<number | null>(null);
  const [style, setStyle] = useState<MapStyle>('cartoon'); // the look: cartoon or realistic
  const [treeScale, setTreeScale] = useState(1); // size of the trees / rocks
  const [decorOn, setDecorOn] = useState(true); // flowers, fallen trees, bones ...
  const [decorDensity, setDecorDensity] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const decor = decorOn ? decorDensity : 0;

  const shares = { wall: wall ?? biome.gen.wall, difficult: difficult ?? biome.gen.difficult, water: water ?? biome.gen.water };
  const layout = useMemo(
    () => generateTerrain({ biome, cols, rows, seed, ...shares }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [biome, cols, rows, seed, shares.wall, shares.difficult, shares.water],
  );

  // the preview: the very same renderer at a small hex size (debounced while a slider moves)
  useEffect(() => {
    const t = setTimeout(() => {
      const el = canvas.current;
      if (!el) return;
      const img = renderMap(layout.terrain, layout.cols, layout.rows, { biome, seed, hexPx: 7, treeScale, decor, style });
      el.width = img.width;
      el.height = img.height;
      el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    }, 120);
    return () => clearTimeout(t);
  }, [layout, biome, seed, treeScale, decor, style]);

  const apply = () => {
    const hasWork = !!map.image || (map.battle?.terrain ?? []).some((line) => /[^.]/.test(line));
    if (hasWork && !confirm('A térkép képe és terepe lecserélődik a generáltra. Folytatod?')) return;
    void run(async () => {
      setBusy(true);
      setNote('Rajzolás…');
      try {
        await new Promise((r) => setTimeout(r, 30)); // let the "drawing" note appear before the heavy work
        const px = playHexPx(layout.cols, layout.rows);
        const img = renderMap(layout.terrain, layout.cols, layout.rows, { biome, seed, hexPx: px, treeScale, decor, style });
        const el = document.createElement('canvas');
        el.width = img.width;
        el.height = img.height;
        el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
        let blob = await toBlob(el, 0.9);
        for (const q of [0.8, 0.7, 0.6]) if (blob.size > 7.5 * 1024 * 1024) blob = await toBlob(el, q);
        setNote('Feltöltés…');
        await api.uploadAtlasImage(map.id, new File([blob], 'generalt.jpg', { type: 'image/jpeg' }));
        await api.updateAtlasMap(map.id, {
          kind: 'battle',
          battle: { cols: layout.cols, rows: layout.rows, feetPerHex: feet, terrain: layout.terrain, entrance: layout.entrance },
        });
        await onReload();
        setNote(`Kész: ${layout.cols} × ${layout.rows} hexa, ${img.width} × ${img.height} képpont.`);
      } finally {
        setBusy(false);
      }
    });
  };

  const slider = (label: string, value: number, set: (v: number) => void, min = 0, max = 70) => (
    <label className="gen-slider">
      {label} <b>{pct(value)}%</b>
      <input type="range" min={min} max={max} value={pct(value)} onChange={(e) => set(Number(e.target.value) / 100)} />
    </label>
  );

  return (
    <details className="panel map-generator">
      <summary>
        <b>🎲 Térkép generálása</b> <span className="muted small">biom, méret, seed → kép + hexa-terep egyben</span>
      </summary>
      <div className="row">
        <label>
          Biom
          <select
            value={biomeId}
            onChange={(e) => {
              setBiomeId(e.target.value);
              setWall(null);
              setDifficult(null);
              setWater(null);
            }}
          >
            {BIOMES.map((b) => (
              <option key={b.id} value={b.id}>
                {b.icon} {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Stílus
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as MapStyle)}
            title="Rajzfilmes: körvonalak, lapos színek. Realisztikus: puha átmenetek, textúrás talaj, lombtömeg, lágy árnyékok."
          >
            <option value="cartoon">🎨 Rajzfilmes</option>
            <option value="realistic">🌿 Realisztikus</option>
          </select>
        </label>
        <label>
          Oszlopok <NumInput width={56} value={cols} min={GEN_LIMITS.minCols} max={GEN_LIMITS.maxCols} onCommit={setCols} />
        </label>
        <label>
          Sorok <NumInput width={56} value={rows} min={GEN_LIMITS.minRows} max={GEN_LIMITS.maxRows} onCommit={setRows} />
        </label>
        <label>
          láb / mező <NumInput width={56} value={feet} min={1} max={100} onCommit={setFeet} />
        </label>
        <label>
          Seed <input style={{ width: 110 }} value={seed} onChange={(e) => setSeed(e.target.value)} />
        </label>
        <button title="Új véletlen térkép" onClick={() => setSeed(randomSeed())}>
          🎲 Új
        </button>
      </div>
      <p className="muted small">{biome.description}</p>
      <div className="row">
        {slider(biome.labels.wall, shares.wall, setWall)}
        {slider(biome.labels.difficult, shares.difficult, setDifficult)}
        {slider(biome.labels.water, shares.water, setWater)}
      </div>
      <div className="row">
        {biome.style.wall.kind !== 'solid' && slider(`${biome.labels.wall} mérete`, treeScale, setTreeScale, 50, 160)}
        <label className="gen-check" title="Virágok, gombák, kidőlt fák, csontok ... csak díszek: a járhatóságot nem érintik">
          <input type="checkbox" checked={decorOn} onChange={(e) => setDecorOn(e.target.checked)} /> Díszek
        </label>
        {decorOn && slider('Díszek sűrűsége', decorDensity, setDecorDensity, 25, 200)}
      </div>
      <div className="btn-row">
        <button className="primary" disabled={busy} onClick={apply}>
          ✔ Alkalmaz erre a térképre
        </button>
        {note && <span className="muted small">{note}</span>}
      </div>
      <canvas ref={canvas} className="gen-preview" />
    </details>
  );
}
