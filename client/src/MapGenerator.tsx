import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BIOMES,
  type MapStyle,
  type MapGenSettings,
  GEN_LIMITS,
  SQRT3,
  biomeById,
  generateTerrain,
  renderMap,
  fractionToCell,
  sanitizeGenSettings,
  type AtlasMapView,
  type BiomeDef,
  type ClientMsg,
  type GeneratedTerrain,
  type RoomView,
} from '@rpg/shared';
import { api, uploadRoomMap, type Session } from './api';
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

/** What the panel hands to its buttons: the layout it made, its recipe, and the way to paint and run a drawing job. */
export interface GenKit {
  layout: GeneratedTerrain;
  settings: MapGenSettings;
  biome: BiomeDef;
  busy: boolean;
  /** Paint `terrain` in the panel's biome / style / seed at the playing size and encode it as a JPEG file (under the upload limit). */
  paint: (terrain: string[], cols: number, rows: number) => Promise<{ file: File; size: string }>;
  /** Run a drawing job with the busy flag and a note; `job` returns the closing note. */
  work: (job: () => Promise<string>) => void;
  setNote: (note: string) => void;
}

/**
 * The map generator's panel: pick a biome, size and seed, see the map. What to do with it is up to the buttons (`children`):
 * the world editor puts it on an atlas map, an adventure puts it under the battle grid. Every biome is painted by the same
 * renderer, so the maps look alike.
 */
export function MapGenPanel({
  title,
  hint,
  boxed,
  initial,
  run,
  children,
}: {
  title: string;
  hint: string;
  /** A box of the adventure screen (folds and moves with the others, its title line is a heading) instead of a fold-out of the editor. */
  boxed?: boolean;
  /** The recipe to start from (a stored one), and the sizes to use without one. */
  initial: { saved: MapGenSettings | null; cols: number; rows: number; feet: number };
  /** Runs a job and shows its errors (the world editor's own runner); without it the panel shows errors itself. */
  run?: (fn: () => Promise<unknown>) => Promise<void>;
  children: (kit: GenKit) => ReactNode;
}) {
  const { saved } = initial;
  const [biomeId, setBiomeId] = useState(saved?.biome ?? BIOMES[0].id);
  const biome: BiomeDef = biomeById(biomeId) ?? BIOMES[0];
  const [cols, setCols] = useState(saved?.cols ?? initial.cols);
  const [rows, setRows] = useState(saved?.rows ?? initial.rows);
  const [feet, setFeet] = useState(saved?.feetPerHex ?? initial.feet);
  const [seed, setSeed] = useState(saved?.seed ?? randomSeed());
  const [wall, setWall] = useState<number | null>(saved?.wall ?? null); // null = the biome's default
  const [difficult, setDifficult] = useState<number | null>(saved?.difficult ?? null);
  const [water, setWater] = useState<number | null>(saved?.water ?? null);
  const [style, setStyle] = useState<MapStyle>(saved?.style ?? 'cartoon'); // the look: cartoon or realistic
  const [treeScale, setTreeScale] = useState(saved?.treeScale ?? 1); // size of the trees / rocks
  const [decorOn, setDecorOn] = useState(saved?.decorOn ?? true); // flowers, fallen trees, bones ...
  const [decorDensity, setDecorDensity] = useState(saved?.decorDensity ?? 1);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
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

  const paint: GenKit['paint'] = async (terrain, c, r) => {
    await new Promise((res) => setTimeout(res, 30)); // let the "drawing" note appear before the heavy work
    const img = renderMap(terrain, c, r, { biome, seed, hexPx: playHexPx(c, r), treeScale, decor, style });
    const el = document.createElement('canvas');
    el.width = img.width;
    el.height = img.height;
    el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    let blob = await toBlob(el, 0.9);
    for (const q of [0.8, 0.7, 0.6]) if (blob.size > 7.5 * 1024 * 1024) blob = await toBlob(el, q);
    return { file: new File([blob], 'generalt.jpg', { type: 'image/jpeg' }), size: `${img.width} × ${img.height} képpont` };
  };

  const work = (job: () => Promise<string>) => {
    const body = async () => {
      setBusy(true);
      setError('');
      setNote('Rajzolás…');
      try {
        setNote(await job());
      } finally {
        setBusy(false);
      }
    };
    if (run) void run(body);
    else
      void body().catch((e: Error) => {
        setNote('');
        setError(e.message);
      });
  };

  const slider = (label: string, value: number, set: (v: number) => void, min = 0, max = 70) => (
    <label className="gen-slider">
      {label} <b>{pct(value)}%</b>
      <input type="range" min={min} max={max} value={pct(value)} onChange={(e) => set(Number(e.target.value) / 100)} />
    </label>
  );

  const body = (
    <>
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
        {saved && ' · Mentett beállításokból indult.'}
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
        {children({ layout, settings, biome, busy, paint, work, setNote })}
        {note && <span className="muted small">{note}</span>}
      </div>
      {error && <p className="error small">{error}</p>}
      <canvas ref={canvas} className="gen-preview" />
    </>
  );

  if (boxed)
    return (
      <section className="panel map-generator boxed">
        <h3>{title}</h3>
        <p className="muted small">{hint}</p>
        {body}
      </section>
    );
  return (
    <details className="panel map-generator">
      <summary>
        <b>{title}</b> <span className="muted small">{hint}</span>
      </summary>
      {body}
    </details>
  );
}

/** The world editor's generator: the result goes onto an atlas battle map (or a new one next to it). */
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
  const hasTerrain = (map.battle?.terrain ?? []).some((line) => /[^.]/.test(line));
  return (
    <MapGenPanel
      title="🎲 Térkép generálása"
      hint="biom, méret, seed → kép + hexa-terep egyben"
      initial={{ saved, cols: map.battle?.cols ?? 40, rows: map.battle?.rows ?? 30, feet: map.battle?.feetPerHex ?? 5 }}
      run={run}
    >
      {({ layout, settings, biome, busy, paint, work }) => {
        const battle = { cols: layout.cols, rows: layout.rows, feetPerHex: settings.feetPerHex, terrain: layout.terrain, entrance: layout.entrance };
        // new layout + picture on this map
        const apply = () => {
          if ((!!map.image || hasTerrain) && !confirm('A térkép képe és terepe lecserélődik a generáltra. Folytatod?')) return;
          work(async () => {
            const { file, size } = await paint(layout.terrain, layout.cols, layout.rows);
            await api.uploadAtlasImage(map.id, file);
            await api.updateAtlasMap(map.id, { kind: 'battle', battle, gen: settings });
            await onReload();
            return `Kész: ${layout.cols} × ${layout.rows} hexa, ${size}.`;
          });
        };
        // the same layout (as it is on the map now, with every hand edit), painted again in the chosen style
        const redraw = () => {
          const b = map.battle;
          if (!b || !hasTerrain) return;
          if (!confirm('A kép újrarajzolódik a térkép mostani terepéből a kiválasztott biom, stílus és seed szerint (a terep nem változik). Folytatod?'))
            return;
          work(async () => {
            const { file, size } = await paint(b.terrain, b.cols, b.rows);
            await api.uploadAtlasImage(map.id, file);
            await api.updateAtlasMap(map.id, { gen: { ...settings, cols: b.cols, rows: b.rows, feetPerHex: b.feetPerHex } });
            await onReload();
            return `Újrarajzolva a mostani terepből: ${b.cols} × ${b.rows} hexa, ${size}.`;
          });
        };
        // a new map next to this one from the panel's settings; this map stays as it is
        const spawn = () =>
          work(async () => {
            const created = await api.createAtlasMap({
              name: `${map.name} (${biome.name.toLowerCase()}, ${settings.seed})`.slice(0, 80),
              parentId: map.parentId,
              kind: 'battle',
            });
            const { file, size } = await paint(layout.terrain, layout.cols, layout.rows);
            await api.uploadAtlasImage(created.id, file);
            await api.updateAtlasMap(created.id, { battle, gen: settings });
            await onReload();
            onCreated?.(created.id);
            return `Új térkép kész: ${layout.cols} × ${layout.rows} hexa, ${size}.`;
          });
        return (
          <>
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
          </>
        );
      }}
    </MapGenPanel>
  );
}

/**
 * The generator inside an adventure (DM): the picture becomes a map of the adventure, goes under the battle grid, and the
 * grid gets the generated terrain and the party's entrance - the battle is ready to play in one click.
 */
export function BattleMapGenerator({ view, send, session }: { view: RoomView; send: (m: ClientMsg) => void; session: Session }) {
  const b = view.battle;
  const hasWork = !!b.background || b.terrainRows.some((line) => /[^.]/.test(line));
  return (
    <MapGenPanel
      title="🎲 Pálya generálása"
      hint="biom, méret, seed → kép + terep + belépési pont a harci pályára"
      boxed
      initial={{ saved: null, cols: Math.min(b.cols, GEN_LIMITS.maxCols), rows: Math.min(b.rows, GEN_LIMITS.maxRows), feet: b.feetPerHex ?? 5 }}
    >
      {({ layout, settings, biome, busy, paint, work }) => (
        <button
          className="primary"
          disabled={busy}
          title="A kép új térképként a kalandba kerül és a rács alá; a rács és a terep a generáltra cserélődik, a csapat belépési pontja is kijelölődik"
          onClick={() => {
            if (hasWork && !confirm('A harci pálya háttere és terepe lecserélődik a generáltra. Folytatod?')) return;
            work(async () => {
              const { file, size } = await paint(layout.terrain, layout.cols, layout.rows);
              const { id } = await uploadRoomMap(session, file, { name: `${biome.name} (${settings.seed})`.slice(0, 60) });
              send({ type: 'setBattleBackground', mapId: id, cols: layout.cols, rows: layout.rows, feetPerHex: settings.feetPerHex, opacity: 1 });
              send({ type: 'setTerrainRows', rows: layout.terrain });
              send({ type: 'setEntrance', cell: fractionToCell(layout.cols, layout.rows, layout.entrance.x, layout.entrance.y) });
              return `Kész: ${layout.cols} × ${layout.rows} hexa, ${size}.`;
            });
          }}
        >
          🎮 Pálya erre a csatára
        </button>
      )}
    </MapGenPanel>
  );
}
