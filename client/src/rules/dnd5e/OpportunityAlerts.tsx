import type { ClientMsg, PendingAsk, RoomView, TokenView } from '@rpg/shared';
import { useConcentrationRoll } from './ConcentrationSavePanel';

const ASK_ICON: Record<PendingAsk['kind'], string> = {
  dodge: '🤸',
  hdefense: '🏹',
  indomitable: '🛡',
  legendary: '🐲',
  guardedmind: '🧠',
  protect: '🛡',
  intercept: '🛡',
};
const ASK_QUESTION: Record<PendingAsk['kind'], string> = {
  dodge: 'Rendkívüli kitérés (reakció): a sebzés fele?',
  hdefense: "Superior Hunter's Defense (reakció): ellenállás erre a sebzésre (és a típusára a kör végéig)?",
  indomitable: 'Indomitable: újradobod a mentőt?',
  legendary: 'Legendary Resistance: a mentő sikeres legyen?',
  guardedmind: 'Guarded Mind (Mage Slayer): a mentő sikeres legyen? (rövid pihenőnként egyszer)',
  protect: 'Protection (reakció): a pajzsoddal véded, a támadás hátránnyal megy?',
  intercept: 'Interception (reakció): 1d10 + jártassági bónusszal kevesebb sebzés?',
};
const ASK_YES: Record<PendingAsk['kind'], string> = {
  dodge: '🤸 Kitérek',
  hdefense: '🏹 Védekezem',
  indomitable: '🛡 Újradobom',
  legendary: '🐲 Használom',
  guardedmind: '🧠 Használom',
  protect: '🛡 Védem',
  intercept: '🛡 Közbelépek',
};

/** A concentration save the viewer has to roll, whichever creature is selected (the token panel has the same button). */
function ConcentrationAlert({ token, send }: { token: TokenView; send: (m: ClientMsg) => void }) {
  const { busy, roll } = useConcentrationRoll(send, token);
  return (
    <div className="opportunity-alert">
      <span>
        🧠 <b>{token.name}</b>: koncentrációs mentő{token.concentration ? ` (${token.concentration})` : ''}, DC {token.concentrationSaves![0]}.
      </span>
      <button className="primary" disabled={busy} onClick={() => void roll()}>
        {busy ? 'Gurul…' : '🎲 Dobok'}
      </button>
    </div>
  );
}

/**
 * The concentration saves the viewer rolls (a player: their heroes'; the DM: the ones with no player), then
 * the decisions waiting on the viewer (Uncanny Dodge before the damage, Indomitable / Legendary Resistance after a failed save), then:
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
      return mover && !mover.dead ? [{ t, mover, riposte: !!o.riposte, react: !!o.react }] : [];
    }),
  );
  // the decisions after the dice (Uncanny Dodge, Indomitable, Legendary Resistance): the player's own; the DM may answer any of them
  const asks = tokens.filter((t) => isDm || t.ownerId === view.you.playerId).flatMap((t) => (t.asks ?? []).map((a) => ({ t, a })));
  const saves = tokens.filter((t) => (isDm ? !t.ownerId : t.ownerId === view.you.playerId) && !!t.concentrationSaves?.length);
  if (!offers.length && !asks.length && !saves.length) return null;
  return (
    <div className="opportunity-alerts" role="alert">
      {saves.map((t) => (
        <ConcentrationAlert key={`conc-${t.id}`} token={t} send={send} />
      ))}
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
      {offers.map(({ t, mover, riposte, react }) => (
        <div key={`${t.id}-${mover.id}`} className="opportunity-alert">
          <span>
            ⚠ <b>{riposte ? 'Riposte' : react ? 'Támadás reakcióval' : 'Lehetőségi támadás'}</b> {t.name}: {mover.name} ellen (reakció
            {riposte ? ', fölénykockával' : ''}).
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
