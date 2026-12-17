import { useState } from 'react';
import { COINS, coinText, coinValue, sanitizeCoins, type ClientMsg, type Coins, type RoomView } from '@rpg/shared';

type Row = { xp: number; coins: Coins };
const EMPTY: Row = { xp: 0, coins: {} };

/** The DM hands out XP and money: a row for every hero of the party, sent in one go. */
export function RewardModal({ view, send, onClose }: { view: RoomView; send: (m: ClientMsg) => void; onClose: () => void }) {
  const [rows, setRows] = useState<Record<string, Row>>({});
  const heroes = view.characters;
  // a DM character is not among the "everyone" row's: it gets what is typed in its own row
  const npc = (id: string) => !!view.party.find((m) => m.characterId === id)?.npc;
  const team = heroes.filter((c) => !npc(c.id));
  const row = (id: string) => rows[id] ?? EMPTY;
  const set = (ids: string[], change: (r: Row) => Row) =>
    setRows((all) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, change(all[id] ?? EMPTY)])) }));
  const rewards = heroes
    .map((c) => ({ characterId: c.id, xp: row(c.id).xp, coins: sanitizeCoins(row(c.id).coins) }))
    .filter((r) => r.xp > 0 || coinValue(r.coins) > 0);
  const number = (label: string, value: number, onChange: (n: number) => void) => (
    <input
      className="num"
      type="number"
      min={0}
      style={{ width: 70 }}
      aria-label={label}
      value={value || ''}
      onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
    />
  );
  const inputs = (ids: string[], r: Row, who: string) => (
    <>
      <td>{number(`${who}: XP`, r.xp, (xp) => set(ids, (old) => ({ ...old, xp })))}</td>
      {COINS.map((k) => (
        <td key={k}>{number(`${who}: ${k.toUpperCase()}`, r.coins[k] ?? 0, (n) => set(ids, (old) => ({ ...old, coins: { ...old.coins, [k]: n } })))}</td>
      ))}
    </>
  );
  // the "everyone" row shows a value only while all heroes have the same one
  const same = (pick: (r: Row) => number) => (team.every((c) => pick(row(c.id)) === pick(row(team[0].id))) ? pick(row(team[0].id)) : 0);
  const everyone: Row = team.length ? { xp: same((r) => r.xp), coins: Object.fromEntries(COINS.map((k) => [k, same((r) => r.coins[k] ?? 0)])) } : EMPTY;
  const submit = () => {
    send({ type: 'reward', rewards });
    onClose();
  };
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>🏆 Jutalom a csapatnak</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="reward-body">
          {!heroes.length ? (
            <p className="muted">Még nincs karakter a kalandban.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Karakter</th>
                  <th>XP</th>
                  {COINS.map((k) => (
                    <th key={k}>{k.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="reward-all">
                  <td>
                    <b>Mindenkinek</b>
                  </td>
                  {inputs(
                    team.map((c) => c.id),
                    everyone,
                    'Mindenkinek',
                  )}
                </tr>
                {heroes.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name}
                      {npc(c.id) && <span className="chip">DM-karakter</span>}
                      <div className="muted small">
                        {c.xp} xp · {coinText(c.coins)}
                      </div>
                    </td>
                    {inputs([c.id], row(c.id), c.name)}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="btn-row">
            <button className="primary" disabled={!rewards.length} onClick={submit}>
              Elküldöm ({rewards.length})
            </button>
            <button onClick={() => setRows({})}>Törlés</button>
          </div>
        </div>
      </div>
    </div>
  );
}
