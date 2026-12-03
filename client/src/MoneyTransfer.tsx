import { useState } from 'react';
import { coinText, type Character, type Coin, type ClientMsg } from '@rpg/shared';
import { CoinAmount, asCoins } from './Purse';

/**
 * Money between the heroes of an adventure: a player gives from their own character to another (or pays it away), the DM also gives out
 * of nothing and takes. `heroes` are the ones this person sees: a player sees their own, so they name the others from `others`.
 */
export function MoneyTransfer({
  character,
  others,
  isDm,
  send,
}: {
  character: Character;
  others: { id: string; name: string }[];
  isDm: boolean;
  send: (m: ClientMsg) => void;
}) {
  const [amount, setAmount] = useState('');
  const [coin, setCoin] = useState<Coin>('gp');
  const [to, setTo] = useState('');
  const sum = asCoins(amount, coin);
  const done = (m: ClientMsg) => {
    send(m);
    setAmount('');
  };
  return (
    <section className="purse-box">
      <h4>💸 Pénzmozgás a kalandban</h4>
      <div className="btn-row">
        <span className="muted small">
          💰 {character.name}: {coinText(character.coins)}
        </span>
        <CoinAmount amount={amount} coin={coin} onChange={(a, c) => (setAmount(a), setCoin(c))} />
        <select aria-label="Kinek" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">kinek…</option>
          {others
            .filter((o) => o.id !== character.id)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
        <button disabled={!sum || !to} onClick={() => done({ type: 'money', from: character.id, to, coins: sum! })}>
          Átadás
        </button>
        <button disabled={!sum} onClick={() => done({ type: 'money', from: character.id, coins: sum! })}>
          {isDm ? 'Elveszek' : 'Kifizetem'}
        </button>
        {isDm && (
          <button className="primary" disabled={!sum} onClick={() => done({ type: 'money', to: character.id, coins: sum! })}>
            Adok neki
          </button>
        )}
      </div>
    </section>
  );
}
