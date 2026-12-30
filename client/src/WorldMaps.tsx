// The maps of the world editor: the tree of the atlas at the left, and the chosen map with its console. A battle map lies on a table of its
// own on the server (a workshop), so the DM's screen itself works on it; a free map is a picture with pins.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ATLAS_KINDS,
  atlasDescendants,
  atlasNameFromFile,
  atlasPath,
  type AtlasMapPatch,
  type AtlasMapView,
  type AtlasPin,
  type BattleView,
} from '@rpg/shared';
import { api, clearAuth, Unauthorized, type AuthState } from './api';
import type { DmEditor } from './DmRoom';
import { Icon } from './icons';
import { MapGenerator } from './MapGenerator';
import { PinCommands, PinForm, PinStage, usePins, type Run } from './MapPins';
import { NumInput } from './Panels';
import { Command, Drawer, useTableKey } from './RoomParts';
import { RoomScreen } from './RoomScreen';

type MapEditor = Extract<DmEditor, { kind: 'map' }>;

const PICTURES = 'image/png,image/jpeg,image/gif,image/webp';

export function WorldMaps({ auth, onLeave, onLoggedOut }: { auth: AuthState; onLeave: () => void; onLoggedOut: () => void }) {
  const [maps, setMaps] = useState<AtlasMapView[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [treeShown, setTreeShown] = useState(true);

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
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(''), 7000);
    return () => clearTimeout(t);
  }, [error]);

  const run: Run = async (fn) => {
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

  const selected = maps?.find((m) => m.id === selectedId) ?? null;
  return (
    <div className="world-maps">
      {/* hidden, not taken away: it keeps what is folded and searched for */}
      <button
        className="tree-toggle"
        aria-expanded={treeShown}
        title={treeShown ? 'A térképlista elrejtése' : 'A térképlista megnyitása'}
        onClick={() => setTreeShown(!treeShown)}
      >
        {treeShown ? '◂' : '▸'}
      </button>
      <MapTree hidden={!treeShown} maps={maps} selected={selected} busy={busy} run={run} onReload={load} onSelect={setSelectedId} />
      {selected && maps ? (
        <MapDesk
          key={`${selected.id}-${selected.kind}`}
          map={selected}
          maps={maps}
          busy={busy}
          run={run}
          auth={auth}
          onChanged={(m) => setMaps((l) => (l ? l.map((x) => (x.id === m.id ? m : x)) : l))}
          onPin={(pin) => setMaps((l) => l && l.map((m) => (m.id === selected.id ? { ...m, pins: m.pins.map((x) => (x.id === pin.id ? pin : x)) } : m)))}
          onReload={load}
          onSelect={setSelectedId}
          onLeave={onLeave}
          onLoggedOut={onLoggedOut}
        />
      ) : (
        <div className="map-desk none">
          <p>{maps?.length ? 'Válassz egy térképet a bal oldalon, vagy hozz létre újat.' : 'Hozd létre a világ első térképét a bal oldalon.'}</p>
        </div>
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** The atlas as a tree: find a map, open it, make a new one under it. */
function MapTree({
  hidden,
  maps,
  selected,
  busy,
  run,
  onReload,
  onSelect,
}: {
  hidden: boolean;
  maps: AtlasMapView[] | null;
  selected: AtlasMapView | null;
  busy: boolean;
  run: Run;
  onReload: () => Promise<unknown>;
  onSelect: (id: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'free' | 'battle'>('battle');
  const [progress, setProgress] = useState('');
  const [note, setNote] = useState('');

  const rows = useMemo(() => {
    const list = maps ?? [];
    const q = query.trim().toLowerCase();
    // what is looked for comes with the maps above it, so its place is seen
    const found = q ? new Set(list.filter((m) => m.name.toLowerCase().includes(q)).flatMap((m) => atlasPath({ maps: list }, m.id).map((x) => x.id))) : null;
    const open = new Set(selected ? atlasPath({ maps: list }, selected.id).map((m) => m.id) : []);
    const out: { map: AtlasMapView; depth: number; folder: boolean; open: boolean }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const map of list) {
        if (map.parentId !== parent || (found && !found.has(map.id))) continue;
        const folder = list.some((x) => x.parentId === map.id);
        const shown = !!found || !closed.has(map.id) || (open.has(map.id) && map.id !== selected?.id);
        out.push({ map, depth, folder, open: shown });
        if (shown) walk(map.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [maps, query, closed, selected]);

  const create = () =>
    run(async () => {
      const m = await api.createAtlasMap({ name: newName || 'Új térkép', parentId: selected?.id ?? null, kind: newKind });
      setNewName('');
      await onReload();
      onSelect(m.id);
    });

  /**
   * Make a map of every picture file (named after the file, under the selected map) and upload it. A map with the same
   * name under the same parent gets its picture replaced, so loading the same folder again changes nothing but the images.
   */
  const importFiles = (files: File[]) =>
    run(async () => {
      setNote('');
      const images = files.filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!images.length) throw new Error('A kijelölésben nincs PNG / JPG / GIF / WebP kép.');
      const parentId = selected?.id ?? null;
      let list = maps ?? [];
      let done = 0;
      const failed: string[] = [];
      try {
        for (const file of images) {
          setProgress(`${done + failed.length + 1} / ${images.length}: ${file.name}`);
          try {
            const name = atlasNameFromFile(file.name);
            let map = list.find((m) => m.name === name && m.parentId === parentId);
            if (!map) {
              map = await api.createAtlasMap({ name, parentId, kind: newKind });
              list = [...list, map];
            }
            await api.uploadAtlasImage(map.id, file);
            done++;
          } catch (e) {
            if (e instanceof Unauthorized) throw e;
            failed.push(`${file.name}: ${(e as Error).message}`);
          }
        }
      } finally {
        setProgress('');
      }
      await onReload();
      setNote(`${done} kép betöltve${selected ? ` a(z) „${selected.name}” alá` : ''}.`);
      if (failed.length) throw new Error(`${failed.length} kép nem sikerült: ${failed.slice(0, 3).join(' · ')}${failed.length > 3 ? ' …' : ''}`);
    });

  const toggle = (id: string) =>
    setClosed((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <aside hidden={hidden} className="side-list map-tree" aria-label="A világ térképei">
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Térkép keresése…" aria-label="Térkép keresése" />
      <ul className="list">
        {maps === null && <li className="muted small">Betöltés…</li>}
        {maps && !maps.length && <li className="muted small">Még nincs térkép. Kezdd a legnagyobbal (pl. Azeroth).</li>}
        {maps && maps.length > 0 && !rows.length && <li className="muted small">Nincs ilyen nevű térkép.</li>}
        {rows.map(({ map, depth, folder, open }) => (
          <li key={map.id} className={`map-row ${map.id === selected?.id ? 'sel' : ''}`} style={{ paddingLeft: depth * 14 }}>
            {folder ? (
              <button className="map-fold" aria-expanded={open} aria-label={`${map.name} részei`} onClick={() => toggle(map.id)}>
                {open ? '▾' : '▸'}
              </button>
            ) : (
              <span className="map-fold" />
            )}
            <button
              className="map-pick"
              aria-pressed={map.id === selected?.id}
              title={`${map.name}: ${ATLAS_KINDS[map.kind].label.toLowerCase()}`}
              onClick={() => onSelect(map.id)}
            >
              <Icon name={map.kind === 'battle' ? 'floor' : 'map'} size={17} />
              <span className="grow ellipsis">{map.name}</span>
              {!map.image && <span className="map-note">nincs kép</span>}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="map-new"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h4>Új térkép</h4>
        <p className="muted small">
          {selected ? (
            <>
              Ide kerül: <b>{selected.name}</b>.{' '}
              <button type="button" className="btn-link" onClick={() => onSelect(null)} title="A kijelölés megszűnik, az új térkép a legfelső szintre kerül">
                Inkább legfelülre
              </button>
            </>
          ) : (
            'A legfelső szintre kerül.'
          )}
        </p>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Neve" aria-label="Az új térkép neve" />
        <select value={newKind} onChange={(e) => setNewKind(e.target.value as 'free' | 'battle')} aria-label="Az új térkép fajtája">
          <option value="battle">Harci térkép (hexa, köd)</option>
          <option value="free">Szabad térkép (kép, pinek)</option>
        </select>
        <button className="primary" disabled={busy}>
          + Térkép
        </button>
        <label
          className="btn"
          title="Több képfájl egyszerre: mindegyikből egy térkép lesz a fájl nevével, a kijelölt térkép alá (ugyanilyen nevű meglévőnél a kép cserélődik)"
        >
          Több kép betöltése…
          <input
            type="file"
            multiple
            accept={PICTURES}
            hidden
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void importFiles(files);
            }}
          />
        </label>
        {(progress || note) && <p className="muted small">{progress ? `Feltöltés: ${progress}` : note}</p>}
      </form>
    </aside>
  );
}

interface DeskProps {
  map: AtlasMapView;
  maps: AtlasMapView[];
  busy: boolean;
  run: Run;
  auth: AuthState;
  onChanged: (m: AtlasMapView) => void;
  onPin: (pin: AtlasPin) => void;
  onReload: () => Promise<unknown>;
  onSelect: (id: string | null) => void;
  onLeave: () => void;
  onLoggedOut: () => void;
}

function MapDesk(p: DeskProps) {
  const { map, maps, run, onReload, onSelect } = p;
  const pins = usePins(map, maps, run, onReload, p.onPin, onSelect);
  const info = <MapInfo {...p} />;
  if (map.kind === 'free') return <FreeDesk {...p} pins={pins} info={info} />;
  return (
    <BattleDesk
      {...p}
      editor={{
        kind: 'map',
        pins,
        info,
        generator: (battle: BattleView) => (
          <MapGenerator
            open
            // the grid as it is on the table now, not as it was when the list was read
            map={{
              ...map,
              battle: map.battle && { ...map.battle, cols: battle.cols, rows: battle.rows, terrain: battle.terrainRows, furniture: battle.furniture },
            }}
            run={run}
            onReload={onReload}
            onCreated={onSelect}
          />
        ),
      }}
    />
  );
}

/** A battle map on its table: the DM's own screen, with the editor's modes in place of the scenes. */
function BattleDesk({ map, auth, editor, onReload, onLeave, onLoggedOut }: DeskProps & { editor: MapEditor }) {
  const [code, setCode] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const openTable = useCallback(
    () =>
      api
        .openWorkshop(map.id)
        .then((r) => {
          setCode(r.code);
          setProblem('');
        })
        .catch((e: Error) => {
          if (e instanceof Unauthorized) {
            clearAuth();
            onLoggedOut();
          } else setProblem(e.message);
        }),
    [map.id, onLoggedOut],
  );
  useEffect(() => {
    void openTable();
  }, [openTable]);

  if (!code || problem)
    return (
      <div className="map-desk none">
        <p role={problem ? 'alert' : undefined}>{problem || 'A térkép megnyitása…'}</p>
        {problem && <button onClick={() => void openTable()}>Újra</button>}
      </div>
    );
  return (
    <div className="map-desk">
      <RoomScreen
        key={code}
        session={{ code, token: auth.token }}
        username={auth.user.username}
        onLeave={onLeave}
        onLogout={onLoggedOut}
        editor={{
          ...editor,
          reopen: () => void openTable(),
          onPicture: (file) => {
            if (file !== map.image) void onReload();
          },
        }}
      />
    </div>
  );
}

/** A free map: the picture with its pins; what a battle map has besides (grid, fog, creatures) it does not. */
function FreeDesk({ map, busy, run, onChanged, onReload, pins, info }: DeskProps & Pick<MapEditor, 'pins' | 'info'>) {
  const [tool, setTool] = useState<string | null>(null);
  const [empty, setEmpty] = useState<Record<string, boolean>>({});
  useTableKey((e) => {
    if (e.key !== 'Escape') return;
    if (pins.adding) pins.setAdding(false);
    else setTool(null);
  });
  const toggle = (id: string) => setTool((t) => (t === id ? null : id));
  const patch = (p: AtlasMapPatch) => run(async () => onChanged(await api.updateAtlasMap(map.id, p)));
  const tools = [
    { id: 'info', name: 'A térkép adatai', node: info },
    {
      id: 'picture',
      name: 'Kép',
      node: (
        <section className="panel">
          <h3>Kép</h3>
          <label className={`primary-btn small-btn ${busy ? 'disabled' : ''}`}>
            {map.image ? 'Kép cseréje' : 'Kép feltöltése'}
            <input
              type="file"
              accept={PICTURES}
              hidden
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file)
                  void run(async () => {
                    await api.uploadAtlasImage(map.id, file);
                    await onReload();
                  });
              }}
            />
          </label>
          {map.image && (
            <>
              <h4>Kinagyított rész (%)</h4>
              <p className="muted small">A térkép csak ezt a részt mutatja, például a világtérképből egy kontinenst. A pinek a helyükön maradnak.</p>
              <div className="crop-row">
                {(['x', 'y', 'w', 'h'] as const).map((k) => (
                  <label key={k}>
                    {{ x: 'Balról', y: 'Felülről', w: 'Szélesség', h: 'Magasság' }[k]}
                    <NumInput
                      width={64}
                      value={Math.round((map.crop?.[k] ?? (k === 'w' || k === 'h' ? 1 : 0)) * 100)}
                      min={0}
                      max={100}
                      onCommit={(n) => patch({ crop: { x: 0, y: 0, w: 1, h: 1, ...map.crop, [k]: n / 100 } })}
                    />
                  </label>
                ))}
              </div>
              {map.crop && <button onClick={() => patch({ crop: null })}>Teljes kép</button>}
            </>
          )}
        </section>
      ),
    },
  ];
  return (
    <div className="map-desk">
      <div className="room">
        <main className="dm-stage">
          <PinStage pins={pins} />
          <Drawer tools={tools} tool={tool} setTool={setTool} empty={empty} setEmpty={setEmpty} />
        </main>
        <footer className="dm-console free">
          <section className="unit-pane" aria-label="Kijelölve">
            <PinForm pins={pins} />
          </section>
          <section className="command-pane" aria-label="Parancsok">
            <div className="command-card">
              <PinCommands pins={pins} />
              <Command name="Kép" icon="img" plate="arcane" title="Kép cseréje, kinagyított rész" on={tool === 'picture'} onClick={() => toggle('picture')} />
              <Command
                name="Adatok"
                icon="scroll"
                plate="wood"
                title="Név, fajta, hová tartozik, leírás, törlés"
                on={tool === 'info'}
                onClick={() => toggle('info')}
              />
            </div>
          </section>
        </footer>
      </div>
    </div>
  );
}

/** What a map is called, what it is, what it is part of. */
function MapInfo({ map, maps, busy, run, onChanged, onReload, onSelect }: DeskProps) {
  const [name, setName] = useState(map.name);
  const [description, setDescription] = useState(map.description);
  const blocked = useMemo(() => new Set([map.id, ...atlasDescendants({ maps }, map.id)]), [maps, map.id]);
  const patch = (p: AtlasMapPatch) => run(async () => onChanged(await api.updateAtlasMap(map.id, p)));
  return (
    <section className="panel map-info">
      <h3>A térkép adatai</h3>
      <label>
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
      <p className="muted small">{ATLAS_KINDS[map.kind].hint}</p>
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
      <label>
        Leírás (a DM-nek)
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => description !== map.description && patch({ description })}
        />
      </label>
      <button
        className="danger"
        disabled={busy}
        onClick={() =>
          confirm(`Törlöd a(z) „${map.name}” térképet? A rá mutató pinek leválnak.`) &&
          void run(async () => {
            await api.deleteAtlasMap(map.id);
            onSelect(null);
            await onReload();
          })
        }
      >
        Térkép törlése
      </button>
    </section>
  );
}
