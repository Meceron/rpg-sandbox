import { exhaustionEffects, type ClientMsg, type ExhaustionRule, type RoomView, type TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/**
 * Exhaustion on a creature: its level (0–6) and the edition's table it follows (2014: disadvantage, half speed, half HP ...; 2024: −2 a
 * level on the d20 tests, −5 feet). The DM sets anybody's, a player their own hero's; the game applies it to the rolls and the speed.
 */
export function ExhaustionPanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView }) {
  const isDm = view.you.role === 'dm';
  const mine = token.kind === 'pc' && !!token.ownerId && token.ownerId === view.you.playerId;
  const ex = token.exhaustion;
  const canEdit = isDm || mine;
  if (!ex && !canEdit) return null;
  const level = ex?.level ?? 0;
  const set = (n: number, rule?: ExhaustionRule) =>
    send({ type: 'rule', action: 'exhaustion', payload: { id: token.id, level: n, ...(rule ? { rule } : ex ? { rule: ex.rule } : {}) } });
  return (
    <div className="exhaustion small" title="Kimerültség: a hosszú pihenő egy szintet levesz; a 6. szint halál">
      <span>🥵 Kimerültség: </span>
      {canEdit && (
        <button className="small" disabled={level <= 0} aria-label="Kimerültség csökkentése" onClick={() => set(level - 1)}>
          −
        </button>
      )}
      <b> {level} </b>
      {canEdit && (
        <button className="small" disabled={level >= 6} aria-label="Kimerültség növelése" onClick={() => set(level + 1)}>
          +
        </button>
      )}
      {ex && canEdit && (
        <select className="small" value={ex.rule} aria-label="Kimerültség szabálya" onChange={(e) => set(level, e.target.value as ExhaustionRule)}>
          <option value="2014">2014</option>
          <option value="2024">2024</option>
        </select>
      )}
      {ex && <span className="muted"> – {exhaustionEffects(ex)}</span>}
    </div>
  );
}
