import { useEffect, useRef, useState } from 'react';
import { chooseWorld, modules, systemLine, type Catalog, type Character, type ItemDef } from '@rpg/shared';
import { api } from './api';
import { sheetFor, wizardFor } from './rules';
import { SheetHead } from './SheetHead';

/** The account's character library: create, edit and delete the characters you can bring into adventures. */
export function CharacterLibraryModal({
  characters,
  rulesets,
  startId,
  startNew,
  onChanged,
  onClose,
}: {
  characters: Character[];
  rulesets: { id: string; name: string; description: string }[];
  /** The character it opens on (else the first one). */
  startId?: string;
  /** It opens on the creation wizard. */
  startNew?: boolean;
  onChanged: () => void;
  /** `id`: the character that was open last. */
  onClose: (id: string | null) => void;
}) {
  const first = characters.find((c) => c.id === startId) ?? characters[0] ?? null;
  const [list, setList] = useState<Character[]>(characters);
  const [selected, setSelected] = useState<string | null>(first?.id ?? null);
  const [draft, setDraft] = useState<Character | null>(first ? structuredClone(first) : null);
  const base = useRef<Character | null>(first); // what the draft's edits started from
  const [dirty, setDirty] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [creating, setCreating] = useState(!!startNew); // the creation wizard is open
  const [stepsSlot, setStepsSlot] = useState<HTMLElement | null>(null); // where the wizard shows its steps: the top of the dialog
  const [wantedRuleset, setWantedRuleset] = useState(''); // of the character being created, when its world has no books of its own
  const [wantedWorld, setWantedWorld] = useState(''); // the world of the character being created: '' = the default choice
  const { world: newWorld, ruleset: newRuleset, composed, rulesets: fitting } = chooseWorld(wantedWorld, wantedRuleset);
  const worldName = (id?: string) => modules.get('world', id ?? '')?.name ?? '';
  const rulesetId = draft?.rulesetId;
  const worldId = draft?.worldId;
  useEffect(() => {
    if (!rulesetId) return;
    setCatalog(null);
    setItems(null);
    api
      .catalog(rulesetId, worldId)
      .then(setCatalog)
      .catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [], spells: [] }));
    api
      .itemsFor(rulesetId, worldId)
      .then(setItems)
      .catch(() => setItems([]));
  }, [rulesetId, worldId]);

  const rulesetName = (id: string) => rulesets.find((r) => r.id === id)?.name ?? id;
  const Sheet = sheetFor(draft?.rulesetId ?? newRuleset);
  const Wizard = wizardFor(newRuleset);

  const pick = (c: Character) => {
    if (dirty && !confirm('Mentetlen módosításaid vannak. Eldobod?')) return;
    setSelected(c.id);
    setDraft(structuredClone(c));
    base.current = c;
    setDirty(false);
    setCreating(false);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = (c = draft) =>
    run(async () => {
      if (!c) return;
      const saved = await api.updateCharacter(c, base.current?.id === c.id ? base.current : undefined);
      setList((l) => l.map((c) => (c.id === saved.id ? saved : c)));
      setDraft(structuredClone(saved));
      base.current = saved;
      setDirty(false);
      onChanged();
    });

  /** A picture is stored by its upload already: the list and the page behind take it over, the unsaved edits stay. */
  const pictured = (kind: 'portrait' | 'figure', file: string | null) => {
    if (!draft) return;
    const take = (c: Character) => (c.id === draft.id ? { ...c, [kind]: file ?? undefined } : c);
    setDraft((d) => d && take(d));
    setList((l) => l.map(take));
    if (base.current) base.current = take(base.current);
    onChanged();
  };

  const remove = () =>
    run(async () => {
      if (!draft || !confirm(`Törlöd a karaktert: ${draft.name}? Minden kalandból is kikerül.`)) return;
      await api.deleteCharacter(draft.id);
      const rest = list.filter((c) => c.id !== draft.id);
      setList(rest);
      setSelected(rest[0]?.id ?? null);
      setDraft(rest[0] ? structuredClone(rest[0]) : null);
      base.current = rest[0] ?? null;
      setDirty(false);
      onChanged();
    });

  const created = (c: Character) => {
    setList((l) => [...l, c]);
    setSelected(c.id);
    setDraft(structuredClone(c));
    base.current = c;
    setDirty(false);
    setCreating(false);
    onChanged();
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !dirty && onClose(selected)}>
      <div className="modal sheet-modal">
        <SheetHead
          character={creating ? null : draft}
          catalog={catalog}
          title={creating ? 'Új karakter' : 'Karaktereim'}
          book={draft && [rulesetName(draft.rulesetId), worldName(draft.worldId)].filter(Boolean).join(', ')}
          onClose={() => (!dirty || confirm('Mentetlen módosításaid vannak. Bezárod?')) && onClose(selected)}
        />
        <div className="modal-body">
          <nav className="char-list">
            <button className="primary" onClick={() => setCreating(true)}>
              + Új karakter
            </button>
            {list.map((c) => (
              <button key={c.id} className={`char-item ${selected === c.id && !creating ? 'sel' : ''}`} onClick={() => pick(c)}>
                <b>{c.name}</b>
                <span className="muted small">
                  {systemLine(c) ?? `${c.level}. szint`} · {c.worldId && c.worldId !== 'sandbox' && worldName(c.worldId) ? worldName(c.worldId) + ' · ' : ''}
                  {rulesetName(c.rulesetId)}
                </span>
              </button>
            ))}
            <p className="muted small">
              {list.length ? 'A karakter élő és közös: amit az egyik kalandban szerez, az a többiben is megvan neki.' : 'Még nincs karaktered.'}
            </p>
          </nav>

          <div className="char-editor">
            {creating && <div ref={setStepsSlot} className="steps-slot" />}
            {error && <p className="error">{error}</p>}
            {creating ? (
              <>
                <div className="form narrow-form">
                  <label>
                    Világ
                    <select value={newWorld} onChange={(e) => setWantedWorld(e.target.value)}>
                      {modules.list('world').map((w) => (
                        <option key={w.id} value={w.id} title={w.description}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {composed ? (
                    <p className="muted small">A világ saját könyvekből áll: ezek adják a fajokat, osztályokat, varázslatokat és tárgyakat.</p>
                  ) : (
                    <>
                      <label>
                        Szabálykönyv
                        <select value={newRuleset} onChange={(e) => setWantedRuleset(e.target.value)}>
                          {rulesets
                            .filter((r) => fitting.includes(r.id))
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <p className="muted small">{rulesets.find((r) => r.id === newRuleset)?.description}</p>
                    </>
                  )}
                  <p className="muted small">A karakter ugyanilyen világú vagy szabálykönyvű kalandba vihető. A választás később nem módosítható.</p>
                </div>
                <Wizard
                  key={`${newRuleset}|${newWorld}`}
                  rulesetId={newRuleset}
                  worldId={newWorld || undefined}
                  stepsSlot={stepsSlot}
                  onCreated={created}
                  onCancel={() => setCreating(false)}
                />
              </>
            ) : !draft ? (
              <p className="muted">Válassz egy karaktert, vagy hozz létre újat.</p>
            ) : !catalog ? (
              <p className="muted">Betöltés…</p>
            ) : (
              <>
                <Sheet
                  onCommit={(p) => {
                    const next = { ...draft, ...p };
                    setDraft(next);
                    void save(next);
                  }}
                  draft={draft}
                  saved={list.find((c) => c.id === draft.id)}
                  catalog={catalog}
                  items={items}
                  onChange={(p) => {
                    setDraft((d) => (d ? { ...d, ...p } : d));
                    setDirty(true);
                  }}
                  onPortrait={(f) => pictured('portrait', f)}
                  onFigure={(f) => pictured('figure', f)}
                  actions={
                    <>
                      <button className="primary" disabled={!dirty || busy} onClick={() => save()}>
                        {dirty ? 'Mentés' : 'Mentve ✔'}
                      </button>
                      <button className="danger" disabled={busy} onClick={remove}>
                        Törlés
                      </button>
                    </>
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
