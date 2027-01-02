import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BIOMES,
  type MapStyle,
  type MapGenSettings,
  ANNEX,
  GEN_LIMITS,
  SQRT3,
  biomeById,
  builtOf,
  generateMap,
  groundOnly,
  hasTown,
  landOf,
  layOut,
  onGround,
  regrid,
  sanitizeAreas,
  stampAreas,
  stillThere,
  FURNITURE_LIMITS,
  furnishAreas,
  furnitureLight,
  fractionToCell,
  sanitizeGenSettings,
  GENERATED_NAME,
  type AtlasMapView,
  type BiomeDef,
  type ClientMsg,
  type Furniture,
  type GenArea,
  type LaidOut,
  type GeneratedTerrain,
  type RoomView,
  type WaterForm,
} from '@rpg/shared';
import { api, uploadRoomMap, type Session } from './api';
import { landOf as landShown } from './FoeIdeas';
import { AreaPlacer } from './AreaPlacer';
import { paintPicture } from './mapPainter';
import { NumInput } from './Panels';

export { GENERATED_NAME };

const randomSeed = (): string => String(Math.floor(Math.random() * 1_000_000));
const pct = (v: number): number => Math.round(v * 100);

/** The hex size (px) of the playing picture: big enough to look good when zoomed, small enough for the browser and the 8 MB upload limit. The photo style has finer detail to show. */
export function playHexPx(cols: number, rows: number, style: MapStyle = 'cartoon'): number {
  const area = SQRT3 * (cols + 0.5) * (1.5 * rows + 0.5); // picture area in hex sizes squared
  return Math.max(10, Math.min(style === 'photo' ? 36 : 26, Math.floor(Math.sqrt(12_000_000 / area))));
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('A kép nem menthető.'))), 'image/jpeg', quality));
}

/** Paint a terrain at the playing size as a JPEG file under the upload limit. The furniture of the buildings is left to the objects on the map. */
export async function paintMap(
  terrain: string[],
  cols: number,
  rows: number,
  look: { biome: BiomeDef; seed: string; treeScale: number; decor: number; style: MapStyle; areas: GenArea[] },
): Promise<{ file: File; size: string }> {
  await new Promise((res) => setTimeout(res, 30)); // let the "drawing" note appear before the heavy work
  const img = await paintPicture(terrain, cols, rows, { ...look, bare: true, hexPx: playHexPx(cols, rows, look.style) });
  const el = document.createElement('canvas');
  el.width = img.width;
  el.height = img.height;
  el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  let blob = await toBlob(el, 0.9);
  for (const q of [0.8, 0.7, 0.6]) if (blob.size > 7.5 * 1024 * 1024) blob = await toBlob(el, q);
  return { file: new File([blob], 'generalt.jpg', { type: 'image/jpeg' }), size: `${img.width} × ${img.height} képpont` };
}

type Furnished = ReturnType<typeof furnishAreas>;

/** What to tell the DM of the furniture that came with the buildings; `current` is what stood on the map before. */
function furnitureNote({ drop, add }: Furnished, current: Furniture[]): string {
  if (!add.length) return '';
  const free = Math.max(0, FURNITURE_LIMITS.items - (current.length - drop.length));
  const put = add.slice(0, free);
  const fires = put.filter(furnitureLight).length;
  return (
    ` ${put.length} bútor került a pályára, a Berendezés fülön mozgatható és törölhető.` +
    (fires ? ` ${fires} tűz és gyertya világít: félhomályban és sötétben látszik (Köd fül).` : '') +
    (put.length < add.length ? ` ${add.length - put.length} bútor nem fért el (legfeljebb ${FURNITURE_LIMITS.items} tárgy lehet egy pályán).` : '')
  );
}

/** The furniture of an atlas map after a drawing (the server gives the new pieces their ids). */
const furnitureAfter = ({ drop, add }: Furnished, current: Furniture[]): Furniture[] => [
  ...current.filter((f) => !drop.includes(f.id)),
  ...(add as Furniture[]),
];

/** What an adventure keeps in this browser of its generated background (it stores no recipe); cleaned before use. */
const readStored = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const store = (key: string, value: unknown): void => {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* a full or blocked storage: it lives as long as the panel */
  }
};
const drawnKey = (key: string): string => `${key}:drawn`;
const readDrawn = (key: string): LaidOut | null => {
  const v = readStored(drawnKey(key)) as Partial<LaidOut> | null;
  return v && Number.isInteger(v.cols) && Number.isInteger(v.rows) ? { cols: v.cols!, rows: v.rows!, areas: sanitizeAreas(v.areas, v.cols!, v.rows!) } : null;
};
const ownAreas = (areas: GenArea[]): GenArea[] => areas.filter((a) => a.kind !== ANNEX);

/** The landscape's part of the grid: without the strip the last drawing put beside it, when that is still there. */
export function landOnGrid(drawn: LaidOut | null, cols: number, rows: number, terrain?: string[]): { cols: number; rows: number } {
  const was = terrain && stillThere(drawn, terrain);
  return was ? landOf(was.areas, cols, rows) : { cols, rows };
}

/** The areas put onto a hand-painted terrain: the landscape as it is, with the strip of the floors beside it. */
const placeAreas = (terrain: string[], on: GenKit['onGrid'], biome: BiomeDef): string[] =>
  stampAreas(regrid(terrain, on.land, on.cols, on.rows), on.cols, on.rows, on.areas, biome);

/** What the panel hands to its buttons: the layout it made, its recipe, and the way to paint and run a drawing job. */
export interface GenKit {
  layout: GeneratedTerrain;
  settings: MapGenSettings;
  biome: BiomeDef;
  busy: boolean;
  /** The placed landscapes and buildings; the size with the strip of their floors: for a new terrain, and for the one on the grid. */
  fresh: LaidOut;
  onGrid: LaidOut & { land: { cols: number; rows: number } };
  /** What the terrain on the grid was last made with (an adventure's), and the way to note it. */
  drawn: LaidOut | null;
  drew: (made: LaidOut) => void;
  /** Paint `terrain` with the areas `on` it in the panel's biome / style / seed at the playing size and encode it as a JPEG file (under the upload limit). */
  paint: (terrain: string[], on: LaidOut) => Promise<{ file: File; size: string }>;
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
  open,
  initial,
  look,
  size,
  painted,
  areaKey,
  run,
  children,
}: {
  title: string;
  hint: string;
  /** A part of the adventure's DM tools (no preview, a plain heading) instead of a fold-out of the editor. */
  boxed?: boolean;
  open?: boolean;
  /** The recipe to start from (a stored one), and the sizes to use without one. */
  initial: { saved: MapGenSettings | null; cols: number; rows: number; feet: number };
  /** What the picture under the grid shows now (an adventure's): the panel goes on with that landscape and style. */
  look?: { land?: string; style?: MapStyle };
  /** The size is somebody else's (the adventure's grid, set in the DM tools): the panel has no size fields and follows it. */
  size?: { cols: number; rows: number };
  /** The hand-painted terrain of the grid: the preview shows the areas on it instead of on a generated map. */
  painted?: string[];
  /** Remember the placed areas in this browser under this name (an adventure stores no recipe). */
  areaKey?: string;
  /** Runs a job and shows its errors (the world editor's own runner); without it the panel shows errors itself. */
  run?: (fn: () => Promise<unknown>) => Promise<void>;
  children: (kit: GenKit) => ReactNode;
}) {
  const { saved } = initial;
  const [biomeId, setBiomeId] = useState(saved?.biome ?? biomeById(look?.land ?? '')?.id ?? BIOMES[0].id);
  const biome: BiomeDef = biomeById(biomeId) ?? BIOMES[0];
  // the size here is the landscape's; the strip of the floors comes on top (see layOut)
  const start = saved ? landOf(saved.areas ?? [], saved.cols, saved.rows) : initial;
  const [ownCols, setCols] = useState(start.cols);
  const [ownRows, setRows] = useState(start.rows);
  const [drawn, setDrawn] = useState<LaidOut | null>(() => (areaKey ? readDrawn(areaKey) : null));
  const { cols: gridCols, rows: gridRows } = size ? landOnGrid(drawn, size.cols, size.rows, painted) : { cols: ownCols, rows: ownRows };
  const cols = size ? Math.min(GEN_LIMITS.maxCols, Math.max(GEN_LIMITS.minCols, gridCols)) : ownCols;
  const rows = size ? Math.min(GEN_LIMITS.maxRows, Math.max(GEN_LIMITS.minRows, gridRows)) : ownRows;
  const [feet, setFeet] = useState(saved?.feetPerHex ?? initial.feet);
  const [seed, setSeed] = useState(saved?.seed ?? randomSeed());
  const [wall, setWall] = useState<number | null>(saved?.wall ?? null); // null = the biome's default
  const [difficult, setDifficult] = useState<number | null>(saved?.difficult ?? null);
  const [water, setWater] = useState<number | null>(saved?.water ?? null);
  const [waterForm, setWaterForm] = useState<WaterForm | undefined>(saved?.waterForm); // undefined = the biome's own mix
  const [style, setStyle] = useState<MapStyle>(saved?.style ?? look?.style ?? 'cartoon'); // the look: cartoon, realistic or photo
  // another picture came under the grid (a scene was started, or its first map is ready): the next drawing is like that one
  const lookKey = `${look?.land ?? ''}/${look?.style ?? ''}`;
  const [lookSeen, setLookSeen] = useState(lookKey);
  if (lookSeen !== lookKey) {
    setLookSeen(lookKey);
    const shown = biomeById(look?.land ?? '');
    if (shown && shown.id !== biomeId) pickBiome(shown.id);
    if (look?.style) setStyle(look.style);
  }
  const [treeScale, setTreeScale] = useState(saved?.treeScale ?? 1); // size of the trees / rocks
  const [decorOn, setDecorOn] = useState(saved?.decorOn ?? true); // flowers, fallen trees, bones ...
  const [decorDensity, setDecorDensity] = useState(saved?.decorDensity ?? 1);
  /** Another landscape, with its own shares of walls and water. */
  function pickBiome(id: string) {
    setBiomeId(id);
    setWall(null);
    setDifficult(null);
    setWater(null);
  }
  const [rawAreas, setRawAreas] = useState<GenArea[]>(() => {
    const list = saved?.areas ?? (areaKey ? readStored(areaKey) : []);
    return Array.isArray(list) ? ownAreas(list as GenArea[]) : [];
  });
  // an adventure's grid may be bigger than a generated map: the areas on it, and on a new terrain
  const onGrid = useMemo(() => {
    const land = { cols: gridCols, rows: gridRows };
    const areas = sanitizeAreas(rawAreas, gridCols, gridRows);
    return { ...(layOut(areas, land) ?? groundOnly(areas, land)), land };
  }, [rawAreas, gridCols, gridRows]);
  const fresh = useMemo(() => {
    const areas = sanitizeAreas(rawAreas, cols, rows);
    return layOut(areas, { cols, rows }) ?? groundOnly(areas, { cols, rows });
  }, [rawAreas, cols, rows]);
  const areas = useMemo(() => ownAreas(onGrid.areas), [onGrid]);
  const setAreas = (list: GenArea[]) => {
    setRawAreas(list);
    if (areaKey) store(areaKey, list.length ? list : null);
  };
  const drew = (made: LaidOut) => {
    const { cols, rows, areas } = made;
    setDrawn({ cols, rows, areas });
    if (areaKey) store(drawnKey(areaKey), areas.some((a) => a.kind === ANNEX) ? { cols, rows, areas } : null);
  };
  const [areasOpen, setAreasOpen] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const decor = decorOn ? decorDensity : 0;

  const shares = { wall: wall ?? biome.gen.wall, difficult: difficult ?? biome.gen.difficult, water: water ?? biome.gen.water };
  const { wall: wallShare, difficult: difficultShare, water: waterShare } = shares;
  const layout = useMemo(
    () => generateMap({ biome, seed, wall: wallShare, difficult: difficultShare, water: waterShare, waterForm, ...fresh }),
    [biome, seed, wallShare, difficultShare, waterShare, waterForm, fresh],
  );
  const showPreview = !boxed || areasOpen;
  const paintedText = painted?.join('\n'); // the table's state arrives anew with every message: only a real change draws again
  const shown = useMemo(() => {
    if (paintedText === undefined) return { ...layout, areas: fresh.areas, land: { cols, rows } };
    return { ...onGrid, terrain: placeAreas(paintedText.split('\n'), onGrid, biome) };
  }, [paintedText, layout, fresh, onGrid, cols, rows, biome]);

  // the preview: the very same renderer at a small hex size (debounced while a slider moves)
  useEffect(() => {
    if (!showPreview) return;
    let current = true;
    const draw = async () => {
      const img = await paintPicture(shown.terrain, shown.cols, shown.rows, { biome, seed, hexPx: 7, treeScale, decor, style, areas: shown.areas });
      const el = canvas.current;
      if (!current || !el) return;
      el.width = img.width;
      el.height = img.height;
      el.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    };
    const t = setTimeout(() => void draw().catch((e: Error) => current && setError(e.message)), 120);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [showPreview, shown, biome, seed, treeScale, decor, style]);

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
    ...(waterForm ? { waterForm } : {}),
    treeScale,
    decorOn,
    decorDensity,
    ...(fresh.areas.length ? { areas: fresh.areas } : {}),
  };

  const paint: GenKit['paint'] = (terrain, on) => paintMap(terrain, on.cols, on.rows, { biome, seed, treeScale, decor, style, areas: on.areas });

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

  // the shares only matter when a new terrain is generated: in the adventure they are folded away, the painted terrain is the DM's own
  const shareRow = (
    <div className="row">
      {slider(biome.labels.wall, shares.wall, setWall)}
      {slider(biome.labels.difficult, shares.difficult, setDifficult)}
      {slider(biome.labels.water, shares.water, setWater)}
      <label title="Folyó: kanyargó meder a pálya egyik szélétől a másikig, gázlókkal; sok víznél több folyó. Tavak: néhány kerek tó. A víz mennyiségét a csúszka adja.">
        Víz elrendezése
        <select value={waterForm ?? ''} onChange={(e) => setWaterForm((e.target.value || undefined) as WaterForm | undefined)}>
          <option value="">A biom szerint</option>
          <option value="river">🏞 Folyó</option>
          <option value="lake">💧 Tavak</option>
        </select>
      </label>
    </div>
  );
  const sliders = size ? (
    <details>
      <summary className="muted small">Új terep generálásának beállításai (a festett terepet nem érintik)</summary>
      {shareRow}
    </details>
  ) : (
    shareRow
  );

  const placer = (
    <AreaPlacer cols={shown.cols} rows={shown.rows} land={shown.land} areas={ownAreas(shown.areas)} onChange={setAreas}>
      <canvas ref={canvas} className="gen-preview" />
    </AreaPlacer>
  );

  const body = (
    <>
      <div className="row">
        <label>
          Biom
          <select value={biomeId} onChange={(e) => pickBiome(e.target.value)}>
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
            title="Rajzfilmes: körvonalak, lapos színek. Realisztikus: puha átmenetek, textúrás talaj, lombtömeg, lágy árnyékok. Hiperrealisztikus: fotókból készült talaj, valódi napfény és árnyék; lassabban készül el."
          >
            <option value="cartoon">🎨 Rajzfilmes</option>
            <option value="realistic">🌿 Realisztikus</option>
            <option value="photo">📷 Hiperrealisztikus</option>
          </select>
        </label>
        {!size && (
          <>
            <label>
              Oszlopok <NumInput width={56} value={cols} min={GEN_LIMITS.minCols} max={GEN_LIMITS.maxCols} onCommit={setCols} />
            </label>
            <label>
              Sorok <NumInput width={56} value={rows} min={GEN_LIMITS.minRows} max={GEN_LIMITS.maxRows} onCommit={setRows} />
            </label>
          </>
        )}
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
      {sliders}
      <div className="row">
        {biome.style.wall.kind !== 'solid' && slider(`${biome.labels.wall} mérete`, treeScale, setTreeScale, 50, 160)}
        <label className="gen-check" title="Virágok, gombák, kidőlt fák, csontok ... csak díszek: a járhatóságot nem érintik">
          <input type="checkbox" checked={decorOn} onChange={(e) => setDecorOn(e.target.checked)} /> Díszek
        </label>
        {decorOn && slider('Díszek sűrűsége', decorDensity, setDecorDensity, 25, 200)}
      </div>
      {boxed && (
        <details onToggle={(e) => setAreasOpen(e.currentTarget.open)}>
          <summary>🏘 Települések, utak, tájak, épületek{areas.length ? ` (${areas.length})` : ''}</summary>
          {placer}
        </details>
      )}
      <div className="btn-row">
        {children({ layout, settings, biome, busy, fresh, onGrid, drawn, drew, paint, work, setNote })}
        {note && <span className="muted small">{note}</span>}
      </div>
      {error && <p className="error small">{error}</p>}
      {!boxed && placer}
    </>
  );

  if (boxed)
    return (
      <div className="map-generator boxed">
        <h4>{title}</h4>
        <p className="muted small">{hint}</p>
        {body}
      </div>
    );
  return (
    <details className="panel map-generator" open={open}>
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
  open,
}: {
  map: AtlasMapView;
  /** Unfolded from the start. */
  open?: boolean;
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
      open={open}
      hint="biom, méret, seed → kép + hexa-terep egyben"
      initial={{ saved, cols: map.battle?.cols ?? 40, rows: map.battle?.rows ?? 30, feet: map.battle?.feetPerHex ?? 5 }}
      run={run}
    >
      {({ layout, settings, biome, busy, fresh: plan, paint, work }) => {
        const standing = map.battle?.furniture ?? [];
        const fresh = furnishAreas(layout.terrain, layout.cols, layout.rows, plan.areas, standing, 'new');
        // (what belonged to the old picture goes with it; the creatures, the DM's furniture and the chests stay)
        const bare = { frame: null, walls: null, locks: null };
        const battle = {
          cols: layout.cols,
          rows: layout.rows,
          feetPerHex: settings.feetPerHex,
          terrain: layout.terrain,
          entrance: layout.entrance,
          ...bare,
        };
        // new layout + picture on this map
        const apply = () => {
          if ((!!map.image || hasTerrain) && !confirm('A térkép képe és terepe lecserélődik a generáltra. Folytatod?')) return;
          work(async () => {
            const { file, size } = await paint(layout.terrain, plan);
            await api.uploadAtlasImage(map.id, file);
            await api.updateAtlasMap(map.id, { kind: 'battle', battle: { ...battle, furniture: furnitureAfter(fresh, standing) }, gen: settings });
            await onReload();
            return `Kész: ${layout.cols} × ${layout.rows} hexa, ${size}.${furnitureNote(fresh, standing)}`;
          });
        };
        // the same layout (as it is on the map now, with every hand edit), painted again in the chosen style
        const redraw = () => {
          const b = map.battle;
          if (!b || !hasTerrain) return;
          if (!confirm('A kép újrarajzolódik a térkép mostani terepéből a kiválasztott biom, stílus és seed szerint (a terep nem változik). Folytatod?'))
            return;
          work(async () => {
            const was = saved && { cols: saved.cols, rows: saved.rows, areas: saved.areas ?? [] };
            const on = { cols: b.cols, rows: b.rows, areas: onGround(plan, was, b.terrain) };
            const made = furnishAreas(b.terrain, b.cols, b.rows, on.areas, standing, 'redraw');
            const { file, size } = await paint(made.terrain, on);
            await api.uploadAtlasImage(map.id, file);
            await api.updateAtlasMap(map.id, {
              battle: { frame: null, terrain: made.terrain, furniture: furnitureAfter(made, standing) },
              gen: { ...settings, cols: b.cols, rows: b.rows, feetPerHex: b.feetPerHex, areas: on.areas },
            });
            await onReload();
            return `Újrarajzolva a mostani terepből: ${b.cols} × ${b.rows} hexa, ${size}.${furnitureNote(made, standing)}`;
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
            const { file, size } = await paint(layout.terrain, plan);
            await api.uploadAtlasImage(created.id, file);
            await api.updateAtlasMap(created.id, { battle: { ...battle, furniture: furnitureAfter(fresh, []) }, gen: settings });
            await onReload();
            onCreated?.(created.id);
            return `Új térkép kész: ${layout.cols} × ${layout.rows} hexa, ${size}.${furnitureNote(fresh, [])}`;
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
 * The buttons of the adventure's generator. The flow: the DM paints the terrain types on the battle grid (the DM tools above) and
 * then draws the background from them; the terrain is never touched by that. A new terrain can also be generated (it replaces the
 * painted one, after asking). The picture is the same map of the adventure each time (replaced, not added again), so the list of
 * maps does not fill up; but a picture that a saved scene shows is never replaced from another place.
 */
function BattleButtons({ kit, view, send, session }: { kit: GenKit; view: RoomView; send: (m: ClientMsg) => void; session: Session }) {
  const { layout, settings, biome, fresh, onGrid, drawn, drew, busy, paint, work } = kit;
  const placed = ownAreas(onGrid.areas).length;
  const b = view.battle;
  // the table keeps ONE generated map, found by its name, and every drawing replaces its picture (nothing piles up in the list)
  const inUse = view.scene?.inUse ?? (view.adventure?.scenes ?? []).flatMap((s) => (s.battle && !s.battle.atlas ? [s.battle.mapId] : []));
  const mine = view.world.maps.find((x) => x.name === GENERATED_NAME && x.forScene === view.scene?.id && !inUse.includes(x.id)) ?? null;
  const painted = b.terrainRows.some((line) => /[^.]/.test(line));
  const ours = !!mine && b.background?.mapId === mine.id;

  /** Upload the picture, drawn with these areas, as our map of the adventure (the same one again while it exists) and put it under the grid. */
  const setPicture = async (file: File, areas: GenArea[], grid?: { cols: number; rows: number }): Promise<void> => {
    const up = await uploadRoomMap(session, file, mine ? { mapId: mine.id } : { name: GENERATED_NAME });
    send({
      type: 'setBattleBackground',
      mapId: up.id,
      feetPerHex: settings.feetPerHex,
      opacity: 1,
      ...grid,
      land: biome.id,
      town: hasTown(areas),
      style: settings.style,
      built: builtOf(biome.id, areas, grid?.cols ?? b.cols, grid?.rows ?? b.rows),
    });
  };
  /** The furniture of the buildings onto the grid, after its picture and terrain. */
  const furnish = (made: Furnished): string => {
    if (made.drop.length || made.add.length) send({ type: 'swapFurniture', drop: made.drop, add: made.add });
    return furnitureNote(made, b.furniture);
  };

  // the background from the terrain as it is on the grid now (every hand-painted cell, doors ...); the terrain stays
  const fromTerrain = () => {
    if (b.background && !ours && !confirm('A harci pálya mostani háttere lecserélődik az újrarajzolttal. Folytatod?')) return;
    work(async () => {
      const on = { cols: b.cols, rows: b.rows, areas: onGround(onGrid, drawn, b.terrainRows) };
      const made = furnishAreas(b.terrainRows, b.cols, b.rows, on.areas, b.furniture, 'redraw');
      const { file, size } = await paint(made.terrain, on);
      await setPicture(file, on.areas);
      if (made.terrain !== b.terrainRows) send({ type: 'setTerrainRows', rows: made.terrain }); // (the ground under the furniture of an older map)
      return `A háttér kész a festett terepből: ${b.cols} × ${b.rows} hexa, ${size}.${furnish(made)}`;
    });
  };

  // the placed areas onto the terrain of the grid, and the picture of the two together; the rest of the terrain stays
  const place = () => {
    if (!confirm('A kijelölt területek felülírják alattuk a festett terepet, és a háttér újrarajzolódik. Folytatod?')) return;
    work(async () => {
      const { cols, rows } = onGrid;
      const terrain = placeAreas(b.terrainRows, onGrid, biome);
      const { file, size } = await paint(terrain, onGrid);
      await setPicture(file, onGrid.areas, cols === b.cols && rows === b.rows ? undefined : { cols, rows });
      send({ type: 'setTerrainRows', rows: terrain });
      const made = furnish(furnishAreas(terrain, cols, rows, onGrid.areas, b.furniture, 'place'));
      drew(onGrid);
      return `A területek a pályán vannak: ${placed} darab, ${size}.${made}`;
    });
  };

  // a new terrain and its picture; the painted one is replaced
  const generate = () => {
    if ((painted || b.background) && !ours && !confirm('A harci pálya terepe és háttere lecserélődik a generáltra. Folytatod?')) return;
    work(async () => {
      const { file, size } = await paint(layout.terrain, fresh);
      await setPicture(file, fresh.areas, { cols: layout.cols, rows: layout.rows });
      send({ type: 'setTerrainRows', rows: layout.terrain });
      send({ type: 'setEntrance', cell: fractionToCell(layout.cols, layout.rows, layout.entrance.x, layout.entrance.y) });
      const made = furnish(furnishAreas(layout.terrain, layout.cols, layout.rows, fresh.areas, b.furniture, 'new'));
      drew(fresh);
      return `Új terep és háttér kész: ${layout.cols} × ${layout.rows} hexa, ${size}.${made}`;
    });
  };

  return (
    <>
      <button
        className="primary"
        disabled={busy || !painted}
        title="A rács mostani terepéből (fal, víz, nehéz terep, ajtók) rajzol háttérképet a kiválasztott biom, stílus és seed szerint; a terep nem változik"
        onClick={fromTerrain}
      >
        🖼 Háttér a festett terepből
      </button>
      {placed > 0 && painted && (
        <button
          disabled={busy}
          title="A kijelölt területek és épületek (falakkal, ajtókkal) a rács mostani terepére kerülnek, a többi mező nem változik; a háttér újrarajzolódik"
          onClick={place}
        >
          🏘 Területek a festett terepre + háttér
        </button>
      )}
      <button
        disabled={busy}
        title="Új terep jön létre a biom beállításaiból, rajta a háttérrel és a csapat belépési pontjával; a festett terep lecserélődik"
        onClick={generate}
      >
        🎲 Új terep + háttér
      </button>
      {!painted && <span className="muted small">Előbb fess terepet fent, vagy generálj újat.</span>}
      {ours && <span className="muted small">A harci pálya ezt mutatja.</span>}
    </>
  );
}

/**
 * The background and terrain generator inside an adventure (DM), a part of the DM tools: it follows the grid's size, which the DM
 * sets there. The picture becomes a map of the adventure and goes under the battle grid.
 */
export function BattleMapGenerator({ view, send, session }: { view: RoomView; send: (m: ClientMsg) => void; session: Session }) {
  const b = view.battle;
  return (
    <MapGenPanel
      title="Háttér generálása"
      hint="biom, stílus, seed → háttérkép a festett terepből (vagy új terep és kép egyben)"
      boxed
      size={{ cols: b.cols, rows: b.rows }}
      painted={b.terrainRows.some((line) => /[^.]/.test(line)) ? b.terrainRows : undefined}
      areaKey={`rpg:genareas:${view.scene?.id ?? session.code}`}
      initial={{ saved: null, cols: b.cols, rows: b.rows, feet: b.feetPerHex ?? 5 }}
      look={{ land: landShown(view, b.background), style: b.background?.style }}
    >
      {(kit) => <BattleButtons kit={kit} view={view} send={send} session={session} />}
    </MapGenPanel>
  );
}
