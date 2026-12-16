import { useState } from 'react';
import type { ClientMsg, RoomView, TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/** Both rests of the selected hero in one box: the short one (it spends hit dice) and the long one. */
export function RestPanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView | null }) {
  const [dice, setDice] = useState(1);
  const isDm = view.you.role === 'dm';
  if (!token || token.kind !== 'pc' || !(isDm || token.ownerId === view.you.playerId)) return null;
  const hitDice = token.dead ? undefined : token.hitDice;
  const fighting = view.battle.combat.active && !isDm;
  const no = 'Harc közben nem lehet pihenni.';

  return (
    <section className="panel rest-panel">
      <h3>🛏 Pihenők</h3>
      {hitDice && (
        <div className="feature-row">
          <div className="feature-head">
            <b>Rövid pihenő</b>
            <span className="muted small">
              {' '}
              · életerő-kockák: {hitDice.left}/{hitDice.max} (d{hitDice.die})
            </span>
          </div>
          <div className="btn-row">
            <input
              className="feature-amount"
              type="number"
              min={0}
              max={hitDice.left}
              aria-label="Elköltött életerő-kockák"
              value={dice}
              onChange={(e) => setDice(Math.max(0, Math.min(hitDice.left, Number(e.target.value) || 0)))}
            />
            <button
              disabled={fighting}
              title={fighting ? no : 'Kockákat költesz gyógyulásra; a rövid pihenős képességek visszatérnek.'}
              onClick={() => send({ type: 'rule', action: 'shortRest', payload: { id: token.id, dice } })}
            >
              ☕ Pihenek
            </button>
          </div>
        </div>
      )}
      <div className="feature-row">
        <div className="feature-head">
          <b>Hosszú pihenő</b>
          <span className="muted small"> · életerő, varázshelyek, képességek</span>
        </div>
        <div className="btn-row">
          <button
            disabled={fighting}
            title={fighting ? no : 'A varázshelyek, az életerő és a koncentráció visszatér'}
            onClick={() => send({ type: 'longRest', id: token.id })}
          >
            🛏 Hosszú pihenő
          </button>
        </div>
      </div>
    </section>
  );
}
