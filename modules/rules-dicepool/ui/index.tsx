// The dice pool demo system's user interface: one sidebar panel (the numbers of the selected token, and the strike).
// It registers itself with the client's rule UI registry; client/src/rules/all.ts finds this file by its place
// (modules/<folder>/ui/index.tsx), so adding a rule system's UI needs no change in the client.
import { useEffect, useRef, useState } from 'react';
import { closeTable, showBubble, throwDiceOnTable } from '../../../client/src/diceTable';
import { registerRulesUi, type RulesPanelProps } from '../../../client/src/rules';

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function PoolPanel({ view, send, token, targeting }: RulesPanelProps) {
  const isDm = view.you.role === 'dm';
  const [power, setPower] = useState(1);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ pool: 6, defense: 3, reaction: 2 });
  const pending = useRef<number | null>(null);

  const ext = token?.ext ?? {};
  const stats = { pool: num(ext.pool, 6), defense: num(ext.defense, 3), reaction: num(ext.reaction, 2) };
  const { pool, defense, reaction } = stats;
  const tokenId = token?.id;
  useEffect(() => {
    if (tokenId !== undefined) setForm({ pool, defense, reaction });
  }, [tokenId, pool, defense, reaction]);

  // the result of a strike comes back as the notification entry: show it on the table
  useEffect(() => {
    if (pending.current === null) return;
    const mine = view.rolls.find(
      (r) => r.id > pending.current! && r.purpose.startsWith('Támadás') && (isDm ? r.playerId === null : r.playerId === view.you.playerId),
    );
    if (mine) {
      pending.current = null;
      showBubble(mine.purpose, mine.text, 8000);
    }
  }, [view.rolls, isDm, view.you.playerId]);

  if (!token || (!isDm && token.ownerId !== view.you.playerId)) return null;
  const target = view.battle.tokens.find((t) => t.id === targeting.id && !t.dead && t.id !== token.id) ?? null;
  const targets = view.battle.tokens.filter((t) => !t.dead && t.id !== token.id);
  const block = token.hp !== undefined && token.hp <= 0 ? 'Kiesett.' : !target ? 'Válassz célpontot.' : '';

  const strike = async () => {
    if (!target || block || busy) return;
    setBusy(true);
    try {
      // the attack pool and the defence pool are thrown together; the dice that do not fit are replaced by the server
      const theirs = num(target.ext?.defense, 3);
      const { groups } = await throwDiceOnTable([{ sides: 6, qty: stats.pool + theirs }]);
      const dice = [...(groups.find((g) => g.sides === 6)?.values ?? [])];
      pending.current = view.rolls.at(-1)?.id ?? 0;
      send({
        type: 'rule',
        action: 'strike',
        payload: { attackerId: token.id, targetId: target.id, power, attack: dice.slice(0, stats.pool), defense: dice.slice(stats.pool, stats.pool + theirs) },
      });
      window.setTimeout(() => {
        if (pending.current !== null) {
          pending.current = null;
          closeTable();
        }
      }, 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h3>🎲 Kockakészlet</h3>
      <p className="small">
        Készlet <b>{stats.pool}</b> · védekezés <b>{stats.defense}</b> · reakció <b>{stats.reaction}</b>
      </p>
      <div className="btn-row">
        <select className="grow" value={targeting.id ?? ''} onChange={(e) => targeting.setId(e.target.value || null)}>
          <option value="">– célpont –</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className={targeting.picking ? 'primary' : ''} title="Kattints a célpontra a térképen" onClick={() => targeting.setPicking(!targeting.picking)}>
          🎯
        </button>
      </div>
      <label className="inline small">
        Fegyver ereje{' '}
        <input
          type="number"
          min={0}
          max={10}
          value={power}
          style={{ width: 56 }}
          onChange={(e) => setPower(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
        />
      </label>
      <div className="btn-row">
        <button className="primary" disabled={!!block || busy} title={block || 'A kockák az asztalra gurulnak: 5 és 6 a találat'} onClick={() => void strike()}>
          {busy ? 'Gurul…' : '⚔ Támadás'}
        </button>
        {block && <span className="muted small">{block}</span>}
      </div>
      {isDm && (
        <details className="dm-edit">
          <summary>DM: a token számai</summary>
          <div className="btn-row">
            {(['pool', 'defense', 'reaction'] as const).map((k) => (
              <label key={k} className="inline small">
                {k === 'pool' ? 'készlet' : k === 'defense' ? 'védekezés' : 'reakció'}{' '}
                <input
                  type="number"
                  min={k === 'pool' ? 1 : 0}
                  max={30}
                  value={form[k]}
                  style={{ width: 52 }}
                  onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) || 0 })}
                />
              </label>
            ))}
            <button onClick={() => send({ type: 'rule', action: 'setStats', payload: { id: token.id, ...form } })}>Mentés</button>
          </div>
        </details>
      )}
    </section>
  );
}

registerRulesUi({ engine: 'dicepool', sidebar: [PoolPanel], commands: [{ name: 'Kockák', icon: 'd20', plate: 'steel' }], tokenExtras: [] });
