import type { ClientMsg, PendingAsk, RoomView } from '@rpg/shared';

const ASK_ICON: Record<PendingAsk['kind'], string> = { dodge: '🤸', indomitable: '🛡', legendary: '🐲' };
const ASK_QUESTION: Record<PendingAsk['kind'], string> = {
  dodge: 'Rendkívüli kitérés (reakció): a sebzés fele?',
  indomitable: 'Indomitable: újradobod a mentőt?',
  legendary: 'Legendary Resistance: a mentő sikeres legyen?',
};
const ASK_YES: Record<PendingAsk['kind'], string> = { dodge: '🤸 Kitérek', indomitable: '🛡 Újradobom', legendary: '🐲 Használom' };

/**
 * The decisions waiting on the viewer (Uncanny Dodge before the damage, Indomitable / Legendary Resistance after a failed save), then:
 * somebody left the reach of a creature the viewer plays (a player: their own; the DM: the monsters and the unowned heroes): the offer of
 * the opportunity attack, above the map, whatever is selected. "Támadok" selects the attacker and the target; the attack is then made in
 * the Attack panel (or, with War Caster, in the Spells panel).
 */
export function OpportunityAlerts({ view, send, onAct }: { view: RoomView; send: (m: ClientMsg) => void; onAct: (tokenId: string, targetId: string) => void }) {
  const { combat, tokens } = view.battle;
  const isDm = view.you.role === 'dm';
  const mine = combat.active ? tokens.filter((t) => (isDm ? !t.ownerId : t.ownerId === view.you.playerId) && !t.reactionUsed && !t.dead) : [];
  const offers = mine.flatMap((t) =>
    (t.opportunity ?? []).flatMap((o) => {
      const mover = tokens.find((x) => x.id === o.id);
      return mover && !mover.dead ? [{ t, mover }] : [];
    }),
  );
  // the decisions after the dice (Uncanny Dodge, Indomitable, Legendary Resistance): the player's own; the DM may answer any of them
  const asks = tokens.filter((t) => isDm || t.ownerId === view.you.playerId).flatMap((t) => (t.asks ?? []).map((a) => ({ t, a })));
  if (!offers.length && !asks.length) return null;
  return (
    <div className="opportunity-alerts" role="alert">
      {asks.map(({ t, a }) => (
        <div key={a.id} className="opportunity-alert">
          <span>
            {ASK_ICON[a.kind]} <b>{t.name}</b>: {a.text}. {ASK_QUESTION[a.kind]}
          </span>
          <button className="primary" onClick={() => send({ type: 'rule', action: 'answerAsk', payload: { id: t.id, ask: a.id, use: true } })}>
            {ASK_YES[a.kind]}
          </button>
          <button onClick={() => send({ type: 'rule', action: 'answerAsk', payload: { id: t.id, ask: a.id, use: false } })}>Nem</button>
        </div>
      ))}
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
