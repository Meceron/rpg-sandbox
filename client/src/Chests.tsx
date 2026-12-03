import { useState } from 'react';
import { COINS, coinText, coinValue, type ChestView, type ClientMsg, type ItemDef, type LootItem, type LootRollView, type RoomView } from '@rpg/shared';
import { ItemPickerModal } from './Items';
import { ChestIcon } from './ChestIcon';

type Send = (m: ClientMsg) => void;

const rid = () => Math.random().toString(36).slice(2, 8);
const itemsText = (items: LootItem[] = []) => items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name)).join(', ');

/** The DM's chests: put down, fill, show to the players, open; and the rolls still waiting for answers. */
export function ChestTools({
  view,
  send,
  items,
  picking,
  setPicking,
}: {
  view: RoomView;
  send: Send;
  items: ItemDef[] | null;
  picking: boolean;
  setPicking: (on: boolean) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const chest = view.battle.chests.find((c) => c.id === editing);
  return (
    <section className="panel">
      <h3>📦 Kincsek</h3>
      <p className="muted small">
        {picking
          ? 'Kattints egy mezőre a térképen: oda kerül a láda.'
          : 'A ládát csak te látod, amíg meg nem mutatod. Kinyitáskor a pénz egyenlően oszlik, a tárgyakra sorsolás indul.'}
      </p>
      {view.battle.chests.map((c) => (
        <div key={c.id} className="chest-row">
          <b>
            <ChestIcon open={c.opened} /> {c.name}
            {c.opened && ' (kinyitva)'}
          </b>
          <span className="muted small">{[coinValue(c.coins) ? coinText(c.coins) : '', itemsText(c.items)].filter(Boolean).join(' · ') || 'üres'}</span>
          <div className="btn-row">
            {!c.opened && (
              <>
                <button onClick={() => setEditing(c.id)}>✏️ Tartalom</button>
                <button onClick={() => send({ type: 'revealChest', id: c.id, revealed: !c.revealed })}>{c.revealed ? '🙈 Elrejtem' : '👁 Megtalálták'}</button>
                <button className="primary" onClick={() => send({ type: 'openChest', id: c.id })}>
                  🗝 Kinyitom
                </button>
              </>
            )}
            <button className="danger" title="Láda törlése" onClick={() => confirm(`Törlöd: ${c.name}?`) && send({ type: 'removeChest', id: c.id })}>
              ✕
            </button>
          </div>
        </div>
      ))}
      <div className="btn-row">
        <button className={picking ? 'primary' : ''} onClick={() => setPicking(!picking)}>
          {picking ? 'Mégse' : '+ Láda a térképre'}
        </button>
      </div>
      {view.lootRolls.map((r) => (
        <div key={r.id} className="chest-row">
          <b>🎲 {r.item.name}</b>
          <span className="muted small">
            Még vár:{' '}
            {r.eligible
              .filter((e) => !e.answered)
              .map((e) => e.name)
              .join(', ')}
          </span>
          <div className="btn-row">
            <button title="Aki nem válaszolt, passzol" onClick={() => send({ type: 'closeLootRoll', rollId: r.id })}>
              Lezárom
            </button>
          </div>
        </div>
      ))}
      {chest && !chest.opened && <ChestDialog key={chest.id} chest={chest} items={items} send={send} onClose={() => setEditing(null)} />}
    </section>
  );
}

function ChestDialog({ chest, items, send, onClose }: { chest: ChestView; items: ItemDef[] | null; send: Send; onClose: () => void }) {
  const [draft, setDraft] = useState(() => structuredClone(chest));
  const [pickerOpen, setPickerOpen] = useState(false);
  const loot = draft.items ?? [];
  const add = (item: Partial<LootItem> & { name: string }) =>
    setDraft((d) => ({
      ...d,
      items: [...(d.items ?? []), { id: rid(), qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null, ...item }],
    }));
  const upd = (id: string, p: Partial<LootItem>) => setDraft((d) => ({ ...d, items: (d.items ?? []).map((i) => (i.id === id ? { ...i, ...p } : i)) }));
  const save = () => {
    send({ type: 'saveChest', chest: draft });
    onClose();
  };
  return (
    <div className="modal-back">
      <div className="modal modal-small">
        <div className="modal-head">
          <h2>📦 Láda tartalma</h2>
          <button onClick={onClose}>✕ Mégse</button>
        </div>
        <div className="reward-body">
          <label>
            Név
            <input value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <div className="btn-row">
            {COINS.map((k) => (
              <label key={k} className="inline">
                {k.toUpperCase()}
                <input
                  className="num"
                  type="number"
                  min={0}
                  style={{ width: 70 }}
                  value={draft.coins?.[k] || ''}
                  onChange={(e) => setDraft({ ...draft, coins: { ...draft.coins, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })}
                />
              </label>
            ))}
          </div>
          <h4>Tárgyak</h4>
          {loot.map((i) => (
            <div key={i.id} className="equip-row">
              <input className="grow" aria-label="Tárgy neve" value={i.name} maxLength={60} onChange={(e) => upd(i.id, { name: e.target.value })} />
              <input
                className="num"
                type="number"
                min={1}
                aria-label="Darab"
                style={{ width: 60 }}
                value={i.qty}
                onChange={(e) => upd(i.id, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })}
              />
              <button className="danger" onClick={() => setDraft({ ...draft, items: loot.filter((x) => x.id !== i.id) })}>
                ✕
              </button>
            </div>
          ))}
          <div className="btn-row">
            <button onClick={() => add({ name: 'Új tárgy' })}>+ Tárgy</button>
            <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
            <span className="grow" />
            <button className="primary" onClick={save}>
              Mentés
            </button>
          </div>
        </div>
      </div>
      {pickerOpen && (
        <ItemPickerModal
          items={items}
          title="Kincs a katalógusból"
          onClose={() => setPickerOpen(false)}
          onPick={(i) => add({ name: i.name, kind: i.kind, ac: i.ac ?? 0, dexCap: i.dexCap, itemId: i.id })}
        />
      )}
    </div>
  );
}

/** The need / greed window: opens for a player while one of their heroes has not answered. One item at a time. */
export function LootRollWindow({ rolls, send }: { rolls: LootRollView[]; send: Send }) {
  const pending = rolls.filter((r) => r.eligible.some((e) => e.mine && !e.answered));
  const roll = pending[0];
  if (!roll) return null;
  return (
    <div className="modal-back">
      <div className="modal modal-small">
        <div className="modal-head">
          <h2>
            🎲 {roll.item.qty > 1 ? `${roll.item.qty}× ` : ''}
            {roll.item.name}
          </h2>
          {pending.length > 1 && <span className="chip">még {pending.length - 1} tárgy</span>}
        </div>
        <div className="reward-body">
          <p className="muted small">Need: használni fogod. Greed: eladnád. A Need mindig megelőzi a Greedet, azon belül a nagyobb dobás nyer.</p>
          {roll.eligible
            .filter((e) => e.mine && !e.answered)
            .map((e) => (
              <div key={e.characterId} className="btn-row">
                <b className="grow">{e.name}</b>
                {(
                  [
                    ['need', '⚔ Need'],
                    ['greed', '💰 Greed'],
                    ['pass', 'Passz'],
                  ] as const
                ).map(([choice, label]) => (
                  <button
                    key={choice}
                    className={choice === 'need' ? 'primary' : ''}
                    onClick={() => send({ type: 'lootChoice', rollId: roll.id, characterId: e.characterId, choice })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
