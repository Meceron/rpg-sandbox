import { useEffect, useState } from 'react';
import type { Catalog, Character, ItemDef } from '@rpg/shared';
import { api } from './api';
import { CharacterSheet } from './CharacterSheet';

/** The account's character library: create, edit and delete the characters you can bring into adventures. */
export function CharacterLibraryModal({
  characters,
  rulesets,
  onChanged,
  onClose,
}: {
  characters: Character[];
  rulesets: { id: string; name: string }[];
  onChanged: () => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<Character[]>(characters);
  const [selected, setSelected] = useState<string | null>(characters[0]?.id ?? null);
  const [draft, setDraft] = useState<Character | null>(characters[0] ? structuredClone(characters[0]) : null);
  const [dirty, setDirty] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // new character
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRuleset, setNewRuleset] = useState('dnd5e-wow');

  const rulesetId = draft?.rulesetId;
  useEffect(() => {
    if (!rulesetId) return;
    setCatalog(null);
    setItems(null);
    api.catalog(rulesetId).then(setCatalog).catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [] }));
    api.itemsFor(rulesetId).then(setItems).catch(() => setItems([]));
  }, [rulesetId]);

  const rulesetName = (id: string) => rulesets.find((r) => r.id === id)?.name ?? id;

  const pick = (c: Character) => {
    if (dirty && !confirm('Mentetlen módosításaid vannak. Eldobod?')) return;
    setSelected(c.id);
    setDraft(structuredClone(c));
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

  const save = () =>
    run(async () => {
      if (!draft) return;
      const saved = await api.updateCharacter(draft);
      setList((l) => l.map((c) => (c.id === saved.id ? saved : c)));
      setDraft(structuredClone(saved));
      setDirty(false);
      onChanged();
    });

  const remove = () =>
    run(async () => {
      if (!draft || !confirm(`Törlöd a karaktert: ${draft.name}? Minden kalandból is kikerül.`)) return;
      await api.deleteCharacter(draft.id);
      const rest = list.filter((c) => c.id !== draft.id);
      setList(rest);
      setSelected(rest[0]?.id ?? null);
      setDraft(rest[0] ? structuredClone(rest[0]) : null);
      setDirty(false);
      onChanged();
    });

  const create = () =>
    run(async () => {
      const c = await api.createCharacter(newRuleset, { name: newName.trim() || 'Új karakter' });
      setList((l) => [...l, c]);
      setSelected(c.id);
      setDraft(structuredClone(c));
      setDirty(false);
      setCreating(false);
      setNewName('');
      onChanged();
    });

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !dirty && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>📜 Karaktereim</h2>
          <button onClick={() => (!dirty || confirm('Mentetlen módosításaid vannak. Bezárod?')) && onClose()}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <button className="primary" onClick={() => setCreating(true)}>
              + Új karakter
            </button>
            {list.map((c) => (
              <button key={c.id} className={`char-item ${selected === c.id && !creating ? 'sel' : ''}`} onClick={() => pick(c)}>
                <b>{c.name}</b>
                <span className="muted small">
                  {c.level}. szint · {rulesetName(c.rulesetId)}
                </span>
              </button>
            ))}
            {!list.length && <p className="muted small">Még nincs karaktered.</p>}
          </nav>

          <div className="char-editor">
            {error && <p className="error">{error}</p>}
            {creating ? (
              <div className="form narrow-form">
                <h3>Új karakter</h3>
                <label>
                  Szabálykönyv
                  <select value={newRuleset} onChange={(e) => setNewRuleset(e.target.value)}>
                    {rulesets.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted small">A karakter csak ugyanilyen szabálykönyvű kalandba vihető.</p>
                <label>
                  Neve
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} autoFocus />
                </label>
                <div className="btn-row">
                  <button className="primary" disabled={busy} onClick={create}>
                    Létrehozás
                  </button>
                  <button onClick={() => setCreating(false)}>Mégse</button>
                </div>
              </div>
            ) : !draft ? (
              <p className="muted">Válassz egy karaktert, vagy hozz létre újat.</p>
            ) : !catalog ? (
              <p className="muted">Betöltés…</p>
            ) : (
              <>
                <p className="muted small">
                  Szabálykönyv: <b>{rulesetName(draft.rulesetId)}</b> · A karakter élő és közös: amit egy kalandban szerez, az mindenhol megvan neki.
                </p>
                <CharacterSheet
                  draft={draft}
                  catalog={catalog}
                  items={items}
                  onChange={(p) => {
                    setDraft((d) => (d ? { ...d, ...p } : d));
                    setDirty(true);
                  }}
                />
                <div className="btn-row sticky">
                  <button className="primary" disabled={!dirty || busy} onClick={save}>
                    {dirty ? 'Mentés' : 'Mentve ✔'}
                  </button>
                  <button className="danger" disabled={busy} onClick={remove}>
                    Törlés
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
