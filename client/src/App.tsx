import { useEffect, useState } from 'react';
import type { Terrain } from '@rpg/shared';
import type { ItemDef, MonsterDef } from '@rpg/shared';
import { api, forgetSession, loadSessions, type Session } from './api';
import { Landing } from './Landing';
import { HexMap } from './HexMap';
import { DmTools, InitiativePanel, LogPanel, TokenPanel } from './Panels';
import { AdventureModal, JournalPanel } from './Adventure';
import { BestiaryModal } from './Bestiary';
import { CharactersModal } from './Characters';
import { WorldMapModal } from './WorldMap';
import { useRoom } from './useRoom';

const readHash = () => decodeURIComponent(location.hash.replace(/^#/, '')).toUpperCase();

export function App() {
  const [code, setCode] = useState(readHash());
  const [sessions, setSessions] = useState(loadSessions());

  useEffect(() => {
    const onHash = () => {
      setCode(readHash());
      setSessions(loadSessions());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const session = code ? sessions[code] : undefined;

  const enter = (s: Session) => {
    setSessions(loadSessions());
    location.hash = s.code;
    setCode(s.code);
  };
  const leave = () => {
    history.replaceState(null, '', location.pathname);
    setCode('');
    setSessions(loadSessions());
  };

  if (!session) return <Landing initialCode={code} onEnter={enter} />;
  return <RoomScreen key={session.code + session.token} session={session} onLeave={leave} />;
}

function RoomScreen({ session, onLeave }: { session: Session; onLeave: () => void }) {
  const { view, status, error, send } = useRoom(session);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [brush, setBrush] = useState<Terrain | null>(null);
  const [copied, setCopied] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  const [adventureOpen, setAdventureOpen] = useState(false);
  const [worldOpen, setWorldOpen] = useState(false);
  const [seenFocus, setSeenFocus] = useState<string | null>(null);
  const [monsters, setMonsters] = useState<MonsterDef[] | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const isDmSession = session.role === 'dm';

  // Item catalog for the pickers (the server filters it by role: players only get mundane gear).
  useEffect(() => {
    api.items(session.code, session.token).then(setItems).catch(() => setItems([]));
  }, [session.code, session.token]);

  // The bestiary is DM-only; load it once per session.
  useEffect(() => {
    if (isDmSession) api.monsters(session.code, session.token).then(setMonsters).catch(() => setMonsters([]));
  }, [isDmSession, session.code, session.token]);

  // Drop selection if the token disappeared (deleted / hidden by the DM).
  useEffect(() => {
    if (view && selectedId && !view.battle.tokens.some((t) => t.id === selectedId)) setSelectedId(null);
  }, [view, selectedId]);

  if (status === 'denied')
    return (
      <div className="landing">
        <p className="error">Nem sikerült csatlakozni (a szoba nem létezik, vagy lejárt a belépésed).</p>
        <button
          onClick={() => {
            forgetSession(session.code);
            onLeave();
          }}
        >
          Vissza
        </button>
      </div>
    );
  if (!view) return <div className="landing muted">Kapcsolódás…</div>;

  const isDm = view.you.role === 'dm';
  const selected = view.battle.tokens.find((t) => t.id === selectedId) ?? null;
  const link = `${location.origin}/#${view.code}`;

  return (
    <div className="room">
      <header className="topbar">
        <button onClick={onLeave} title="Vissza a főoldalra">
          ⬡
        </button>
        <strong className="ellipsis">{view.name}</strong>
        <span className="chip">{isDm ? 'DM' : view.you.name}</span>
        <span className="chip code" title="Szoba kód">
          {view.code}
        </span>
        <button
          onClick={() => {
            navigator.clipboard?.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? '✔ Másolva' : '🔗 Meghívó link'}
        </button>
        <button className="primary" onClick={() => setSheetsOpen(true)}>
          📜 Karakterlap
        </button>
        {(isDm || view.world.maps.length > 0) && (
          <button
            className={view.world.focusMapId && view.world.focusMapId !== seenFocus ? 'primary' : ''}
            onClick={() => {
              setWorldOpen(true);
              setSeenFocus(view.world.focusMapId);
            }}
            title="Világtérkép"
          >
            🗺 Térkép{view.world.focusMapId && view.world.focusMapId !== seenFocus ? ' ✨' : ''}
          </button>
        )}
        {isDm && <button onClick={() => setAdventureOpen(true)}>📖 Kaland</button>}
        {isDm && <button onClick={() => setBestiaryOpen(true)}>👹 Bestiary</button>}
        <span className="grow" />
        <span className="players">
          {view.players.map((p) => (
            <span key={p.id} className={`chip ${p.online ? 'online' : 'offline'}`}>
              {p.name}
            </span>
          ))}
        </span>
        {status !== 'open' && <span className="chip warn">újracsatlakozás…</span>}
      </header>

      <main className="layout">
        <HexMap
          battle={view.battle}
          rulesetId={view.rulesetId}
          isDm={isDm}
          playerId={view.you.playerId}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onMove={(id, q, r) => send({ type: 'moveToken', id, q, r })}
          paintBrush={isDm ? brush : null}
          onPaint={(cells) => send({ type: 'paint', cells })}
        />
        <aside className="sidebar">
          <InitiativePanel view={view} send={send} selectedId={selectedId} onSelect={setSelectedId} />
          <TokenPanel view={view} send={send} token={selected} monsters={monsters} />
          {isDm && <DmTools view={view} send={send} brush={brush} setBrush={setBrush} />}
          <JournalPanel view={view} send={send} />
          <LogPanel view={view} send={send} />
        </aside>
      </main>

      {worldOpen && <WorldMapModal view={view} send={send} session={session} onClose={() => setWorldOpen(false)} />}
      {adventureOpen && isDm && <AdventureModal view={view} send={send} monsters={monsters} items={items} onClose={() => setAdventureOpen(false)} />}
      {bestiaryOpen && <BestiaryModal monsters={monsters} send={send} onClose={() => setBestiaryOpen(false)} />}
      {sheetsOpen && <CharactersModal view={view} send={send} items={items} onClose={() => setSheetsOpen(false)} />}
      {error && <div className="toast">{error}</div>}
    </div>
  );
}
