import { useEffect, useMemo, useState } from 'react';
import type { ItemDef, MonsterDef } from '@rpg/shared';
import { api } from './api';

type Entry = ItemDef | MonsterDef;

/** World editors' list of items / monsters (all rulebooks), with search. */
export function CatalogEditor({ kind }: { kind: 'items' | 'monsters' }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [edited, setEdited] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setEntries(null);
    api
      .worldEntries<Entry>(kind)
      .then((r) => {
        setEntries(r.entries);
        setEdited(r.edited);
      })
      .catch((e: Error) => setError(e.message));
  }, [kind]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q)).slice(0, 200);
  }, [entries, query]);

  return (
    <div className="modal-body">
      <div className="side-list">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés…" />
        {entries === null && <p className="muted small">Betöltés…</p>}
        <ul className="list">
          {shown.map((e) => (
            <li key={e.id} className="init-row">
              <span className="grow ellipsis">{e.name}</span>
              {edited.includes(e.id) && <span className="chip small">módosított</span>}
              <span className="muted small">{e.source}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="editor-pane">{error && <p className="error">{error}</p>}</div>
    </div>
  );
}
