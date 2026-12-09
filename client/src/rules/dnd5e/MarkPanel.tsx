import { useState } from 'react';
import type { ClientMsg, RoomView, TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/**
 * Hunter's Mark, Hex: whom the caster marked and what its hits add. When the marked creature dropped to 0 HP (or is gone), its owner moves
 * the mark to another creature (a bonus action in combat).
 */
export function MarkPanel({ view, send, token, canRoll }: { view: RoomView; send: Send; token: TokenView; canRoll: boolean }) {
  const [to, setTo] = useState('');
  const mark = token.mark;
  const rider = token.rider;
  const blessed = token.blessed;
  if (!mark && !rider && !blessed) return null;
  // Bless: the d4 on the attack rolls and the saves
  const blessLine = blessed && <span className="small">🙏 {blessed.spell}: +1d4 a támadásokra és a mentőkre</span>;
  // Divine Favor, Fount of Moonlight: what the hero's hits add now
  const riderLine = rider && (
    <span className="small">
      ✨ {rider.spell}: {rider.meleeOnly ? 'közelharci ' : rider.weaponOnly ? 'fegyveres ' : ''}találat +{rider.dice}
      {rider.type ? ` ${rider.type}` : ''}
      {rider.rounds ? ` · még ${rider.rounds} kör` : rider.concentration ? ' · amíg koncentrálsz' : ''}
    </span>
  );
  if (!mark)
    return (
      <div className="mark-panel">
        {blessLine}
        {riderLine}
      </div>
    );
  const marked = view.battle.tokens.find((t) => t.id === mark.targetId);
  const free = !marked || marked.dead || marked.down || (marked.hp !== undefined && marked.hp <= 0);
  const others = view.battle.tokens.filter((t) => t.id !== token.id && t.id !== mark.targetId && !t.dead && !t.down);
  return (
    <div className="mark-panel">
      {blessLine}
      {riderLine}
      <span className="small">
        🎯 {mark.spell}: <b>{marked ? marked.name : 'eltűnt'}</b>
        {free ? ' (0 HP – áthelyezhető)' : ` · ${mark.weaponOnly ? 'fegyveres ' : ''}találat +${mark.dice}${mark.type ? ` ${mark.type}` : ''}`}
      </span>
      {free && canRoll && (
        <div className="btn-row">
          <select value={to} aria-label="Új célpont" onChange={(e) => setTo(e.target.value)}>
            <option value="">Kire?</option>
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            disabled={!to}
            title="Harcban bónusz cselekvés"
            onClick={() => {
              send({ type: 'rule', action: 'moveMark', payload: { id: token.id, targetId: to } });
              setTo('');
            }}
          >
            Áthelyezés
          </button>
        </div>
      )}
    </div>
  );
}
