import { useMemo, useState } from 'react';
import type { AtlasMapBrief } from '@rpg/shared';

/** The global maps in tree order (Azeroth, then its continents, their zones, ...) with their depth. */
export function atlasTree(maps: AtlasMapBrief[]): { map: AtlasMapBrief; depth: number }[] {
  const ids = new Set(maps.map((m) => m.id));
  const kids = new Map<string | null, AtlasMapBrief[]>();
  for (const m of maps) {
    const p = m.parentId && ids.has(m.parentId) ? m.parentId : null; // a parent the list does not hold: a root
    kids.set(p, [...(kids.get(p) ?? []), m]);
  }
  const out: { map: AtlasMapBrief; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const m of (kids.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ map: m, depth });
      walk(m.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
export const kindIcon = (k: AtlasMapBrief['kind']) => (k === 'battle' ? '⚔' : '🗺');

/** Pick maps of the global atlas (a tree with check boxes); what an import makes of them is up to the caller (a live link, the map stays in the atlas). */
export function AtlasImportModal({
  title,
  intro,
  taken,
  takenLabel,
  maps,
  onImport,
  onClose,
}: {
  title: string;
  intro: string;
  taken: Set<string>;
  takenLabel: string;
  maps: AtlasMapBrief[];
  onImport: (picked: AtlasMapBrief[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const tree = useMemo(() => atlasTree(maps), [maps]);
  const q = query.trim().toLowerCase();
  const rows = q ? tree.filter((t) => t.map.name.toLowerCase().includes(q)) : tree;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  return (
    <div className="modal-back top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal atlas-import">
        <div className="modal-head">
          <h2>🌍 {title}</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <div className="char-editor">
            <p className="muted small">{intro}</p>
            <input placeholder="Keresés…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            {!maps.length && <p className="muted small">Az atlasz még üres.</p>}
            <div className="import-list">
              {rows.map(({ map, depth }) => (
                <label key={map.id} className={`import-row ${taken.has(map.id) ? 'taken' : ''}`} style={{ marginLeft: q ? 0 : depth * 18 }}>
                  <input type="checkbox" disabled={taken.has(map.id)} checked={picked.has(map.id)} onChange={() => toggle(map.id)} />
                  <span className="grow">
                    {kindIcon(map.kind)} {map.name}
                    {taken.has(map.id) && <span className="muted small"> · {takenLabel}</span>}
                  </span>
                </label>
              ))}
            </div>
            <div className="btn-row">
              <button
                disabled={!rows.some((r) => !taken.has(r.map.id))}
                onClick={() => setPicked(new Set([...picked, ...rows.filter((r) => !taken.has(r.map.id)).map((r) => r.map.id)]))}
              >
                {q ? 'A találatok kijelölése' : '🌍 Az egész világ kijelölése'}
              </button>
              <button
                className="primary"
                disabled={!picked.size}
                onClick={() => {
                  onImport(maps.filter((m) => picked.has(m.id)));
                  onClose();
                }}
              >
                Importálás{picked.size ? ` (${picked.size})` : ''}
              </button>
              <button disabled={!picked.size} onClick={() => setPicked(new Set())}>
                Kijelölés törlése
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
