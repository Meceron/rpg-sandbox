import { useState } from 'react';
import type { ClientMsg, RoomView, TokenView } from '@rpg/shared';
import { showBubble, throwDiceOnTable } from '../../diceTable';

type Send = (m: ClientMsg) => void;

/** The death saves of a hero at 0 HP: three marks for each side, the roll on the 3D table, and the state (stable, dead). */
export function DeathSavePanel({ view, send, token, canRoll }: { view: RoomView; send: Send; token: TokenView; canRoll: boolean }) {
  const [busy, setBusy] = useState(false);
  const isDm = view.you.role === 'dm';
  const wins = token.deathSaves?.successes ?? 0;
  const fails = token.deathSaves?.failures ?? 0;
  const combat = view.battle.combat;
  const notYourTurn = !isDm && combat.active && combat.turnTokenId !== token.id;
  const done = combat.active && token.deathSaveRound === combat.round;
  const block = token.dead || token.stable ? '' : notYourTurn ? 'Nem a te köröd.' : done ? 'Ebben a körben már dobtál.' : '';
  const roll = async () => {
    setBusy(true);
    try {
      const { groups } = await throwDiceOnTable([{ sides: 20, qty: 1 }]);
      const d20 = groups.find((g) => g.sides === 20)?.values[0];
      send({ type: 'deathSave', id: token.id, ...(d20 ? { d20 } : {}) });
      showBubble(
        `Halálmentő: ${token.name}`,
        `d20 [${d20 ?? '?'}]${d20 !== undefined ? (d20 === 20 ? ' – feláll!' : d20 === 1 ? ' – két kudarc' : d20 >= 10 ? ' – siker' : ' – kudarc') : ''}`,
        6000,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`death-saves ${token.dead ? 'is-dead' : ''}`}>
      <b>{token.dead ? '☠ Halott' : token.stable ? '🩹 Stabil (0 HP, eszméletlen)' : '🩸 Haldoklik: halálmentők'}</b>
      {!token.dead && !token.stable && (
        <div className="death-marks">
          <span title="Sikerek">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`mark ${k < wins ? 'win' : ''}`}>
                {k < wins ? '✔' : '○'}
              </span>
            ))}
          </span>
          <span title="Kudarcok (véres karmolás a tokenen)">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`mark ${k < fails ? 'fail' : ''}`}>
                {k < fails ? '🩸' : '○'}
              </span>
            ))}
          </span>
        </div>
      )}
      <div className="btn-row">
        {!token.dead && !token.stable && canRoll && (
          <button className="primary" disabled={busy || !!block} title={block || 'A d20 az asztalra gurul'} onClick={() => void roll()}>
            {busy ? 'Gurul…' : '🎲 Halálmentő'}
          </button>
        )}
        {isDm && (token.dead || token.stable) && (
          <button onClick={() => send({ type: 'updateToken', id: token.id, patch: { hp: 1 } as never })}>💚 Életre hívás (1 HP)</button>
        )}
        {block && <span className="muted small">{block}</span>}
      </div>
    </div>
  );
}
