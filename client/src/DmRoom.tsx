// The DM's screen: the map with the party and the turn order over it, and under it the console - the whole map small, the selected
// creature (or piece of furniture), and a card of commands that changes with the mode (play, terrain, furniture, creatures, fog ...).
// A command does its thing at once, or opens its panel in the drawer at the right edge of the map.
import { useState, type ReactNode } from 'react';
import {
  BRUSH_SHAPES,
  TERRAINS,
  THIN_NAMES,
  AMBIENTS,
  VISION_ARCS,
  acOf,
  isDoor,
  speedOf,
  type BattleView,
  type BrushShape,
  type ClientMsg,
  type ItemDef,
  type MonsterDef,
  type RoomView,
  type Terrain,
  type TokenView,
} from '@rpg/shared';
import type { Session } from './api';
import { JournalPanel } from './Adventure';
import { BattleBackgroundTools, battleImageUrl } from './BattleTools';
import { ChestTools } from './Chests';
import { toggleDiceWindow, useDiceTable } from './diceTable';
import { FurnitureEdit, FurnitureTools, StairsButton, furnitureName, type Furnishing } from './Furniture';
import { Icon, type IconName, type Plate } from './icons';
import { LightPanel } from './LightPanel';
import { BattleMapGenerator } from './MapGenerator';
import { PassageButtons, PassageList } from './Passages';
import { PinCommands, PinForm, PinStage, type PinsState } from './MapPins';
import { Minimap } from './Minimap';
import { GridTools, InitiativePanel, LogPanel, NewTokenTools, NumInput, TokenPanel, startFight } from './Panels';
import { HpBar, PartyFrames, TokenFace } from './Party';
import { Command, Drawer, TurnOrder, useTableKey, type ToolPanel } from './RoomParts';
import { rulesUiFor, type Targeting } from './rules';
import { ThinWallTools } from './ThinWalls';
import { RoomBar } from './TopBar';
import { setWallTool, useWallTool } from './wallTool';
import type { Placing } from './RoomScreen';

type Send = (m: ClientMsg) => void;
export type DmWindow = 'sheets' | 'world' | 'rules' | 'adventure' | 'bestiary' | 'ideas' | 'reward' | 'shop';

type Mode = 'play' | 'terrain' | 'furniture' | 'creatures' | 'fog' | 'treasure' | 'scenes' | 'map' | 'pins';
const MODES: { id: Mode; name: string; icon: IconName }[] = [
  { id: 'play', name: 'Játék', icon: 'play' },
  { id: 'terrain', name: 'Terep', icon: 'brush' },
  { id: 'furniture', name: 'Berendezés', icon: 'bed' },
  { id: 'creatures', name: 'Lények', icon: 'claw' },
  { id: 'fog', name: 'Köd', icon: 'fog' },
  { id: 'treasure', name: 'Kincsek', icon: 'chest' },
  { id: 'scenes', name: 'Jelenetek', icon: 'book' },
];
/** In the world editor there is no adventure to have scenes: the map's own things come in their place. */
const EDITOR_MODES: typeof MODES = [
  ...MODES.filter((m) => m.id !== 'scenes'),
  { id: 'map', name: 'Térkép', icon: 'img' },
  { id: 'pins', name: 'Pinek', icon: 'pin' },
];

/** Building a scene: its own things (the map's picture, the texts) come in the place of the adventure's scenes. */
const SCENE_MODES: typeof MODES = [...MODES.filter((m) => m.id !== 'scenes'), { id: 'map', name: 'Jelenet', icon: 'book' }];

/** What is different on the DM's screen where something is prepared: a map of the world, or a scene of an adventure. */
export type DmEditor =
  | {
      kind: 'map';
      pins: PinsState;
      /** The map's name, kind, place in the atlas. */
      info: ReactNode;
      generator: (battle: BattleView) => ReactNode;
    }
  | {
      kind: 'scene';
      /** The scene's texts. */
      info: (view: RoomView, send: Send) => ReactNode;
    };

const TERRAIN_TILES: Record<Terrain, [string, IconName, Plate]> = {
  floor: ['Padló', 'floor', 'stone'],
  difficult: ['Nehéz terep', 'rock', 'nature'],
  water: ['Víz', 'wave', 'frost'],
  wall: ['Fal', 'wall', 'stone'],
  door: ['Ajtó', 'door', 'wood'],
  opendoor: ['Nyitott ajtó', 'door', 'gold'],
  lockeddoor: ['Reteszelt ajtó', 'lock', 'wood'],
};
const SHAPE_TILES: Record<BrushShape, [string, IconName]> = {
  free: ['Szabad', 'brush'],
  line: ['Vonal', 'line'],
  rect: ['Téglalap', 'rect'],
  fill: ['Kitöltés', 'fill'],
};
const NO_SCENE = 'Ez a pálya nem tartozik jelenethez. Indíts el egy jelenetet a Kaland ablakban, vagy mentsd el ezt jelenetnek.';
const DOOR_HINT = 'Kész ajtón: jobb klikk nyitja és csukja, Shift + jobb klikk reteszeli, Alt + jobb klikk a zárát állítja.';

export interface DmRoomProps {
  view: RoomView;
  send: Send;
  session: Session;
  username: string;
  online: boolean;
  /** The battle map or the free map, made by the room screen. */
  map: ReactNode;
  free: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  targeting: Targeting;
  onAct: (tokenId: string, targetId: string) => void;
  monsters: MonsterDef[] | null;
  items: ItemDef[] | null;
  brush: Terrain | null;
  setBrush: (b: Terrain | null) => void;
  brushShape: BrushShape;
  setBrushShape: (s: BrushShape) => void;
  furnishing: Furnishing | null;
  setFurnishing: (f: Furnishing | null) => void;
  /** What the next click on the map puts there. */
  placing: Placing;
  setPlacing: (p: Placing) => void;
  open: (w: DmWindow) => void;
  onLeave: () => void;
  onLogout: () => void;
  editor?: DmEditor;
}

/** The selected creature: its picture, hit points, and the two things the DM does to it all the time. */
function UnitCard({ token, target, send }: { token: TokenView; target: TokenView | null; send: Send }) {
  const [amount, setAmount] = useState(5);
  const hit = (d: number) => send({ type: 'updateToken', id: token.id, patch: { hp: Math.max(0, token.hp! + d) } });
  return (
    <div className="unit-card">
      <span className="unit-portrait">
        <TokenFace token={token} size={88} />
      </span>
      <div className="unit-main">
        <h2 className={`ellipsis ${token.kind}`}>
          {token.name}
          {token.hidden && <span className="chip small">rejtett</span>}
        </h2>
        <HpBar token={token} />
        <div className="unit-line">
          <span>
            AC <b>{acOf(token) ?? '?'}</b>
          </span>
          <span>
            <b>{speedOf(token)}</b> láb
          </span>
          {target && <span className="ellipsis unit-target">🎯 {target.name}</span>}
          {token.hp !== undefined && (
            <span className="unit-hp">
              <NumInput
                width={52}
                value={amount}
                min={1}
                max={999}
                onCommit={(n) => setAmount(Math.min(999, Math.max(1, n)))}
                label="Mennyit változzon az életerő"
              />
              <button className="dmg" onClick={() => hit(-amount)}>
                Sebzés
              </button>
              <button className="heal" onClick={() => hit(amount)}>
                Gyógyítás
              </button>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function DmRoom(p: DmRoomProps) {
  const { view, send, session, selectedId, onSelect, targeting, brush, setBrush, furnishing, setFurnishing, placing, setPlacing, editor } = p;
  const { battle } = view;
  const world = editor?.kind === 'map' ? editor : undefined; // a map of the world on the table
  const ui = rulesUiFor(view.rulesetId);
  const { Bar, Alerts } = ui;
  const dice = useDiceTable();
  const selected = battle.tokens.find((t) => t.id === selectedId) ?? null;
  const target = battle.tokens.find((t) => t.id === targeting.id) ?? null;
  const piece = battle.furniture.find((f) => f.id === furnishing?.selectedId) ?? null;

  const wallTool = useWallTool();
  const [mode, setModeOnly] = useState<Mode>('play');
  const [tool, setTool] = useState<string | null>(null);
  const [empty, setEmpty] = useState<Record<string, boolean>>({});
  // the left button on the map belongs to the mode: leaving it puts down the brush, the furniture and what was to be placed
  const setMode = (m: Mode) => {
    setModeOnly(m);
    world?.pins.setAdding(false);
    setTool(null);
    setBrush(null);
    setWallTool(null);
    setPlacing(null);
    targeting.setPicking(false);
    setFurnishing(m === 'furniture' ? { place: null, selectedId: null } : null);
  };
  const [generating, setGenerating] = useState(false); // the generator draws its preview: it is made when it is first opened
  const toggle = (id: string) => {
    if (id === 'generator') setGenerating(true);
    setTool((t) => (t === id ? null : id));
  };

  // Escape puts down what is in hand, then closes the drawer (not while typing, nor behind a window)
  useTableKey((e) => {
    if (e.key !== 'Escape') return;
    if (brush) setBrush(null);
    else if (wallTool) setWallTool(null);
    else if (placing) setPlacing(null);
    else if (world?.pins.adding) world.pins.setAdding(false);
    else if (!furnishing && !targeting.picking) setTool(null);
  });

  const rulesCommands = ui.sidebar.map((_, i) => ui.commands?.[i] ?? { name: `Szabály ${i + 1}`, icon: 'book' as const, plate: 'wood' as const });
  const tools: ToolPanel[] = [
    ...ui.sidebar.map((Panel, i) => ({
      id: `rules-${i}`,
      name: rulesCommands[i].name,
      node: <Panel view={view} send={send} session={session} token={selected} targeting={targeting} />,
    })),
    { id: 'states', name: 'Állapotok', node: selected && <TokenPanel view={view} send={send} token={selected} part="states" /> },
    { id: 'data', name: 'Adatlap', node: selected && <TokenPanel view={view} send={send} token={selected} monsters={p.monsters} part="data" /> },
    { id: 'light', name: 'Fény', node: selected && <LightPanel view={view} send={send} token={selected} /> },
    { id: 'initiative', name: 'Sorrend', node: <InitiativePanel view={view} send={send} selectedId={selectedId} onSelect={onSelect} /> },
    { id: 'log', name: 'Napló', node: <LogPanel view={view} send={send} /> },
    {
      id: 'grid',
      name: 'Pálya és háttér',
      node: (
        <GridTools
          view={view}
          send={send}
          background={<BattleBackgroundTools view={view} send={send} session={session} />}
          generator={world ? undefined : <BattleMapGenerator view={view} send={send} session={session} />}
        />
      ),
    },
    { id: 'walls', name: 'Vékony falak', node: <ThinWallTools onStart={() => setBrush(null)} /> },
    { id: 'newtoken', name: 'Új token', node: <NewTokenTools send={send} /> },
    {
      id: 'chests',
      name: 'Ládák',
      node: <ChestTools view={view} send={send} items={p.items} picking={placing === 'chest'} setPicking={(on) => setPlacing(on ? 'chest' : null)} />,
    },
    ...(world
      ? []
      : [
          {
            id: 'passages',
            name: 'Átjárók',
            node: (
              <section className="panel">
                <h3>🚪 Átjárók</h3>
                <p className="muted small">Ezek kötik össze ezt a pályát a kaland többi jelenetével. Ha egy hős rálép, nálad megjelenik az átlépés gombja.</p>
                {view.sceneOnTable ? <PassageList view={view} send={send} sceneId={view.sceneOnTable} live={!editor} /> : <p>{NO_SCENE}</p>}
              </section>
            ),
          },
        ]),
    ...(editor
      ? [
          editor.kind === 'map'
            ? { id: 'info', name: 'A térkép adatai', node: editor.info }
            : { id: 'info', name: 'A jelenet szövegei', node: editor.info(view, send) },
          ...(world ? [{ id: 'generator', name: 'Térképgenerátor', node: generating ? world.generator(battle) : <p>A generátor megnyitása…</p> }] : []),
        ]
      : [{ id: 'journal', name: 'Útinapló', node: <JournalPanel view={view} send={send} /> }]),
  ];

  const panel = (id: string, name: string, icon: IconName, plate: Plate, extra: { title?: string; badge?: number; needsToken?: boolean } = {}) => (
    <Command
      key={id}
      name={name}
      icon={icon}
      plate={plate}
      title={extra.needsToken && !selected ? `${name}: előbb jelölj ki egy lényt` : empty[id] ? `${name}: ennél a lénynél nincs ilyen` : extra.title}
      badge={extra.badge}
      on={tool === id}
      disabled={tool !== id && (empty[id] || (extra.needsToken && !selected))}
      onClick={() => toggle(id)}
    />
  );

  const passageCommands = () => (
    <>
      <Command
        name="Új átjáró"
        icon="door"
        plate="gold"
        title={view.sceneOnTable ? 'Kattints arra a mezőre, ahol a barlangbejárat, kapu vagy ajtó van, aztán válaszd ki, hová vezet' : NO_SCENE}
        on={placing === 'passage'}
        disabled={!view.sceneOnTable}
        onClick={() => setPlacing(placing === 'passage' ? null : 'passage')}
      />
      {panel('passages', 'Átjárók', 'link', 'steel', { badge: battle.passages.length, title: 'A pálya átjárói más jelenetekbe: módosítás, törlés, átlépés' })}
    </>
  );

  const offMap = view.characters.filter((c) => !battle.tokens.some((t) => t.characterId === c.id));
  const cards: Record<Mode, () => ReactNode> = {
    play: () => (
      <>
        {rulesCommands.map((c, i) => panel(`rules-${i}`, c.name, c.icon, c.plate, { needsToken: true }))}
        {panel('states', 'Állapotok', 'skull', 'blood', { needsToken: true })}
        {panel('data', 'Adatlap', 'scroll', 'wood', { needsToken: true })}
        <Command
          name={selected?.hidden ? 'Felfedés' : 'Elrejtés'}
          icon={selected?.hidden ? 'eye' : 'hide'}
          plate="stone"
          disabled={!selected}
          title={selected?.hidden ? 'A játékosok meglátják' : 'A játékosok nem látják'}
          onClick={() => selected && send({ type: 'updateToken', id: selected.id, patch: { hidden: !selected.hidden } })}
        />
        <Command
          name="Levétel"
          icon="trash"
          plate="blood"
          disabled={!selected}
          title={selected?.characterId ? 'A token lekerül a pályáról, a karakterlap megmarad' : 'A token törlődik a pályáról'}
          onClick={() => selected && confirm(`Leveszed a pályáról: ${selected.name}?`) && send({ type: 'removeToken', id: selected.id })}
        />
        {panel('light', 'Fény', 'flame', 'gold', { needsToken: true, title: 'Fáklya, lámpás, gyertya a lénynél, és a sötétlátás' })}
        {panel('initiative', 'Sorrend', 'hourglass', 'gold', { title: 'Kezdeményezés: dobás, átírás' })}
        {panel('log', 'Napló', 'log', 'wood', { title: 'Napló és gyors dobások' })}
        {editor && <Command name="Szabályok" icon="find" plate="steel" title="Keresés a szabályokban" onClick={() => p.open('rules')} />}
      </>
    ),
    terrain: () => (
      <>
        {(Object.keys(TERRAINS) as Terrain[]).map((t) => {
          const [name, icon, plate] = TERRAIN_TILES[t];
          return (
            <Command
              key={t}
              name={name}
              icon={icon}
              plate={plate}
              title={TERRAINS[t].label}
              on={brush === t}
              onClick={() => {
                setWallTool(null);
                setBrush(brush === t ? null : t);
              }}
            />
          );
        })}
        {(Object.keys(BRUSH_SHAPES) as BrushShape[]).map((s) => (
          <Command
            key={s}
            name={SHAPE_TILES[s][0]}
            icon={SHAPE_TILES[s][1]}
            plate="gold"
            title={BRUSH_SHAPES[s].hint}
            on={p.brushShape === s}
            onClick={() => p.setBrushShape(s)}
          />
        ))}
        {panel('walls', 'Vékony falak', 'wall', 'steel', { title: 'Falak, ablakok és ajtók a mezők között' })}
        {panel('grid', 'Pálya, háttér', 'img', 'arcane', { title: 'A pálya mérete, a háttérkép és a generátor' })}
        <Command
          name="Terep törlése"
          icon="trash"
          plate="blood"
          onClick={() => confirm('Minden terepet töröl a pályáról. Biztos?') && send({ type: 'clearTerrain' })}
        />
      </>
    ),
    furniture: () => <FurnitureTools view={view} send={send} session={session} state={furnishing} setState={(s) => (s ? setFurnishing(s) : setMode('play'))} />,
    creatures: () => (
      <>
        <Command name="Bestiary" icon="claw" plate="blood" title="Szörnyek a könyvekből" onClick={() => p.open('bestiary')} />
        {ui.EncounterIdeas && (
          <Command name="Ajánlás" icon="star" plate="gold" title="Ellenfelek a csapathoz és a kívánt nehézséghez" onClick={() => p.open('ideas')} />
        )}
        {panel('newtoken', 'Új token', 'plus', 'gold', { title: 'Lény kézzel megadott számokkal' })}
        <Command
          name="Belépési pont"
          icon="pin"
          plate="blood"
          title={battle.entrance ? 'A csapat ide lép be. Kattintással áthelyezheted.' : 'Még nincs kijelölve: új hős a pálya bal oldalán jelenik meg.'}
          on={placing === 'entrance'}
          onClick={() => setPlacing(placing === 'entrance' ? null : 'entrance')}
        />
        <Command
          name="Csapat ide"
          icon="play"
          plate="frost"
          title="Minden hős a belépési pont mellé kerül"
          disabled={!battle.entrance}
          onClick={() => send({ type: 'gatherAtEntrance' })}
        />
        <Command name="Pont törlése" icon="trash" plate="stone" disabled={!battle.entrance} onClick={() => send({ type: 'setEntrance', cell: null })} />
        {editor && (
          <Command
            name="Hőseim"
            icon="scroll"
            plate="nature"
            title="A saját karaktereid másolatát hozhatod ide egy próbaharchoz; az igazi lapjuk nem változik"
            onClick={() => p.open('sheets')}
          />
        )}
        {offMap.map((c) => (
          <Command
            key={c.id}
            name={c.name}
            icon="play"
            plate="nature"
            badge="+"
            title={`${c.name} a pályára (${view.players.find((x) => x.id === c.ownerId)?.name ?? 'nincs játékosa'})`}
            onClick={() => send({ type: 'spawnCharacter', id: c.id })}
          />
        ))}
      </>
    ),
    fog: () => (
      <>
        <Command
          name="Köd"
          icon="fog"
          plate="stone"
          on={!!battle.fog}
          title="Bekapcsolva a játékosok csak azt látják, amit a kalandozóik látnak"
          onClick={() => send({ type: 'setFog', enabled: !battle.fog })}
        />
        {VISION_ARCS.map((a) => (
          <Command
            key={a}
            name={`Látószög ${a}°`}
            icon={a === 360 ? 'eye' : 'cone'}
            plate="gold"
            title={a === 360 ? 'Mindenki körbelát' : 'A kalandozó csak abba a kúpba lát, amerre néz (a tokenjén nyíl mutatja)'}
            on={battle.fog?.arc === a}
            disabled={!battle.fog}
            onClick={() => send({ type: 'setFog', arc: a })}
          />
        ))}
        <Command
          name="Mindent felfed"
          icon="eye"
          plate="frost"
          title="A járható mezők mind felfedezettek lesznek"
          disabled={!battle.fog}
          onClick={() => send({ type: 'setFog', reveal: 'all' })}
        />
        <Command
          name="Felejtés"
          icon="hide"
          plate="blood"
          title="A játékosok elfelejtik, amit eddig felfedeztek"
          disabled={!battle.fog}
          onClick={() => confirm('Törlöd a felfedezett részeket? A játékosok újra a sötétből indulnak.') && send({ type: 'setFog', reveal: 'none' })}
        />
        {([null, 'dim', 'dark'] as const).map((a) => (
          <Command
            key={a ?? 'day'}
            name={a ? AMBIENTS[a] : 'Nappal'}
            icon={a === 'dark' ? 'moon' : a ? 'hourglass' : 'sun'}
            plate={a === 'dark' ? 'arcane' : a ? 'steel' : 'gold'}
            title={
              a === 'dark'
                ? 'A játékosok csak azt látják, amit tűz vagy lámpa megvilágít (Berendezés, Fények)'
                : a
                  ? 'Mindenki ellát mindenhová, de a lámpák fénye kitűnik'
                  : 'Mindenhol világos van'
            }
            on={(battle.ambient ?? null) === a}
            onClick={() => send({ type: 'setAmbient', ambient: a })}
          />
        ))}
        {battle.fog && (
          <label className="command-field">
            Látótáv (láb)
            <NumInput
              width={70}
              value={battle.fog.visionFt}
              min={5}
              max={300}
              onCommit={(n) => send({ type: 'setFog', visionFt: Math.min(300, Math.max(5, n)) })}
            />
          </label>
        )}
      </>
    ),
    treasure: () => (
      <>
        <Command
          name="Új láda"
          icon="chest"
          plate="gold"
          title="A ládát csak te látod, amíg meg nem mutatod"
          on={placing === 'chest'}
          onClick={() => setPlacing(placing === 'chest' ? null : 'chest')}
        />
        {panel('chests', 'Ládák', 'key', 'steel', { badge: battle.chests.length + view.lootRolls.length, title: 'Tartalom, megmutatás, kinyitás, sorsolások' })}
        {!editor && (
          <>
            <Command name="Jutalom" icon="cup" plate="gold" onClick={() => p.open('reward')} />
            <Command
              name="Bolt"
              icon="cart"
              plate="wood"
              badge={view.shop?.open ? view.shop.sales.length || '●' : undefined}
              title={view.shop?.open ? 'Bolt (nyitva)' : 'Bolt'}
              onClick={() => p.open('shop')}
            />
          </>
        )}
      </>
    ),
    scenes: () => (
      <>
        <Command name="Kaland" icon="book" plate="wood" title="Jelenetek, célpontok, ellenfelek, zsákmány" onClick={() => p.open('adventure')} />
        <Command name="Térképek" icon="map" plate="nature" title="Világtérkép" onClick={() => p.open('world')} />
        {panel('journal', 'Útinapló', 'scroll', 'gold')}
        <Command
          name="Mentés"
          icon="save"
          plate="steel"
          disabled={!battle.background}
          title={
            battle.background
              ? 'A térkép, a rács, a terep (falak, ajtók), az ellenfelek és a csapat kezdőpontja egy új jelenetbe kerül; a Kaland ablakban betölthető'
              : 'Jelenetként háttérképes pályát lehet menteni (Terep, Pálya és háttér)'
          }
          onClick={() => send({ type: 'saveSceneBattle' })}
        />
        {passageCommands()}
      </>
    ),
    map: () => (
      <>
        {panel('grid', 'Kép és rács', 'img', 'arcane', { title: 'Kép feltöltése, VTT-fájl, a rács mérete és léptéke, terep felismerése' })}
        {world && panel('generator', 'Generátor', 'star', 'nature', { title: 'Új kép és terep biom, méret és seed szerint' })}
        {world
          ? panel('info', 'Adatok', 'scroll', 'wood', { title: 'Név, fajta, hová tartozik, leírás, törlés' })
          : panel('info', 'Szövegek', 'scroll', 'wood', { title: 'A jelenet neve, a történet és a felolvasandó szöveg' })}
        {!world && passageCommands()}
      </>
    ),
    pins: () => world && <PinCommands pins={world.pins} />,
  };

  const turn = battle.combat.active ? battle.tokens.find((t) => t.id === battle.combat.turnTokenId) : undefined;
  // a trial fight where something is prepared: everybody rolls, then it starts
  const fight = () => {
    if (!editor) return startFight(view, send);
    const waiting = battle.tokens.filter((t) => t.initiative === null).map((t) => t.id);
    if (waiting.length) send({ type: 'rollInitiative', ids: waiting });
    send({ type: 'startCombat' });
  };
  const hint = targeting.picking
    ? 'Kattints a célpontra. (Esc: mégse)'
    : placing === 'chest'
      ? 'Kattints egy mezőre, oda kerül a láda.'
      : placing === 'entrance'
        ? 'Kattints egy mezőre, ott lép be a csapat.'
        : placing === 'passage'
          ? 'Kattints arra a mezőre, ahol az átjáró van.'
          : placing
            ? `Kattints egy mezőre, oda kerül: ${placing.count > 1 ? `${placing.count}× ` : ''}${placing.name}. (Esc: elég)`
            : mode === 'terrain'
              ? brush
                ? `${BRUSH_SHAPES[p.brushShape].hint}${isDoor(brush) ? ` ${DOOR_HINT}` : ''}`
                : wallTool === 'erase'
                  ? 'Kattints egy vékony falra vagy ajtóra, és eltűnik. (Esc: elég)'
                  : wallTool
                    ? `Húzz egy vonalat a térképen, oda kerül: ${THIN_NAMES[wallTool].toLowerCase()}. (Esc: elég)`
                    : 'Válassz terepet, aztán fess vele a térképen.'
              : mode === 'furniture'
                ? furnishing?.place
                  ? `Kattints a térképre, oda kerül: ${furnitureName(view, furnishing.place)}. (Esc: elég)`
                  : 'Válassz tárgyat, vagy húzd odébb, ami már a pályán van.'
                : turn
                  ? `${turn.name} van soron.`
                  : world && !battle.backgroundImage
                    ? 'Ehhez a térképhez még nincs kép: a Térkép fülön tölthetsz fel vagy generálhatsz egyet.'
                    : '';

  return (
    <>
      {!editor && <RoomBar view={view} send={send} username={p.username} online={p.online} open={p.open} onLeave={p.onLeave} onLogout={p.onLogout} />}

      <main className="dm-stage">
        {p.map}
        <PartyFrames view={view} selectedId={selectedId} onSelect={onSelect} />
        <div className="stage-top">
          <TurnOrder view={view} selectedId={selectedId} onSelect={onSelect} />
          {Alerts && <Alerts view={view} send={send} onAct={p.onAct} />}
        </div>
        <div className="stage-fight">
          {battle.combat.active ? (
            <>
              <button className="big-button" onClick={() => send({ type: 'nextTurn' })}>
                <Icon name="end" /> Következő
              </button>
              <button onClick={() => confirm(editor ? 'Befejezed a próbaharcot? A pálya visszaáll.' : 'Befejezed a harcot?') && send({ type: 'endCombat' })}>
                {editor ? 'Próbaharc vége' : 'Harc vége'}
              </button>
            </>
          ) : (
            <button
              className="big-button"
              disabled={!!editor && !battle.tokens.length}
              title={editor ? 'Kipróbálhatod a pályát: ami a harc közben történik, nem mentődik' : undefined}
              onClick={fight}
            >
              <Icon name="sword" /> {editor ? 'Próbaharc' : 'Harc indítása'}
            </button>
          )}
        </div>
        {editor && (!p.online || (view.workshop ?? view.scene)?.trial) && (
          <p className="table-state" role="status">
            {p.online ? 'Próbaharc: ami most történik, nem mentődik. A végén a pálya visszaáll.' : 'Nincs kapcsolat a szerverrel, újracsatlakozás…'}
          </p>
        )}
        <button className="log-feed" title="A napló megnyitása" onClick={() => setTool('log')}>
          {view.log.slice(-4).map((l, i) => (
            <span key={`${l.t}-${i}`} className={`log-line ${l.dmOnly ? 'dm-only' : ''}`}>
              {l.text}
            </span>
          ))}
        </button>
        <p className="stage-hint" aria-live="polite">
          {hint}
        </p>
        <div className="stage-alerts">
          {!p.free && !editor && <PassageButtons view={view} send={send} />}
          {!p.free && mode === 'play' && <StairsButton view={view} send={send} token={selected} />}
          {selected?.hp !== undefined && ui.tokenAlerts?.map((A, i) => <A key={i} view={view} send={send} token={selected} canRoll />)}
        </div>
        {world && mode === 'pins' && <PinStage pins={world.pins} />}
        <Drawer
          tools={tools}
          tool={tool}
          setTool={setTool}
          empty={empty}
          setEmpty={setEmpty}
          onShow={(id) => {
            if (mode !== 'play') setMode('play');
            setTool(id);
          }}
        />
      </main>

      <footer className="dm-console">
        <Minimap battle={battle} imageUrl={battleImageUrl(session, battle)} selectedId={selectedId} />
        <section className="unit-pane" aria-label="Kijelölve">
          {world && mode === 'pins' ? (
            <PinForm pins={world.pins} />
          ) : mode === 'furniture' ? (
            piece ? (
              <FurnitureEdit view={view} send={send} piece={piece} onRemoved={() => setFurnishing({ place: null, selectedId: null })} />
            ) : (
              <p className="muted">Kattints egy tárgyra a térképen, és itt forgathatod, méretezheted.</p>
            )
          ) : (
            <>
              {selected ? (
                <UnitCard key={selected.id} token={selected} target={target} send={send} />
              ) : (
                <p className="muted">Kattints egy lényre a térképen vagy a csapatban.</p>
              )}
              {Bar && !p.free && selected && <Bar view={view} send={send} session={session} token={selected} targeting={targeting} />}
            </>
          )}
          <button className={`dice-toggle ${dice.open ? 'primary' : ''}`} onClick={toggleDiceWindow} title="Kockák (3D dobás)">
            <Icon name="d20" size={24} />
          </button>
        </section>
        <section className="command-pane" aria-label="Parancsok">
          <div className="mode-tabs" role="group" aria-label="DM-módok">
            {(world ? EDITOR_MODES : editor ? SCENE_MODES : MODES).map((m) => (
              <button key={m.id} aria-pressed={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>
                <Icon name={m.icon} size={17} />
                <span>{m.name}</span>
              </button>
            ))}
          </div>
          <div className={`command-card ${mode === 'furniture' ? 'plain' : ''}`}>{cards[mode]()}</div>
        </section>
      </footer>
    </>
  );
}
