import { ATTUNE_MAX, handItems, itemMagicInfo, lacksBase, magicPlus, takeInHand, type EquipmentItem, type ItemDef } from '@rpg/shared';
import { ItemDetail } from '../../Items';
import { asksAttunement } from './gearSlots';
import { Num } from './Num';

/** One piece of the equipment, opened: its name, count and numbers, what is done with it, and what its book says. */
export function ItemCard({
  item: e,
  equipment,
  items,
  handsLocked,
  onChange,
}: {
  item: EquipmentItem;
  equipment: EquipmentItem[];
  items: ItemDef[];
  /** In a fight a player changes what is in hand with the weapon switch. */
  handsLocked: boolean;
  onChange: (equipment: EquipmentItem[]) => void;
}) {
  const hands = handItems(equipment, items);
  const def = e.itemId ? items.find((i) => i.id === e.itemId) : undefined;
  const set = (p: Partial<EquipmentItem>) => onChange(equipment.map((x) => (x.id === e.id ? { ...x, ...p } : x)));
  return (
    <div className="equip-row">
      <input className="grow" aria-label="A tárgy neve" value={e.name} onChange={(ev) => set({ name: ev.target.value })} />
      <Num width={52} label="Darab" value={e.qty} min={0} onChange={(n) => set({ qty: n })} />
      <select
        aria-label="Fajta"
        value={e.kind}
        onChange={(ev) => set({ kind: ev.target.value as EquipmentItem['kind'], ac: ev.target.value === 'shield' ? 2 : ev.target.value === 'armor' ? 11 : 0 })}
      >
        <option value="item">Tárgy</option>
        <option value="armor">Páncél</option>
        <option value="shield">Pajzs</option>
      </select>
      {e.kind !== 'item' && (
        <>
          <span className="muted small">{e.kind === 'armor' ? 'AC' : '+AC'}</span>
          <Num width={44} value={e.ac} min={0} onChange={(n) => set({ ac: n })} />
          {magicPlus(e.name) > 0 && (
            <span className="muted small" title="A név „+1” / „+2” / „+3” része varázsbónusz: hozzáadódik az alap AC-hez">
              +{magicPlus(e.name)} varázs
            </span>
          )}
        </>
      )}
      {e.kind === 'armor' && (
        <select
          value={e.dexCap === null ? '' : String(e.dexCap)}
          onChange={(ev) => set({ dexCap: ev.target.value === '' ? null : Number(ev.target.value) })}
          title="Ügyesség korlát"
        >
          <option value="">Ügy: korlátlan</option>
          <option value="2">Ügy: max +2</option>
          <option value="0">Ügy: nincs</option>
        </select>
      )}
      {(e.kind !== 'item' || itemMagicInfo(e.name) || asksAttunement(e, items) || hands.some((h) => h.id === e.id)) && (
        <label className="inline" title={handsLocked && hands.some((h) => h.id === e.id) ? 'Harcban a Cselekvések panelen cserélhetsz fegyvert' : undefined}>
          <input
            type="checkbox"
            checked={e.equipped}
            disabled={handsLocked && hands.some((h) => h.id === e.id)}
            onChange={(ev) => onChange(takeInHand(equipment, e.id, ev.target.checked, items))}
          />{' '}
          {hands.some((h) => h.id === e.id && !h.shield) ? 'kézben' : 'viselve'}
        </label>
      )}
      {asksAttunement(e, items) && (
        <label className="inline" title={`Egyszerre legfeljebb ${ATTUNE_MAX} tárgyra hangolhatsz`}>
          <input
            type="checkbox"
            checked={!!e.attuned}
            disabled={!e.attuned && equipment.filter((x) => x.attuned).length >= ATTUNE_MAX}
            onChange={(ev) => set({ attuned: ev.target.checked })}
          />{' '}
          hangolva
        </label>
      )}
      {itemMagicInfo(e.name) && <span className="muted small">{itemMagicInfo(e.name)!.note}</span>}
      {lacksBase(e, items) && (
        <span className="muted small" title="A könyv szerint többféle fegyver lehet: a sebzését és a tulajdonságait a nevében álló alapfegyver adja">
          ⚠ írd a nevébe az alapfegyvert (pl. „{e.name} Longsword”), hogy támadni lehessen vele
        </span>
      )}
      <button className="danger" onClick={() => onChange(equipment.filter((x) => x.id !== e.id))}>
        Eldobás
      </button>
      {def && (
        <div className="equip-detail">
          <ItemDetail item={def} />
        </div>
      )}
    </div>
  );
}
