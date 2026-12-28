// "Új jelenet": what it is called and where it plays. The map is made on the scene's own table (see SceneBuilder.tsx), right after it opens.
import { useMemo, useState } from 'react';
import { BIOMES, biomeById, fractionToCell, generateMap, type AtlasMapBrief, type ClientMsg, type MapStyle } from '@rpg/shared';
import { uploadRoomMap, type Session } from './api';
import { atlasTree, kindIcon } from './AtlasImport';
import { applyAsBattleMap } from './BattleTools';
import { GENERATED_NAME, paintMap } from './MapGenerator';
import { importUvtt } from './uvttImport';

/** The first thing done on a scene's new table; answers with what to tell the DM. */
export type Begin = (send: (m: ClientMsg) => void, session: Session) => Promise<string>;

export interface NewScene {
  title: string;
  atlasMapId?: string;
  /** Nothing to build: only texts, clues and treasure, or a map of the world without a battle grid. */
  textOnly?: boolean;
  begin?: Begin;
}

type Place = 'generated' | 'picture' | 'world' | 'bare' | 'text';
const SIZES = {
  small: { label: 'Kicsi (20 × 14)', cols: 20, rows: 14 },
  medium: { label: 'Közepes (30 × 20)', cols: 30, rows: 20 },
  big: { label: 'Nagy (45 × 30)', cols: 45, rows: 30 },
};

const generated =
  (biomeId: string, style: MapStyle, size: keyof typeof SIZES): Begin =>
  async (send, session) => {
    const biome = biomeById(biomeId) ?? BIOMES[0];
    const seed = String(Math.floor(Math.random() * 1_000_000));
    const { cols, rows } = SIZES[size];
    const layout = generateMap({ biome, cols, rows, seed, ...biome.gen });
    const { file } = await paintMap(layout.terrain, layout.cols, layout.rows, { biome, seed, style, treeScale: 1, decor: 1, areas: [] });
    const up = await uploadRoomMap(session, file, { name: GENERATED_NAME });
    send({ type: 'setBattleBackground', mapId: up.id, cols: layout.cols, rows: layout.rows, feetPerHex: 5, opacity: 1 });
    send({ type: 'setTerrainRows', rows: layout.terrain });
    send({ type: 'setEntrance', cell: fractionToCell(layout.cols, layout.rows, layout.entrance.x, layout.entrance.y) });
    return 'A pálya kész. Másikat a Jelenet fülön, a Kép és rács panelen generálhatsz.';
  };

const picture =
  (file: File): Begin =>
  async (send, session) => {
    if (/\.(dd2vtt|uvtt|df2vtt)$/i.test(file.name)) return importUvtt(send, session, file, 1);
    const up = await uploadRoomMap(session, file, { name: file.name.replace(/\.[^.]+$/, '') });
    return applyAsBattleMap(send, session, { id: up.id, image: up.file }, 20, 5);
  };

export function NewSceneDialog({
  maps,
  count,
  onCreate,
  onClose,
}: {
  maps: AtlasMapBrief[];
  /** How many scenes there are already (the new one is numbered when it gets no name). */
  count: number;
  onCreate: (scene: NewScene) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState<Place>('generated');
  const [biome, setBiome] = useState(BIOMES[0].id);
  const [style, setStyle] = useState<MapStyle>('realistic');
  const [size, setSize] = useState<keyof typeof SIZES>('medium');
  const [file, setFile] = useState<File | null>(null);
  const [mapId, setMapId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tree = useMemo(() => atlasTree(maps), [maps]);
  const ready = place === 'picture' ? !!file : place === 'world' ? !!mapId : true;

  // a map of the world without a battle grid (a town, a region) is where the party travels: there is nothing to build on
  const noGrid = place === 'text' || (place === 'world' && !!mapId && maps.find((m) => m.id === mapId)?.kind !== 'battle');

  const create = async () => {
    const named = title.trim() || (place === 'world' && maps.find((m) => m.id === mapId)?.name) || `${count + 1}. jelenet`;
    setBusy(true);
    setError('');
    try {
      await onCreate({
        title: named,
        ...(place === 'world' ? { atlasMapId: mapId } : {}),
        ...(noGrid ? { textOnly: true } : {}),
        ...(place === 'generated' ? { begin: generated(biome, style, size) } : place === 'picture' ? { begin: picture(file!) } : {}),
      });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const choice = (id: Place, label: string, hint: string) => (
    <label className={`place-choice ${place === id ? 'on' : ''}`}>
      <input type="radio" name="place" checked={place === id} onChange={() => setPlace(id)} />
      <span>
        <b>{label}</b>
        <span className="muted small">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        className="modal home-dialog new-scene"
        role="dialog"
        aria-label="Új jelenet"
        onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void create();
        }}
      >
        <div className="modal-head">
          <h2>Új jelenet</h2>
          <button type="button" aria-label="Bezár" disabled={busy} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="home-dialog-body">
          <label>
            A jelenet neve
            <input autoFocus maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Pl. Rajtaütés az erdőben" />
          </label>
          <fieldset className="place-choices">
            <legend>Hol játszódik?</legend>
            {choice('generated', 'Generált pálya', 'A program rajzol egyet a kiválasztott tájból.')}
            {place === 'generated' && (
              <div className="place-details">
                <label>
                  Táj
                  <select value={biome} onChange={(e) => setBiome(e.target.value)}>
                    {BIOMES.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.icon} {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Méret
                  <select value={size} onChange={(e) => setSize(e.target.value as keyof typeof SIZES)}>
                    {Object.entries(SIZES).map(([id, s]) => (
                      <option key={id} value={id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Rajz
                  <select value={style} onChange={(e) => setStyle(e.target.value as MapStyle)}>
                    <option value="realistic">Realisztikus</option>
                    <option value="cartoon">Rajzfilmes</option>
                  </select>
                </label>
              </div>
            )}
            {choice('picture', 'Saját kép', 'Térképkép vagy VTT-fájl a gépedről.')}
            {place === 'picture' && (
              <div className="place-details">
                <input
                  type="file"
                  aria-label="A pálya képe"
                  accept="image/png,image/jpeg,image/gif,image/webp,.dd2vtt,.uvtt,.df2vtt"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </div>
            )}
            {maps.length > 0 && choice('world', 'A világ egyik térképe', 'Azzal együtt, ami a világszerkesztőben már rajta van.')}
            {place === 'world' && (
              <div className="place-details">
                <select aria-label="Melyik térkép" value={mapId} onChange={(e) => setMapId(e.target.value)}>
                  <option value="">Válassz térképet…</option>
                  {tree.map(({ map, depth }) => (
                    <option key={map.id} value={map.id}>
                      {'  '.repeat(depth)}
                      {kindIcon(map.kind)} {map.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {choice('bare', 'Üres pálya', 'Te fested meg a terepet.')}
            {choice('text', 'Nincs pálya', 'Beszélgetés, utazás, nyomozás: csak szöveg és nyomok.')}
          </fieldset>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={busy || !ready}>
            {busy ? 'Készül…' : noGrid ? 'Létrehozás' : 'Létrehozás és építés'}
          </button>
        </div>
      </form>
    </div>
  );
}
