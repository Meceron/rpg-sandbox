import { useState } from 'react';
import { fitHands, type HandItem } from '@rpg/shared';

/**
 * The weapons and the shield of the hero, those in hand ticked: what is ticked becomes the set in hand (in a fight it is the action of the
 * turn). Two hands: a two-handed weapon, a one-handed one with a shield, or two one-handed ones.
 */
export function WeaponSwitch({ items, block, onSwitch }: { items: HandItem[]; block: string; onSwitch: (held: string[]) => void }) {
  const [picked, setPicked] = useState(() => items.filter((h) => h.held).map((h) => h.id));
  const chosen = items.filter((h) => picked.includes(h.id));
  const same = items.every((h) => h.held === picked.includes(h.id));
  const why = block || (!chosen.some((h) => !h.shield) ? 'Válassz legalább egy fegyvert.' : same ? 'Jelöld be, mit veszel a kezedbe.' : '');
  return (
    <div className="weapon-switch">
      <p className="muted small">Kézben (két kéz: egy kétkezes, egy egykezes és pajzs, vagy két egykezes):</p>
      {items.map((h) => {
        const on = picked.includes(h.id);
        const fits = on || (fitHands([...chosen, h]) && !(h.shield && chosen.some((x) => x.shield)));
        return (
          <label key={h.id} className="inline small" title={fits ? undefined : 'Előbb tegyél el valamit'}>
            <input type="checkbox" checked={on} disabled={!fits} onChange={() => setPicked(on ? picked.filter((x) => x !== h.id) : [...picked, h.id])} />{' '}
            {h.name}
            {h.hands === 2 ? ' (kétkezes)' : h.shield ? ' (pajzs)' : ''}
          </label>
        );
      })}
      <button disabled={!!why} title={why || 'A kör akciója'} onClick={() => onSwitch(picked)}>
        🔁 Fegyvercsere (akció)
      </button>
    </div>
  );
}
