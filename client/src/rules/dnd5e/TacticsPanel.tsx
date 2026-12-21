import { COVER_MARKS, COVER_NAMES, cleanCover, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/**
 * The tactical states of a creature: the cover the DM marks by hand (the map's walls and creatures give theirs by themselves, at each
 * attack), surprise at the start of a fight, the eyes averted from the gazes, the escape from a grapple.
 */
export function TacticsPanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView }) {
  const isDm = view.you.role === 'dm';
  const rule = (action: string, payload: Record<string, unknown>) => send({ type: 'rule', action, payload: { id: token.id, ...payload } });
  const rows = [];
  if (isDm)
    rows.push(
      <label key="cover" title="A térkép falai és a lények maguktól adnak fedezéket; ez a kézzel jelölt (alacsony fal, bútor, lőrés)">
        🧱 Fedezék:{' '}
        <select className="small" value={token.cover ?? ''} onChange={(e) => rule('cover', { cover: cleanCover(e.target.value) ?? null })}>
          <option value="">csak a térképé</option>
          {COVER_MARKS.map((c) => (
            <option key={c} value={c}>
              {COVER_NAMES[c]}
            </option>
          ))}
        </select>
      </label>,
    );
  else if (token.cover) rows.push(<span key="cover">🧱 {COVER_NAMES[token.cover]}</span>);
  // surprise: marked by the DM before the fight (or before the creature's first turn)
  const { combat } = view.battle;
  const early = !combat.active || (combat.round === 1 && !token.hadTurn);
  if (isDm && (early || token.surprised))
    rows.push(
      <label key="surprised" title="2014: az első körében nem mozog, nem cselekszik, addig reakciója sincs; 2024: hátránnyal dob kezdeményezést">
        <input type="checkbox" checked={!!token.surprised} disabled={!early && !token.surprised} onChange={(e) => rule('surprise', { on: e.target.checked })} />{' '}
        😲 Meglepett
      </label>,
    );
  else if (token.surprised) rows.push(<span key="surprised">😲 Meglepett</span>);
  // averting the eyes from the gazes (a medusa, a basilisk): the creature's player decides, turn by turn
  const mine = isDm || (!!token.ownerId && token.ownerId === view.you.playerId);
  if (mine && !token.dead && (combat.active || token.averting))
    rows.push(
      <label
        key="avert"
        title="A tekintetek (medúza, baziliszkusz) nem érik, de a tekintetes lényeket nem látja: ellenük hátránnyal támad, azok előnnyel őt. Meglepetten nem lehet."
      >
        <input type="checkbox" checked={!!token.averting} onChange={(e) => rule('avert', { on: e.target.checked })} /> 🙈 Elfordítja a tekintetét
      </label>,
    );
  // a monster's grapple: the escape (an action in a fight), Athletics or Acrobatics against its DC
  if (mine && token.grappledBy && !token.dead) {
    const myTurn = !combat.active || (combat.turnTokenId === token.id && !token.actionUsed);
    rows.push(
      <span key="escape" title={`Akció: Erő (Atlétika) vagy Ügyesség (Akrobatika) próba a DC ${token.grappledBy.escape} ellen`}>
        🤼 Megragadva (DC {token.grappledBy.escape}):{' '}
        <button className="small" disabled={!myTurn} onClick={() => rule('escape', { skill: 'athletics' })}>
          Atlétika
        </button>{' '}
        <button className="small" disabled={!myTurn} onClick={() => rule('escape', { skill: 'acrobatics' })}>
          Akrobatika
        </button>
      </span>,
    );
  }
  if (!rows.length) return null;
  return <div className="tactics small">{rows}</div>;
}
