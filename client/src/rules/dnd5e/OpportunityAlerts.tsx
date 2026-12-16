import type { ClientMsg, RoomView } from '@rpg/shared';

/**
 * Somebody left the reach of a creature the viewer plays (a player: their own; the DM: the monsters and the unowned heroes): the offer of
 * the opportunity attack, above the map, whatever is selected. "Támadok" selects the attacker and the target; the attack is then made in
 * the Attack panel (or, with War Caster, in the Spells panel).
 */
export function OpportunityAlerts({ view, send, onAct }: { view: RoomView; send: (m: ClientMsg) => void; onAct: (tokenId: string, targetId: string) => void }) {
  const { combat, tokens } = view.battle;
  if (!combat.active) return null;
  const isDm = view.you.role === 'dm';
  const mine = tokens.filter((t) => (isDm ? !t.ownerId : t.ownerId === view.you.playerId) && !t.reactionUsed && !t.dead);
  const offers = mine.flatMap((t) =>
    (t.opportunity ?? []).flatMap((o) => {
      const mover = tokens.find((x) => x.id === o.id);
      return mover && !mover.dead ? [{ t, mover }] : [];
    }),
  );
  if (!offers.length) return null;
  return (
    <div className="opportunity-alerts" role="alert">
      {offers.map(({ t, mover }) => (
        <div key={`${t.id}-${mover.id}`} className="opportunity-alert">
          <span>
            ⚠ <b>Lehetőségi támadás:</b> {mover.name} elhagyta {t.name} hatókörét.
          </span>
          <button className="primary" onClick={() => onAct(t.id, mover.id)}>
            ⚔ Támadok
          </button>
          <button onClick={() => send({ type: 'rule', action: 'passOpportunity', payload: { id: t.id, moverId: mover.id } })}>Nem élek vele</button>
        </div>
      ))}
    </div>
  );
}
