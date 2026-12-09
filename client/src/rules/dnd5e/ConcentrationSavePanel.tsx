import { useState } from 'react';
import type { ClientMsg, TokenView } from '@rpg/shared';
import { showBubble, throwDiceOnTable } from '../../diceTable';

type Send = (m: ClientMsg) => void;

/** A concentrating hero was hurt: the Constitution saves waiting for its player (one per damage), rolled on the 3D table one by one. */
export function ConcentrationSavePanel({ send, token, canRoll }: { send: Send; token: TokenView; canRoll: boolean }) {
  const [busy, setBusy] = useState(false);
  const waiting = token.concentrationSaves ?? [];
  if (!waiting.length) return null;
  const dc = waiting[0];
  const roll = async () => {
    setBusy(true);
    try {
      const { groups } = await throwDiceOnTable([{ sides: 20, qty: 1 }]);
      const d20 = groups.find((g) => g.sides === 20)?.values[0];
      send({ type: 'rule', action: 'concentrationSave', payload: { id: token.id, ...(d20 ? { d20 } : {}) } });
      showBubble(`Koncentrációs mentő: ${token.name}`, `d20 [${d20 ?? '?'}] + Constitution mentő vs DC ${dc}`, 6000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="conc-saves">
      <b>
        🧠 Koncentrációs mentő{token.concentration ? ` (${token.concentration})` : ''}: DC {dc}
        {waiting.length > 1 ? ` – még ${waiting.length - 1} vár (${waiting.slice(1).join(', ')})` : ''}
      </b>
      <div className="btn-row">
        {canRoll ? (
          <button
            className="primary"
            disabled={busy}
            title="A d20 az asztalra gurul; a Constitution mentő bónuszát a szerver adja hozzá"
            onClick={() => void roll()}
          >
            {busy ? 'Gurul…' : '🎲 Koncentrációs mentő'}
          </button>
        ) : (
          <span className="muted small">A játékosa dobja.</span>
        )}
      </div>
    </div>
  );
}
