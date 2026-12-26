import { useState } from 'react';
import { speedOf, type ClientMsg, type RoomView, type TokenView, type TurnActionKind } from '@rpg/shared';
import { WeaponSwitch } from './WeaponSwitch';

type Send = (m: ClientMsg) => void;

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** How far the token may still go this turn, and how far in all (feet). */
function movementOf(view: RoomView, token: TokenView): { leftFt: number; speedFt: number } {
  const speedFt = speedOf(token) * (1 + (token.dashes ?? 0));
  return { speedFt, leftFt: Math.max(0, speedFt - token.movementUsed * (view.battle.feetPerHex ?? 5)) };
}

/** A player's line over the action bar: whose bar it is, and in a fight whose turn it is and what is left of the hero's own. */
export function TurnLine({ view, token }: { view: RoomView; token: TokenView }) {
  const { combat, tokens } = view.battle;
  const own = combat.active && combat.turnTokenId === token.id;
  const now = tokens.find((t) => t.id === combat.turnTokenId);
  const { leftFt, speedFt } = movementOf(view, token);
  const orb = (label: string, used: boolean | undefined, cls: string) => (
    <span className={`orb ${cls} ${used ? 'used' : ''}`} title={`${label}: ${used ? 'elhasználva' : 'még megvan'}`}>
      {label}
    </span>
  );
  return (
    <div className="turn-line">
      <span className="action-owner ellipsis" title={`${token.name} akciói`}>
        {token.name}
      </span>
      {combat.active && (
        <>
          <b className={`ellipsis ${own ? 'own-turn' : ''}`}>{own ? 'Te jössz!' : now ? `${now.name} van soron` : 'Más van soron'}</b>
          {orb('Akció', token.actionUsed, 'eco-action')}
          {orb('Bónusz akció', token.bonusUsed, 'eco-bonus')}
          {orb('Reakció', token.reactionUsed, 'eco-reaction')}
          <span className="turn-move">
            Mozgás{' '}
            <b>
              {leftFt} / {speedFt} láb
            </b>
          </span>
        </>
      )}
    </div>
  );
}

/** The turn's economy of the selected token in combat: action, bonus action, reaction, movement, and the actions of the turn. */
export function TurnPanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView | null }) {
  const [help, setHelp] = useState('');
  const [note, setNote] = useState('');
  const combat = view.battle.combat;
  const isDm = view.you.role === 'dm';
  if (!token || !combat.active || token.dead || !(isDm || token.ownerId === view.you.playerId)) return null;

  const ownTurn = combat.turnTokenId === token.id;
  const { leftFt, speedFt } = movementOf(view, token);
  const stuck = !isDm && token.conditions.some((c) => CANNOT_ACT.includes(c));
  const allies = view.battle.tokens.filter((t) => t.id !== token.id && t.kind === token.kind && !t.dead);

  const act = (kind: TurnActionKind, extra: { targetId?: string; which?: 'action' | 'bonus' | 'reaction' } = {}) =>
    send({ type: 'turnAction', id: token.id, kind, ...(note.trim() ? { note: note.trim() } : {}), ...extra });
  // players act on their own turn; the DM any time
  const canAct = isDm || (ownTurn && !stuck);
  const actionBlock = !canAct
    ? stuck
      ? 'Most nem cselekedhet.'
      : 'Nem a te köröd.'
    : token.actionUsed && (!isDm || ownTurn)
      ? 'Az akciót már elhasználtad.'
      : ''; // the DM is bound in the token's own turn (#36)

  const pip = (label: string, used: boolean, which: 'action' | 'bonus' | 'reaction', cls: string) => (
    <span className={`eco-pip ${cls} ${used ? 'used' : ''}`} title={used ? `${label}: elhasználva` : `${label}: még megvan`}>
      <b>{used ? '○' : '●'}</b> {label}
      {used && (
        <button className="btn-mini" title="Visszaadom" onClick={() => act('refund', { which })}>
          ↺
        </button>
      )}
    </span>
  );

  return (
    <section className="panel turn-panel">
      <h3>⏱ Cselekvések{ownTurn ? ' – most te jössz' : ''}</h3>
      <div className="eco-row">
        {pip('Akció', !!token.actionUsed, 'action', 'eco-action')}
        {pip('Bónusz', !!token.bonusUsed, 'bonus', 'eco-bonus')}
        {pip('Reakció', !!token.reactionUsed, 'reaction', 'eco-reaction')}
      </div>
      <p className="muted small">
        Mozgás: <b>{leftFt}</b> / {speedFt} láb{token.dashes ? ` (Rohanás ×${token.dashes})` : ''}
        {token.attacksLeft ? ` · még ${token.attacksLeft} támadás az akcióból` : ''}
        {token.dodging ? ' · 🌀 védekezik' : ''}
        {token.disengaged ? ' · 🛡 kitért' : ''}
        {token.helpedBy ? ' · 🤝 segítséget kapott' : ''}
      </p>
      <input className="eco-note" placeholder="Jegyzet (pl. Healing Word, Shield)…" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="btn-row eco-actions">
        <button disabled={!!actionBlock} title={actionBlock || 'Még egyszer a sebességed mozoghatsz'} onClick={() => act('dash')}>
          🏃 Rohanás
        </button>
        <button disabled={!!actionBlock} title={actionBlock || 'A mozgásod nem von lehetőségi támadást'} onClick={() => act('disengage')}>
          🛡 Kitérés
        </button>
        <button
          disabled={!!actionBlock}
          title={actionBlock || 'A támadások ellened hátránnyal mennek a következő köröd kezdetéig'}
          onClick={() => act('dodge')}
        >
          🌀 Védekezés
        </button>
        <button disabled={!!actionBlock} onClick={() => act('hide')}>
          🫥 Elbújás
        </button>
        <button disabled={!!actionBlock} onClick={() => act('ready')}>
          ⏳ Várakozás
        </button>
        <button disabled={!!actionBlock} onClick={() => act('action')}>
          ✋ Egyéb akció
        </button>
      </div>
      <div className="btn-row">
        <select value={help} onChange={(e) => setHelp(e.target.value)}>
          <option value="">Segítség: kinek?</option>
          {allies.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button
          disabled={!!actionBlock || !help}
          title={actionBlock || 'A szövetséges következő támadása előnnyel megy'}
          onClick={() => act('help', { targetId: help })}
        >
          🤝 Segítség
        </button>
      </div>
      {token.handItems && !token.wild && (
        <WeaponSwitch
          key={`${token.id}:${token.handItems.map((h) => `${h.id}${h.held ? '+' : ''}`).join()}`}
          items={token.handItems}
          block={actionBlock}
          onSwitch={(held) => send({ type: 'rule', action: 'switchWeapons', payload: { id: token.id, held } })}
        />
      )}
      <div className="btn-row">
        <button disabled={isDm ? ownTurn && !!token.bonusUsed : !ownTurn || !!token.bonusUsed || stuck} onClick={() => act('bonus')}>
          ➕ Bónusz cselekvés
        </button>
        <button disabled={!!token.reactionUsed || stuck} onClick={() => act('reaction')}>
          ↩ Reakció
        </button>
      </div>
    </section>
  );
}
