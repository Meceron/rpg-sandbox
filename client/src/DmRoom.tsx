// The DM's screen: the map with the party and the turn order over it, and under it the console - the whole map small, the selected
// creature (or piece of furniture), and a card of commands that changes with the mode (play, terrain, furniture, creatures, fog ...).
// A command does its thing at once, or opens its panel in the drawer at the right edge of the map.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  BRUSH_SHAPES,
  TERRAINS,
  VISION_ARCS,
  acOf,
  initiativeOrder,
  isDoor,
  speedOf,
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
import { LocationBar } from './FreeMap';
import { FurnitureEdit, FurnitureTools, furnitureName, type Furnishing } from './Furniture';
import { Icon, IconPlate, type IconName, type Plate } from './icons';
import { BattleMapGenerator } from './MapGenerator';
import { Minimap } from './Minimap';
import { GridTools, InitiativePanel, LogPanel, NewTokenTools, NumInput, TokenPanel } from './Panels';
import { HpBar, PartyFrames, TokenFace } from './Party';
import { rulesUiFor, type Targeting } from './rules';
import { SHOW_TOOL } from './showPanel';
import { ThemePicker } from './ThemePicker';

type Send = (m: ClientMsg) => void;
export type DmWindow = 'sheets' | 'world' | 'rules' | 'adventure' | 'bestiary' | 'reward' | 'shop';

type Mode = 'play' | 'terrain' | 'furniture' | 'creatures' | 'fog' | 'treasure' | 'scenes';
const MODES: { id: Mode; name: string; icon: IconName }[] = [
  { id: 'play', name: 'Játék', icon: 'play' },
  { id: 'terrain', name: 'Terep', icon: 'brush' },
  { id: 'furniture', name: 'Berendezés', icon: 'bed' },
  { id: 'creatures', name: 'Lények', icon: 'claw' },
  { id: 'fog', name: 'Köd', icon: 'fog' },
  { id: 'treasure', name: 'Kincsek', icon: 'chest' },
  { id: 'scenes', name: 'Jelenetek', icon: 'book' },
];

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
  placing: 'chest' | 'entrance' | null;
  setPlacing: (p: 'chest' | 'entrance' | null) => void;
  open: (w: DmWindow) => void;
  onLeave: () => void;
  onLogout: () => void;
}

/** One button of the command card. */
function Command({
  icon,
  plate,
  name,
  title,
  on,
  badge,
  disabled,
  onClick,
}: {
  icon: IconName;
  plate: Plate;
  name: string;
  title?: string;
  on?: boolean;
  badge?: number | string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`command ${on ? 'on' : ''}`} aria-pressed={on} title={title ?? name} disabled={disabled} onClick={onClick}>
      <IconPlate name={icon} plate={plate} />
      <span className="command-name">{name}</span>
      {!!badge && (
        <span className="command-badge" aria-hidden>
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * A panel of the drawer. All of them stay mounted (what was typed in them is kept, and the action bar reaches the attack and the spell
 * panel whether they are open or not); a panel may have nothing to show for the selected creature, and says so to its button.
 */
function Tool({ open, onEmpty, onShow, children }: { open: boolean; onEmpty: (empty: boolean) => void; onShow: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef({ onEmpty, onShow });
  useEffect(() => {
    tell.current = { onEmpty, onShow };
  });
  useLayoutEffect(() => {
    const el = box.current!;
    const look = () => tell.current.onEmpty(!el.childElementCount);
    const show = () => tell.current.onShow();
    look();
    const watch = new MutationObserver(look);
    watch.observe(el, { childList: true });
    el.addEventListener(SHOW_TOOL, show);
    return () => {
      watch.disconnect();
      el.removeEventListener(SHOW_TOOL, show);
    };
  }, []);
  return (
    <div ref={box} className="tool" hidden={!open}>
      {children}
    </div>
  );
}

/** What does not belong on the map all the time: the way out, the invitation, who is here, the look, the account. */
function Menu({ view, username, onLeave, onLogout }: Pick<DmRoomProps, 'view' | 'username' | 'onLeave' | 'onLogout'>) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="dm-menu" ref={box}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="menu" /> Menü
      </button>
      {open && (
        <div className="dm-menu-list">
          <button onClick={onLeave}>Vissza a főoldalra</button>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(`${location.origin}/#${view.code}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? '✔ Másolva' : '🔗 Meghívó link'}
          </button>
          <span className="chip code" title="Szoba kód">
            {view.code}
          </span>
          <span className="players">
            {view.players.map((p) => (
              <span key={p.id} className={`chip ${p.online ? 'online' : 'offline'}`}>
                {p.name}
              </span>
            ))}
          </span>
          <ThemePicker />
          <button onClick={onLogout}>Kilépés ({username})</button>
        </div>
      )}
    </div>
  );
}

/** Who comes in what order, over the map while a fight runs. */
function TurnOrder({ view, selectedId, onSelect }: Pick<DmRoomProps, 'view' | 'selectedId'> & { onSelect: (id: string) => void }) {
  const { combat, tokens } = view.battle;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const now = el?.querySelector<HTMLElement>('.turn');
    if (el && now) el.scrollLeft = now.offsetLeft - (el.clientWidth - now.offsetWidth) / 2;
  }, [combat.turnTokenId, combat.active]);
  if (!combat.active) return null;
  return (
    <div className="turn-order">
      <span className="round-dial">
        <b>{combat.round}.</b> kör
      </span>
      <div className="turn-row" ref={row} role="list" aria-label="Kezdeményezési sorrend">
        {initiativeOrder([...tokens]).map((t) => (
          <div role="listitem" key={t.id}>
            <button
              className={`turn-face ${combat.turnTokenId === t.id ? 'turn' : ''} ${selectedId === t.id ? 'sel' : ''} ${t.hidden || t.down ? 'dim' : ''} ${t.kind}`}
              title={`${t.name}, kezdeményezés: ${t.initiative ?? '–'}${t.hidden ? ', rejtett' : ''}${t.down ? ', földön' : ''}`}
              onClick={() => onSelect(t.id)}
            >
              <TokenFace token={t} size={combat.turnTokenId === t.id ? 56 : 44} />
              <span className="ellipsis">{t.name}</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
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
  const { view, send, session, selectedId, onSelect, targeting, brush, setBrush, furnishing, setFurnishing, placing, setPlacing } = p;
  const { battle } = view;
  const ui = rulesUiFor(view.rulesetId);
  const { Bar, Alerts } = ui;
  const dice = useDiceTable();
  const selected = battle.tokens.find((t) => t.id === selectedId) ?? null;
  const target = battle.tokens.find((t) => t.id === targeting.id) ?? null;
  const piece = battle.furniture.find((f) => f.id === furnishing?.selectedId) ?? null;

  const [mode, setModeOnly] = useState<Mode>('play');
  const [tool, setTool] = useState<string | null>(null);
  const [empty, setEmpty] = useState<Record<string, boolean>>({});
  // the left button on the map belongs to the mode: leaving it puts down the brush, the furniture and what was to be placed
  const setMode = (m: Mode) => {
    setModeOnly(m);
    setTool(null);
    setBrush(null);
    setPlacing(null);
    targeting.setPicking(false);
    setFurnishing(m === 'furniture' ? { place: null, selectedId: null } : null);
  };
  const toggle = (id: string) => setTool((t) => (t === id ? null : id));

  // Escape puts down what is in hand, then closes the drawer (not while typing, nor behind a window)
  const onEscape = useRef<() => void>(() => undefined);
  useEffect(() => {
    onEscape.current = () => {
      if (brush) setBrush(null);
      else if (placing) setPlacing(null);
      else if (!furnishing && !targeting.picking) setTool(null);
    };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement | null)?.closest?.('input, textarea, select') || document.querySelector('.modal-back')) return;
      onEscape.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const rulesCommands = ui.sidebar.map((_, i) => ui.commands?.[i] ?? { name: `Szabály ${i + 1}`, icon: 'book' as const, plate: 'wood' as const });
  const tools: { id: string; name: string; node: ReactNode }[] = [
    ...ui.sidebar.map((Panel, i) => ({
      id: `rules-${i}`,
      name: rulesCommands[i].name,
      node: <Panel view={view} send={send} session={session} token={selected} targeting={targeting} />,
    })),
    { id: 'states', name: 'Állapotok', node: selected && <TokenPanel view={view} send={send} token={selected} part="states" /> },
    { id: 'data', name: 'Adatlap', node: selected && <TokenPanel view={view} send={send} token={selected} monsters={p.monsters} part="data" /> },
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
          generator={<BattleMapGenerator view={view} send={send} session={session} />}
        />
      ),
    },
    { id: 'newtoken', name: 'Új token', node: <NewTokenTools send={send} /> },
    {
      id: 'chests',
      name: 'Ládák',
      node: <ChestTools view={view} send={send} items={p.items} picking={placing === 'chest'} setPicking={(on) => setPlacing(on ? 'chest' : null)} />,
    },
    { id: 'journal', name: 'Útinapló', node: <JournalPanel view={view} send={send} /> },
  ];
  const drawer = tools.find((t) => t.id === tool);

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
        {panel('initiative', 'Sorrend', 'hourglass', 'gold', { title: 'Kezdeményezés: dobás, átírás' })}
        {panel('log', 'Napló', 'log', 'wood', { title: 'Napló és gyors dobások' })}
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
              onClick={() => setBrush(brush === t ? null : t)}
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
      </>
    ),
  };

  const turn = battle.combat.active ? battle.tokens.find((t) => t.id === battle.combat.turnTokenId) : undefined;
  const hint = targeting.picking
    ? 'Kattints a célpontra. (Esc: mégse)'
    : placing === 'chest'
      ? 'Kattints egy mezőre, oda kerül a láda.'
      : placing === 'entrance'
        ? 'Kattints egy mezőre, ott lép be a csapat.'
        : mode === 'terrain'
          ? brush
            ? `${BRUSH_SHAPES[p.brushShape].hint}${isDoor(brush) ? ` ${DOOR_HINT}` : ''}`
            : 'Válassz terepet, aztán fess vele a térképen.'
          : mode === 'furniture'
            ? furnishing?.place
              ? `Kattints a térképre, oda kerül: ${furnitureName(view, furnishing.place)}. (Esc: elég)`
              : 'Válassz tárgyat, vagy húzd odébb, ami már a pályán van.'
            : turn
              ? `${turn.name} van soron.`
              : '';

  return (
    <>
      <header className="dm-top">
        <Menu view={view} username={p.username} onLeave={p.onLeave} onLogout={p.onLogout} />
        <button onClick={() => p.open('sheets')}>
          <Icon name="scroll" /> Karakterlapok
        </button>
        <button onClick={() => p.open('world')}>
          <Icon name="map" /> Világtérkép
        </button>
        <button onClick={() => p.open('rules')} title="Keresés a szabályokban: állapotok, varázslatok, tárgyak, feat-ek …">
          <Icon name="find" /> Szabályok
        </button>
        {!p.online && <span className="chip warn">újracsatlakozás…</span>}
        <LocationBar view={view} send={send} />
        <h1 className="ellipsis" title={view.name}>
          {view.name}
        </h1>
      </header>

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
              <button onClick={() => confirm('Befejezed a harcot?') && send({ type: 'endCombat' })}>Harc vége</button>
            </>
          ) : (
            <button className="big-button" onClick={() => send({ type: 'startCombat' })}>
              <Icon name="sword" /> Harc indítása
            </button>
          )}
        </div>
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
          {selected?.hp !== undefined && ui.tokenAlerts?.map((A, i) => <A key={i} view={view} send={send} token={selected} canRoll />)}
        </div>
        <aside className="drawer" hidden={!drawer} aria-label={drawer?.name}>
          <button className="drawer-close" aria-label="Panel bezárása" title="Bezárás (Esc)" onClick={() => setTool(null)}>
            ✕
          </button>
          {tools.map((t) => (
            <Tool
              key={t.id}
              open={tool === t.id}
              onEmpty={(e) => setEmpty((m) => (!!m[t.id] === e ? m : { ...m, [t.id]: e }))}
              onShow={() => {
                if (mode !== 'play') setMode('play');
                setTool(t.id);
              }}
            >
              {t.node}
            </Tool>
          ))}
          {drawer && empty[drawer.id] && <p className="muted">Ennél a lénynél itt nincs mit mutatni.</p>}
        </aside>
      </main>

      <footer className="dm-console">
        <Minimap battle={battle} imageUrl={battleImageUrl(session, battle)} selectedId={selectedId} />
        <section className="unit-pane" aria-label="Kijelölve">
          {mode === 'furniture' ? (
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
            {MODES.map((m) => (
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
