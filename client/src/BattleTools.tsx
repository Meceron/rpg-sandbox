import { useState } from 'react';
import { getImageKey } from './imageKey';
import { VISION_ARCS, atlasImageUrl, detectTerrain, fitGrid, mapImageUrl, type BattleView, type ClientMsg, type RoomView } from '@rpg/shared';
import type { Session } from './api';
import { NumInput } from './Panels';
import { importUvtt } from './uvttImport';
import { gridOnPicture, type HexGridFound, type PictureFrame } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/** URL of the picture under the battle grid: an atlas map's or one of the adventure's own (null without a picture). */
export function battleImageUrl(session: Session, battle: BattleView): string | null {
  const bg = battle.background;
  if (!bg || !battle.backgroundImage) return null;
  return bg.atlas
    ? atlasImageUrl(session.code, bg.mapId, battle.backgroundImage, getImageKey())
    : mapImageUrl(session.code, bg.mapId, battle.backgroundImage, getImageKey());
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A kép nem tölthető be.'));
    img.src = url;
  });
}

/** The picture is looked at in this size at most: the thin lines of a grid still show, and a 36 megapixel map does not fill the memory. */
const GRID_LOOK = 2400;

/** The hex grid drawn on the picture, in pixels of the picture as it was looked at (null: there is none to be seen). */
export async function drawnGrid(img: HTMLImageElement): Promise<{ found: HexGridFound; width: number; height: number } | null> {
  const k = Math.min(1, GRID_LOOK / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * k);
  canvas.height = Math.round(img.naturalHeight * k);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const worker = new Worker(new URL('./gridWorker.ts', import.meta.url), { type: 'module' });
  try {
    const found = await new Promise<HexGridFound | null>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<HexGridFound | null>) => resolve(e.data);
      worker.onerror = () => reject(new Error('A rács keresése nem sikerült.'));
      worker.postMessage({ data, width, height }, [data.buffer]);
    });
    return found && { found, width, height };
  } finally {
    worker.terminate();
  }
}

/**
 * Put a map picture under the battle grid. A picture with a hex grid of its own gets the game's grid exactly on it (`follow`); else the
 * grid is sized to the picture's proportions (`rows` hex rows, the columns follow from the aspect ratio). The map's printed scale
 * (feet per hex) is set too. Returns what to tell the DM about the drawn grid.
 */
export async function applyAsBattleMap(
  send: Send,
  session: Session,
  map: { id: string; image: string | null },
  rows: number,
  feet: number,
  opacity = 1,
  follow = true,
): Promise<string> {
  if (!map.image) throw new Error('Ehhez a térképhez nincs kép.');
  const img = await loadImage(mapImageUrl(session.code, map.id, map.image, getImageKey()));
  const drawn = follow ? await drawnGrid(img) : null;
  const on = drawn && gridOnPicture(drawn.found, drawn.width, drawn.height);
  if (on) {
    send({ type: 'setBattleBackground', mapId: map.id, rows: on.rows, cols: on.cols, frame: on.frame, feetPerHex: feet, opacity });
    return `A pálya a képre rajzolt rácsot követi: ${on.cols} × ${on.rows} mező.`;
  }
  const g = fitGrid(img.naturalWidth / img.naturalHeight, rows); // never more columns than a grid may have
  send({ type: 'setBattleBackground', mapId: map.id, rows: g.rows, cols: g.cols, feetPerHex: feet, opacity });
  if (!follow) return '';
  if (drawn?.found.flat) return 'A képen fekvő (lapos tetejű) hatszögek vannak, a játék rácsa álló: exportáld a térképet álló hatszögekkel vagy rács nélkül.';
  return drawn
    ? 'A képre rajzolt rács túl sűrű vagy túl ritka, a pálya a sorszám szerint készült.'
    : 'A képen nem látszik hatszögrács, a pálya a sorszám szerint készült.';
}

/** Draft the terrain of the current grid from the background picture (rock -> wall, blue -> water). */
export async function terrainFromPicture(url: string, cols: number, rows: number, frame?: PictureFrame): Promise<string[]> {
  const img = await loadImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return detectTerrain({ data, width, height }, cols, rows, { frame });
}

/** Part of the "Pálya és háttér" box: choose the map picture the party plays on and its scale; the grid's rows are the box's own size field. */
export function BattleBackgroundTools({ view, send, session }: { view: RoomView; send: Send; session: Session }) {
  const maps = view.world.maps.filter((m) => m.image);
  const bg = view.battle.background;
  const [mapId, setMapId] = useState<string>(bg?.mapId ?? maps[0]?.id ?? '');
  const [feet, setFeet] = useState(view.battle.feetPerHex ?? 5);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detected, setDetected] = useState('');
  const [follow, setFollow] = useState(true); // lay the grid on the one drawn on the picture
  const [gridNote, setGridNote] = useState('');
  const [prevRows, setPrevRows] = useState<string[] | null>(null); // the terrain before the last detection, for the undo

  const vtt = (
    <>
      <label
        className={`primary-btn small-btn vtt-import ${busy ? 'disabled' : ''}`}
        title="Universal VTT fájl (.dd2vtt, .uvtt), pl. a Dungeon Alchemistből: a kép, a rács, a falak és az ajtók egyszerre kerülnek a pályára"
      >
        {busy ? '⏳ Dolgozom a képen…' : '📥 Térkép VTT-fájlból'}
        <input
          type="file"
          accept=".dd2vtt,.uvtt,.df2vtt"
          hidden
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if ((bg || view.battle.terrainRows.some((r) => r)) && !confirm('A harci pálya terepe és háttere lecserélődik a fájlból jövőre. Folytatod?')) return;
            setBusy(true);
            setError('');
            setGridNote('');
            try {
              setGridNote(await importUvtt(send, session, file, bg?.opacity ?? 1));
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {gridNote && <p className="muted small grid-note">{gridNote}</p>}
    </>
  );

  if (!maps.length)
    return (
      <div className="bg-tools">
        <h4>Háttérkép</h4>
        {vtt}
        {error && <p className="error small">{error}</p>}
        <p className="muted small">Tölts fel egy térképet a 🗺 Térkép ablakban, és a harci pálya alá teheted, hogy a kalandozók a valódi térképen járjanak.</p>
      </div>
    );

  const apply = async () => {
    const map = maps.find((m) => m.id === mapId);
    if (!map) return;
    setBusy(true);
    setError('');
    setGridNote('');
    try {
      setGridNote(await applyAsBattleMap(send, session, map, view.battle.rows, feet, bg?.opacity ?? 1, follow));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-tools">
      <h4>Háttérkép</h4>
      {vtt}
      <label>
        Térkép
        <select value={mapId} onChange={(e) => setMapId(e.target.value)}>
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label className="inline">
          láb / mező <NumInput width={54} value={feet} min={1} max={100} onCommit={(n) => setFeet(Math.min(100, Math.max(1, n)))} />
        </label>
      </div>
      <label className="inline" title="Ha a képen hatszögrács van, a játék mezői pontosan arra kerülnek (a sorok száma ilyenkor a képből jön)">
        <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> A képre rajzolt hatszögrács követése
      </label>
      <p className="muted small">
        {follow ? 'Ha a képen nincs hatszögrács, a' : 'A'} pálya a fenti sorszámmal, a kép arányaihoz igazított oszlopokkal készül (több sor = kisebb mezők). A
        nyomtatott léptékhez igazítsd a „láb / mező” értéket (pl. 10).
      </p>
      <div className="btn-row">
        <button className="primary" disabled={busy || !mapId} onClick={apply}>
          {busy ? '⏳ Dolgozom a képen…' : '🎮 Pálya erről a térképről'}
        </button>
        {bg && (
          <button disabled={busy} onClick={() => send({ type: 'setBattleBackground', mapId: null })}>
            Háttér eltávolítása
          </button>
        )}
        {bg && (
          <button
            title="A térkép, a rács, a terep (falak, ajtók), az ellenfelek és a csapat kezdőpontja egy új jelenetbe kerül; a Kaland ablakban betölthető"
            onClick={() => send({ type: 'saveSceneBattle' })}
          >
            📋 Mentés jelenetként
          </button>
        )}
      </div>
      {bg && (
        <label className="inline">
          Kép erőssége
          <input
            type="range"
            min={0.2}
            max={1}
            step={0.05}
            value={bg.opacity}
            onChange={(e) => send({ type: 'setBattleBackground', mapId: bg.mapId, opacity: Number(e.target.value) })}
          />
        </label>
      )}
      {bg && view.battle.backgroundImage && (
        <div className="btn-row">
          <button
            disabled={busy}
            title="Fal = a nyomtatott térkép pergamen-színű sziklája, víz = a kék terület. Utána az ecsettel javíthatod."
            onClick={async () => {
              if (!confirm('A jelenlegi terep felülíródik a kép alapján. Folytatod?')) return;
              setBusy(true);
              setError('');
              try {
                const rows = await terrainFromPicture(battleImageUrl(session, view.battle)!, view.battle.cols, view.battle.rows, bg.frame);
                setPrevRows(view.battle.terrainRows);
                send({ type: 'setTerrainRows', rows });
                const all = rows.join('');
                setDetected(`${(all.match(/#/g) ?? []).length} fal, ${(all.match(/~/g) ?? []).length} víz, ${(all.match(/\./g) ?? []).length} járható mező`);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            🪄 Terep felismerése a képről
          </button>
          {prevRows && (
            <button
              title="Visszaállítja a terepet, ami a felismerés előtt volt"
              onClick={() => {
                send({ type: 'setTerrainRows', rows: prevRows });
                setPrevRows(null);
                setDetected('');
              }}
            >
              ↩ Előző terep
            </button>
          )}
          {detected && <span className="muted small">{detected}</span>}
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

/** DM panel: fog of war (on by default for a map with a picture) - what the party can see and has discovered. */
export function FogTools({ view, send }: { view: RoomView; send: Send }) {
  const fog = view.battle.fog;
  const [feet, setFeet] = useState(fog?.visionFt ?? 60);
  if (!view.battle.background && !fog) return null; // fog belongs to maps with a picture (it can still be switched on via the grid)
  return (
    <section className="panel fog-tools">
      <h3>Köd (belátás)</h3>
      <label className="inline">
        <input type="checkbox" checked={!!fog} onChange={(e) => send({ type: 'setFog', enabled: e.target.checked })} /> A játékosok csak azt látják, amit a
        kalandozóik látnak
      </label>
      {fog && (
        <>
          <div className="row">
            <label className="inline">
              Látótáv{' '}
              <NumInput
                width={58}
                value={feet}
                min={5}
                max={300}
                onCommit={(n) => {
                  const v = Math.min(300, Math.max(5, n));
                  setFeet(v);
                  send({ type: 'setFog', visionFt: v });
                }}
              />{' '}
              láb
            </label>
            <label
              className="inline"
              title="360°: mindenki körbelát. 180° / 120°: a kalandozó csak abba a kúpba lát, amerre néz (a tokenjén nyíl mutatja, és a tokenjét el lehet fordítani)."
            >
              Látószög{' '}
              <select value={fog.arc} onChange={(e) => send({ type: 'setFog', arc: Number(e.target.value) })}>
                {VISION_ARCS.map((a) => (
                  <option key={a} value={a}>
                    {a === 360 ? '360° (körbelát)' : `${a}°`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="muted small">
            A falak eltakarják a kilátást, a falakat és a még nem látott részeket a játékosok nem látják. A térképen nálad halvány sötétítés mutatja, mit nem
            ismernek még.
          </p>
          <div className="btn-row">
            <button title="A járható mezők mind felfedezettek lesznek" onClick={() => send({ type: 'setFog', reveal: 'all' })}>
              Mindent felfed
            </button>
            <button
              title="A játékosok elfelejtik, amit eddig felfedeztek"
              onClick={() => confirm('Törlöd a felfedezett részeket? A játékosok újra a sötétből indulnak.') && send({ type: 'setFog', reveal: 'none' })}
            >
              Felderítés törlése
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** DM panel: the entry point of the battle map. Mark a cell on the map (it shows for everybody), put the party next to it, or remove it. */
export function EntranceTools({ view, send, picking, setPicking }: { view: RoomView; send: Send; picking: boolean; setPicking: (on: boolean) => void }) {
  const e = view.battle.entrance;
  return (
    <section className="panel">
      <h3>Belépési pont</h3>
      <p className="muted small">
        {picking
          ? 'Kattints egy mezőre a térképen: oda lép be a csapat.'
          : e
            ? 'A csapat ide lép be (📍 a térképen). Új hős is mellette jelenik meg.'
            : 'Még nincs kijelölve: új hős a pálya bal oldalán jelenik meg.'}
      </p>
      <div className="btn-row">
        <button className={picking ? 'primary' : ''} onClick={() => setPicking(!picking)} title="Kijelölés a térképen">
          📍 {picking ? 'Mégse' : e ? 'Áthelyezés' : 'Kijelölés'}
        </button>
        {e && (
          <button onClick={() => send({ type: 'gatherAtEntrance' })} title="Minden hős a belépési pont mellé kerül">
            👥 Csapat ide
          </button>
        )}
        {e && <button onClick={() => send({ type: 'setEntrance', cell: null })}>✕ Törlés</button>}
      </div>
    </section>
  );
}
