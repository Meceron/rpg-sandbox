import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATLAS_KINDS,
  modules,
  GRID_LIMITS,
  PIN_KINDS,
  TERRAINS,
  atlasDescendants,
  atlasNameFromFile,
  cellCenterFraction,
  fitGrid,
  fractionToCell,
  parseTerrainRows,
  resampleTerrainRows,
  terrainAt,
  terrainToRows,
  VISION_ARCS,
  type VisionArc,
  type AtlasBattle,
  type AtlasMapView,
  type AtlasPin,
  type BattleView,
  type DoorLock,
  type PinKind,
  type Terrain,
  type TokenView,
} from '@rpg/shared';
import { api, atlasEditorImageUrl, setEditorWorld, Unauthorized, clearAuth, type EditableKind } from './api';
import { HexMap } from './HexMap';
import { NumInput } from './Panels';
import { loadImage, terrainFromPicture } from './BattleTools';
import { LockDialog } from './DoorDialog';
import { CatalogEditor } from './CatalogEditor';
import { PacksTab } from './PacksTab';
import { NewWorldDialog } from './NewWorldDialog';
import { WorldRulesTab } from './WorldRulesTab';
import { useImageKey } from './imageKey';
import { MapGenerator } from './MapGenerator';

type Tab = 'maps' | 'rules' | 'hero' | 'items' | 'monsters' | 'spells' | 'packs';

/** The world editor: the global atlas (maps, pins, dungeons), and the shared items and bestiary. */
export function WorldEditorModal({ onClose, onLoggedOut }: { onClose: () => void; onLoggedOut: () => void }) {
  const [tab, setTab] = useState<Tab>('maps');
  const [, setModulesVersion] = useState(0); // a pack was installed or removed: the lists below are read again
  // the maps belong to a world (a module): with several worlds the editor picks which atlas it works on
  const worlds = modules.list('world');
  const [chosen, setWorld] = useState('azeroth');
  const world = worlds.some((x) => x.id === chosen) ? chosen : (worlds.find((x) => x.id === 'azeroth')?.id ?? worlds[0]?.id ?? 'azeroth'); // the chosen world may have been removed
  setEditorWorld(world);
  const [creating, setCreating] = useState(false);
  return (
    <div className="modal-back">
      <div className="modal world-editor">
        <div className="modal-head">
          <h2>🌍 Világszerkesztő</h2>
          <div className="btn-row">
            {worlds.length > 1 && (
              <select value={world} onChange={(e) => setWorld(e.target.value)} title="Melyik világot szerkeszted (atlasz és szabálykönyvek)">
                {worlds.map((x) => (
                  <option key={x.id} value={x.id}>
                    🌍 {x.name}
                  </option>
                ))}
              </select>
            )}
            <button onClick={() => setCreating(true)} title="Új, üres világ: saját térképekkel és szabálykönyvekkel">
              + Új világ
            </button>
            {(
              [
                ['maps', '🗺 Térképek'],
                ['rules', '📚 Szabályok'],
                ['items', '🎒 Tárgyak'],
                ['monsters', '👹 Bestiary'],
                ['spells', '✨ Varázslatok'],
                ['hero', '🧬 Faj, háttér, feat'],
                ['packs', '📦 Csomagok'],
              ] as [Tab, string][]
            ).map(([id, label]) => (
              <button key={id} className={tab === id ? 'primary' : ''} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
            <button onClick={onClose}>Bezár ✕</button>
          </div>
        </div>
        {creating && (
          <NewWorldDialog
            onClose={() => setCreating(false)}
            onCreated={(id) => {
              setCreating(false);
              setModulesVersion((v) => v + 1);
              setWorld(id);
              setTab('rules'); // what it is made of comes next
            }}
          />
        )}
        {tab === 'maps' && <MapsTab key={world} onLoggedOut={onLoggedOut} />}
        {tab === 'rules' && <WorldRulesTab key={world} worldId={world} onChanged={() => setModulesVersion((v) => v + 1)} />}
        {tab === 'items' && <CatalogEditor kind="items" />}
        {tab === 'monsters' && <CatalogEditor kind="monsters" />}
        {tab === 'spells' && <CatalogEditor kind="spells" />}
        {tab === 'hero' && <HeroTab />}
        {tab === 'packs' && <PacksTab onChanged={() => setModulesVersion((v) => v + 1)} />}
      </div>
    </div>
  );
}

const HERO_KINDS: [EditableKind, string][] = [
  ['races', 'Fajok'],
  ['backgrounds', 'Hátterek'],
  ['feats', 'Feat-ek'],
];

/** What a hero is made of, written by the editors: races, backgrounds and feats (the spells have their own tab). */
function HeroTab() {
  const [kind, setKind] = useState<EditableKind>('races');
  return (
    <>
      <div className="btn-row sub-tabs" role="tablist">
        {HERO_KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'primary' : ''} onClick={() => setKind(k)}>
            {label}
          </button>
        ))}
      </div>
      <CatalogEditor key={kind} kind={kind} />
    </>
  );
}

function MapsTab({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [maps, setMaps] = useState<AtlasMapView[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'free' | 'battle'>('free');
  const [progress, setProgress] = useState('');
  const [note, setNote] = useState('');

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof Unauthorized) {
        clearAuth();
        onLoggedOut();
      } else setError((e as Error).message);
    },
    [onLoggedOut],
  );

  const load = useCallback(
    () =>
      api
        .atlas()
        .then((a) => setMaps(a.maps))
        .catch(fail),
    [fail],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  /** Replace one map in the list with the server's version. */
  const put = (m: AtlasMapView) => setMaps((list) => (list ? list.map((x) => (x.id === m.id ? m : x)) : list));

  const tree = useMemo(() => {
    const out: { map: AtlasMapView; depth: number }[] = [];
    const list = maps ?? [];
    const walk = (parent: string | null, depth: number) => {
      for (const m of list.filter((x) => x.parentId === parent)) {
        out.push({ map: m, depth });
        walk(m.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [maps]);

  const selected = maps?.find((m) => m.id === selectedId) ?? null;

  const create = () =>
    run(async () => {
      const m = await api.createAtlasMap({ name: newName || 'Új térkép', parentId: selectedId, kind: newKind });
      setNewName('');
      await load();
      setSelectedId(m.id);
    });

  /**
   * Make a map of every picture file (named after the file, under the selected map) and upload it. A map with the same
   * name under the same parent gets its picture replaced, so loading the same folder again changes nothing but the images.
   */
  const importFiles = (files: File[]) =>
    run(async () => {
      setNote('');
      const images = files.filter((f) => /.(png|jpe?g|gif|webp)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!images.length) throw new Error('A kijelölésben nincs PNG / JPG / GIF / WebP kép.');
      let list = maps ?? [];
      let done = 0;
      const failed: string[] = [];
      for (const file of images) {
        setProgress(`${done + failed.length + 1} / ${images.length}: ${file.name}`);
        try {
          const name = atlasNameFromFile(file.name);
          let map = list.find((m) => m.name === name && m.parentId === selectedId);
          if (!map) {
            map = await api.createAtlasMap({ name, parentId: selectedId, kind: newKind });
            list = [...list, map];
          }
          await api.uploadAtlasImage(map.id, file);
          done++;
        } catch (e) {
          if (e instanceof Unauthorized) throw e;
          failed.push(`${file.name}: ${(e as Error).message}`);
        }
      }
      setProgress('');
      await load();
      setNote(`${done} kép betöltve${selected ? ` a(z) „${selected.name}” alá` : ''}.`);
      if (failed.length) throw new Error(`${failed.length} kép nem sikerült: ${failed.slice(0, 3).join(' · ')}${failed.length > 3 ? ' …' : ''}`);
    });

  return (
    <div className="modal-body">
      <div className="side-list">
        <h4>Világ</h4>
        {maps === null && <p className="muted small">Betöltés…</p>}
        {maps && !maps.length && <p className="muted small">Még nincs térkép. Kezdd a legnagyobbal (pl. Azeroth).</p>}
        <ul className="list">
          {tree.map(({ map, depth }) => (
            <li
              key={map.id}
              className={`init-row ${map.id === selectedId ? 'sel' : ''}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              onClick={() => setSelectedId(map.id)}
            >
              <span title={ATLAS_KINDS[map.kind].label}>{map.kind === 'battle' ? '⬡' : '🗺'}</span>
              <span className="grow ellipsis">{map.name}</span>
              {!map.image && (
                <span className="muted small" title="Még nincs kép">
                  ∅
                </span>
              )}
            </li>
          ))}
        </ul>
        <h4>Új térkép</h4>
        <p className="muted small">{selected ? `A(z) „${selected.name}” alá kerül.` : 'Legfelső szintre kerül.'}</p>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Neve" onKeyDown={(e) => e.key === 'Enter' && create()} />
        <select value={newKind} onChange={(e) => setNewKind(e.target.value as 'free' | 'battle')}>
          <option value="free">Szabad térkép (hexa és köd nélkül)</option>
          <option value="battle">Harci térkép (hexa + köd)</option>
        </select>
        <button className="primary" disabled={busy} onClick={create}>
          + Térkép
        </button>
        <label
          className="primary-btn small-btn"
          title="Több képfájl egyszerre: mindegyikből egy térkép lesz a fájl nevével, a kijelölt térkép alá (ugyanilyen nevű meglévőnél a kép cserélődik)"
        >
          📁 Több kép betöltése…
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void importFiles(files);
            }}
          />
        </label>
        {progress && <p className="muted small">Feltöltés: {progress}</p>}
        {note && !progress && <p className="muted small">{note}</p>}
        {selected && (
          <button onClick={() => setSelectedId(null)} title="Utána az új térkép a legfelső szintre kerül">
            Kijelölés megszüntetése
          </button>
        )}
      </div>
      <div className="editor-pane">
        {error && <p className="error">{error}</p>}
        {!selected && <p className="muted">Válassz egy térképet a bal oldalon, vagy hozz létre újat.</p>}
        {selected && maps && (
          <MapEditor
            key={selected.id}
            map={selected}
            maps={maps}
            busy={busy}
            run={run}
            onChanged={put}
            onReload={load}
            onSelect={setSelectedId}
            onDeleted={() => {
              setSelectedId(null);
              void load();
            }}
          />
        )}
      </div>
    </div>
  );
}

function MapEditor({
  map,
  maps,
  busy,
  run,
  onChanged,
  onReload,
  onDeleted,
  onSelect,
}: {
  map: AtlasMapView;
  maps: AtlasMapView[];
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onChanged: (m: AtlasMapView) => void;
  onReload: () => Promise<unknown> | void;
  onDeleted: () => void;
  onSelect: (id: string) => void;
}) {
  const [name, setName] = useState(map.name);
  const [description, setDescription] = useState(map.description);
  const blocked = useMemo(() => new Set([map.id, ...atlasDescendants({ maps }, map.id)]), [maps, map.id]);
  const patch = (p: Parameters<typeof api.updateAtlasMap>[1]) => run(async () => onChanged(await api.updateAtlasMap(map.id, p)));

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      await api.uploadAtlasImage(map.id, file);
      await onReload();
    });
  };

  return (
    <div className="map-editor">
      <div className="row">
        <label className="grow">
          Neve
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== map.name && patch({ name })} />
        </label>
        <label>
          Fajtája
          <select value={map.kind} onChange={(e) => patch({ kind: e.target.value as 'free' | 'battle' })}>
            {Object.entries(ATLAS_KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Része ennek
          <select value={map.parentId ?? ''} onChange={(e) => patch({ parentId: e.target.value || null })}>
            <option value="">— (legfelső szint)</option>
            {maps
              .filter((m) => !blocked.has(m.id))
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <p className="muted small">{ATLAS_KINDS[map.kind].hint}</p>
      <label>
        Leírás (a DM-nek)
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => description !== map.description && patch({ description })}
        />
      </label>
      {map.kind === 'free' && map.image && (
        <div className="row crop-row">
          <b className="small">Kinagyított rész (%):</b>
          {(['x', 'y', 'w', 'h'] as const).map((k) => (
            <label key={k} className="inline">
              {{ x: 'balról', y: 'felülről', w: 'szélesség', h: 'magasság' }[k]}
              <NumInput
                width={56}
                value={Math.round((map.crop?.[k] ?? (k === 'w' || k === 'h' ? 1 : 0)) * 100)}
                min={0}
                max={100}
                onCommit={(n) => patch({ crop: { x: 0, y: 0, w: 1, h: 1, ...map.crop, [k]: n / 100 } })}
              />
            </label>
          ))}
          {map.crop && <button onClick={() => patch({ crop: null })}>Teljes kép</button>}
          <span className="muted small">
            A térkép csak ezt a részt mutatja (pl. a világtérképből egy kontinenst); a pinek a teljes kép koordinátáiban maradnak.
          </span>
        </div>
      )}
      <div className="btn-row">
        <label className="primary-btn small-btn">
          {map.image ? 'Kép cseréje' : 'Kép feltöltése'}
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button
          className="danger"
          disabled={busy}
          onClick={() =>
            confirm(`Törlöd a(z) „${map.name}” térképet? A rá mutató pinek leválnak.`) && void run(async () => (await api.deleteAtlasMap(map.id), onDeleted()))
          }
        >
          Térkép törlése
        </button>
      </div>

      {map.kind === 'battle' && <MapGenerator key={map.id} map={map} run={run} onReload={onReload} onCreated={onSelect} />}

      {map.image ? (
        <PinCanvas map={map} maps={maps} run={run} onReload={onReload} />
      ) : (
        <p className="muted">Tölts fel egy képet, hogy pineket tehess rá{map.kind === 'battle' ? ' és kialakíthasd a rácsot' : ''}.</p>
      )}

      {map.kind === 'battle' && map.battle && map.image && <BattleEditor map={map} battle={map.battle} run={run} onChanged={onChanged} />}
    </div>
  );
}

/** The map picture with its pins: click empty space (in add mode) to place one, drag a pin to move it. */
function PinCanvas({
  map,
  maps,
  run,
  onReload,
}: {
  map: AtlasMapView;
  maps: AtlasMapView[];
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onReload: () => Promise<unknown> | void;
}) {
  const imageKey = useImageKey();
  const [adding, setAdding] = useState(false);
  const [pinId, setPinId] = useState<string | null>(null);
  const [pins, setPins] = useState<AtlasPin[]>(map.pins);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);
  useEffect(() => setPins(map.pins), [map.pins]);
  const pin = pins.find((p) => p.id === pinId) ?? null;

  const fraction = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const save = (id: string, p: Parameters<typeof api.updateAtlasPin>[2]) =>
    run(async () => {
      const saved = await api.updateAtlasPin(map.id, id, p);
      setPins((list) => list.map((x) => (x.id === id ? saved : x)));
    });

  return (
    <div className="pin-editor">
      <div className="btn-row">
        <button className={adding ? 'primary' : ''} onClick={() => setAdding(!adding)}>
          {adding ? 'Kattints a képre a pin helyéhez…' : '📍 Pin hozzáadása'}
        </button>
        <span className="muted small">A pineket húzással mozgathatod.</span>
      </div>
      <div
        ref={box}
        className={`pin-canvas ${adding ? 'adding' : ''}`}
        onPointerDown={(e) => {
          if (!adding || e.target !== e.currentTarget.querySelector('img')) return;
          const at = fraction(e);
          setAdding(false);
          void run(async () => {
            const created = await api.addAtlasPin(map.id, at);
            await onReload();
            setPinId(created.id);
          });
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const at = fraction(e);
          setPins((list) => list.map((p) => (p.id === dragging.current ? { ...p, ...at } : p)));
        }}
        onPointerUp={(e) => {
          const id = dragging.current;
          dragging.current = null;
          if (id) void save(id, fraction(e));
        }}
      >
        <img src={atlasEditorImageUrl(map.id, map.image!, imageKey)} alt={map.name} draggable={false} />
        {map.crop && (
          <span
            className="crop-frame"
            style={{ left: `${map.crop.x * 100}%`, top: `${map.crop.y * 100}%`, width: `${map.crop.w * 100}%`, height: `${map.crop.h * 100}%` }}
          />
        )}
        {pins.map((p) => (
          <span
            key={p.id}
            className={`atlas-pin ${p.id === pinId ? 'sel' : ''} ${p.linkMapId ? 'linked' : ''}`}
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            title={p.title}
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              dragging.current = p.id;
              setPinId(p.id);
            }}
          >
            {PIN_KINDS[p.kind].icon}
          </span>
        ))}
      </div>
      {pin && (
        <div className="panel pin-form">
          <div className="row">
            <label className="grow">
              Pin neve
              <input
                value={pin.title}
                onChange={(e) => setPins((l) => l.map((x) => (x.id === pin.id ? { ...x, title: e.target.value } : x)))}
                onBlur={() => save(pin.id, { title: pin.title })}
              />
            </label>
            <label>
              Fajtája
              <select value={pin.kind} onChange={(e) => save(pin.id, { kind: e.target.value as PinKind })}>
                {Object.entries(PIN_KINDS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.icon} {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ide vezet
              <select value={pin.linkMapId ?? ''} onChange={(e) => save(pin.id, { linkMapId: e.target.value || null })}>
                <option value="">— (sehová)</option>
                {maps
                  .filter((m) => m.id !== map.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.kind === 'battle' ? '⬡ ' : ''}
                      {m.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label>
            Megjegyzés (a játékosok is látják)
            <textarea
              rows={2}
              value={pin.note}
              onChange={(e) => setPins((l) => l.map((x) => (x.id === pin.id ? { ...x, note: e.target.value } : x)))}
              onBlur={() => save(pin.id, { note: pin.note })}
            />
          </label>
          <button
            className="danger"
            onClick={() =>
              void run(async () => {
                await api.deleteAtlasPin(map.id, pin.id);
                setPinId(null);
                await onReload();
              })
            }
          >
            Pin törlése
          </button>
        </div>
      )}
    </div>
  );
}

/** The hex grid of a dungeon: size, scale, the walkable layout (painted or recognised from the picture) and the entrance. */
function BattleEditor({
  map,
  battle,
  run,
  onChanged,
}: {
  map: AtlasMapView;
  battle: AtlasBattle;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  onChanged: (m: AtlasMapView) => void;
}) {
  const [brush, setBrush] = useState<Terrain | null>('wall');
  const [note, setNote] = useState('');
  const [lockCell, setLockCell] = useState<{ q: number; r: number } | null>(null); // the lock dialog of a door (Alt + right click)
  const imageKey = useImageKey();
  const url = atlasEditorImageUrl(map.id, map.image!, imageKey);
  const save = (b: Partial<AtlasBattle>) => run(async () => onChanged(await api.updateAtlasMap(map.id, { battle: b })));

  const entranceCell = useMemo(
    () => fractionToCell(battle.cols, battle.rows, battle.entrance.x, battle.entrance.y),
    [battle.cols, battle.rows, battle.entrance.x, battle.entrance.y],
  );

  const marker: TokenView = {
    id: 'entrance',
    name: 'Belépés',
    kind: 'pc',
    ownerId: null,
    q: entranceCell.q,
    r: entranceCell.r,
    color: '#e6c14a',
    speed: 0,
    initBonus: 0,
    initiative: null,
    conditions: [],
    hidden: false,
    movementUsed: 0,
  };
  const view: BattleView = {
    cols: battle.cols,
    rows: battle.rows,
    feetPerHex: battle.feetPerHex,
    terrainRows: battle.terrain,
    tokens: [marker],
    combat: { active: false, round: 0, turnTokenId: null },
    background: { mapId: map.id, opacity: 1 },
    backgroundImage: map.image,
    fog: null,
    light: null,
    zones: [],
    chests: [],
    furniture: [],
    locks: battle.locks ?? {},
  };
  const terrainMap = useMemo(() => parseTerrainRows(battle.terrain, battle.cols, battle.rows), [battle.terrain, battle.cols, battle.rows]);
  // a lock makes the door a locked one; taking it off leaves it bolted (a locked door with no lock)
  const setLock = (cell: { q: number; r: number }, lock: DoorLock | null) => {
    const k = `${cell.q},${cell.r}`;
    const next = { ...terrainMap };
    const locks = { ...(battle.locks ?? {}) };
    if (lock) {
      next[k] = 'lockeddoor';
      locks[k] = lock;
    } else delete locks[k];
    void save({ terrain: terrainToRows(next, battle.cols, battle.rows), locks });
  };

  return (
    <div className="panel battle-editor">
      <h3>Harci rács</h3>
      <div className="row">
        <label className="inline">
          Sorok <NumInput width={56} value={battle.rows} min={4} max={GRID_LIMITS.maxRows} onCommit={(n) => save({ rows: n })} />
        </label>
        <label className="inline">
          Oszlopok <NumInput width={56} value={battle.cols} min={4} max={GRID_LIMITS.maxCols} onCommit={(n) => save({ cols: n })} />
        </label>
        <label className="inline">
          láb / mező <NumInput width={56} value={battle.feetPerHex} min={1} max={100} onCommit={(n) => save({ feetPerHex: n })} />
        </label>
        <label
          className="inline"
          title="360°: a kalandozók körbelátnak (nincs irány, nincs nyíl). 180° / 120°: mindegyik csak abba a kúpba lát, amerre néz; a tokenjén nyíl mutatja, és el lehet fordítani."
        >
          Látószög{' '}
          <select value={battle.arc ?? 360} onChange={(e) => void save({ arc: Number(e.target.value) as VisionArc })}>
            {VISION_ARCS.map((a) => (
              <option key={a} value={a}>
                {a === 360 ? '360° (körbelát, irány nélkül)' : `${a}°`}
              </option>
            ))}
          </select>
        </label>
        <button
          title="Az oszlopszámot a kép arányához igazítja a megadott sorszámmal"
          onClick={() =>
            run(async () => {
              const img = await loadImage(url);
              const g = fitGrid(img.naturalWidth / img.naturalHeight, battle.rows);
              // the layout is resampled to the new grid, so the walls stay where they are on the picture
              const terrain = resampleTerrainRows(battle.terrain, battle.cols, battle.rows, g.cols, g.rows);
              onChanged(await api.updateAtlasMap(map.id, { battle: { cols: g.cols, rows: g.rows, terrain } }));
              setNote(
                g.rows !== battle.rows
                  ? `A kép olyan széles, hogy ${battle.rows} sorhoz több mint ${GRID_LIMITS.maxCols} oszlop kellene: a rács ${g.cols} × ${g.rows} lett.`
                  : `A rács a kép arányához igazítva: ${g.cols} × ${g.rows}.`,
              );
            })
          }
        >
          Rács a kép arányához
        </button>
        <button
          title="Pergamen = fal, kék = víz; utána kézzel javítható"
          onClick={() => {
            if (!confirm('A jelenlegi terep felülíródik a kép alapján. Folytatod?')) return;
            void run(async () => {
              const rows = await terrainFromPicture(url, battle.cols, battle.rows);
              onChanged(await api.updateAtlasMap(map.id, { battle: { terrain: rows } }));
              const all = rows.join('');
              setNote(`${(all.match(/#/g) ?? []).length} fal, ${(all.match(/~/g) ?? []).length} víz, ${(all.match(/\./g) ?? []).length} járható mező`);
            });
          }}
        >
          🪄 Terep felismerése a képről
        </button>
      </div>
      <div className="btn-row">
        <span className="muted small">Ecset:</span>
        <button className={`chip ${brush === null ? 'on' : ''}`} onClick={() => setBrush(null)} title="Nincs ecset: egy kattintással a belépési pontot állítod">
          📍 Belépés
        </button>
        {(Object.keys(TERRAINS) as Terrain[]).map((t) => (
          <button key={t} className={`chip ${brush === t ? 'on' : ''}`} onClick={() => setBrush(t)}>
            {TERRAINS[t].label}
          </button>
        ))}
        {note && <span className="muted small">{note}</span>}
      </div>
      <p className="muted small">
        Zár: <b>Alt + jobb klikk</b> egy ajtón (a zárt ajtó ecsettel teheted le): nehézség és kulcs. Zár nélküli zárt ajtó reteszelt: csak a DM nyithatja. Az
        ajtó fölé festett más terep leveszi a zárat.
      </p>
      <div className="grid-editor">
        <HexMap
          battle={view}
          rulesetId="dnd5e-wow"
          isDm
          playerId={null}
          selectedId={brush === null ? 'entrance' : null}
          onSelect={() => undefined}
          onMove={(_id, q, r) => {
            const f = cellCenterFraction(battle.cols, battle.rows, q, r);
            void save({ entrance: { x: f.x, y: f.y } });
          }}
          paintBrush={brush}
          onDoorMenu={(q, r) => setLockCell({ q, r })}
          onPaint={(cells) => {
            const next = parseTerrainRows(battle.terrain, battle.cols, battle.rows);
            for (const c of cells) {
              const k = `${c.q},${c.r}`;
              if (c.terrain === 'floor') delete next[k];
              else next[k] = c.terrain;
            }
            void save({ terrain: terrainToRows(next, battle.cols, battle.rows) });
          }}
          imageUrl={url}
        />
      </div>
      {lockCell && (
        <LockDialog
          terrain={terrainAt(terrainMap, lockCell.q, lockCell.r)}
          lock={battle.locks?.[`${lockCell.q},${lockCell.r}`]}
          onSet={(l) => setLock(lockCell, l)}
          onClose={() => setLockCell(null)}
        />
      )}
    </div>
  );
}
