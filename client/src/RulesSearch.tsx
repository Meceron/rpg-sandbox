import { useDeferredValue, useMemo, useState } from 'react';
import { getRuleset, modules, type ItemDef, type MonsterDef, type RoomView } from '@rpg/shared';
import { StatBlock } from './Bestiary';
import { ItemDetail } from './Items';
import { RULE_KINDS, ruleEntries, searchRules, type RuleEntry, type RuleKind } from './ruleSearch';
import { SpellDetail, useCatalog, useSpells } from './Spells';

const SHOWN = 200;

function Detail({ e }: { e: RuleEntry }) {
  if (e.of && 'item' in e.of) return <ItemDetail item={e.of.item} />;
  if (e.of && 'monster' in e.of) return <StatBlock m={e.of.monster} />;
  return (
    <div className="statblock">
      <h3>{e.name}</h3>
      {e.of ? (
        <SpellDetail spell={e.of.spell} />
      ) : (
        <>
          <p className="muted small">{e.meta}</p>
          <p className="sb-entry">{e.text || 'Nincs leírása.'}</p>
        </>
      )}
    </div>
  );
}

/** 🔎 Szabályok: one search over the conditions, spells, items, feats, class features ... of the table's books (monsters for the DM only). */
export function RulesSearchModal({
  view,
  items,
  monsters,
  onClose,
}: {
  view: RoomView;
  items: ItemDef[] | null;
  monsters: MonsterDef[] | null;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<RuleKind | ''>('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const spells = useSpells(view.rulesetId, view.worldId);
  const rules = modules.get('rules', getRuleset(view.rulesetId).rulesModule);
  const entries = useMemo(() => ruleEntries({ rules, catalog, spells, items, monsters }), [rules, catalog, spells, items, monsters]);
  const wanted = useDeferredValue(query); // typing stays quick while thousands of texts are searched
  const found = useMemo(() => searchRules(entries, wanted, kind), [entries, wanted, kind]);
  const open = entries.find((e) => e.key === openKey) ?? null;
  const present = new Set(entries.map((e) => e.kind));

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal rules-search">
        <div className="modal-head">
          <h2>🔎 Szabályok</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <input
              autoFocus
              aria-label="Keresés a szabályokban"
              placeholder="Keresés névben és szövegben…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && found[0] && setOpenKey(found[0].key)}
            />
            <select aria-label="Fajta" value={kind} onChange={(e) => setKind(e.target.value as RuleKind | '')}>
              <option value="">Minden</option>
              {RULE_KINDS.filter(([k]) => present.has(k)).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {(spells === null || items === null) && <p className="muted small">A könyvek betöltése…</p>}
            {found.slice(0, SHOWN).map((e) => (
              <button key={e.key} className={`char-item ${openKey === e.key ? 'sel' : ''}`} onClick={() => setOpenKey(e.key)}>
                <b>{e.name}</b>
                <span className="muted small">{e.meta}</span>
              </button>
            ))}
            {found.length > SHOWN && (
              <p className="muted small">
                Az első {SHOWN} találat látszik (összesen {found.length}), szűkíts a kereséssel.
              </p>
            )}
            {!found.length && <p className="muted small">Nincs találat.</p>}
          </nav>
          <div className="char-editor">
            {open ? <Detail e={open} /> : <p className="muted">Írj be egy szót (magyarul vagy angolul, ékezet nélkül is), vagy válassz a listából.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
