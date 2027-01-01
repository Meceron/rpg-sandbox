import { useState } from 'react';
import { getImageKey } from './imageKey';
import { atlasImageUrl, detectTerrain, fitGrid, mapImageUrl, resampleTerrainRows, type BattleView, type ClientMsg, type RoomView } from '@rpg/shared';
import { uploadRoomMap, type Session } from './api';
import { NumInput } from './Panels';
import { importUvtt } from './uvttImport';
import { cellCenterFraction, fractionToCell, gridOnPicture, moveTerrainRows, sizeOnScreen, type Hex, type HexGridFound, type PictureFrame } from '@rpg/shared';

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
  map: { id: string; image: string | null; url?: string },
  rows: number,
  feet: number,
  opacity = 1,
  follow = true,
  /** The grid the picture had: what was prepared on it (the painted terrain, the entry point) goes along onto the new one. */
  was?: { rows: string[]; cols: number; count: number; frame?: PictureFrame; entrance: Hex | null },
): Promise<string> {
  if (!map.image) throw new Error('Ehhez a térképhez nincs kép.');
  const img = await loadImage(map.url ?? mapImageUrl(session.code, map.id, map.image, getImageKey()));
  const drawn = follow ? await drawnGrid(img) : null;
  const on = drawn && gridOnPicture(drawn.found, drawn.width, drawn.height);
  const carry = (to: { cols: number; rows: number; frame?: PictureFrame }) => {
    if (!was) return;
    const from = { cols: was.cols, rows: was.count, frame: was.frame };
    if (was.rows.some((r) => r))
      send({
        type: 'setTerrainRows',
        rows: from.frame || to.frame ? moveTerrainRows(was.rows, from, to) : resampleTerrainRows(was.rows, was.cols, was.count, to.cols, to.rows),
      });
    if (was.entrance) {
      const at = cellCenterFraction(from.cols, from.rows, was.entrance.q, was.entrance.r, from.frame);
      send({ type: 'setEntrance', cell: fractionToCell(to.cols, to.rows, at.x, at.y, to.frame) });
    }
  };
  if (on) {
    send({ type: 'setBattleBackground', mapId: map.id, rows: on.rows, cols: on.cols, frame: on.frame, feetPerHex: feet, opacity });
    carry(on);
    return `A pálya a képre rajzolt rácsot követi: ${sizeOnScreen(on.cols, on.rows, on.frame)} mező${on.frame.turned ? ', fekvő hatszögekkel' : ''}.`;
  }
  const g = fitGrid(img.naturalWidth / img.naturalHeight, rows); // never more columns than a grid may have
  send({ type: 'setBattleBackground', mapId: map.id, rows: g.rows, cols: g.cols, feetPerHex: feet, opacity });
  carry(g);
  if (!follow) return '';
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
  // the world editor's table has one picture: that of the map itself
  const table = view.workshop;
  const bg = view.battle.background;
  const maps: { id: string; name: string; image: string | null; url?: string }[] = table
    ? view.battle.backgroundImage
      ? [{ id: table.mapId, name: view.name, image: view.battle.backgroundImage, url: battleImageUrl(session, view.battle)! }]
      : []
    : view.world.maps.filter((m) => m.image && (!m.forScene || m.forScene === view.scene?.id || m.id === bg?.mapId)); // (the other scenes' pictures are theirs)
  const [mapId, setMapId] = useState<string>(table?.mapId ?? bg?.mapId ?? maps[0]?.id ?? '');
  const [feet, setFeet] = useState(view.battle.feetPerHex ?? 5);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detected, setDetected] = useState('');
  const [follow, setFollow] = useState(true); // lay the grid on the one drawn on the picture
  const [gridNote, setGridNote] = useState('');
  const [prevRows, setPrevRows] = useState<string[] | null>(null); // the terrain before the last detection, for the undo

  /** Put `map` under the grid; on the world editor's table what was prepared goes along onto a new grid. */
  const lay = async (map: { id: string; image: string | null; url?: string }) => {
    const { cols, rows, terrainRows } = view.battle;
    const note = await applyAsBattleMap(
      send,
      session,
      map,
      rows,
      feet,
      bg?.opacity ?? 1,
      follow,
      table ? { rows: terrainRows, cols, count: rows, frame: bg?.frame, entrance: view.battle.entrance ?? null } : undefined,
    );
    setGridNote(note);
  };
  const work = async (job: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setGridNote('');
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const vtt = (
    <>
      <label
        className={`primary-btn small-btn ${busy ? 'disabled' : ''}`}
        title={`PNG, JPG, GIF vagy WebP. ${table ? 'A meglévő térképen a rács és a terep a helyén marad.' : 'A pálya az új képre kerül, a rács hozzá igazodik.'}`}
      >
        {busy ? '⏳ Dolgozom a képen…' : table && maps.length ? '🖼 Kép cseréje' : '🖼 Kép feltöltése'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          hidden
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void work(async () => {
              if (!table) {
                const up = await uploadRoomMap(session, file, { name: file.name.replace(/\.[^.]+$/, '') });
                setMapId(up.id);
                return lay({ id: up.id, image: up.file });
              }
              const up = await uploadRoomMap(session, file, {});
              // a first picture brings its grid; later the grid is the editor's, who may lay it anew with the button below
              if (!maps.length) await lay({ id: up.id, image: up.file, url: atlasImageUrl(session.code, up.id, up.file, getImageKey()) });
            });
          }}
        />
      </label>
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
      </div>
    );

  const apply = async () => {
    const map = maps.find((m) => m.id === mapId);
    if (map) await work(() => lay(map));
  };

  return (
    <div className="bg-tools">
      <h4>Háttérkép</h4>
      {vtt}
      {!table && (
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
      )}
      <div className="row">
        <label className="inline">
          láb / mező{' '}
          <NumInput
            width={54}
            value={feet}
            min={1}
            max={100}
            onCommit={(n) => {
              const next = Math.min(100, Math.max(1, n));
              setFeet(next);
              if (table) send({ type: 'setBattleBackground', mapId: table.mapId, feetPerHex: next });
            }}
          />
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
          {busy ? '⏳ Dolgozom a képen…' : table ? '⬡ Rács igazítása a képhez' : '🎮 Pálya erről a térképről'}
        </button>
        {bg && !table && (
          <button disabled={busy} onClick={() => send({ type: 'setBattleBackground', mapId: null })}>
            Háttér eltávolítása
          </button>
        )}
        {bg && !table && !view.scene && (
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
