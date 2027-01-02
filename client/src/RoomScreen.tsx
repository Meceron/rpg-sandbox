// The screen of a table: an adventure as its DM or a player sees it, or a battle map in the world editor (`editor`). It holds what is
// selected and what the left button does, the map, and the windows that open over it.
import { useEffect, useRef, useState } from 'react';
import { api, type Session } from './api';
import {
  hexToPixel,
  offsetToAxial,
  type BrushShape,
  type ClientMsg,
  type ItemDef,
  type MonsterDef,
  type RoomView,
  type Terrain,
  type TokenView,
} from '@rpg/shared';
import { loadMonsters } from './monsterStore';
import { HexMap } from './HexMap';
import { IsoMap } from './iso/IsoMap';
import type { PlayProps } from './useMapPlay';
import { setWallTool, useWallTool } from './wallTool';
import { DmRoom, type DmEditor, type DmWindow } from './DmRoom';
import { PlayerRoom } from './PlayerRoom';
import { showPanel } from './showPanel';
import { AdventureModal } from './Adventure';
import { battleImageUrl } from './BattleTools';
import { DoorDialog } from './DoorDialog';
import { FreeMap } from './FreeMap';
import { BestiaryModal, foesOnMap } from './Bestiary';
import { FoeIdeasDialog, foeLandOf, landOf } from './FoeIdeas';
import { RulesSearchModal } from './RulesSearch';
import { CharactersModal } from './Characters';
import { RewardModal } from './Reward';
import { ShopModal } from './Shop';
import { LootRollWindow } from './Chests';
import type { Furnishing } from './Furniture';
import type { Building } from './SceneBuilder';
import { PassageDialog } from './Passages';
import { WorldMapModal } from './WorldMap';
import { DiceToasts, DiceTray } from './DiceTray';
import { MAP_CELL, closeCentre, showIfAway } from './mapView';
import { useRoom } from './useRoom';
import { useImageKey } from './imageKey';

export type TableEditor = DmEditor & {
  /** The connection is lost: ask for the table again (it may have a new code). */
  reopen: () => void;
  /** The map's picture as the table has it now. */
  onPicture: (file: string | null) => void;
  /** The table is there: called with every new state of it. */
  onOpen?: (view: RoomView, send: (m: ClientMsg) => void) => void;
};

/** What the DM's next click on the map puts there. */
export type Placing = 'chest' | 'entrance' | 'passage' | { monsterId: string; name: string; count: number; hidden: boolean; rollHp: boolean } | null;

export function RoomScreen({
  session,
  username,
  onLeave,
  onLogout,
  editor,
  onBuild,
  startScene,
}: {
  session: Session;
  username: string;
  onLeave: () => void;
  onLogout: () => void;
  /** A table where something is prepared (the world editor's, or a scene's) instead of an adventure. */
  editor?: TableEditor;
  /** The DM puts a scene on its own table to build it. */
  onBuild?: (b: Building) => void;
  /** The DM comes back from building this scene: the adventure's window opens at it. */
  startScene?: string | null;
}) {
  const { view, fx, status, error, send } = useRoom(session);
  const imageKey = useImageKey(); // pictures are asked for with a signed, expiring key, never the session token
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // the targets of attacks and spells: a player has one, the DM one for every creature they play
  const [targets, setTargets] = useState<Record<string, string | null>>({});
  const [picking, setPicking] = useState(false); // the next click on a token picks the target
  const [brush, setBrush] = useState<Terrain | null>(null);
  const [brushShape, setBrushShape] = useState<BrushShape>('free');
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [sheetOf, setSheetOf] = useState<string | null>(null); // the character a double click opened
  const [rewardOpen, setRewardOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [placing, setPlacing] = useState<Placing>(null); // the DM's next click on the map puts this there
  const [furnishing, setFurnishing] = useState<Furnishing | null>(null); // the DM is arranging the furniture
  const [passageAt, setPassageAt] = useState<{ q: number; r: number } | null>(null); // a new passage opens here
  const [doorCell, setDoorCell] = useState<{ q: number; r: number } | null>(null); // the lock dialog of a door
  const [adventureOpen, setAdventureOpen] = useState(!!startScene);
  const [worldOpen, setWorldOpen] = useState(false);
  const [seenFocus, setSeenFocus] = useState<string | null>(null);
  const [monsters, setMonsters] = useState<MonsterDef[] | null>(null);
  const [items, setItems] = useState<ItemDef[] | null>(null);
  const role = view?.you.role;
  // the isometric view of a generated map, and where the map that it takes the place of was looking
  const [iso, setIso] = useState<{ centre: [number, number] | null } | null>(null);
  const wallTool = useWallTool();
  useEffect(() => () => setWallTool(null), []); // leaving the table puts the tool down
  const back = useRef<[number, number] | null>(null);

  // the world editor's table lives in the server's memory: after a restart there is a new one to sit down at
  const tell = useRef(editor);
  useEffect(() => {
    tell.current = editor;
  });
  const lost = !!editor && status === 'reconnecting';
  useEffect(() => {
    if (!lost) return;
    const t = setInterval(() => tell.current?.reopen(), 2500);
    return () => clearInterval(t);
  }, [lost]);
  const picture = view?.battle.backgroundImage;
  useEffect(() => {
    if (picture !== undefined) tell.current?.onPicture(picture);
  }, [picture]);

  useEffect(() => {
    if (view && status === 'open') tell.current?.onOpen?.(view, send);
  }, [view, status, send]);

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

  // whoever is thrown far (over the stairs to another floor) is not lost from sight: the map goes after a player's hero, the DM's selected creature
  const watched = role === 'dm' ? selectedId : ownHeroId;
  useEffect(() => {
    const jump = fx.list.find((f) => f.type === 'move' && f.kind === 'teleport' && f.id === watched);
    const to = jump?.type === 'move' ? jump.path.at(-1) : undefined;
    if (!to) return;
    const p = hexToPixel(to.q, to.r, MAP_CELL);
    showIfAway(p.x, p.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reason: once for a message, not when another creature is picked later
  }, [fx]);

  // what is drawn on the map (terrain, furniture, thin walls) is drawn from above: the isometric view is back when that is over
  const isoOn = !!iso && !brush && !furnishing && !wallTool;
  const isoWas = useRef(false);
  useEffect(() => {
    if (isoWas.current && !isoOn && back.current) showIfAway(...back.current);
    isoWas.current = isoOn;
  }, [isoOn]);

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
  const free = view.atlas.location?.kind === 'free';
  const targeting = { id: targetId, setId: setTargetId, picking, setPicking };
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
    if (w === 'world') setSeenFocus(view.world.focusMapId);
    if (w === 'sheets') {
      setSheetOf(null);
      setSheetsOpen(true);
    } else
      ({
        world: setWorldOpen,
        rules: setRulesOpen,
        adventure: setAdventureOpen,
        bestiary: setBestiaryOpen,
        ideas: setIdeasOpen,
        reward: setRewardOpen,
        shop: setShopOpen,
      })[w](true);
  };

  const openSheet = (characterId: string) => {
    setSheetOf(characterId);
    setSheetsOpen(true);
  };

  const imageUrl = battleImageUrl(session, view.battle);
  const land = landOf(view, view.battle.background);
  const spatial = !free && !!imageUrl && !!land && !view.battle.background?.frame; // only a generated map tells what is on it
  // what is done on the map is the same on the top-down and on the isometric one
  const play: PlayProps = {
    battle: view.battle,
    rulesetId: view.rulesetId,
    isDm,
    playerId: view.you.playerId,
    selectedId,
    onTarget: (id) => {
      if (!canTarget) return;
      setTargetId(id === targetId ? null : id);
      setPicking(false);
    },
    onPickTarget: (how) => setPicking((p) => how === 'toggle' && canTarget && !p),
    onSelect: (id) => {
      if (picking && id) {
        setTargetId(id);
        setPicking(false);
      } else setSelectedId(id);
    },
    onOpen: (id) => {
      const characterId = view.battle.tokens.find((t) => t.id === id)?.characterId;
      if (characterId && view.characters.some((c) => c.id === characterId)) openSheet(characterId);
    },
    onMove: (id, q, r) => send({ type: 'moveToken', id, q, r }),
    onDoorMenu: (q, r) => setDoorCell({ q, r }),
    onPickCell:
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
          : placing === 'passage'
            ? (q, r) => {
                setPassageAt({ q, r });
                setPlacing(null);
              }
            : placing
              ? (q, r) =>
                  send({
                    type: 'spawnMonster',
                    monsterId: placing.monsterId,
                    count: placing.count,
                    hidden: placing.hidden,
                    rollHp: placing.rollHp,
                    at: { q, r },
                  })
              : null,
    onToggleDoor: (q, r, lock) => send({ type: 'toggleDoor', q, r, ...(lock && view.you.role === 'dm' ? { lock: true } : {}) }),
  };
  const flatMap = (
    <HexMap
      {...play}
      heroId={ownHeroId}
      targetId={targetId}
      pickingTarget={picking}
      imageKey={imageKey}
      fx={fx}
      paintBrush={isDm ? brush : null}
      brushShape={brushShape}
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
      send={send}
      onPaint={(cells) => send({ type: 'paint', cells })}
      imageUrl={imageUrl}
      hud={
        spatial && (
          <button
            className="chip btn-mini"
            title="A pálya térben, négy irányból; lépni és harcolni itt is lehet"
            onClick={() => setIso({ centre: closeCentre(view.battle.cols, view.battle.rows) })}
          >
            Izometrikus nézet
          </button>
        )
      }
    />
  );
  const map = free ? (
    <FreeMap view={view} send={send} session={session} />
  ) : spatial && isoOn ? (
    <IsoMap
      {...play}
      targetId={targetId}
      pickingTarget={picking}
      fx={fx}
      send={send}
      land={land}
      imageUrl={imageUrl}
      heroId={ownHeroId}
      centre={iso.centre}
      onView={(at) => {
        back.current = at;
        setIso((i) => i && { centre: at }); // it comes back where it was left
      }}
      onLeave={() => setIso(null)}
    />
  ) : (
    flatMap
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
          editor={editor}
        />
      ) : (
        <PlayerRoom
          view={view}
          send={send}
          session={session}
          username={username}
          online={status === 'open'}
          map={map}
          free={free}
          selectedId={selectedId}
          onSelect={setSelectedId}
          ownHero={ownHero}
          targeting={targeting}
          onAct={answer}
          newMap={!!view.world.focusMapId && view.world.focusMapId !== seenFocus}
          open={openWindow}
          openSheet={openSheet}
          onLeave={onLeave}
          onLogout={onLogout}
        />
      )}

      {worldOpen && <WorldMapModal view={view} send={send} session={session} onClose={() => setWorldOpen(false)} />}
      {adventureOpen && isDm && (
        <AdventureModal
          view={view}
          send={send}
          online={status === 'open'}
          monsters={monsters}
          items={items}
          start={startScene}
          onBuild={onBuild}
          onClose={() => setAdventureOpen(false)}
        />
      )}
      {ideasOpen && isDm && (
        <FoeIdeasDialog
          view={view}
          monsters={monsters}
          already={foesOnMap(view.battle.tokens, monsters ?? [])}
          land={foeLandOf(view, view.battle.background)}
          action="A pályára"
          onAccept={(foes) => {
            const { cols, rows } = view.battle;
            const at = offsetToAxial(Math.floor(cols / 2), Math.floor(rows / 2)); // the middle: the party comes in at an edge
            for (const f of foes) send({ type: 'spawnMonster', ...f, at });
          }}
          onClose={() => setIdeasOpen(false)}
        />
      )}
      {bestiaryOpen && (
        <BestiaryModal
          view={view}
          monsters={monsters}
          send={send}
          onPlace={(p) => {
            setBrush(null);
            setFurnishing(null);
            setPlacing(p);
            setBestiaryOpen(false);
          }}
          onClose={() => setBestiaryOpen(false)}
        />
      )}
      {rulesOpen && <RulesSearchModal view={view} items={items} monsters={isDm ? monsters : null} onClose={() => setRulesOpen(false)} />}
      {passageAt && view.sceneOnTable && (
        <PassageDialog view={view} send={send} sceneId={view.sceneOnTable} cell={passageAt} onClose={() => setPassageAt(null)} />
      )}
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
      <DiceTray view={view} send={send} session={session} selectedHeroId={selected?.characterId ?? undefined} />
      {!editor && <DiceToasts view={view} />}
      {error && <div className="toast">{error}</div>}
    </div>
  );
}

/** A player's own hero on the battle map (not a summon): the first one, by the order of the map. */
function ownHeroOf(view: { you: { playerId: string | null }; battle: { tokens: TokenView[] } }): TokenView | null {
  const mine = view.battle.tokens.filter((t) => t.ownerId === view.you.playerId && !t.dead);
  return mine.find((t) => t.kind === 'pc' && t.characterId && !t.summon) ?? mine.find((t) => !t.summon) ?? null;
}
