import { useState } from 'react';
import { COINS, addCoins, coinText, coinValue, fromCopper, payCoins, type Coin, type Coins } from '@rpg/shared';

/** An amount and a coin: the small form behind every money movement. */
export function CoinAmount({ amount, coin, onChange }: { amount: string; coin: Coin; onChange: (amount: string, coin: Coin) => void }) {
  return (
    <>
      <input className="num" type="number" min={1} style={{ width: 80 }} aria-label="Összeg" value={amount} onChange={(e) => onChange(e.target.value, coin)} />
      <select aria-label="Érme" value={coin} onChange={(e) => onChange(amount, e.target.value as Coin)}>
        {COINS.map((k) => (
          <option key={k} value={k}>
            {k.toUpperCase()}
          </option>
        ))}
      </select>
    </>
  );
}

export const asCoins = (amount: string, coin: Coin): Coins | null => {
  const n = Math.floor(Number(amount));
  return n > 0 ? { [coin]: n } : null;
};

/** The purse of a character sheet: the coins, what they are worth, taking in and paying (with change). */
export function Purse({ coins, onChange }: { coins: Coins | undefined; onChange: (c: Coins) => void }) {
  const [amount, setAmount] = useState('');
  const [coin, setCoin] = useState<Coin>('gp');
  const [error, setError] = useState('');
  const move = (pay: boolean) => {
    const sum = asCoins(amount, coin);
    if (!sum) return;
    const next = pay ? payCoins(coins, sum) : addCoins(coins, sum);
    if (!next) return setError(`Nincs elég pénz (${coinText(coins)}).`);
    setError('');
    setAmount('');
    onChange(next);
  };
  return (
    <section className="purse-box">
      <h4>💰 Erszény</h4>
      <div className="btn-row">
        {COINS.map((k) => (
          <label key={k} className="inline">
            {k.toUpperCase()}
            <input
              className="num"
              type="number"
              min={0}
              style={{ width: 70 }}
              value={coins?.[k] ?? 0}
              onChange={(e) => onChange({ ...coins, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
            />
          </label>
        ))}
        <span className="muted small">összesen {(coinValue(coins) / 100).toLocaleString('hu-HU')} gp</span>
      </div>
      <div className="btn-row">
        <CoinAmount amount={amount} coin={coin} onChange={(a, c) => (setAmount(a), setCoin(c))} />
        <button onClick={() => move(false)}>+ Bevétel</button>
        <button onClick={() => move(true)}>− Kiadás</button>
        <button title="Az érmék átváltása arany, ezüst, réz érmékre" onClick={() => onChange(fromCopper(coinValue(coins)))}>
          Átváltás
        </button>
        {error && <span className="error small">{error}</span>}
      </div>
    </section>
  );
}
