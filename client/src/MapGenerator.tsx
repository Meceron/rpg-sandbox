import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BIOMES,
  type MapStyle,
  type MapGenSettings,
  GEN_LIMITS,
  SQRT3,
  biomeById,
  generateTerrain,
  renderMap,
  sanitizeGenSettings,
  type AtlasMapView,
  type BiomeDef,
} from '@rpg/shared';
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
  onCreated,
}: {
  map: AtlasMapView;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onReload: () => Promise<unknown> | void;
  /** A new map was made from this one ("Új térkép belőle"): the editor selects it. */
  onCreated?: (id: string) => void;
}) {
  const saved = useMemo(() => sanitizeGenSettings(map.gen), [map.gen]); // the recipe this map was made from, if it was generated
  const [biomeId, setBiomeId] = useState(saved?.biome ?? BIOMES[0].id);
  const biome: BiomeDef = biomeById(biomeId) ?? BIOMES[0];
  const [cols, setCols] = useState(saved?.cols ?? map.battle?.cols ?? 40);
  const [rows, setRows] = useState(saved?.rows ?? map.battle?.rows ?? 30);
  const [feet, setFeet] = useState(saved?.feetPerHex ?? map.battle?.feetPerHex ?? 5);
  const [seed, setSeed] = useState(saved?.seed ?? randomSeed());
  const [wall, setWall] = useState<number | null>(saved?.wall ?? null); // null = the biome's default
  const [difficult, setDifficult] = useState<number | null>(saved?.difficult ?? null);
  const [water, setWater] = useState<number | null>(saved?.water ?? null);
  const [style, setStyle] = useState<MapStyle>(saved?.style ?? 'cartoon'); // the look: cartoon or realistic
  const [treeScale, setTreeScale] = useState(saved?.treeScale ?? 1); // size of the trees / rocks
  const [decorOn, setDecorOn] = useState(saved?.decorOn ?? true); // flowers, fallen trees, bones ...
  const [decorDensity, setDecorDensity] = useState(saved?.decorDensity ?? 1);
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

  /** The recipe as the panel holds it now (stored with the map). */
  const settings: MapGenSettings = {
    biome: biomeId,
    style,
    seed,
    cols: layout.cols,
    rows: layout.rows,
    feetPerHex: feet,
    wall: shares.wall,
    difficult: shares.difficult,
    water: shares.water,
    treeScale,
    decorOn,
    decorDensity,
  };

  /** Paint `terrain` with the panel's biome / style / seed and put the picture on map `target`; returns the picture's size. */
  const paintOnto = async (target: string, terrain: string[], cols: number, rows: number): Promise<string> => {
    await new Promise((r) => setTimeout(r, 30)); // let the "drawing" note appear before the heavy work
    const img = renderMap(terrain, cols, rows, { biome, seed, hexPx: playHexPx(cols, rows), treeScale, decor, style });
    const el = document.createElement('canvas');
    el.width = img.width;
    el.height = img.height;
    el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    let blob = await toBlob(el, 0.9);
    for (const q of [0.8, 0.7, 0.6]) if (blob.size > 7.5 * 1024 * 1024) blob = await toBlob(el, q);
    setNote('Feltöltés…');
    await api.uploadAtlasImage(target, new File([blob], 'generalt.jpg', { type: 'image/jpeg' }));
    return `${img.width} × ${img.height} képpont`;
  };

  /** Run a drawing job with the busy flag and a note; `job` returns the closing note. */
  const work = (job: () => Promise<string>) =>
    void run(async () => {
      setBusy(true);
      setNote('Rajzolás…');
      try {
        setNote(await job());
      } finally {
        setBusy(false);
      }
    });

  const hasTerrain = (map.battle?.terrain ?? []).some((line) => /[^.]/.test(line));

  // new layout + picture on this map
  const apply = () => {
    if ((!!map.image || hasTerrain) && !confirm('A térkép képe és terepe lecserélődik a generáltra. Folytatod?')) return;
    work(async () => {
      const size = await paintOnto(map.id, layout.terrain, layout.cols, layout.rows);
      await api.updateAtlasMap(map.id, {
        kind: 'battle',
        battle: { cols: layout.cols, rows: layout.rows, feetPerHex: feet, terrain: layout.terrain, entrance: layout.entrance },
        gen: settings,
      });
      await onReload();
      return `Kész: ${layout.cols} × ${layout.rows} hexa, ${size}.`;
    });
  };

  // the same layout (as it is on the map now, with every hand edit), painted again in the chosen style
  const redraw = () => {
    const b = map.battle;
    if (!b || !hasTerrain) return;
    if (!confirm('A kép újrarajzolódik a térkép mostani terepéből a kiválasztott biom, stílus és seed szerint (a terep nem változik). Folytatod?')) return;
    work(async () => {
      const size = await paintOnto(map.id, b.terrain, b.cols, b.rows);
      await api.updateAtlasMap(map.id, { gen: { ...settings, cols: b.cols, rows: b.rows, feetPerHex: b.feetPerHex } });
      await onReload();
      return `Újrarajzolva a mostani terepből: ${b.cols} × ${b.rows} hexa, ${size}.`;
    });
  };

  // a new map next to this one from the panel's settings; this map stays as it is
  const spawn = () =>
    work(async () => {
      const created = await api.createAtlasMap({
        name: `${map.name} (${biome.name.toLowerCase()}, ${seed})`.slice(0, 80),
        parentId: map.parentId,
        kind: 'battle',
      });
      const size = await paintOnto(created.id, layout.terrain, layout.cols, layout.rows);
      await api.updateAtlasMap(created.id, {
        battle: { cols: layout.cols, rows: layout.rows, feetPerHex: feet, terrain: layout.terrain, entrance: layout.entrance },
        gen: settings,
      });
      await onReload();
      onCreated?.(created.id);
      return `Új térkép kész: ${layout.cols} × ${layout.rows} hexa, ${size}.`;
    });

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
      <p className="muted small">
        {biome.description}
        {saved && ' · A beállítások a térképhez mentve vannak.'}
      </p>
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
        <button disabled={busy} onClick={spawn} title="Új harci térkép jön létre ugyanezzel a beállítással, ez a térkép változatlan marad">
          ➕ Új térkép belőle
        </button>
        <button
          disabled={busy || !hasTerrain}
          onClick={redraw}
          title="A térkép mostani terepét (a kézi javításokkal együtt) rajzolja újra a kiválasztott biom és stílus szerint; a terep nem változik"
        >
          🖌 Kép újrarajzolása a mostani terepből
        </button>
        {note && <span className="muted small">{note}</span>}
      </div>
      <canvas ref={canvas} className="gen-preview" />
    </details>
  );
}
