import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BrushShape, Terrain, TokenView } from '@rpg/shared';
import type { ItemDef, MonsterDef } from '@rpg/shared';
import { api, clearAuth, getAuth, Unauthorized, type AuthState, type Session } from './api';
import { AuthScreen } from './AuthScreen';
import { loadMonsters } from './monsterStore';
import { Home } from './Home';
import { UsersPage } from './UsersPage';
import { HexMap } from './HexMap';
import { DmRoom, type DmWindow } from './DmRoom';
import { InitiativeBar, InitiativePanel, LogPanel, TokenPanel } from './Panels';
import { showPanel } from './showPanel';
import { AdventureModal, JournalPanel } from './Adventure';
import { battleImageUrl } from './BattleTools';
import { DoorDialog } from './DoorDialog';
import { FreeMap, LocationBar } from './FreeMap';
import { BestiaryModal } from './Bestiary';
import { RulesSearchModal } from './RulesSearch';
import { CharactersModal } from './Characters';
import { RewardModal } from './Reward';
import { ShopModal } from './Shop';
import { LootRollWindow } from './Chests';
import type { Furnishing } from './Furniture';
import { WorldMapModal } from './WorldMap';
import { ThemePicker } from './ThemePicker';
import { DiceToasts, DiceTray } from './DiceTray';
import { toggleDiceWindow, useDiceTable } from './diceTable';
import { rulesUiFor } from './rules';
import { useRoom } from './useRoom';
import { useCollapsiblePanels } from './collapsible';
import { Dock } from './Dock';
import { useImageKey, useImageKeys } from './imageKey';

const readHash = () => decodeURIComponent(location.hash.replace(/^#/, '')).toUpperCase();

export function App() {
  const [auth, setAuthState] = useState<AuthState | null>(getAuth());
  const [code, setCode] = useState(readHash());

  useEffect(() => {
    const onHash = () => setCode(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const keysReady = useImageKeys(!!auth); // the first image key arrives before any screen that shows pictures
  const loggedOut = () => setAuthState(null);
  const open = (c: string) => {
    location.hash = c;
    setCode(c);
  };
  const leave = () => {
    history.replaceState(null, '', location.pathname);
    setCode('');
  };

  if (!auth)
    return (
      <AuthScreen
        onAuth={setAuthState}
        note={code ? `Meghívót kaptál a(z) ${code} kalandhoz: jelentkezz be, vagy hozz létre egy fiókot, és csatlakozol.` : undefined}
      />
    );
  if (!keysReady) return <div className="landing muted">Betöltés…</div>;
  // the user management page (admins; the server refuses everybody else)
  if (location.pathname.replace(/\/+$/, '') === '/admin/users') return <UsersPage me={auth.user.username} onBack={() => location.assign('/')} />;
  if (code) return <RoomGate key={code + auth.token} code={code} auth={auth} onLeave={leave} onLoggedOut={loggedOut} />;
  return <Home auth={auth} onOpenRoom={open} onLoggedOut={loggedOut} />;
}

/** Opening an adventure by its invite key admits the user (idempotent) and then connects. */
function RoomGate({ code, auth, onLeave, onLoggedOut }: { code: string; auth: AuthState; onLeave: () => void; onLoggedOut: () => void }) {
  const [state, setState] = useState<'joining' | 'ready' | { error: string }>('joining');

  useEffect(() => {
    api
      .join(code)
      .then(() => setState('ready'))
      .catch((e) => {
        if (e instanceof Unauthorized) {
          clearAuth();
          onLoggedOut();
        } else setState({ error: (e as Error).message });
      });
  }, [code, onLoggedOut]);

  if (state === 'joining') return <div className="landing muted">Csatlakozás…</div>;
  if (typeof state === 'object')
    return (
      <div className="landing">
        <p className="error">{state.error}</p>
        <button onClick={onLeave}>Vissza a főoldalra</button>
      </div>
    );
  const logout = async () => {
    await api.logout().catch(() => undefined);
    clearAuth();
    onLoggedOut();
  };
  return <RoomScreen session={{ code, token: auth.token }} username={auth.user.username} onLeave={onLeave} onLogout={logout} />;
}

function RoomScreen({ session, username, onLeave, onLogout }: { session: Session; username: string; onLeave: () => void; onLogout: () => void }) {
  const [layout, setLayout] = useState<HTMLElement | null>(null); // the panels of this screen fold to their titles
  useCollapsiblePanels(layout);
  const { view, fx, status, error, send } = useRoom(session);
  const imageKey = useImageKey(); // pictures are asked for with a signed, expiring key, never the session token
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // the targets of attacks and spells: a player has one, the DM one for every creature they play
  const [targets, setTargets] = useState<Record<string, string | null>>({});
  const [picking, setPicking] = useState(false); // the next click on a token picks the target
  const [brush, setBrush] = useState<Terrain | null>(null);
  const [brushShape, setBrushShape] = useState<BrushShape>('free');
  const [copied, setCopied] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [sheetOf, setSheetOf] = useState<string | null>(null); // the character a double click opened
  const [rewardOpen, setRewardOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [placing, setPlacing] = useState<'chest' | 'entrance' | null>(null); // the DM's next click on the map puts this there
  const [furnishing, setFurnishing] = useState<Furnishing | null>(null); // the DM is arranging the furniture
  const [doorCell, setDoorCell] = useState<{ q: number; r: number } | null>(null); // the lock dialog of a door
  const [adventureOpen, setAdventureOpen] = useState(false);
  const [worldOpen, setWorldOpen] = useState(false);
  const [seenFocus, setSeenFocus] = useState<string | null>(null);
  const [monsters, setMonsters] = useState<MonsterDef[] | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const role = view?.you.role;

  // Item catalog for the pickers (the server filters it by role: players only get mundane gear).
  useEffect(() => {
    api
      .items(session.code)
      .then(setItems)
      .catch(() => setItems([]));
  }, [session.code]);

  // The bestiary is DM-only; load it once the server has told us we are the DM.
  useEffect(() => {
    if (role === 'dm')
      loadMonsters(session.code)
        .then(setMonsters)
        .catch(() => setMonsters([]));
  }, [role, session.code]);

  // Drop selection if the token disappeared (deleted / hidden by the DM).
  useEffect(() => {
    if (view && selectedId && !view.battle.tokens.some((t) => t.id === selectedId)) setSelectedId(null);
  }, [view, selectedId]);

  // a player's own hero is selected by itself: once when it appears on the map (a click elsewhere may still clear it)
  const ownHero = view && view.you.role !== 'dm' ? ownHeroOf(view) : null;
  const ownHeroId = ownHero?.id ?? null;
  const autoPicked = useRef<string | null>(null);
  useEffect(() => {
    if (!ownHeroId || autoPicked.current === ownHeroId) return;
    autoPicked.current = ownHeroId;
    if (selectedId === null) setSelectedId(ownHeroId);
  }, [ownHeroId, selectedId]);

  // the dice button: in the left column's corner when there is one, else first in the action bar
  const [hasLeft, setHasLeft] = useState(false);
  const dice = useDiceTable();

  if (status === 'denied')
    return (
      <div className="landing">
        <p className="error">Nem sikerült csatlakozni ehhez a kalandhoz (nem vagy a tagja, vagy lejárt a belépésed).</p>
        <button onClick={onLeave}>Vissza</button>
      </div>
    );
  if (!view) return <div className="landing muted">Kapcsolódás…</div>;

  const isDm = view.you.role === 'dm';
  const selected = view.battle.tokens.find((t) => t.id === selectedId) ?? null;
  const targetKey = (actor: string | null): string => (isDm ? (actor ?? '') : 'me');
  const targetId = targets[targetKey(selectedId)] ?? null;
  const setTargetId = (id: string | null) => setTargets((t) => ({ ...t, [targetKey(selectedId)]: id }));
  // the DM's target belongs to a creature: with none selected there is nothing to target for
  const canTarget = !!targetKey(selectedId);
  const Alerts = rulesUiFor(view.rulesetId).Alerts;
  const Bar = rulesUiFor(view.rulesetId).Bar;
  const free = view.atlas.location?.kind === 'free';
  const showBar = !!Bar && !free;
  // the bar shows a player's own creatures only (the selected one if it is theirs, else their hero)
  const barToken = selected?.ownerId === view.you.playerId ? selected : ownHero;
  const targeting = { id: targetId, setId: setTargetId, picking, setPicking };
  const diceInBar = showBar && !hasLeft;
  const answer = (tokenId: string, target: string) => {
    setSelectedId(tokenId);
    setTargets((t) => ({ ...t, [targetKey(tokenId)]: target }));
    window.setTimeout(() => showPanel('.attack-panel'), 100);
  };
  // the left button does one thing at a time: painting or arranging
  const startBrush = (b: Terrain | null) => {
    setBrush(b);
    if (b) setFurnishing(null);
  };
  const startFurnishing = (f: Furnishing | null) => {
    setFurnishing(f);
    if (f) setBrush(null);
  };
  const openWindow = (w: DmWindow) => {
    if (w === 'sheets') {
      setSheetOf(null);
      setSheetsOpen(true);
    } else
      ({ world: setWorldOpen, rules: setRulesOpen, adventure: setAdventureOpen, bestiary: setBestiaryOpen, reward: setRewardOpen, shop: setShopOpen })[w](true);
  };
  const link = `${location.origin}/#${view.code}`;

  const map = free ? (
    <FreeMap view={view} send={send} session={session} />
  ) : (
    <HexMap
      battle={view.battle}
      rulesetId={view.rulesetId}
      isDm={isDm}
      playerId={view.you.playerId}
      selectedId={selectedId}
      targetId={targetId}
      onTarget={(id) => {
        if (!canTarget) return;
        setTargetId(id === targetId ? null : id);
        setPicking(false);
      }}
      onPickTarget={(how) => setPicking((p) => how === 'toggle' && canTarget && !p)}
      pickingTarget={picking}
      imageKey={imageKey}
      fx={fx}
      onSelect={(id) => {
        if (picking && id) {
          setTargetId(id);
          setPicking(false);
        } else setSelectedId(id);
      }}
      onOpen={(id) => {
        const characterId = view.battle.tokens.find((t) => t.id === id)?.characterId;
        if (!characterId || !view.characters.some((c) => c.id === characterId)) return;
        setSheetOf(characterId);
        setSheetsOpen(true);
      }}
      onMove={(id, q, r) => send({ type: 'moveToken', id, q, r })}
      paintBrush={isDm ? brush : null}
      brushShape={brushShape}
      onDoorMenu={(q, r) => setDoorCell({ q, r })}
      onPickCell={
        placing === 'chest'
          ? (q, r) => {
              send({ type: 'saveChest', chest: { q, r, name: 'Láda' } });
              setPlacing(null);
            }
          : placing === 'entrance'
            ? (q, r) => {
                send({ type: 'setEntrance', cell: { q, r } });
                setPlacing(null);
              }
            : null
      }
      roomCode={view.code}
      furnishing={
        isDm && furnishing
          ? {
              ...furnishing,
              onPlace: (q, r) => send({ type: 'saveFurniture', item: { ...furnishing.place, q, r } }),
              onSelect: (id) => setFurnishing({ place: null, selectedId: id }),
              onMove: (id, q, r) => send({ type: 'saveFurniture', item: { id, q, r } }),
            }
          : null
      }
      onToggleDoor={(q, r, lock) => send({ type: 'toggleDoor', q, r, ...(lock && view.you.role === 'dm' ? { lock: true } : {}) })}
      onPaint={(cells) => send({ type: 'paint', cells })}
      imageUrl={battleImageUrl(session, view.battle)}
    />
  );

  return (
    <div className="room">
      {isDm ? (
        <DmRoom
          view={view}
          send={send}
          session={session}
          username={username}
          online={status === 'open'}
          map={map}
          free={free}
          selectedId={selectedId}
          onSelect={setSelectedId}
          targeting={targeting}
          onAct={answer}
          monsters={monsters}
          items={items}
          brush={brush}
          setBrush={startBrush}
          brushShape={brushShape}
          setBrushShape={setBrushShape}
          furnishing={furnishing}
          setFurnishing={startFurnishing}
          placing={placing}
          setPlacing={setPlacing}
          open={openWindow}
          onLeave={onLeave}
          onLogout={onLogout}
        />
      ) : (
        <>
          <header className="topbar">
            <button onClick={onLeave} title="Vissza a főoldalra">
              ⬡
            </button>
            <strong className="ellipsis">{view.name}</strong>
            <span className="chip role">Játékos</span>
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
            <button className="primary" onClick={() => (setSheetOf(null), setSheetsOpen(true))}>
              📜 Karakterlap
            </button>
            {view.world.maps.length > 0 && (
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
            <button onClick={() => setRulesOpen(true)} title="Keresés a szabályokban: állapotok, varázslatok, tárgyak, feat-ek …">
              🔎 Szabályok
            </button>
            {view.shop && (
              <button className="primary" onClick={() => setShopOpen(true)}>
                🛒 Bolt{view.shop.open ? ' ●' : ''}
              </button>
            )}
            <div className="topbar-right">
              <span className="players">
                {view.players.map((p) => (
                  <span key={p.id} className={`chip ${p.online ? 'online' : 'offline'}`}>
                    {p.name}
                  </span>
                ))}
              </span>
              {status !== 'open' && <span className="chip warn">újracsatlakozás…</span>}
              <ThemePicker />
              <span className="chip user" title="Ezzel a fiókkal vagy bejelentkezve">
                👤 {username}
              </span>
              <button onClick={onLogout} title={`Kilépés (${username})`}>
                Kilépés
              </button>
            </div>
          </header>

          <Dock
            onRef={setLayout}
            onLeft={setHasLeft}
            items={(
              [
                ['initiative', <InitiativePanel view={view} send={send} selectedId={selectedId} onSelect={setSelectedId} />],
                ['token', <TokenPanel view={view} send={send} token={selected} />],
                ...rulesUiFor(view.rulesetId).sidebar.map((Panel, i): [string, ReactNode] => [
                  `rules-${i}`,
                  <Panel view={view} send={send} session={session} token={selected} targeting={targeting} />,
                ]),
                ['journal', <JournalPanel view={view} send={send} />],
                ['log', <LogPanel view={view} send={send} />],
              ] as [string, ReactNode][]
            ).map(([id, node]) => ({ id, side: 'right' as const, node }))}
          >
            <div className="center-col">
              <LocationBar view={view} send={send} />
              {Alerts && <Alerts view={view} send={send} onAct={answer} />}
              {!free && <InitiativeBar view={view} send={send} selectedId={selectedId} onSelect={setSelectedId} />}
              {map}
              {showBar && Bar && (
                <Bar
                  view={view}
                  send={send}
                  session={session}
                  token={barToken}
                  targeting={targeting}
                  lead={
                    diceInBar && (
                      <button className={`dice-toggle ${dice.open ? 'primary' : ''}`} onClick={toggleDiceWindow} title="Kockák (3D dobás)">
                        🎲
                      </button>
                    )
                  }
                />
              )}
            </div>
          </Dock>
        </>
      )}

      {worldOpen && <WorldMapModal view={view} send={send} session={session} onClose={() => setWorldOpen(false)} />}
      {adventureOpen && isDm && <AdventureModal view={view} send={send} monsters={monsters} items={items} onClose={() => setAdventureOpen(false)} />}
      {bestiaryOpen && <BestiaryModal view={view} monsters={monsters} send={send} onClose={() => setBestiaryOpen(false)} />}
      {rulesOpen && <RulesSearchModal view={view} items={items} monsters={isDm ? monsters : null} onClose={() => setRulesOpen(false)} />}
      {doorCell && <DoorDialog view={view} send={send} cell={doorCell} onClose={() => setDoorCell(null)} />}
      {rewardOpen && isDm && <RewardModal view={view} send={send} onClose={() => setRewardOpen(false)} />}
      {sheetsOpen && (
        <CharactersModal
          view={view}
          send={send}
          items={items}
          open={sheetOf}
          onClose={() => {
            setSheetsOpen(false);
            setSheetOf(null);
          }}
        />
      )}
      {shopOpen && (isDm || view.shop) && <ShopModal view={view} items={items} send={send} onClose={() => setShopOpen(false)} />}
      {!isDm && <LootRollWindow rolls={view.lootRolls} send={send} />}
      <DiceTray view={view} send={send} session={session} selectedHeroId={selected?.characterId ?? undefined} docked={!isDm && !diceInBar} />
      <DiceToasts view={view} />
      {error && <div className="toast">{error}</div>}
    </div>
  );
}

/** A player's own hero on the battle map (not a summon): the first one, by the order of the map. */
function ownHeroOf(view: { you: { playerId: string | null }; battle: { tokens: TokenView[] } }): TokenView | null {
  const mine = view.battle.tokens.filter((t) => t.ownerId === view.you.playerId && !t.dead);
  return mine.find((t) => t.kind === 'pc' && t.characterId && !t.summon) ?? mine.find((t) => !t.summon) ?? null;
}
