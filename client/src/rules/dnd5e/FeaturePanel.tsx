import { useState } from 'react';
import { distance, type ClientMsg, type FeatureView, type RoomView, type TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];
const COST = { action: 'akció', bonus: 'bónusz', free: 'szabad', none: '' } as const;

/** The class features of the selected hero that do something (Second Wind, Rage, Lay on Hands ...), the short rest and its hit dice. */
export function FeaturePanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView | null }) {
  const [target, setTarget] = useState(''); // the ally of a Bardic Inspiration
  const [touchId, setTouchId] = useState(''); // the one Lay on Hands touches ('' = the hero itself)
  const [amount, setAmount] = useState('');
  const [dice, setDice] = useState(1);
  const combat = view.battle.combat;
  const isDm = view.you.role === 'dm';
  if (!token || token.kind !== 'pc' || token.dead || !(isDm || token.ownerId === view.you.playerId)) return null;
  const features = token.features ?? [];
  const hitDice = token.hitDice;
  if (!features.length && !hitDice) return null;

  const ownTurn = combat.active && combat.turnTokenId === token.id;
  const stuck = !isDm && token.conditions.some((c) => CANNOT_ACT.includes(c));
  const feet = view.battle.feetPerHex ?? 5;
  const others = view.battle.tokens.filter((t) => t.id !== token.id && t.kind === 'pc' && !t.dead);
  const touch = view.battle.tokens.filter((t) => t.kind === 'pc' && !t.dead && distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) <= 1);

  /** Why a feature cannot be used right now ('' = it can). */
  const block = (f: FeatureView): string => {
    if (f.active) return ''; // ending a rage is free
    if (stuck) return 'Most nem cselekedhetsz.';
    if (f.left !== null && f.left <= 0) return `Nincs több használat (${f.recharge === 'short' ? 'rövid' : 'hosszú'} pihenőig).`;
    if (f.restOnly && combat.active) return 'Csak harcon kívül.';
    if (combat.active && !isDm && f.cost !== 'none') {
      if (!ownTurn) return 'Nem a te köröd.';
      if (f.cost === 'bonus' && token.bonusUsed) return 'A bónusz cselekvésed már elhasználtad.';
      if (f.cost === 'action' && token.actionUsed) return 'Az akciód már elhasználtad.';
    }
    if (f.key === 'action-surge' && (!combat.active || !token.actionUsed)) return combat.active ? 'Előbb használd el az akciódat.' : 'Csak harcban.';
    return '';
  };
  const run = (key: string, extra: Record<string, unknown> = {}) => send({ type: 'rule', action: 'feature', payload: { id: token.id, key, ...extra } });
  const rest = () => send({ type: 'rule', action: 'shortRest', payload: { id: token.id, dice } });
  const cunning = (kind: 'dash' | 'disengage' | 'hide') => send({ type: 'turnAction', id: token.id, kind, bonus: true });

  const cost = (f: FeatureView) => (f.cost === 'none' ? '' : ` · ${COST[f.cost]}`);
  const uses = (f: FeatureView) =>
    f.max === null ? '' : ` · ${f.left}/${f.max}${f.key === 'lay-on-hands' ? ' pont' : ''} ${f.recharge === 'short' ? '☕' : '🛏'}`;

  const layTarget = touch.find((t) => t.id === (touchId || token.id)) ?? token;
  const missing = Math.max(0, (layTarget.maxHp ?? 0) - (layTarget.hp ?? 0));

  return (
    <section className="panel feature-panel">
      <h3>⚔ Képességek</h3>
      {(token.raging || token.inspiration) && (
        <p className="small">
          {token.raging ? '😡 Dühöng  ' : ''}
          {token.inspiration ? `🎶 Inspirációs kocka: d${token.inspiration}` : ''}
        </p>
      )}
      {features
        .filter((f) => !f.auto)
        .map((f) => {
          const why = block(f);
          const picks = f.target === 'ally' ? others : f.target === 'touch' ? touch : [];
          return (
            <div key={f.key} className="feature-row">
              <div className="feature-head">
                <b>{f.name}</b>
                <span className="muted small">
                  {cost(f)}
                  {uses(f)}
                </span>
              </div>
              <p className="muted small">{f.summary}</p>
              <div className="btn-row">
                {f.target === 'ally' && (
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">Kit?</option>
                    {picks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} · {distance({ q: t.q, r: t.r }, { q: token.q, r: token.r }) * feet} láb
                      </option>
                    ))}
                  </select>
                )}
                {f.target === 'touch' && (
                  <>
                    <select value={touchId} onChange={(e) => setTouchId(e.target.value)}>
                      <option value="">Magamat</option>
                      {picks
                        .filter((t) => t.id !== token.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.maxHp ? ` (${t.hp}/${t.maxHp})` : ''}
                          </option>
                        ))}
                    </select>
                    <input
                      className="feature-amount"
                      type="number"
                      min={1}
                      placeholder={`pont (${Math.min(f.left ?? 0, missing)})`}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </>
                )}
                <button
                  disabled={!!why || (f.target === 'ally' && !target)}
                  title={why || f.summary}
                  onClick={() =>
                    run(
                      f.key,
                      f.target === 'ally'
                        ? { targetId: target }
                        : f.target === 'touch'
                          ? { ...(touchId ? { targetId: touchId } : {}), amount: Number(amount) || Math.min(f.left ?? 1, missing) }
                          : {},
                    )
                  }
                >
                  {f.active ? '😮‍💨 Vége' : 'Használom'}
                </button>
              </div>
              {why && <p className="muted small">{why}</p>}
            </div>
          );
        })}
      {features.some((f) => f.key === 'cunning-action') && combat.active && (
        <div className="feature-row">
          <div className="feature-head">
            <b>Ravasz akció</b>
            <span className="muted small"> · bónusz</span>
          </div>
          <div className="btn-row">
            {(
              [
                ['dash', '🏃 Rohanás'],
                ['disengage', '🛡 Kitérés'],
                ['hide', '🫥 Elbújás'],
              ] as const
            ).map(([kind, label]) => (
              <button key={kind} disabled={!isDm && (!ownTurn || !!token.bonusUsed || stuck)} onClick={() => cunning(kind)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {features
        .filter((f) => f.auto && f.key !== 'cunning-action')
        .map((f) => (
          <p key={f.key} className="muted small">
            <b>{f.name}:</b> {f.summary} (automatikus)
          </p>
        ))}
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
              value={dice}
              onChange={(e) => setDice(Math.max(0, Math.min(hitDice.left, Number(e.target.value) || 0)))}
            />
            <button
              disabled={combat.active && !isDm}
              title={combat.active && !isDm ? 'Harc közben nem lehet pihenni.' : 'Kockákat költesz gyógyulásra; a rövid pihenős képességek visszatérnek.'}
              onClick={rest}
            >
              ☕ Pihenek
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
