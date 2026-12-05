import { useState } from 'react';
import {
  SHOP_LIMITS,
  buyPrice,
  coinText,
  coinValue,
  emptyShop,
  formatValue,
  itemOfEquipment,
  priceCoins,
  sellPrice,
  shopStock,
  type ClientMsg,
  type ItemDef,
  type RoomView,
  type ShopSettings,
} from '@rpg/shared';
import { ItemPickerModal } from './Items';

type Send = (m: ClientMsg) => void;

/** The shop: the DM sets it up and answers the sales; the players buy and offer things for sale. */
export function ShopModal({ view, items, send, onClose }: { view: RoomView; items: ItemDef[] | null; send: Send; onClose: () => void }) {
  const isDm = view.you.role === 'dm';
  const shop = view.shop ?? { ...emptyShop(), extra: [] };
  const [heroId, setHeroId] = useState(view.characters[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  const hero = view.characters.find((c) => c.id === heroId) ?? view.characters[0];
  const catalog = [...(items ?? []), ...shop.extra.filter((x) => !items?.some((i) => i.id === x.id))];
  const offers = shopStock(shop, catalog);
  const shown = offers.filter((o) => o.item.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 100);
  const purseCp = coinValue(hero?.coins);

  const save = (patch: Partial<ShopSettings>) => {
    const { name, open, buyPct, sellPct, stock } = shop;
    send({ type: 'saveShop', shop: { name, open, buyPct, sellPct, stock, ...patch } });
  };
  /** A field of the DM's settings: sent when left or on Enter, not at every keystroke. */
  const field = (label: string, value: string | number, commit: (v: string) => void, width = 70) => (
    <label className="inline">
      {label}
      <input
        key={String(value)}
        style={{ width }}
        defaultValue={value}
        onBlur={(e) => e.target.value !== String(value) && commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>🛒 {shop.name}</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="reward-body">
          {isDm && (
            <>
              <div className="btn-row">
                <button className={shop.open ? 'danger' : 'primary'} onClick={() => save({ open: !shop.open })}>
                  {shop.open ? 'Bolt bezárása' : 'Bolt kinyitása'}
                </button>
                {field('Név', shop.name, (name) => save({ name }), 160)}
                {field('Vétel a boltból (%)', shop.buyPct, (v) => save({ buyPct: Number(v) }))}
                {field('Eladás a boltnak (%)', shop.sellPct, (v) => save({ sellPct: Number(v) }))}
              </div>
              <div className="btn-row">
                <span className="muted small grow">
                  {shop.stock.length
                    ? `Saját kínálat: ${shop.stock.length} tárgy.`
                    : 'Kínálat: minden hétköznapi, árazott tárgy. Tárgy hozzáadásával saját kínálat lesz.'}
                </span>
                <button disabled={shop.stock.length >= SHOP_LIMITS.stock} onClick={() => setPicking(true)}>
                  + Tárgy a kínálatba
                </button>
                {shop.stock.length > 0 && <button onClick={() => save({ stock: [] })}>Teljes kínálat</button>}
              </div>
              {shop.stock.map((e) => {
                const item = catalog.find((i) => i.id === e.itemId);
                return (
                  <div key={e.itemId} className="equip-row">
                    <b className="grow">{item?.name ?? e.itemId}</b>
                    <span className="muted small">katalógus: {formatValue(item?.valueCp)}</span>
                    {field('Saját ár (gp)', e.priceCp ? e.priceCp / 100 : '', (v) =>
                      save({
                        stock: shop.stock.map((x) =>
                          x.itemId === e.itemId ? { itemId: x.itemId, priceCp: Math.round(Number(v.replace(',', '.')) * 100) || 0 } : x,
                        ),
                      }),
                    )}
                    <b>{item && buyPrice(item, shop.buyPct, e) ? formatValue(buyPrice(item, shop.buyPct, e)) : 'nincs ára'}</b>
                    <button className="danger" aria-label="Kivétel a kínálatból" onClick={() => save({ stock: shop.stock.filter((x) => x !== e) })}>
                      ✕
                    </button>
                  </div>
                );
              })}
            </>
          )}

          {shop.sales.length > 0 && (
            <>
              <h3>Eladásra felajánlva</h3>
              {shop.sales.map((s) => (
                <div key={s.id} className="equip-row">
                  <span className="grow">
                    <b>{view.characters.find((c) => c.id === s.characterId)?.name}</b>: {s.qty > 1 ? `${s.qty}× ` : ''}
                    {s.name} – {coinText(priceCoins(s.totalCp))}
                  </span>
                  {isDm && (
                    <button className="primary" onClick={() => send({ type: 'sellDecision', saleId: s.id, accept: true })}>
                      ✔ Jóváhagyom
                    </button>
                  )}
                  <button onClick={() => send({ type: 'sellDecision', saleId: s.id, accept: false })}>{isDm ? 'Elutasítom' : 'Visszavonom'}</button>
                </div>
              ))}
            </>
          )}

          {!shop.open ? (
            <p className="muted">A bolt zárva van: a játékosok nem látják.</p>
          ) : !hero ? (
            <p className="muted">Még nincs karakter a kalandban.</p>
          ) : (
            <>
              <div className="btn-row">
                <label className="inline">
                  Vásárló
                  <select value={hero.id} onChange={(e) => setHeroId(e.target.value)}>
                    {view.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <b>{coinText(hero.coins)}</b>
              </div>
              <h3>Kínálat</h3>
              <input placeholder="Keresés a kínálatban…" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="shop-list">
                {shown.map(({ item, priceCp }) => (
                  <div key={item.id} className="equip-row">
                    <b className="grow" title={item.text}>
                      {item.name}
                    </b>
                    <span>{formatValue(priceCp)}</span>
                    <button disabled={priceCp > purseCp} onClick={() => send({ type: 'buy', characterId: hero.id, itemId: item.id, qty: 1 })}>
                      Megveszem
                    </button>
                  </div>
                ))}
                {!shown.length && <p className="muted">Nincs ilyen áru.</p>}
              </div>
              <h3>Eladás (a DM hagyja jóvá)</h3>
              <div className="shop-list">
                {hero.equipment.map((e) => {
                  const item = itemOfEquipment(e, catalog);
                  const price = item ? sellPrice(item, shop.sellPct) : 0;
                  const offered = shop.sales.filter((s) => s.characterId === hero.id && s.equipmentId === e.id).reduce((n, s) => n + s.qty, 0);
                  if (!price) return null;
                  return (
                    <div key={e.id} className="equip-row">
                      <span className="grow">
                        {e.name} <span className="muted small">×{e.qty}</span>
                      </span>
                      <span>{formatValue(price)}</span>
                      <button
                        disabled={offered >= e.qty || (e.equipped && e.kind !== 'item')}
                        title={e.equipped && e.kind !== 'item' ? 'Előbb vedd le' : undefined}
                        onClick={() => send({ type: 'sell', characterId: hero.id, equipmentId: e.id, qty: 1 })}
                      >
                        Eladom (1 db)
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
      {picking && (
        <ItemPickerModal
          items={items}
          title="Tárgy a bolt kínálatába"
          onPick={(i) => {
            if (!shop.stock.some((e) => e.itemId === i.id)) save({ stock: [...shop.stock, { itemId: i.id }] });
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
