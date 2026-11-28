import { useEffect, useRef, useState } from 'react';
import { showBubble, throwDiceOnTable } from './diceTable';
import {
  type ClientMsg,
  type MonsterDef,
  type RoomView,
  type Terrain,
  type TokenView,
  TERRAINS,
  getRuleset,
  initiativeOrder,
} from '@rpg/shared';

import { StatBlock } from './Bestiary';

type Send = (m: ClientMsg) => void;

// ---------- small inputs ----------

/** Number input that commits on Enter/blur (so typing "12" does not send "1" then "12"). */
export function NumInput({ value, onCommit, min, max, width = 56 }: { value: number; onCommit: (n: number) => void; min?: number; max?: number; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n) && n !== value) onCommit(Math.round(n));
    else setText(String(value));
  };
  return (
    <input
      className="num"
      style={{ width }}
      type="number"
      value={text}
      min={min}
      max={max}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

// ---------- Initiative ----------

export function InitiativePanel({ view, send, selectedId, onSelect }: { view: RoomView; send: Send; selectedId: string | null; onSelect: (id: string) => void }) {
  const isDm = view.you.role === 'dm';
  const { combat, tokens } = view.battle;
  const order = initiativeOrder([...tokens]);
  const waiting = tokens.filter((t) => t.initiative === null);
  const mine = tokens.filter((t) => t.ownerId === view.you.playerId);
  const canEdit = (t: TokenView) => isDm || t.ownerId === view.you.playerId;

  const row = (t: TokenView) => (
    <li key={t.id} className={`init-row ${combat.turnTokenId === t.id ? 'turn' : ''} ${selectedId === t.id ? 'sel' : ''} ${t.hidden ? 'dim' : ''}`} onClick={() => onSelect(t.id)}>
      <span className="dot" style={{ background: t.color }} />
      {canEdit(t) ? (
        <span onClick={(e) => e.stopPropagation()}>
          <NumInput width={46} value={t.initiative ?? 0} onCommit={(n) => send({ type: 'updateToken', id: t.id, patch: { initiative: n } })} />
        </span>
      ) : (
        <b className="init-val">{t.initiative ?? '–'}</b>
      )}
      <span className="grow ellipsis">
        {t.hidden && '👁‍🗨 '}
        {t.name}
      </span>
      <span className="muted small">{t.down ? 'földön' : t.hp !== undefined ? `${t.hp}/${t.maxHp}` : t.bloodied ? 'sebesült' : ''}</span>
    </li>
  );

  return (
    <section className="panel">
      <h3>Kezdeményezés</h3>
      <div className="btn-row">
        {isDm ? (
          <>
            <button onClick={() => send({ type: 'rollInitiative' })}>🎲 Dobás (hiányzóknak)</button>
            {!combat.active ? (
              <button className="primary" onClick={() => send({ type: 'startCombat' })}>⚔ Harc indítása</button>
            ) : (
              <>
                <button className="primary" onClick={() => send({ type: 'nextTurn' })}>Következő ▶</button>
                <button className="danger" onClick={() => confirm('Befejezed a harcot?') && send({ type: 'endCombat' })}>Vége</button>
              </>
            )}
          </>
        ) : (
          mine.length > 0 && <button onClick={() => send({ type: 'rollInitiative' })}>🎲 Kezdeményezés dobás</button>
        )}
      </div>
      {combat.active && <p className="muted small">{combat.round}. kör</p>}
      <ul className="list">{order.map(row)}</ul>
      {waiting.length > 0 && isDm && (
        <>
          <p className="muted small">Nincs kezdeményezés:</p>
          <ul className="list">{waiting.map(row)}</ul>
        </>
      )}
      {!order.length && !isDm && <p className="muted small">Még nincs kezdeményezés.</p>}
    </section>
  );
}

// ---------- Selected token ----------

export function TokenPanel({ view, send, token, monsters }: { view: RoomView; send: Send; token: TokenView | null; monsters?: MonsterDef[] | null }) {
  const ruleset = getRuleset(view.rulesetId);
  const isDm = view.you.role === 'dm';
  const [condTurns, setCondTurns] = useState(''); // how many of the token's own turns a new condition lasts (empty = until removed)
  if (!token)
    return (
      <section className="panel">
        <h3>Token</h3>
        <p className="muted small">Kattints egy tokenre a térképen. Ha a sajátodat választod ki, egy üres mezőre kattintva mozgathatod.</p>
      </section>
    );
  const isOwner = token.ownerId === view.you.playerId;
  const canEdit = isDm || isOwner;
  const patch = (p: Partial<TokenView>) => send({ type: 'updateToken', id: token.id, patch: p as never });
  const hpKnown = token.hp !== undefined;
  const toggleCondition = (id: string, on: boolean) => {
    if (on) {
      const { [id]: _gone, ...rest } = token.conditionTurns ?? {};
      send({ type: 'updateToken', id: token.id, patch: { conditions: token.conditions.filter((x) => x !== id), conditionTurns: rest } as never });
      return;
    }
    const n = Math.round(Number(condTurns));
    send({ type: 'updateToken', id: token.id, patch: { conditions: [...token.conditions, id], conditionTurns: { ...(token.conditionTurns ?? {}), ...(n >= 1 ? { [id]: n } : {}) } } as never });
  };
  const players = view.players;
  const used = Math.min(token.movementUsed, 999) * ruleset.hexFeet;

  return (
    <section className="panel">
      <h3>
        <span className="dot" style={{ background: token.color }} /> {token.name}
        {token.hidden && <span className="chip small">rejtett</span>}
      </h3>

      {hpKnown ? (
        <>
          <div className="hp-row">
            <span className="muted">HP</span>
            {canEdit ? <NumInput value={token.hp!} min={0} onCommit={(n) => patch({ hp: n })} /> : <b>{token.hp}</b>}
            <span>/</span>
            {canEdit ? <NumInput value={token.maxHp!} min={1} onCommit={(n) => patch({ maxHp: n })} /> : <b>{token.maxHp}</b>}
            <span className="muted">AC</span>
            {canEdit ? <NumInput width={46} value={token.ac!} min={0} onCommit={(n) => patch({ ac: n })} /> : <b>{token.ac}</b>}
          </div>
          {canEdit && (
            <div className="btn-row">
              {[-10, -5, -1, 1, 5, 10].map((d) => (
                <button key={d} className={d < 0 ? 'dmg' : 'heal'} onClick={() => patch({ hp: Math.max(0, token.hp! + d) })}>
                  {d > 0 ? `+${d}` : d}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="muted">{token.down ? 'Földön van.' : token.bloodied ? 'Sebesült.' : 'Egészségesnek tűnik.'}</p>
      )}

      {token.kind === 'pc' && hpKnown && (token.hp === 0 || token.dead) && <DeathSavePanel view={view} send={send} token={token} canRoll={isDm || isOwner} />}

      <p className="muted small">
        Sebesség: {token.speed} láb
        {view.battle.combat.active && ` · ebben a körben elhasznált: ${used} láb`}
      </p>

      <div className="chips">
        {ruleset.conditions.map((c) => {
          const on = token.conditions.includes(c.id);
          if (!isDm && !on) return null;
          return (
            <button
              key={c.id}
              className={`chip cond-chip ${on ? 'on' : ''}`}
              disabled={!isDm}
              onClick={() => toggleCondition(c.id, on)}
              title={on && token.conditionTurns?.[c.id] ? `Még ${token.conditionTurns[c.id]} saját kör` : undefined}
            >
              {c.icon} {c.name}
              {on && token.conditionTurns?.[c.id] ? ` (${token.conditionTurns[c.id]})` : ''}
            </button>
          );
        })}
      </div>
      {isDm && (
        <label className="inline small">
          ⏳ Új állapot ennyi saját körig tart:
          <NumInput width={50} value={Number(condTurns) || 0} min={0} max={99} onCommit={(n) => setCondTurns(n > 0 ? String(n) : '')} />
          <span className="muted">(0 = amíg le nem veszed)</span>
        </label>
      )}

      {isDm && token.monsterId && monsters && (
        <details className="dm-edit" open>
          <summary>Statblokk</summary>
          {monsters.find((m) => m.id === token.monsterId) ? <StatBlock m={monsters.find((m) => m.id === token.monsterId)!} /> : <p className="muted small">A szörny nincs a katalógusban.</p>}
        </details>
      )}

      {isDm && (
        <details className="dm-edit">
          <summary>Szerkesztés (DM)</summary>
          <label>
            Név
            <input defaultValue={token.name} key={token.id + token.name} onBlur={(e) => e.target.value !== token.name && patch({ name: e.target.value })} />
          </label>
          <div className="grid2">
            <label>
              Sebesség (láb)
              <NumInput width={70} value={token.speed} min={0} onCommit={(n) => patch({ speed: n })} />
            </label>
            <label>
              Kezd. bónusz
              <NumInput width={70} value={token.initBonus} onCommit={(n) => patch({ initBonus: n })} />
            </label>
          </div>
          <div className="grid2">
            <label>
              Típus
              <select value={token.kind} onChange={(e) => patch({ kind: e.target.value as 'pc' | 'npc' })}>
                <option value="pc">Játékos karakter</option>
                <option value="npc">NPC / ellenség</option>
              </select>
            </label>
            <label>
              Szín
              <input type="color" value={token.color} onChange={(e) => patch({ color: e.target.value })} />
            </label>
          </div>
          {token.kind === 'pc' && (
            <label>
              Irányítja
              <select value={token.ownerId ?? ''} onChange={(e) => patch({ ownerId: e.target.value || null })}>
                <option value="">– senki –</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="btn-row">
            <button onClick={() => patch({ hidden: !token.hidden })}>{token.hidden ? '👁 Felfedés' : '🙈 Elrejtés'}</button>
            <button onClick={() => patch({ initiative: null })}>Kezd. törlése</button>
            <button className="danger" onClick={() => confirm(`Törlöd: ${token.name}?`) && send({ type: 'removeToken', id: token.id })}>
              Törlés
            </button>
          </div>
        </details>
      )}
    </section>
  );
}

// ---------- DM tools ----------

export function DmTools({
  view,
  send,
  brush,
  setBrush,
}: {
  view: RoomView;
  send: Send;
  brush: Terrain | null;
  setBrush: (b: Terrain | null) => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'pc' | 'npc'>('npc');
  const [hp, setHp] = useState(10);
  const [ac, setAc] = useState(12);
  const [speed, setSpeed] = useState(30);
  const [initBonus, setInitBonus] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [cols, setCols] = useState(view.battle.cols);
  const [rows, setRows] = useState(view.battle.rows);

  const add = () => {
    send({ type: 'addToken', token: { name: name || (kind === 'npc' ? 'Ellenség' : 'Hős'), kind, hp, maxHp: hp, ac, speed, initBonus, hidden } });
    setName('');
  };

  return (
    <section className="panel">
      <h3>DM eszközök</h3>

      <h4>Terep festése</h4>
      <div className="chips">
        <button className={`chip ${brush === null ? 'on' : ''}`} onClick={() => setBrush(null)}>
          ✋ Kijelölés
        </button>
        {(Object.keys(TERRAINS) as Terrain[]).map((t) => (
          <button key={t} className={`chip ${brush === t ? 'on' : ''}`} onClick={() => setBrush(t)}>
            <span className="swatch" style={{ background: TERRAINS[t].color }} /> {TERRAINS[t].label}
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button onClick={() => confirm('Minden terepet töröl a pályáról. Biztos?') && send({ type: 'clearTerrain' })}>Terep törlése</button>
      </div>

      <h4>Pálya mérete</h4>
      <div className="btn-row">
        <NumInput width={52} value={cols} min={4} max={60} onCommit={setCols} />×<NumInput width={52} value={rows} min={4} max={40} onCommit={setRows} />
        <button onClick={() => send({ type: 'resizeGrid', cols, rows })}>Alkalmaz</button>
      </div>

      <h4>Új token</h4>
      <div className="form">
        <input placeholder="Név" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <div className="grid4">
          <label>
            Típus
            <select value={kind} onChange={(e) => setKind(e.target.value as 'pc' | 'npc')}>
              <option value="npc">NPC</option>
              <option value="pc">PC</option>
            </select>
          </label>
          <label>
            HP
            <NumInput width={56} value={hp} min={1} onCommit={setHp} />
          </label>
          <label>
            AC
            <NumInput width={56} value={ac} min={0} onCommit={setAc} />
          </label>
          <label>
            Seb.
            <NumInput width={56} value={speed} min={0} onCommit={setSpeed} />
          </label>
        </div>
        <div className="btn-row">
          <label className="inline">
            Kezd.
            <NumInput width={50} value={initBonus} onCommit={setInitBonus} />
          </label>
          <label className="inline">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> rejtett
          </label>
          <button className="primary" onClick={add}>
            + Hozzáad
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------- Log + dice ----------

const QUICK = [
  ['d20', 'd20'],
  ['2d20kh1', 'Előny'],
  ['2d20kl1', 'Hátrány'],
  ['d12', 'd12'],
  ['d10', 'd10'],
  ['d8', 'd8'],
  ['d6', 'd6'],
  ['d4', 'd4'],
  ['d100', 'd100'],
] as const;

export function LogPanel({ view, send }: { view: RoomView; send: Send }) {
  const [expr, setExpr] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [view.log.length]);
  const roll = (e: string) => e.trim() && send({ type: 'roll', expr: e });
  return (
    <section className="panel log-panel">
      <h3>Napló &amp; kockák</h3>
      <div className="log">
        {view.log.map((l, i) => (
          <div key={i} className={`log-line ${l.dmOnly ? 'dm-only' : ''}`}>
            <span className="muted small">{new Date(l.t).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}</span> {l.text}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="chips">
        {QUICK.map(([e, label]) => (
          <button key={e} className="chip" onClick={() => roll(e)}>
            {label}
          </button>
        ))}
      </div>
      <form
        className="btn-row"
        onSubmit={(e) => {
          e.preventDefault();
          roll(expr);
          setExpr('');
        }}
      >
        <input className="grow" placeholder="pl. 2d6+3" value={expr} onChange={(e) => setExpr(e.target.value)} />
        <button className="primary">Dobás</button>
      </form>
    </section>
  );
}

/** The death saves of a hero at 0 HP: three marks for each side, the roll on the 3D table, and the state (stable, dead). */
function DeathSavePanel({ view, send, token, canRoll }: { view: RoomView; send: Send; token: TokenView; canRoll: boolean }) {
  const [busy, setBusy] = useState(false);
  const isDm = view.you.role === 'dm';
  const wins = token.deathSaves?.successes ?? 0;
  const fails = token.deathSaves?.failures ?? 0;
  const combat = view.battle.combat;
  const notYourTurn = !isDm && combat.active && combat.turnTokenId !== token.id;
  const done = combat.active && token.deathSaveRound === combat.round;
  const block = token.dead || token.stable ? '' : notYourTurn ? 'Nem a te köröd.' : done ? 'Ebben a körben már dobtál.' : '';
  const roll = async () => {
    setBusy(true);
    try {
      const { groups } = await throwDiceOnTable([{ sides: 20, qty: 1 }]);
      const d20 = groups.find((g) => g.sides === 20)?.values[0];
      send({ type: 'deathSave', id: token.id, ...(d20 ? { d20 } : {}) });
      showBubble(`Halálmentő: ${token.name}`, `d20 [${d20 ?? '?'}]${d20 !== undefined ? (d20 === 20 ? ' – feláll!' : d20 === 1 ? ' – két kudarc' : d20 >= 10 ? ' – siker' : ' – kudarc') : ''}`, 6000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`death-saves ${token.dead ? 'is-dead' : ''}`}>
      <b>{token.dead ? '☠ Halott' : token.stable ? '🩹 Stabil (0 HP, eszméletlen)' : '🩸 Haldoklik: halálmentők'}</b>
      {!token.dead && !token.stable && (
        <div className="death-marks">
          <span title="Sikerek">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`mark ${k < wins ? 'win' : ''}`}>
                {k < wins ? '✔' : '○'}
              </span>
            ))}
          </span>
          <span title="Kudarcok (véres karmolás a tokenen)">
            {[0, 1, 2].map((k) => (
              <span key={k} className={`mark ${k < fails ? 'fail' : ''}`}>
                {k < fails ? '🩸' : '○'}
              </span>
            ))}
          </span>
        </div>
      )}
      <div className="btn-row">
        {!token.dead && !token.stable && canRoll && (
          <button className="primary" disabled={busy || !!block} title={block || 'A d20 az asztalra gurul'} onClick={() => void roll()}>
            {busy ? 'Gurul…' : '🎲 Halálmentő'}
          </button>
        )}
        {isDm && (token.dead || token.stable) && <button onClick={() => send({ type: 'updateToken', id: token.id, patch: { hp: 1 } as never })}>💚 Életre hívás (1 HP)</button>}
        {block && <span className="muted small">{block}</span>}
      </div>
    </div>
  );
}
