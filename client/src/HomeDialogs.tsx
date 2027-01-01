// What the home page opens: the form of a new adventure and the menu of the account.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BIOMES, chooseWorld, modules, type AtlasMapBrief } from '@rpg/shared';
import { api } from './api';
import { atlasTree, kindIcon } from './AtlasImport';
import { Icon } from './icons';
import type { FoeLevel, Outline, OutlinePlace } from './outline';
import { PartySize } from './PartySize';
import { homeOfFoes } from './FoeIdeas';
import { rulesUiFor } from './rules';

export interface RulesetInfo {
  id: string;
  name: string;
  description: string;
}

const MAX_PLACES = 12;

/** A new adventure: its name, the world, the rulebook when the world does not bring its own, and (if wanted) its places: each becomes a scene. */
export function NewAdventureDialog({
  rulesets,
  busy,
  progress,
  error,
  made,
  onOpen,
  onCreate,
  onClose,
}: {
  rulesets: RulesetInfo[];
  busy: boolean;
  /** What is being made now. */
  progress: string;
  error: string;
  /** The adventure is there, but these are missing from it. */
  made: { code: string; problems: string[] } | null;
  onOpen: (code: string) => void;
  onCreate: (name: string, rulesetId: string, worldId: string, outline: Outline) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [wantedRuleset, setRuleset] = useState(''); // used when the world has no books of its own
  const [wantedWorld, setWorld] = useState(''); // '' = the default choice
  const { world, ruleset, composed, rulesets: fitting } = chooseWorld(wantedWorld, wantedRuleset);
  const [backstory, setBackstory] = useState('');
  const [places, setPlaces] = useState<(OutlinePlace & { key: number })[]>([]);
  const nextKey = useRef(0);
  const [party, setParty] = useState({ heroes: 4, level: 1 });
  const [maps, setMaps] = useState<{ world: string; list: AtlasMapBrief[] }>({ world: '', list: [] });
  useEffect(() => {
    let live = true;
    api
      .worldMaps(world)
      .then((r) => live && setMaps({ world, list: r.maps }))
      .catch(() => undefined); // the generated places are there without them
    return () => {
      live = false;
    };
  }, [world]);
  const tree = useMemo(() => atlasTree(maps.world === world ? maps.list : []), [maps, world]);
  const withFoes = !!rulesUiFor(ruleset).suggestFoes;
  const patch = (key: number, p: Partial<OutlinePlace>) => setPlaces((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  // a map of the world chosen before the world was changed is not one of this world's
  const known = (where: string) => !where.startsWith('map:') || tree.some(({ map }) => `map:${map.id}` === where);
  const close = () => !busy && onClose();
  const create = () =>
    onCreate(name, ruleset, world, {
      backstory,
      party,
      places: places.map(({ title, where, foes }) => ({
        title,
        where: known(where) ? where : '',
        foes: withFoes ? foes : '',
        land: homeOfFoes(tree.find(({ map }) => `map:${map.id}` === where)?.map),
      })),
    });
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        className="modal home-dialog new-adventure"
        role="dialog"
        aria-label="Új kaland"
        onKeyDown={(e) => e.key === 'Escape' && close()}
        onSubmit={(e) => {
          e.preventDefault();
          if (made) onOpen(made.code);
          else if (!busy) create();
        }}
      >
        <div className="modal-head">
          <h2>Új kaland</h2>
          <button type="button" aria-label="Bezár" disabled={busy} onClick={close}>
            ✕
          </button>
        </div>
        {made ? (
          <div className="home-dialog-body">
            <p>A kaland elkészült, de ez kimaradt belőle:</p>
            <ul>
              {made.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="muted small">A Kaland ablakban, a jeleneteknél pótolhatod.</p>
            <button className="primary" autoFocus>
              Tovább a kalandba
            </button>
          </div>
        ) : (
          <div className="home-dialog-body">
            {error && <p className="error">{error}</p>}
            <label>
              Neve
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Pl. Elwynn erdő" autoFocus />
            </label>
            <label>
              Világ
              <select value={world} onChange={(e) => setWorld(e.target.value)}>
                {modules.list('world').map((w) => (
                  <option key={w.id} value={w.id} title={w.description}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {composed ? (
              <p className="muted small">A világ saját könyvekből áll, szabálykönyvet nem kell választani.</p>
            ) : (
              <>
                <label>
                  Szabálykönyv
                  <select value={ruleset} onChange={(e) => setRuleset(e.target.value)}>
                    {rulesets
                      .filter((r) => fitting.includes(r.id))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </label>
                <p className="muted small">{rulesets.find((r) => r.id === ruleset)?.description}</p>
              </>
            )}
            <fieldset className="outline" disabled={busy}>
              <legend>Vázlat (elhagyható)</legend>
              <label>
                Miről szól?
                <textarea
                  className="area"
                  rows={2}
                  maxLength={8000}
                  value={backstory}
                  onChange={(e) => setBackstory(e.target.value)}
                  placeholder="Az előtörténet, csak te látod"
                />
              </label>
              {places.map((p, i) => (
                <div className="outline-place" key={p.key} role="group" aria-label={`${i + 1}. helyszín`}>
                  <input
                    aria-label="A helyszín neve"
                    maxLength={80}
                    autoFocus
                    value={p.title}
                    onChange={(e) => patch(p.key, { title: e.target.value })}
                    placeholder={`${i + 1}. helyszín neve`}
                  />
                  <select aria-label="Pálya" value={known(p.where) ? p.where : ''} onChange={(e) => patch(p.key, { where: e.target.value })}>
                    <option value="">Pálya nélkül</option>
                    <optgroup label="Generált pálya">
                      {BIOMES.map((b) => (
                        <option key={b.id} value={`biome:${b.id}`}>
                          {b.icon} {b.name}
                        </option>
                      ))}
                    </optgroup>
                    {tree.length > 0 && (
                      <optgroup label="A világ térképei">
                        {tree.map(({ map, depth }) => (
                          <option key={map.id} value={`map:${map.id}`}>
                            {' '.repeat(depth)}
                            {kindIcon(map.kind)} {map.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {withFoes && (
                    <select aria-label="Ellenfelek" value={p.foes} onChange={(e) => patch(p.key, { foes: e.target.value as FoeLevel | '' })}>
                      <option value="">Nincs harc</option>
                      <option value="low">Könnyű harc</option>
                      <option value="moderate">Közepes harc</option>
                      <option value="high">Nehéz harc</option>
                    </select>
                  )}
                  <button type="button" aria-label="Helyszín törlése" onClick={() => setPlaces((l) => l.filter((x) => x.key !== p.key))}>
                    ✕
                  </button>
                </div>
              ))}
              <button
                type="button"
                disabled={places.length >= MAX_PLACES}
                onClick={() => setPlaces((l) => [...l, { key: nextKey.current++, title: '', where: `biome:${BIOMES[0].id}`, foes: '' }])}
              >
                + Helyszín
              </button>
              {withFoes && places.some((p) => p.foes) && <PartySize value={party} onChange={setParty} />}
              {places.length > 0 && <p className="muted small">Minden helyszínből egy jelenet lesz, amit utána szabadon átírhatsz.</p>}
            </fieldset>
            <button className="primary" disabled={busy}>
              {busy && progress ? progress : 'Kaland létrehozása'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

/** The button with the account's name; its menu opens upwards and closes on a click beside it, on Escape, or once something is chosen. */
export function AccountMenu({ username, children }: { username: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="top-menu account-menu" ref={box}>
      <button aria-expanded={open} title={username} onClick={() => setOpen(!open)}>
        <Icon name="menu" /> <span className="ellipsis">{username} fiókja</span>
      </button>
      {open && (
        <div className="top-menu-list" onClick={(e) => (e.target as HTMLElement).closest('button') && setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
