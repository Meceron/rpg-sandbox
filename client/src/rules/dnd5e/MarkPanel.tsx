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
  // what the mark does is in the effects list (Effects); here only its move, once the marked creature is down or gone
  if (!mark) return null;
  const marked = view.battle.tokens.find((t) => t.id === mark.targetId);
  const free = !marked || marked.dead || marked.down || (marked.hp !== undefined && marked.hp <= 0);
  // Hunter's Lore: what the marked creature is immune, resistant and vulnerable to
  const lore = token.markLore;
  const loreLine = lore && (
    <p className="small" title="Hunter's Lore">
      📜 {marked?.name ?? 'A jelölt'}: immunis: {lore.immune.join(', ') || '–'}; ellenáll: {lore.resist.join(', ') || '–'}; sebezhető:{' '}
      {lore.vulnerable.join(', ') || '–'}
    </p>
  );
  if (!free) return loreLine || null;
  const others = view.battle.tokens.filter((t) => t.id !== token.id && t.id !== mark.targetId && !t.dead && !t.down);
  return (
    <div className="mark-panel">
      <span className="small">
        🎯 {mark.spell}: <b>{marked ? marked.name : 'eltűnt'}</b>
        {free ? ' (0 HP – áthelyezhető)' : ''}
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
