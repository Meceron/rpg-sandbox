import { useMemo, useState } from 'react';
import { ITEM_CATEGORIES, formatValue, type ItemCategory, type ItemDef } from '@rpg/shared';
import { CatalogImage } from './CatalogImage';

const RARITY_ORDER = ['', 'common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'];
const RARITY_LABEL: Record<string, string> = {
  '': 'hétköznapi',
  common: 'gyakori',
  uncommon: 'szokatlan',
  rare: 'ritka',
  'very rare': 'nagyon ritka',
  legendary: 'legendás',
  artifact: 'artefaktum',
  varies: 'változó',
};

export function ItemDetail({ item }: { item: ItemDef }) {
  const facts: [string, string | undefined][] = [
    ['Kategória', ITEM_CATEGORIES[item.category]],
    ['Ritkaság', RARITY_LABEL[item.rarity] ?? item.rarity],
    ['Ár', item.valueCp !== undefined ? formatValue(item.valueCp) : undefined],
    ['Súly', item.weight !== undefined ? `${item.weight} lb` : undefined],
    ['AC', item.ac !== undefined ? (item.kind === 'shield' ? `+${item.ac}` : String(item.ac)) : undefined],
    ['Ügyesség', item.kind === 'armor' ? (item.dexCap === null ? 'korlátlan' : item.dexCap === 0 ? 'nem számít' : `max +${item.dexCap}`) : undefined],
    ['Erő', item.strength ? `${item.strength} szükséges` : undefined],
    ['Sebzés', item.damage],
    ['Tulajdonságok', item.properties.length ? item.properties.join(', ') : undefined],
    ['Mastery', item.mastery.length ? item.mastery.join(', ') : undefined],
    ['Bónusz', item.bonus],
    ['Hangolás', item.attune === undefined ? undefined : item.attune || 'szükséges'],
  ];
  return (
    <div className="statblock">
      {item.image && <CatalogImage file={item.image} size={96} className="sb-img" />}
      <h3>{item.name}</h3>
      <p className="muted small">{item.source}</p>
      {facts
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <p key={k} className="sb-line">
            <b>{k}</b> {v}
          </p>
        ))}
      {item.text && <p className="sb-entry">{item.text}</p>}
    </div>
  );
}

/** Search / filter the item catalog and pick items one after another (the dialog stays open for more). */
export function ItemPickerModal({
  items,
  title,
  onPick,
  onClose,
}: {
  items: ItemDef[] | null;
  title: string;
  onPick: (i: ItemDef) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ItemCategory | ''>('');
  const [rarity, setRarity] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [added, setAdded] = useState('');

  const hasMagic = (items ?? []).some((i) => i.rarity !== '');
  const categories = useMemo(() => [...new Set((items ?? []).map((i) => i.category))], [items]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? [])
      .filter(
        (i) =>
          (!category || i.category === category) &&
          (!rarity || (rarity === 'mundane' ? i.rarity === '' : i.rarity === rarity)) &&
          (!q || i.name.toLowerCase().includes(q)),
      )
      .sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity) || a.name.localeCompare(b.name))
      .slice(0, 300);
  }, [items, query, category, rarity]);
  const selected = (items ?? []).find((i) => i.id === selectedId) ?? null;

  return (
    <div className="modal-back top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal">
        <div className="modal-head">
          <h2>🎒 {title}</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <input placeholder="Keresés…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            <select value={category} onChange={(e) => setCategory(e.target.value as ItemCategory | '')}>
              <option value="">Minden kategória</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {ITEM_CATEGORIES[c]}
                </option>
              ))}
            </select>
            {hasMagic && (
              <select value={rarity} onChange={(e) => setRarity(e.target.value)}>
                <option value="">Minden ritkaság</option>
                <option value="mundane">Hétköznapi</option>
                {RARITY_ORDER.slice(1).map((r) => (
                  <option key={r} value={r}>
                    {RARITY_LABEL[r]}
                  </option>
                ))}
              </select>
            )}
            {items === null && <p className="muted small">Betöltés…</p>}
            {items !== null && !items.length && <p className="muted small">A tárgy-katalógus üres. Futtasd az importert (README).</p>}
            {list.map((i) => (
              <button key={i.id} className={`char-item ${selectedId === i.id ? 'sel' : ''}`} onClick={() => setSelectedId(i.id)}>
                <b>
                  <CatalogImage file={i.image} size={22} className="inline" />
                  {i.name}
                </b>
                <span className="muted small">
                  {ITEM_CATEGORIES[i.category]}
                  {i.rarity ? ` · ${RARITY_LABEL[i.rarity] ?? i.rarity}` : ''}
                  {i.valueCp ? ` · ${formatValue(i.valueCp)}` : ''}
                </span>
              </button>
            ))}
            {list.length === 300 && <p className="muted small">Csak az első 300 találat látszik, szűkíts a kereséssel.</p>}
          </nav>
          <div className="char-editor">
            {selected ? (
              <>
                <ItemDetail item={selected} />
                <div className="btn-row sticky">
                  <button
                    className="primary"
                    onClick={() => {
                      onPick(selected);
                      setAdded(`${selected.name} hozzáadva`);
                    }}
                  >
                    + Hozzáadás
                  </button>
                  {added && <span className="muted small">{added}</span>}
                </div>
              </>
            ) : (
              <p className="muted">Válassz egy tárgyat a listából.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
