import { useState } from 'react';
import { getImageKey } from './imageKey';
import { GRID_LIMITS, VISION_ARCS, atlasImageUrl, detectTerrain, fitGrid, mapImageUrl, type BattleView, type ClientMsg, type RoomView } from '@rpg/shared';
import type { Session } from './api';
import { NumInput } from './Panels';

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

/**
 * Put a map picture under the battle grid: the grid is sized to the picture's proportions (`rows` hex rows, the columns
 * follow from the aspect ratio) and the map's printed scale (feet per hex) is set.
 */
export async function applyAsBattleMap(
  send: Send,
  session: Session,
  map: { id: string; image: string | null },
  rows: number,
  feet: number,
  opacity = 1,
): Promise<void> {
  if (!map.image) throw new Error('Ehhez a térképhez nincs kép.');
  const img = await loadImage(mapImageUrl(session.code, map.id, map.image, getImageKey()));
  const g = fitGrid(img.naturalWidth / img.naturalHeight, rows); // never more columns than a grid may have
  send({ type: 'setBattleBackground', mapId: map.id, rows: g.rows, cols: g.cols, feetPerHex: feet, opacity });
}

/** Draft the terrain of the current grid from the background picture (rock -> wall, blue -> water). */
export async function terrainFromPicture(url: string, cols: number, rows: number): Promise<string[]> {
  const img = await loadImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return detectTerrain({ data, width, height }, cols, rows);
}

/** DM panel: choose the map picture the party plays on, its grid density and scale. */
export function BattleBackgroundTools({ view, send, session }: { view: RoomView; send: Send; session: Session }) {
  const maps = view.world.maps.filter((m) => m.image);
  const bg = view.battle.background;
  const [mapId, setMapId] = useState<string>(bg?.mapId ?? maps[0]?.id ?? '');
  const [rows, setRows] = useState(40);
  const [feet, setFeet] = useState(view.battle.feetPerHex ?? 5);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [detected, setDetected] = useState('');
  const [prevRows, setPrevRows] = useState<string[] | null>(null); // the terrain before the last detection, for the undo

  if (!maps.length)
    return (
      <section className="panel">
        <h3>Háttérkép</h3>
        <p className="muted small">Tölts fel egy térképet a 🗺 Térkép ablakban, és a harci pálya alá teheted, hogy a kalandozók a valódi térképen járjanak.</p>
      </section>
    );

  const apply = async () => {
    const map = maps.find((m) => m.id === mapId);
    if (!map) return;
    setBusy(true);
    setError('');
    try {
      await applyAsBattleMap(send, session, map, rows, feet, bg?.opacity ?? 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel bg-tools">
      <h3>Háttérkép (harci pálya)</h3>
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
          Sorok <NumInput width={54} value={rows} min={8} max={GRID_LIMITS.maxRows} onCommit={(n) => setRows(Math.min(GRID_LIMITS.maxRows, Math.max(8, n)))} />
        </label>
        <label className="inline">
          láb / mező <NumInput width={54} value={feet} min={1} max={100} onCommit={(n) => setFeet(Math.min(100, Math.max(1, n)))} />
        </label>
      </div>
      <p className="muted small">Több sor = kisebb mezők, pontosabb járás. A nyomtatott léptékhez igazítsd a „láb / mező” értéket (pl. 10).</p>
      <div className="btn-row">
        <button className="primary" disabled={busy || !mapId} onClick={apply}>
          🎮 Pálya erről a térképről
        </button>
        {bg && <button onClick={() => send({ type: 'setBattleBackground', mapId: null })}>Háttér eltávolítása</button>}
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
                const rows = await terrainFromPicture(battleImageUrl(session, view.battle)!, view.battle.cols, view.battle.rows);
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
    </section>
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
