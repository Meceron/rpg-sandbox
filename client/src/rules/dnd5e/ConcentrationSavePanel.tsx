import { useState } from 'react';
import { exhaustionDisadvantage, type ClientMsg, type TokenView } from '@rpg/shared';
import { showBubble, throwDiceOnTable } from '../../diceTable';

type Send = (m: ClientMsg) => void;

/** Ends the concentration on purpose (a free choice, at any time): the owner or the DM. */
function DropConcentration({ send, token }: { send: Send; token: TokenView }) {
  return (
    <button
      className="small"
      title="A koncentráció szándékos elengedése (bármikor, cselekvés nélkül): a varázslat és minden, ami rajta múlik, véget ér"
      onClick={() => {
        if (window.confirm(`${token.name} elengedi a koncentrációt (${token.concentration ?? 'varázslat'})?`))
          send({ type: 'rule', action: 'dropConcentration', payload: { id: token.id } });
      }}
    >
      ✋ Koncentráció elengedése
    </button>
  );
}

/** The next waiting concentration save of a token, rolled on the 3D table (the server adds the Constitution save bonus). */
export function useConcentrationRoll(send: Send, token: TokenView): { busy: boolean; roll: () => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const roll = async () => {
    const dc = token.concentrationSaves?.[0];
    if (dc === undefined) return;
    setBusy(true);
    try {
      // War Caster, Eldritch Mind: advantage; 2014 exhaustion (level 3+), Mage Slayer: disadvantage; both: one die
      const two = !!token.concentrationAdvantage !== (exhaustionDisadvantage(token.exhaustion, 'save') || !!token.concentrationDis?.[0]);
      const { groups } = await throwDiceOnTable([{ sides: 20, qty: two ? 2 : 1 }]);
      const [d20, d20b] = groups.find((g) => g.sides === 20)?.values ?? [];
      send({ type: 'rule', action: 'concentrationSave', payload: { id: token.id, ...(d20 ? { d20 } : {}), ...(two && d20b ? { d20b } : {}) } });
      const dice = two ? `2d20 [${d20 ?? '?'}, ${d20b ?? '?'}]` : `d20 [${d20 ?? '?'}]`;
      showBubble(`Koncentrációs mentő: ${token.name}`, `${dice} + Constitution mentő vs DC ${dc}`, 6000);
    } finally {
      setBusy(false);
    }
  };
  return { busy, roll };
}

/**
 * A concentrating hero was hurt: the Constitution saves waiting for its player (one per damage), rolled on the 3D table one by one.
 * Without a waiting save, its owner (or the DM) can still let the concentration go.
 */
export function ConcentrationSavePanel({ send, token, canRoll }: { send: Send; token: TokenView; canRoll: boolean }) {
  const { busy, roll } = useConcentrationRoll(send, token);
  const waiting = token.concentrationSaves ?? [];
  if (!waiting.length)
    return canRoll && token.concentration ? (
      <div className="btn-row conc-drop">
        <span className="small">
          🧠 Koncentrál: <b>{token.concentration}</b>
        </span>
        <DropConcentration send={send} token={token} />
      </div>
    ) : null;
  const dc = waiting[0];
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
            title={`A d20 az asztalra gurul${token.concentrationAdvantage ? ' (előnnyel: kettő, a nagyobb számít)' : ''}; a Constitution mentő bónuszát a szerver adja hozzá`}
            onClick={() => void roll()}
          >
            {busy ? 'Gurul…' : '🎲 Koncentrációs mentő'}
          </button>
        ) : (
          <span className="muted small">A játékosa dobja.</span>
        )}
        {canRoll && token.concentration && <DropConcentration send={send} token={token} />}
      </div>
    </div>
  );
}
