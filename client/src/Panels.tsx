import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BRUSH_SHAPES,
  type BrushShape,
  type ClientMsg,
  type MonsterDef,
  type RoomView,
  type SystemDef,
  type Terrain,
  type TokenView,
  TERRAINS,
  getRuleset,
  initiativeOrder,
  turnedFacing,
  speedOf,
  acOf,
  mainTrack,
} from '@rpg/shared';

import { api } from './api';
import { StatBlock } from './Bestiary';
import { rulesUiFor } from './rules';

type Send = (m: ClientMsg) => void;

/** The stat block of a summoned creature or of a druid's beast form (nothing when the summon is a plain placeholder). */
function SummonStatBlock({ code, tokenId }: { code: string; tokenId: string }) {
  const [m, setM] = useState<MonsterDef | null>(null);
  useEffect(() => {
    setM(null);
    let live = true;
    api
      .tokenStatblock(code, tokenId)
      .then((x) => live && setM(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [code, tokenId]);
  if (!m) return null;
  return (
    <details className="dm-edit" open>
      <summary>Statblokk</summary>
      <StatBlock m={m} />
    </details>
  );
}

// ---------- small inputs ----------

/** Number input that commits on Enter/blur (so typing "12" does not send "1" then "12"). */
export function NumInput({
  value,
  onCommit,
  min,
  max,
  width = 56,
}: {
  value: number;
  onCommit: (n: number) => void;
  min?: number;
  max?: number;
  width?: number;
}) {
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

export function InitiativePanel({
  view,
  send,
  selectedId,
  onSelect,
}: {
  view: RoomView;
  send: Send;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const isDm = view.you.role === 'dm';
  const { combat, tokens } = view.battle;
  const order = initiativeOrder([...tokens]);
  const waiting = tokens.filter((t) => t.initiative === null);
  const mine = tokens.filter((t) => t.ownerId === view.you.playerId);
  // the player rolls once: the button is there only while one of their own (not summoned) tokens has no initiative
  const canRoll = mine.some((t) => t.initiative === null && !(t.summon && tokens.some((m) => m.id === t.summon!.by)));
  const myTurn = combat.active && tokens.some((t) => t.id === combat.turnTokenId && t.kind === 'pc' && t.ownerId === view.you.playerId);

  const row = (t: TokenView) => (
    <li
      key={t.id}
      className={`init-row ${combat.turnTokenId === t.id ? 'turn' : ''} ${selectedId === t.id ? 'sel' : ''} ${t.hidden ? 'dim' : ''}`}
      onClick={() => onSelect(t.id)}
    >
      <span className="dot" style={{ background: t.color }} />
      {isDm ? (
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
      {isDm && t.initiative === null && (
        <button
          className="small"
          title="Felvétel a sorrendbe (kezdeményezés dobás)"
          aria-label={`Kezdeményezés dobás: ${t.name}`}
          onClick={(e) => {
            e.stopPropagation();
            send({ type: 'rollInitiative', ids: [t.id] });
          }}
        >
          🎲
        </button>
      )}
      <span className="muted small">
        {t.down ? 'földön' : t.hp !== undefined ? `${t.hp}/${t.maxHp}${t.tempHp ? ` +${t.tempHp}` : ''}` : t.bloodied ? 'sebesült' : ''}
      </span>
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
              <button className="primary" onClick={() => send({ type: 'startCombat' })}>
                ⚔ Harc indítása
              </button>
            ) : (
              <>
                <button className="primary" onClick={() => send({ type: 'nextTurn' })}>
                  Következő ▶
                </button>
                <button className="danger" onClick={() => confirm('Befejezed a harcot?') && send({ type: 'endCombat' })}>
                  Vége
                </button>
              </>
            )}
          </>
        ) : (
          <>
            {canRoll && <button onClick={() => send({ type: 'rollInitiative' })}>🎲 Kezdeményezés dobás</button>}
            {myTurn && (
              <button className="primary" onClick={() => send({ type: 'nextTurn' })}>
                ⏭ Kör befejezése
              </button>
            )}
          </>
        )}
      </div>
      {combat.active && <p className="muted small">{combat.round}. kör</p>}
      <ul className="list">{order.map(row)}</ul>
      {waiting.length > 0 && isDm && (
        <>
          <p className="muted small">Nincs kezdeményezés (a tömeges dobás a csapat által most nem látott ellenségeket kihagyja; a 🎲 bármelyiket felveszi):</p>
          <ul className="list">{waiting.map(row)}</ul>
        </>
      )}
      {!order.length && !isDm && <p className="muted small">Még nincs kezdeményezés.</p>}
    </section>
  );
}

// ---------- Selected token ----------

/** Pin the token to another one (it walks after it), or let it go. A player picks from the party; the DM from anybody. */
function FollowSelect({ view, send, token }: { view: RoomView; send: Send; token: TokenView }) {
  const { tokens } = view.battle;
  const isDm = view.you.role === 'dm';
  // not the ones that already come after this one: they would go round and round
  const comesAfter = (t: TokenView | undefined): boolean => !!t && (t.id === token.id || comesAfter(tokens.find((x) => x.id === t.follows)));
  const leaders = tokens.filter((t) => (isDm || t.kind === 'pc') && !comesAfter(t));
  if (!leaders.length) return null;
  return (
    <label className="inline small">
      🔗 Követi:
      <select value={token.follows ?? ''} onChange={(e) => send({ type: 'updateToken', id: token.id, patch: { follows: e.target.value || null } })}>
        <option value="">– senkit –</option>
        {leaders.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TokenPanel({ view, send, token, monsters }: { view: RoomView; send: Send; token: TokenView | null; monsters?: MonsterDef[] | null }) {
  const ruleset = getRuleset(view.rulesetId);
  const main = ruleset.system ? mainTrack(ruleset.system) : null; // a system described as data: its main track, and no AC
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
    send({
      type: 'updateToken',
      id: token.id,
      patch: { conditions: [...token.conditions, id], conditionTurns: { ...(token.conditionTurns ?? {}), ...(n >= 1 ? { [id]: n } : {}) } } as never,
    });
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
            <span className="muted" title={main?.name}>
              {main?.short ?? 'HP'}
            </span>
            {isDm ? <NumInput value={token.hp!} min={0} onCommit={(n) => patch({ hp: n })} /> : <b>{token.hp}</b>}
            <span>/</span>
            {isDm ? <NumInput value={token.maxHp!} min={1} onCommit={(n) => patch({ maxHp: n })} /> : <b>{token.maxHp}</b>}
            {!!token.tempHp && (
              <span className="chip small" title="Ideiglenes HP: a sebzés előbb ezt viszi el; hosszú pihenő megszünteti">
                +{token.tempHp} ideiglenes
              </span>
            )}
            {!main && (
              <>
                <span className="muted">AC</span>
                {isDm ? <NumInput width={46} value={token.ac!} min={0} onCommit={(n) => patch({ ac: n })} /> : <b>{token.ac}</b>}
              </>
            )}
            {!main && token.ac !== undefined && acOf(token) !== token.ac && (
              <span className="chip small" title="A rajta lévő varázslatokkal (Shield of Faith, Mage Armor, Haste …); a mező a saját értéke">
                → {acOf(token)} varázslattal
              </span>
            )}
          </div>
          {isDm && (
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

      {hpKnown && rulesUiFor(view.rulesetId).tokenExtras.map((Extra, i) => <Extra key={i} view={view} send={send} token={token} canRoll={isDm || isOwner} />)}

      {/* a summon (Mage Hand, Find Steed ...): its owner moves it in the caster's turn and can dismiss it */}
      {token.summon && (
        <div className="btn-row">
          <span className="muted small grow">
            ✨ Idézett: {token.summon.spell}
            {token.summon.concentration ? ' (koncentráció)' : ''}
          </span>
          {!isDm && isOwner && (
            <button className="danger" onClick={() => send({ type: 'removeToken', id: token.id })}>
              Eltüntetés
            </button>
          )}
        </div>
      )}

      {canEdit && <FollowSelect view={view} send={send} token={token} />}

      {/* in sight, not among the folded settings: the DM takes creatures off the map all the time */}
      {isDm && (
        <div className="btn-row">
          <button
            className="danger"
            title={token.characterId ? 'A token lekerül a pályáról, a karakterlap megmarad' : 'A token törlődik a pályáról'}
            onClick={() => confirm(`Leveszed a pályáról: ${token.name}?`) && send({ type: 'removeToken', id: token.id })}
          >
            🗑 Levétel a pályáról
          </button>
        </div>
      )}

      <p className="muted small">
        Sebesség: {speedOf(token)} láb
        {view.battle.combat.active && ` · ebben a körben elhasznált: ${used} láb`}
      </p>

      {/* the field of view is narrower than 360 on this map: the hero looks one way, and can turn (free; walking turns it too) */}
      {canEdit && token.kind === 'pc' && view.battle.fog && view.battle.fog.arc < 360 && (
        <div className="btn-row facing-row">
          <span className="muted small">Merre néz ({view.battle.fog.arc}°)</span>
          <button title="Fordulj balra (60°)" onClick={() => send({ type: 'faceToken', id: token.id, facing: turnedFacing(token.facing ?? 0, -1) })}>
            ↶ Balra
          </button>
          <button title="Fordulj jobbra (60°)" onClick={() => send({ type: 'faceToken', id: token.id, facing: turnedFacing(token.facing ?? 0, 1) })}>
            Jobbra ↷
          </button>
        </div>
      )}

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

      {/* the stat block of a creature the player summoned (Find Familiar, Conjure Animals ...): only the summon's owner sees it; the bestiary stays the DM's */}
      {!isDm && isOwner && token.summon && <SummonStatBlock code={view.code} tokenId={token.id} />}
      {(isDm || isOwner) && token.wild && <SummonStatBlock key={token.wild.monsterId} code={view.code} tokenId={token.id} />}

      {isDm && token.monsterId && monsters && (
        <details className="dm-edit" open>
          <summary>Statblokk</summary>
          {monsters.find((m) => m.id === token.monsterId) ? (
            <StatBlock m={monsters.find((m) => m.id === token.monsterId)!} />
          ) : (
            <p className="muted small">A szörny nincs a katalógusban.</p>
          )}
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
          </div>
        </details>
      )}
    </section>
  );
}

// ---------- DM tools ----------

/** DM panel: paint the terrain types on the battle grid. */
export function TerrainTools({
  send,
  brush,
  setBrush,
  brushShape,
  setBrushShape,
}: {
  send: Send;
  brush: Terrain | null;
  setBrush: (b: Terrain | null) => void;
  brushShape: BrushShape;
  setBrushShape: (s: BrushShape) => void;
}) {
  return (
    <section className="panel">
      <h3>Terep festése</h3>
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
      {brush !== null && (
        <>
          <div className="chips">
            {(Object.keys(BRUSH_SHAPES) as BrushShape[]).map((s) => (
              <button key={s} className={`chip ${brushShape === s ? 'on' : ''}`} title={BRUSH_SHAPES[s].hint} onClick={() => setBrushShape(s)}>
                {BRUSH_SHAPES[s].label}
              </button>
            ))}
          </div>
          <p className="muted small">{BRUSH_SHAPES[brushShape].hint}</p>
        </>
      )}
      <p className="muted small">
        Ajtó: jobb klikk az ajtó mezőn kinyitja vagy becsukja (a DM bárhol, a játékos a közelében). A zárt ajtó eltakarja a kilátást, de átlépéskor kinyílik. A
        reteszelt ajtón nem lehet átmenni és a játékos nem nyithatja: a DM Shift + jobb klikkel zárja és oldja a reteszt (sima jobb klikk is kinyitja). **Alt +
        jobb klikk** egy ajtón a zár-ablakot nyitja: nehézséget és kulcsot állíthatsz; a játékos a zárral ellátott ajtón a jobb klikkel kapja ugyanezt (kulcs,
        feltörés, betörés).
      </p>
      <div className="btn-row">
        <button onClick={() => confirm('Minden terepet töröl a pályáról. Biztos?') && send({ type: 'clearTerrain' })}>Terep törlése</button>
      </div>
    </section>
  );
}

/** DM panel: the size of the battle grid and, under it, the background picture picker and the generator (both use the grid's size). */
export function GridTools({ view, send, background, generator }: { view: RoomView; send: Send; background?: ReactNode; generator?: ReactNode }) {
  const [cols, setCols] = useState(view.battle.cols);
  const [rows, setRows] = useState(view.battle.rows);
  // the grid changed elsewhere (a background picture, a generated map): the fields follow it
  useEffect(() => {
    setCols(view.battle.cols);
    setRows(view.battle.rows);
  }, [view.battle.cols, view.battle.rows]);

  return (
    <section className="panel">
      <h3>Pálya és háttér</h3>
      <h4>Pálya mérete</h4>
      <div className="btn-row">
        <NumInput width={52} value={cols} min={4} max={100} onCommit={setCols} />×<NumInput width={52} value={rows} min={4} max={80} onCommit={setRows} />
        <button
          onClick={() => send({ type: 'resizeGrid', cols, rows })}
          disabled={cols === view.battle.cols && rows === view.battle.rows}
          title="Oszlopok × sorok. A háttér generálása is erre a méretre készül."
        >
          Alkalmaz
        </button>
        <span className="muted small">
          most: {view.battle.cols} × {view.battle.rows}
        </span>
      </div>
      {background}
      {generator}
    </section>
  );
}

/** DM panel: add a token (an enemy, a hero) to the battle. */
export function NewTokenTools({ send, system }: { send: Send; system?: SystemDef }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'pc' | 'npc'>('npc');
  const [hp, setHp] = useState(10);
  const [ac, setAc] = useState(12);
  const [speed, setSpeed] = useState(30);
  const [initBonus, setInitBonus] = useState(0);
  const [hidden, setHidden] = useState(false);

  const add = () => {
    send({ type: 'addToken', token: { name: name || (kind === 'npc' ? 'Ellenség' : 'Hős'), kind, hp, maxHp: hp, ac, speed, initBonus, hidden } });
    setName('');
  };

  return (
    <section className="panel">
      <h3>Új token</h3>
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
            {system ? mainTrack(system).short : 'HP'}
            <NumInput width={56} value={hp} min={1} onCommit={setHp} />
          </label>
          {!system && (
            <label>
              AC
              <NumInput width={56} value={ac} min={0} onCommit={setAc} />
            </label>
          )}
          <label>
            Seb.
            <NumInput width={56} value={speed} min={0} onCommit={setSpeed} />
          </label>
        </div>
        <div className="btn-row">
          {!system && (
            <label className="inline">
              Kezd.
              <NumInput width={50} value={initBonus} onCommit={setInitBonus} />
            </label>
          )}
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

/**
 * The turn order above the map, for the players while a combat runs: who is next, whose turn it is now (▶), and the button to end your
 * own turn. (The DM has the initiative panel with its controls.) A click on a token selects it.
 */
export function InitiativeBar({ view, send, selectedId, onSelect }: { view: RoomView; send: Send; selectedId: string | null; onSelect: (id: string) => void }) {
  const { combat, tokens } = view.battle;
  if (!combat.active) return null;
  const order = initiativeOrder([...tokens]);
  const myTurn = tokens.some((t) => t.id === combat.turnTokenId && t.kind === 'pc' && t.ownerId === view.you.playerId);
  return (
    <div className="initiative-bar" role="list" aria-label="Kezdeményezési sorrend">
      <span className="round">⚔ {combat.round}. kör</span>
      {order.map((t) => (
        <button
          key={t.id}
          role="listitem"
          className={`init-chip ${combat.turnTokenId === t.id ? 'turn' : ''} ${selectedId === t.id ? 'sel' : ''} ${t.down ? 'down' : ''}`}
          onClick={() => onSelect(t.id)}
          title={`${t.name}${t.initiative !== null ? ' · kezdeményezés ' + t.initiative : ''}${t.down ? ' · földön' : ''}`}
        >
          <span className="dot" style={{ background: t.color }} />
          {combat.turnTokenId === t.id && '▶ '}
          {t.name}
          <b>{t.initiative ?? '–'}</b>
        </button>
      ))}
      {myTurn && (
        <button className="primary end-turn" onClick={() => send({ type: 'nextTurn' })}>
          ⏭ Kör befejezése
        </button>
      )}
    </div>
  );
}
