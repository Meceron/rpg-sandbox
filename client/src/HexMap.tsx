import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { lockAim, useAim } from './aimStore';
import {
  MAP_CELL,
  TURN,
  UPRIGHT,
  broughtInto,
  rectOnScreen,
  centredOn,
  glide,
  offerMover,
  openingView,
  publishView,
  visibleRect,
  zoomedAt,
  type MapRect,
} from './mapView';
import { CellLayer, aroundGrid, beyondInks, readInks, sortCells, terrainInks, type GroundCell, type Inks } from './mapGround';
import { ChestShape } from './ChestIcon';
import { FurniturePiece, type Furnishing, draftOf, pieceAt, pieceCentre } from './Furniture';
import {
  CRIT_SHAKE,
  FALL,
  type FxBatch,
  type Hit,
  LUNGE_MS,
  type MoveFx,
  type Burst,
  type Pulse,
  SHAKE,
  type Timeline,
  atCell,
  batchTimeline,
  FLIGHT_MS,
  lungeFrames,
  moveDuration,
  moveEasing,
  moveFrames,
  useAnimations,
} from './mapfx';
import { Bursting, Flying, type Placed, Pulsing, Rising, type Shot, ZoneShape } from './MapFxLayer';
import {
  type BattleView,
  AMBIENTS,
  type Furniture,
  furnitureImageUrl,
  groundCost,
  type Hex,
  type Terrain,
  type TokenView,
  SQRT3,
  TERRAINS,
  zoneStepCost,
  type ZoneView,
  isDoor,
  areaCells,
  areaBounds,
  fillCells,
  lineCells,
  rectCells,
  type BrushShape,
  distance,
  getRuleset,
  hexCorners,
  hexKey,
  hexToPixel,
  inBounds,
  offsetToAxial,
  pictureBox,
  parseTerrainRows,
  pixelToHex,
  reachable,
  terrainAt,
  portraitUrl,
  catalogImageUrl,
  facingAngle,
  offScreen,
  onScreen,
  speedOf,
  type ClientMsg,
  PASSAGE_KINDS,
} from '@rpg/shared';
import { iconPath } from './icons';
import { ThinWalls } from './ThinWalls';

const SIZE = MAP_CELL;
const NOTHING: Timeline = { bursts: [], pulses: [], strikes: [], moves: new Map(), hits: [] };

interface Props {
  battle: BattleView;
  rulesetId: string;
  isDm: boolean;
  playerId: string | null;
  /** The player's own hero on the map: the view opens at it. */
  heroId?: string | null;
  selectedId: string | null;
  /** The target of an attack (drawn with a red ring). */
  targetId?: string | null;
  /** A right click on a token, or T with the pointer over one: it becomes the target (the target again: no target). */
  onTarget?: (id: string) => void;
  /** T away from any token starts (or ends) "the next click picks the target"; Escape ends it. */
  onPickTarget?: (how: 'toggle' | 'off') => void;
  pickingTarget?: boolean;
  /** The login token: the pictures of the tokens are served to logged-in users (the token goes into the picture's URL). */
  imageKey?: string;
  onSelect: (id: string | null) => void;
  /** A double click on a token: its character sheet. */
  onOpen?: (id: string) => void;
  onMove: (id: string, q: number, r: number) => void;
  paintBrush: Terrain | null; // non-null = terrain paint tool active (DM)
  /** How the brush paints: cell by cell, a line, a rectangle, or a bucket fill. */
  brushShape?: BrushShape;
  /** Open / close the door on a cell (right click). */
  /** Right click on a door: open / close it; with Shift the DM locks / unlocks it. */
  onToggleDoor?: (q: number, r: number, lock: boolean) => void;
  /** Right click on a locked door that has a lock (a player), or Alt + right click on any door (the DM): the lock dialog. */
  onDoorMenu?: (q: number, r: number) => void;
  /** The DM is marking the entry point: the next click on a cell calls this instead of selecting or moving. */
  onPickCell?: ((q: number, r: number) => void) | null;
  /** The DM is arranging the furniture: clicks and drags belong to it (null: it only lies there). */
  furnishing?:
    | (Furnishing & { onPlace: (q: number, r: number) => void; onSelect: (id: string | null) => void; onMove: (id: string, q: number, r: number) => void })
    | null;
  /** The adventure's code: the DM's own furniture pictures are asked for under it. */
  roomCode?: string;
  onPaint: (cells: { q: number; r: number; terrain: Terrain }[]) => void;
  /** The thin walls send their own messages (a door opens, the DM draws a wall). */
  send?: (m: ClientMsg) => void;
  /** URL of the map picture the battle is drawn on (null = plain grid). */
  imageUrl?: string | null;
  /** More buttons beside the map's own ones. */
  hud?: ReactNode;
  /** What just happened on the map, to animate. */
  fx?: FxBatch;
}

interface Cell extends GroundCell {
  q: number;
  r: number;
  points: string;
}

const pathOf = (points: string) => `M${points.split(' ').join('L')}Z`;

interface View {
  tx: number;
  ty: number;
  k: number;
}
const transformOf = (v: View, turned: boolean) => `translate(${v.tx} ${v.ty}) scale(${v.k})${turned ? ` ${TURN}` : ''}`;

function useCells(cols: number, rows: number) {
  return useMemo(() => {
    const cells: Cell[] = [];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const { q, r } = offsetToAxial(col, row);
        const { x, y } = hexToPixel(q, r, SIZE);
        const points = hexCorners(x, y, SIZE - 1);
        cells.push({ q, r, col, row, key: hexKey(q, r), x, y, points, seg: pathOf(points), fseg: pathOf(hexCorners(x, y, SIZE + 0.7)) });
        minX = Math.min(minX, x - (SQRT3 * SIZE) / 2);
        maxX = Math.max(maxX, x + (SQRT3 * SIZE) / 2);
        minY = Math.min(minY, y - SIZE);
        maxY = Math.max(maxY, y + SIZE);
      }
    const pad = 12;
    return { cells, box: { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad } };
  }, [cols, rows]);
}

/** The middle of a cell, for something that is drawn upright there. */
function placed(h: Hex, upright?: string): string {
  const { x, y } = hexToPixel(h.q, h.r, SIZE);
  return `translate(${x} ${y})${upright ? ` ${upright}` : ''}`;
}

function hoverPoints(h: Hex): string {
  const { x, y } = hexToPixel(h.q, h.r, SIZE);
  return hexCorners(x, y, SIZE - 1);
}

const initials = (name: string) => Array.from(name.trim()).slice(0, 2).join('').toUpperCase();

export function HexMap({
  battle,
  rulesetId,
  isDm,
  playerId,
  heroId,
  selectedId,
  targetId,
  onTarget,
  onPickTarget,
  pickingTarget,
  imageKey,
  onSelect,
  onOpen,
  onMove,
  paintBrush,
  brushShape = 'free',
  onToggleDoor,
  onDoorMenu,
  onPickCell,
  furnishing,
  roomCode,
  onPaint,
  send,
  imageUrl,
  hud,
  fx,
}: Props) {
  const { cols, rows, tokens, combat } = battle;
  const [animate, toggleAnimate] = useAnimations();
  // what happened before this map was opened (or the animations were switched on) is not played
  const [since, setSince] = useState(fx?.n ?? 0);
  const live = animate && fx && fx.n > since ? fx : null;
  const timeline = useMemo(
    () => (live ? batchTimeline(live, (id) => tokens.find((t) => t.id === id) ?? null) : NOTHING),
    // where they stood when the batch arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps -- where the tokens stood when the batch arrived, not where they stand later
    [live],
  );
  // tokens that show up later fade in, the ones that leave fade out
  const [opened, setOpened] = useState(false);
  useEffect(() => setOpened(true), []);
  const [ghosts, setGhosts] = useState<TokenView[]>([]);
  // the numbers rising from the tokens; they stay until their own animation ends
  const [floats, setFloats] = useState<Placed[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [pulses, setPulses] = useState<(Pulse & { x: number; y: number })[]>([]);
  // the areas that ended: they fade out before they go
  const [oldZones, setOldZones] = useState<ZoneView[]>([]);
  const lastZones = useRef(battle.zones);
  useLayoutEffect(() => {
    const before = lastZones.current ?? [];
    lastZones.current = battle.zones;
    const gone = animate ? before.filter((p) => !(battle.zones ?? []).some((z) => z.id === p.id)) : [];
    if (gone.length) setOldZones((list) => [...list.filter((x) => !gone.some((y) => y.id === x.id)), ...gone]);
  }, [battle.zones, animate]);
  const lastTokens = useRef(tokens);
  const shown = useRef(0);
  useLayoutEffect(() => {
    const before = lastTokens.current;
    lastTokens.current = tokens;
    const gone = animate ? before.filter((p) => !tokens.some((t) => t.id === p.id)) : [];
    if (gone.length) setGhosts((g) => [...g.filter((x) => !gone.some((y) => y.id === x.id)), ...gone]);
    if (!live || live.n === shown.current) return;
    shown.current = live.n;
    const where = (id: string) => {
      const t = tokens.find((x) => x.id === id) ?? before.find((x) => x.id === id);
      return t ? hexToPixel(t.q, t.r, SIZE) : null;
    };
    const placed = timeline.hits.flatMap((h) => {
      const at = where(h.id);
      return at ? [{ ...h, ...at }] : [];
    });
    if (placed.length) setFloats((list) => [...list, ...placed]);
    const flying = timeline.strikes.flatMap((s, nth) => {
      const from = where(s.id);
      const to = where(s.targetId);
      return s.style !== 'melee' && from && to ? [{ ...s, from, to, nth }] : [];
    });
    // an area aimed at a point: one bolt flies there before it goes off
    for (const [nth, b] of timeline.bursts.entries()) {
      if (!b.flight) continue;
      flying.push({
        type: 'strike',
        id: '',
        targetId: '',
        style: 'magic',
        result: 'hit',
        ...(b.damageType ? { damageType: b.damageType } : {}),
        key: `${b.key}-f${nth}`,
        delay: 0,
        land: FLIGHT_MS,
        from: hexToPixel(b.flight.from.q, b.flight.from.r, SIZE),
        to: hexToPixel(b.flight.to.q, b.flight.to.r, SIZE),
        nth: 1, // straight, not bent aside
      });
    }
    if (flying.length) setShots((list) => [...list, ...flying]);
    if (timeline.bursts.length) setBursts((list) => [...list, ...timeline.bursts]);
    const rings = timeline.pulses.flatMap((p) => {
      const at = where(p.id);
      return at ? [{ ...p, ...at }] : [];
    });
    if (rings.length) setPulses((list) => [...list, ...rings]);
  }, [tokens, animate, live, timeline]);
  /** The jump of a token that just attacked in melee. */
  const lungeOf = (t: TokenView) => {
    const s = timeline.strikes.find((x) => x.id === t.id && x.style === 'melee');
    const target = s && tokens.find((x) => x.id === s.targetId);
    return s && target ? { key: s.key, delay: s.delay, from: hexToPixel(t.q, t.r, SIZE), to: hexToPixel(target.q, target.r, SIZE) } : undefined;
  };
  // the terrain arrives as text rows; parse it only when the text really changed (every server message is a fresh object)
  const terrainKey = battle.terrainRows.join('\n');
  const terrain = useMemo(() => parseTerrainRows(terrainKey ? terrainKey.split('\n') : [], cols, rows), [terrainKey, cols, rows]);
  const ruleset = getRuleset(rulesetId);
  const feet = battle.feetPerHex ?? ruleset.hexFeet; // the map's own scale wins over the ruleset's
  const pic = pictureBox(cols, rows, battle.background?.frame);
  // flat-top hexes: the cells, the tokens and all that is drawn on the map stay in the grid's geometry and are turned together. The view
  // (and so `box`, and where the pointer is on the screen) is of the map as the screen shows it.
  const turned = !!battle.background?.frame?.turned;
  const upright = turned ? UPRIGHT : undefined;
  const { cells, box: gridRect } = useCells(cols, rows);
  const box = useMemo(() => rectOnScreen(gridRect, turned), [gridRect, turned]);
  const points = useMemo(() => new Map(cells.map((c) => [c.key, c.points])), [cells]);
  // The view is measured in "the whole map fits", so a big map has to be allowed much further in: up to where about five columns
  // or three and a half rows fill it, the same closeness on every map (a small one still zooms four times).
  const maxZoom = Math.max(4, cols / 5, rows / 3.5);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  // The view (pan and zoom) is not a state: a movement changes it in every frame, and no frame of it renders this (big) component.
  // The ground and the fog are painted at it, and the two drawings over them get it as their transform.
  const viewRef = useRef<View>({ tx: 0, ty: 0, k: 1 });
  const underRef = useRef<SVGGElement>(null);
  const groundRef = useRef<HTMLDivElement>(null);
  const layer = useRef<CellLayer | null>(null);
  /** The view a wheel zoom is on its way to, the time of its last frame and its speed then. */
  const zoom = useRef<{ to: View; last: number; speed: number } | null>(null);
  const frame = useRef(0);
  /** What the screen shows of the map now. */
  const seenNow = (): MapRect | null => {
    const svg = svgRef.current;
    return svg && visibleRect(viewRef.current, box, svg.clientWidth, svg.clientHeight);
  };
  /** Show the map at the view, and tell the minimap. */
  const show = (still = false) => {
    const transform = transformOf(viewRef.current, turned);
    gRef.current?.setAttribute('transform', transform);
    underRef.current?.setAttribute('transform', transform);
    layer.current?.paint(viewRef.current, still);
    publishView(seenNow());
  };
  const stopMoving = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    zoom.current = null;
  };
  const setView = (v: View) => {
    stopMoving();
    viewRef.current = v;
    show(true);
  };

  // the colours come from the look's style sheets: read when the look changes, a picture comes under the map, or the DM starts painting
  const paintingTerrain = paintBrush !== null;
  const [inks, setInks] = useState<Inks | null>(null);
  useLayoutEffect(() => {
    const read = () => svgRef.current && setInks(readInks(svgRef.current));
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, [imageUrl, isDm, paintingTerrain]);
  // the picture comes under the map when it can be drawn at once (until then the old one stays)
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!imageUrl) return;
    let gone = false;
    const image = new Image();
    image.src = imageUrl;
    image.decode().then(
      () => !gone && setPicture(imageUrl),
      () => undefined, // no picture: the grid alone
    );
    return () => {
      gone = true;
    };
  }, [imageUrl]);
  const url = imageUrl ? picture : null;
  const opacity = battle.background?.opacity ?? 1;

  useLayoutEffect(() => {
    const ground = new CellLayer(groundRef.current!, box, cells.length, turned);
    layer.current = ground;
    return () => ground.destroy();
  }, [cells, box, turned]);
  const groundBlocks = useMemo(() => sortCells(cells, (c) => terrain[c.key] ?? 'floor', 'seg', SIZE), [cells, terrain]);
  // Keyed by the fog's TEXT: every server message brings a new object, the picture only changes when the text does.
  const fogKey = battle.fog ? battle.fog.rows.join('\n') : null;
  const fogBlocks = useMemo(() => {
    if (fogKey === null) return [];
    const rowsText = fogKey.split('\n');
    return sortCells(
      cells,
      (c) => {
        const state = rowsText[c.row]?.[c.col] ?? '0';
        return state === '2' ? null : state === '1' ? 'fog-seen' : 'fog-hidden';
      },
      'fseg',
      SIZE + 1,
    );
  }, [fogKey, cells]);
  // The dark lies in that same drawing. A player's remembered cells have the fog's veil already.
  const lightKey = battle.light ? battle.light.join('\n') : null;
  const darkBlocks = useMemo(() => {
    if (lightKey === null) return [];
    const lightText = lightKey.split('\n');
    const seen = isDm || fogKey === null ? null : fogKey.split('\n');
    return sortCells(
      cells,
      (c) => {
        const light = lightText[c.row]?.[c.col] ?? '0';
        return light >= '4' || (seen && seen[c.row]?.[c.col] !== '2') ? null : `dark-${light}`;
      },
      'fseg',
      SIZE + 1,
    );
  }, [lightKey, fogKey, isDm, cells]);
  const { ambient } = battle;
  const veil = useMemo(() => {
    const at = { x: pic.minX * SIZE - 1, y: pic.minY * SIZE - 1, w: pic.width * SIZE + 2, h: pic.height * SIZE + 2 };
    // the picture goes on beyond the cells: no lamp shines there and nobody explores it
    const covers = beyondInks(ambient, fogKey !== null, isDm);
    const beyond = url && covers.length ? [{ ...at, id: 'beyond', parts: new Map(covers.map((ink) => [ink, aroundGrid(cols, rows, SIZE, at)])) }] : [];
    return [...darkBlocks, ...fogBlocks, ...beyond];
  }, [darkBlocks, fogBlocks, url, isDm, fogKey, ambient, cols, rows, pic.minX, pic.minY, pic.width, pic.height]);
  // What the player does not know is hidden by the fog, and that is drawn in one with the ground: so what lies on the ground (over it) is
  // left out there, else it would show on the black.
  const [unknown, remembered] = useMemo(() => {
    if (isDm || fogKey === null) return [null, null];
    const rowsText = fogKey.split('\n');
    const now = (state: string) => new Set(cells.filter((c) => (rowsText[c.row]?.[c.col] ?? '0') === state).map((c) => c.key));
    return [now('0'), now('1')];
  }, [isDm, fogKey, cells]);
  const known = (c: { q: number; r: number }) => !unknown?.has(hexKey(c.q, c.r));
  const knownPart = (z: ZoneView): ZoneView => (unknown ? { ...z, cells: z.cells.filter(known) } : z);
  useLayoutEffect(() => {
    if (!inks) return;
    const at = { x: pic.minX * SIZE, y: pic.minY * SIZE, w: pic.width * SIZE, h: pic.height * SIZE };
    layer.current!.set(groundBlocks, inks, url ? { url, at, opacity } : null, veil);
    show(!zoom.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pic` is a new object each time, its numbers are what count
  }, [groundBlocks, inks, url, opacity, veil, pic.minX, pic.minY, pic.width, pic.height]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => show(!zoom.current));
    ro.observe(svg);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show reads refs and the size of the map
  }, [box]);
  // The view means a part of this map: on another one it may be far from anything. So a new place opens anew: for a player also when only
  // the picture is another, and when their hero gets there. A player's hero must be seen at once, even on a big map.
  const hero = isDm ? null : tokens.find((t) => t.id === heroId);
  const placeId = isDm ? null : (battle.background?.mapId ?? null);
  const openedAt = useRef<{ box: MapRect; placeId: string | null; heroId?: string } | null>(null);
  useLayoutEffect(() => {
    const was = openedAt.current;
    const same = was?.box === box && was.placeId === placeId;
    openedAt.current = { box, placeId, heroId: hero?.id ?? (same ? was.heroId : undefined) };
    if (same && openedAt.current.heroId === was.heroId) return; // (a fallen hero does not move the map)
    const svg = svgRef.current!;
    setView(openingView(box, svg.clientWidth, svg.clientHeight, hero ? onScreen(hexToPixel(hero.q, hero.r, SIZE), turned) : null, maxZoom));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for a place: where the hero stood when it opened
  }, [box, placeId, hero?.id]);
  useEffect(
    () =>
      offerMover((gridX, gridY, gently) => {
        const { x, y } = onScreen({ x: gridX, y: gridY }, turned);
        const svg = svgRef.current!;
        if (!gently) return setView(centredOn(viewRef.current, box, x, y));
        const to = broughtInto(viewRef.current, box, svg.clientWidth, svg.clientHeight, { x, y }, maxZoom);
        if (to !== viewRef.current) setView(to);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setView reads refs and the size of the map
    [box, maxZoom, turned],
  );
  useEffect(() => stopMoving, []);
  // A pan's frame: the newest pointer position is shown once per animation frame.
  const panTo = (v: View) => {
    viewRef.current = v;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      show();
    });
  };
  // A zoom's frame: a wheel gives only a few steps a second, so the map glides from one to the next.
  const zoomFrame = (now: number) => {
    const z = zoom.current;
    if (!z) return;
    const { view, speed } = glide(viewRef.current, z.to, now - z.last, z.speed);
    if (view === z.to) return setView(view);
    z.last = now;
    z.speed = speed;
    viewRef.current = view;
    show();
    frame.current = requestAnimationFrame(zoomFrame);
  };
  const [hover, setHover] = useState<Hex | null>(null);
  const [pending, setPending] = useState<Map<string, Terrain>>(new Map());
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean; mode: 'pan' | 'paint' | 'furniture' } | null>(null);
  // a piece of furniture being dragged: where it would go, and where on it the pointer took hold
  const [carried, setCarried] = useState<Furniture | null>(null);
  const grip = useRef({ dx: 0, dy: 0 });
  useEffect(() => {
    if (drag.current?.mode !== 'furniture') setCarried(null); // the server has answered (what others do meanwhile does not end a drag)
  }, [battle.furniture]);
  const arranging = !!furnishing && !paintBrush && !onPickCell;

  const selected = tokens.find((t) => t.id === selectedId) ?? null;
  const aim = useAim(); // an area spell is being aimed: the template follows the pointer, a click locks it
  const aimCaster = aim ? (tokens.find((t) => t.id === aim.casterId) ?? null) : null;
  const canControl = (t: TokenView) => isDm || (t.kind === 'pc' && t.ownerId === playerId);

  // Server confirmed the painting -> drop the local preview.
  useEffect(() => {
    setPending(new Map());
  }, [terrain]);

  // Wheel zoom (needs a non-passive listener to prevent page scroll).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (drag.current?.moved && drag.current.mode === 'pan') return; // one movement at a time
      const at = shownPoint(e);
      if (!at) return;
      const step = maxZoom > 8 ? 1.2 : 1.12; // a big map has a longer way to go
      // a notch of a wheel is one step, the fine movements of a touchpad are parts of one
      const notches = Math.max(-1, Math.min(1, (e.deltaMode ? e.deltaY * 33 : e.deltaY) / 100));
      const from = zoom.current?.to ?? viewRef.current;
      const k = Math.min(maxZoom, Math.max(0.35, from.k * step ** -notches));
      const to = zoomedAt(viewRef.current, k, at.x, at.y);
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setView(to);
      const running = zoom.current;
      zoom.current = { to, last: running?.last ?? performance.now(), speed: running?.speed ?? 0 };
      if (!running) frame.current = requestAnimationFrame(zoomFrame);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads refs and the size of the map
  }, [maxZoom, box]);

  /** The pointer's place on the grid, in map units. */
  const pointFromEvent = (e: { clientX: number; clientY: number }) => {
    const p = shownPoint(e);
    return p && offScreen(p, turned);
  };
  /** The same on the map as the screen shows it. */
  const shownPoint = (e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const holder = svgRef.current?.parentElement?.getBoundingClientRect();
    const seen = seenNow();
    if (!holder?.width || !seen) return null;
    return { x: seen.x + ((e.clientX - holder.left) / holder.width) * seen.w, y: seen.y + ((e.clientY - holder.top) / holder.height) * seen.h };
  };
  const hexFromEvent = (e: { clientX: number; clientY: number }): Hex | null => {
    const p = pointFromEvent(e);
    if (!p) return null;
    const h = pixelToHex(p.x, p.y, SIZE);
    return inBounds(cols, rows, h.q, h.r) ? h : null;
  };

  const paintAt = (h: Hex | null) => {
    if (!h || !paintBrush) return;
    setPending((prev) => {
      const key = hexKey(h.q, h.r);
      if (prev.get(key) === paintBrush) return prev;
      const next = new Map(prev);
      next.set(key, paintBrush);
      return next;
    });
  };

  // a line / rectangle being dragged: where it started
  const anchor = useRef<Hex | null>(null);
  /** The cells a shape covers from the anchor to `h`, as a pending paint. */
  const shapePending = (a: Hex, h: Hex): Map<string, Terrain> => {
    const cells = brushShape === 'line' ? lineCells(a, h, cols, rows) : rectCells(a, h, cols, rows);
    return new Map(cells.map((c) => [hexKey(c.q, c.r), paintBrush!]));
  };
  const commit = (cells: Map<string, Terrain>) => {
    const list = [...cells].map(([key, terrain]) => {
      const [q, r] = key.split(',').map(Number);
      return { q, r, terrain };
    });
    for (let i = 0; i < list.length; i += 6000) onPaint(list.slice(i, i + 6000)); // the server takes at most 8000 cells in one message
  };

  // T targets what the pointer is over, wherever the focus is (but not while typing, nor behind a window)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
      if (e.key === 'Escape') return onPickTarget?.('off');
      if (e.key.toLowerCase() !== 't') return;
      const tok = hover && atCell(tokens, hover);
      if (tok) onTarget?.(tok.id);
      else onPickTarget?.('toggle');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [hover, tokens, onTarget, onPickTarget]);

  const onPointerDown = (e: React.PointerEvent) => {
    svgRef.current?.setPointerCapture(e.pointerId);
    if (zoom.current) stopMoving(); // a press takes hold of the map where it is
    const painting = paintBrush !== null && e.button === 0;
    drag.current = { x: e.clientX, y: e.clientY, tx: viewRef.current.tx, ty: viewRef.current.ty, moved: false, mode: painting ? 'paint' : 'pan' };
    if (arranging && !aim && !furnishing!.place && e.button === 0) {
      const p = pointFromEvent(e);
      const piece = p && pieceAt(battle.furniture, p.x, p.y, SIZE);
      if (p && piece) {
        const at = pieceCentre(piece, SIZE);
        grip.current = { dx: at.x - p.x, dy: at.y - p.y };
        drag.current.mode = 'furniture';
        setCarried(piece);
        furnishing!.onSelect(piece.id);
      }
      return;
    }
    if (painting) {
      const h = hexFromEvent(e);
      if (brushShape === 'free') paintAt(h);
      else if (brushShape === 'fill') {
        if (h) setPending(new Map(fillCells(h, cols, rows, (q, r) => terrainAt(terrain, q, r)).map((c) => [hexKey(c.q, c.r), paintBrush!])));
      } else {
        anchor.current = h;
        if (h) setPending(shapePending(h, h));
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    // while the map is being dragged, the pointer stays on the same spot of the map: no hover to follow
    if (d?.mode === 'pan' && d.moved) return panMove(d, e);
    const h = hexFromEvent(e);
    setHover((prev) => (prev && h && prev.q === h.q && prev.r === h.r ? prev : h));
    if (!d) return;
    if (d.mode === 'paint') {
      if (brushShape === 'free') paintAt(h);
      else if ((brushShape === 'line' || brushShape === 'rect') && anchor.current && h) setPending(shapePending(anchor.current, h));
      d.moved = true;
      return;
    }
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    if (d.mode === 'furniture') {
      const p = pointFromEvent(e);
      const to = p && pixelToHex(p.x + grip.current.dx, p.y + grip.current.dy, SIZE);
      if (to && inBounds(cols, rows, to.q, to.r)) setCarried((c) => (c && (c.q !== to.q || c.r !== to.r) ? { ...c, q: to.q, r: to.r } : c));
      return;
    }
    setHover(null);
    panMove(d, e);
  };
  const panMove = (d: NonNullable<typeof drag.current>, e: { clientX: number; clientY: number }) => {
    const seen = seenNow();
    const scale = seen ? svgRef.current!.clientWidth / (seen.w * viewRef.current.k) : 1;
    panTo({ ...viewRef.current, tx: d.tx + (e.clientX - d.x) / scale, ty: d.ty + (e.clientY - d.y) / scale });
  };

  /** A point-origin template can only be put within the spell's range. */
  const aimInRange = (h: Hex): boolean =>
    !aim || !aimCaster || aim.area.origin === 'self' || aim.rangeFt === null || distance({ q: aimCaster.q, r: aimCaster.r }, h) * feet <= aim.rangeFt;

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === 'pan' && d.moved) {
      setView(viewRef.current);
    }
    if (d.mode === 'paint') {
      anchor.current = null;
      if (pending.size) {
        commit(pending);
        if (brushShape !== 'free') window.setTimeout(() => setPending(new Map()), 700); // a shape that changes nothing leaves no terrain update to clear the preview
      }
      return;
    }
    if (d.mode === 'furniture') {
      const from = battle.furniture.find((f) => f.id === carried?.id);
      if (!carried || !from || (from.q === carried.q && from.r === carried.r)) return setCarried(null);
      furnishing?.onMove(carried.id, carried.q, carried.r);
      window.setTimeout(() => setCarried(null), 1500); // a refused move sends no new state
      return;
    }
    // only the left button selects, moves and aims: the right one targets (onContextMenu)
    if (d.moved || e.button !== 0) return;
    const h = hexFromEvent(e);
    if (aim && aimCaster) {
      // aiming: the click chooses the point / direction (never selects or moves)
      if (h && aimInRange(h)) lockAim(h);
      return;
    }
    if (onPickCell && h) return onPickCell(h.q, h.r);
    if (arranging) {
      if (furnishing!.place && h) furnishing!.onPlace(h.q, h.r);
      else furnishing!.onSelect(null);
      return;
    }
    if (!h) return onSelect(null);
    const tok = atCell(tokens, h);
    // a second click takes the DM's selection back; a player's own hero stays selected (it is selected by itself, the first click must not drop it)
    if (tok) return onSelect(tok.id === selectedId && isDm ? null : tok.id);
    if (selected && canControl(selected)) onMove(selected.id, h.q, h.r);
    else onSelect(null);
  };

  // Movement preview for the selected token (what the server will allow on a player's turn).
  const controlsSelected = !!selected && canControl(selected);
  const reach = useMemo(() => {
    if (!selected || !controlsSelected) return null;
    const isTurn = combat.active && combat.turnTokenId === selected.id;
    const budget = Math.floor((speedOf(selected) * (1 + (combat.active ? (selected.dashes ?? 0) : 0))) / feet) - (combat.active ? selected.movementUsed : 0);
    if (combat.active && !isTurn && !isDm) return null;
    // a spell area that is difficult terrain for this token (Spirit Guardians, Insect Plague ...): a step in it costs double, like on the server
    const slow = new Set(
      (battle.zones ?? []).filter((z) => z.difficult && !z.spares?.includes(selected.id)).flatMap((z) => z.cells.map((c) => hexKey(c.q, c.r))),
    );
    const ground = groundCost({ terrain, furniture: battle.furniture, walls: battle.walls });
    return reachable({ q: selected.q, r: selected.r }, Math.max(0, budget), {
      inBounds: (q, r) => inBounds(cols, rows, q, r),
      cost: (q, r, from) => {
        const c = ground(q, r, from);
        if (c === null) return null;
        const occ = tokens.find((t) => t.q === q && t.r === r && t.id !== selected.id);
        return occ && occ.kind !== selected.kind ? null : zoneStepCost(c, slow.has(hexKey(q, r)));
      },
    });
  }, [selected, controlsSelected, combat, feet, isDm, terrain, tokens, cols, rows, battle.zones, battle.furniture, battle.walls]);

  // a narrower field of view than 360: the heroes look somewhere, and an arrow on each token shows where
  const showFacing = !!battle.fog && battle.fog.arc < 360;

  // the template of an area spell: the cells it covers at the locked cell (or under the pointer)
  const aimAt = aim ? (aim.locked ?? hover) : null;
  const aimOut = !!(aim && aimAt && !aimInRange(aimAt));
  const aimArea = aim?.area;
  const [casterQ, casterR, atQ, atR] = [aimCaster?.q, aimCaster?.r, aimAt?.q, aimAt?.r];
  const aimCells = useMemo(() => {
    if (!aimArea || casterQ === undefined || casterR === undefined || atQ === undefined || atR === undefined) return null;
    return areaCells(aimArea, { q: casterQ, r: casterR }, { q: atQ, r: atR }, feet, areaBounds(terrain, cols, rows, battle.walls));
  }, [aimArea, casterQ, casterR, atQ, atR, feet, cols, rows, terrain, battle.walls]);
  const aimKeys = useMemo(() => new Set((aimCells ?? []).map((h) => hexKey(h.q, h.r))), [aimCells]);

  const occupied = useMemo(() => new Set(tokens.map((t) => hexKey(t.q, t.r))), [tokens]);
  const paintPreview = paintBrush !== null ? pending : null;

  const pictureOf = (f: { image?: string }) => (f.image && roomCode ? furnitureImageUrl(roomCode, f.image, imageKey ?? '') : undefined);
  const ghost = arranging && furnishing!.place ? draftOf(furnishing!.place) : null;

  const dist = selected && hover ? distance(selected, hover) : null;

  return (
    <div className="map-wrap">
      <div ref={groundRef} className="map-cells" />
      {/* what lies on the ground */}
      <svg className={`map-under ${animate ? 'anim' : ''}`} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}>
        <g ref={underRef} transform={transformOf(viewRef.current, turned)}>
          {paintPreview &&
            [...paintPreview].map(([key, t]) => <polygon key={key} points={points.get(key)} fill={TERRAINS[t].color} className={`hex preview t-${t}`} />)}

          {battle.furniture.length > 0 && (
            <g pointerEvents="none">
              {battle.furniture.map((f) => {
                if (f.kind === 'glow' && !arranging) return null; // the DM's mark of an unseen light: only while arranging
                const at = carried?.id === f.id ? carried : f;
                const piece = (
                  <FurniturePiece
                    key={f.id}
                    kind={f.kind}
                    url={pictureOf(f)}
                    q={at.q}
                    r={at.r}
                    dx={at.q === f.q && at.r === f.r ? f.dx : 0}
                    rot={turned ? f.rot - 90 : f.rot}
                    size={f.size}
                    out={f.out}
                    cell={SIZE}
                    selected={arranging && furnishing!.selectedId === f.id}
                  />
                );
                // where nobody looks now it is as dim as the ground there
                return remembered?.has(hexKey(f.q, f.r)) ? (
                  <g key={f.id} opacity={0.45}>
                    {piece}
                  </g>
                ) : (
                  piece
                );
              })}
            </g>
          )}
          {ghost && hover && (
            <g pointerEvents="none">
              <FurniturePiece
                kind={ghost.kind}
                url={pictureOf(ghost)}
                q={hover.q}
                r={hover.r}
                rot={turned ? ghost.rot - 90 : ghost.rot}
                size={ghost.size}
                cell={SIZE}
                ghost
              />
            </g>
          )}

          {reach &&
            [...reach.keys()]
              .filter((key) => !occupied.has(key) && !unknown?.has(key))
              .map((key) => <polygon key={key} points={points.get(key)} className="hex reach" pointerEvents="none" />)}

          <g pointerEvents="none" className="zones">
            {(battle.zones ?? []).map((z) => (
              <ZoneShape
                key={z.id}
                zone={knownPart(z)}
                points={points}
                size={SIZE}
                motion={live && z.follows && timeline.moves.has(z.follows) ? { n: live.n, ...timeline.moves.get(z.follows)! } : undefined}
              />
            ))}
            {animate &&
              oldZones
                .filter((o) => !(battle.zones ?? []).some((z) => z.id === o.id))
                .map((o) => (
                  <ZoneShape
                    key={`gone-${o.id}`}
                    zone={knownPart(o)}
                    points={points}
                    size={SIZE}
                    onGone={() => setOldZones((list) => list.filter((x) => x.id !== o.id))}
                  />
                ))}
          </g>
          {animate && (
            <g pointerEvents="none">
              {bursts.map((b) => (
                <Bursting key={b.key} burst={b} points={points} onDone={() => setBursts((list) => list.filter((x) => x.key !== b.key))} />
              ))}
            </g>
          )}

          {aim && aimCells && !aimOut && (
            <g pointerEvents="none" className={`area-template ${aim.locked ? 'locked' : ''}`}>
              {aimCells.filter(known).map((c) => (
                <polygon key={hexKey(c.q, c.r)} points={points.get(hexKey(c.q, c.r))} className="hex area" />
              ))}
              {aim.area.origin === 'point' && aimAt && known(aimAt) && <polygon points={hoverPoints(aimAt)} className="hex area-aim" />}
            </g>
          )}
          {aim && aimOut && aimAt && <polygon points={hoverPoints(aimAt)} className="hex area-out" pointerEvents="none" />}

          {hover && !aim && known(hover) && <polygon points={hoverPoints(hover)} className="hex hover" pointerEvents="none" />}

          {battle.passages.map((p) => (
            <g key={p.id} pointerEvents="none" className={`passage-mark ${p.secret ? 'secret' : ''}`}>
              <polygon points={hoverPoints(p)} className="hex" />
              <g transform={placed(p, upright)}>
                <text y={8} textAnchor="middle" fontSize={24}>
                  {PASSAGE_KINDS[p.kind].icon}
                </text>
                <text y={SIZE + 12} textAnchor="middle" className="passage-name">
                  {p.name}
                </text>
              </g>
            </g>
          ))}

          {battle.entrance && known(battle.entrance) && (
            <g pointerEvents="none" className="entrance-mark">
              <polygon points={hoverPoints(battle.entrance)} className="hex entrance" />
              <g transform={placed(battle.entrance, upright)}>
                <text y={7} textAnchor="middle" fontSize={22}>
                  📍
                </text>
              </g>
            </g>
          )}
        </g>
      </svg>
      <svg
        ref={svgRef}
        className={`map ${paintBrush ? 'painting' : ''} ${onPickCell || pickingTarget ? 'picking' : ''} ${imageUrl ? 'has-bg' : ''} ${aim ? 'aiming' : ''} ${arranging ? `furnishing ${furnishing!.place ? 'placing' : ''}` : ''} ${animate ? 'anim' : ''}`}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          if (drag.current?.mode === 'pan' && drag.current.moved) setView(viewRef.current);
          drag.current = null;
          setCarried(null);
        }}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => {
          const h = !aim && !paintBrush && !onPickCell && !arranging ? hexFromEvent(e) : null;
          const tok = h && atCell(tokens, h);
          if (tok && onOpen) {
            onSelect(tok.id);
            onOpen(tok.id);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (aim?.locked) return lockAim(null); // a right click takes the template back
          // a long touch ends with a lifted finger: that is no click any more
          if (drag.current?.mode === 'pan') {
            if (drag.current.moved) setView(viewRef.current);
            drag.current = null;
          }
          const h = hexFromEvent(e);
          if (!h) return;
          const tok = !aim && !paintBrush && !onPickCell && atCell(tokens, h);
          if (tok && onTarget) return onTarget(tok.id);
          if (!isDoor(terrainAt(terrain, h.q, h.r))) return;
          const lockedWithLock = terrainAt(terrain, h.q, h.r) === 'lockeddoor' && !!battle.locks?.[`${h.q},${h.r}`];
          if (onDoorMenu && ((isDm && e.altKey) || (!isDm && lockedWithLock))) onDoorMenu(h.q, h.r);
          else if (onToggleDoor) onToggleDoor(h.q, h.r, e.shiftKey);
        }}
      >
        <defs>
          {/* what the ground and the fog take their colours from: the style sheets speak of these */}
          {terrainInks.map((t) => (
            <path key={t} data-ink={t} fill={TERRAINS[t].color} className={`hex t-${t}`} />
          ))}
          <path data-ink="bottom" className="map-bottom" />
          <g className={`fog ${isDm ? 'fog-dm' : ''}`}>
            {[0, 1, 2, 3].map((n) => (
              <path key={n} data-ink={`dark-${n}`} className={`dark-${n}`} />
            ))}
            <path data-ink="fog-seen" className="fog-seen" />
            <path data-ink="fog-hidden" className="fog-hidden" />
          </g>
        </defs>
        <g ref={gRef} transform={transformOf(viewRef.current, turned)}>
          {battle.chests.map((c) => {
            return (
              <g
                key={c.id}
                transform={placed(c, upright)}
                pointerEvents="none"
                className={`chest-mark ${c.opened ? 'opened' : ''}`}
                opacity={c.revealed === false ? 0.7 : 1}
              >
                <ChestShape x={0} y={0} size={SIZE * 1.7} open={c.opened} />
              </g>
            );
          })}

          {/* the illusion of Invoke Duplicity: a faint double of its cleric */}
          {tokens.map((t) => {
            if (!t.duplicate) return null;
            return (
              <g key={`dup-${t.id}`} transform={placed(t.duplicate, upright)} pointerEvents="none" className="duplicate-mark" opacity={0.75}>
                <title>{`${t.name} illúziója`}</title>
                <circle r={SIZE * 0.6} fill={t.color} fillOpacity={0.3} stroke={t.color} strokeWidth={2} strokeDasharray="5 4" />
                <text y={7} textAnchor="middle" fontSize={20}>
                  🎭
                </text>
              </g>
            );
          })}

          {tokens.map((t) => (
            <TokenGlyph
              key={t.id}
              t={t}
              turned={turned}
              selected={t.id === selectedId}
              target={t.id === targetId}
              imageKey={imageKey}
              combat={combat.active}
              turn={combat.active && combat.turnTokenId === t.id}
              conditions={ruleset.conditions}
              facing={showFacing && t.kind === 'pc' ? (t.facing ?? 0) : null}
              motion={live && timeline.moves.has(t.id) ? { n: live.n, ...timeline.moves.get(t.id)! } : undefined}
              hit={timeline.hits.find((h) => h.id === t.id && h.kind === 'damage')}
              lunge={lungeOf(t)}
              animate={animate}
              enter={animate && opened}
            />
          ))}

          {ghosts
            .filter((g) => !tokens.some((t) => t.id === g.id))
            .map((g) => (
              <TokenGlyph
                key={`gone-${g.id}`}
                t={g}
                turned={turned}
                selected={false}
                target={false}
                imageKey={imageKey}
                combat={false}
                turn={false}
                conditions={ruleset.conditions}
                facing={null}
                onGone={() => setGhosts((list) => list.filter((x) => x.id !== g.id))}
              />
            ))}

          {aim &&
            aimCells &&
            !aimOut &&
            tokens
              .filter((t) => !t.dead && aimKeys.has(hexKey(t.q, t.r)))
              .map((t) => {
                const p = hexToPixel(t.q, t.r, SIZE);
                return <circle key={t.id} cx={p.x} cy={p.y} r={SIZE * 0.88} className="area-hit" pointerEvents="none" />;
              })}

          {animate && (
            <g pointerEvents="none">
              {pulses.map((p) => (
                <Pulsing key={p.key} pulse={p} x={p.x} y={p.y} size={SIZE} onDone={() => setPulses((list) => list.filter((x) => x.key !== p.key))} />
              ))}
              {shots.map((shot) => (
                <Flying key={shot.key} shot={shot} size={SIZE} onDone={() => setShots((list) => list.filter((x) => x.key !== shot.key))} />
              ))}
              {floats.map((f) => (
                <Rising key={f.key} float={f} size={SIZE} upright={upright} onDone={() => setFloats((list) => list.filter((x) => x.key !== f.key))} />
              ))}
            </g>
          )}
          {send && <ThinWalls battle={battle} isDm={isDm} size={SIZE} send={send} />}
        </g>
      </svg>

      <div className="map-hud">
        {combat.active && <span className="chip">{combat.round}. kör</span>}
        {battle.fog && (
          <span className="chip" title="Köd: a játékosok csak azt látják, amit a kalandozóik látnak, és emlékeznek a már felfedezettre.">
            🌫 köd
          </span>
        )}
        {battle.ambient && (
          <span
            className="chip"
            title="A tüzek és lámpák világítanak. Sötétben a játékosok csak azt látják, ami meg van világítva, vagy amit egy kalandozó sötétlátása elér."
          >
            🌙 {AMBIENTS[battle.ambient].toLowerCase()}
          </span>
        )}
        {dist !== null && (
          <span className="chip">
            {dist} mező · {dist * feet} láb
          </span>
        )}
        {hud}
        <button className="chip btn-mini" onClick={() => setView({ tx: 0, ty: 0, k: 1 })} title="Nézet visszaállítása">
          ⌖
        </button>
        <button
          className={`chip btn-mini anim-toggle ${animate ? '' : 'off'}`}
          aria-pressed={animate}
          onClick={() => {
            setSince(fx?.n ?? 0);
            setFloats([]);
            setShots([]);
            setGhosts([]);
            toggleAnimate();
          }}
          title={animate ? 'Animációk kikapcsolása' : 'Animációk bekapcsolása'}
        >
          ✨
        </button>
      </div>
    </div>
  );
}

/** One bloody claw scratch (three parallel slashes with a drip), the mark of a failed death save. */
function Claw({ x, R, fresh, delay }: { x: number; R: number; fresh: boolean; delay: number }) {
  return (
    <g transform={`translate(${x} 0) rotate(-22)`} className={`claw${fresh ? ' fresh' : ''}`}>
      {[-5, 0, 5].map((dx, i) => (
        <path
          key={dx}
          d={`M${dx} ${-R * 0.95} Q${dx + 4} ${-R * 0.1} ${dx - 1} ${R * 0.95}`}
          strokeWidth={i === 1 ? 2.6 : 1.8}
          pathLength={1}
          style={{ animationDelay: `${delay + i * 70}ms` }}
        />
      ))}
      <circle cx="-6" cy={R * 0.95 + 3} r="1.6" className="drip" />
    </g>
  );
}

function TokenGlyph({
  t,
  turned,
  selected,
  target,
  imageKey,
  turn,
  combat,
  conditions,
  facing,
  motion,
  hit,
  lunge,
  animate,
  enter,
  onGone,
}: {
  t: TokenView;
  /** The map is turned (flat-top hexes): the token is turned back. */
  turned: boolean;
  selected: boolean;
  target: boolean;
  imageKey?: string;
  turn: boolean;
  combat: boolean;
  conditions: { id: string; short: string; name: string; icon: string }[];
  /** The way the token looks (a hex direction), null = no arrow (a full field of view, or not a hero). */
  facing: number | null;
  /** The way the token just came; `n` tells one move from the next. */
  motion?: { n: number; move: MoveFx; delay: number };
  /** It was just struck: it shakes. */
  hit?: Hit;
  /** It just attacked in melee: it jumps at its target. */
  lunge?: { key: string; delay: number; from: { x: number; y: number }; to: { x: number; y: number } };
  animate?: boolean;
  /** It fades in when it shows up. */
  enter?: boolean;
  /** It has left the map: it fades out, then this is called. */
  onGone?: () => void;
}) {
  const { x, y } = hexToPixel(t.q, t.r, SIZE);
  // the animations play on an inner group: the outer one keeps the token on its cell
  const anim = useRef<SVGGElement>(null);
  const moving = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (onGone) {
      const fade = anim.current?.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(.5)' },
        ],
        { duration: 300, fill: 'forwards' },
      );
      if (fade) fade.onfinish = onGone;
    } else if (enter && !motion) {
      anim.current?.animate(
        [
          { opacity: 0, transform: 'scale(.4)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 320, easing: 'ease-out' },
      );
    }
    // only when the token shows up (or its ghost does)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the token shows up (or its ghost does)
  }, []);
  useLayoutEffect(() => {
    if (!motion || motion.move.path.length < 2) return;
    moving.current?.cancel();
    moving.current =
      anim.current?.animate(moveFrames(motion.move, SIZE, turned), {
        duration: moveDuration(motion.move),
        delay: motion.delay,
        easing: moveEasing(motion.move),
        fill: 'backwards', // it waits where it was (a push starts when the blow lands)
      }) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one walk for one move message
  }, [motion?.n]);
  useLayoutEffect(() => {
    if (lunge) anim.current?.animate(lungeFrames(lunge.from, lunge.to, SIZE), { duration: LUNGE_MS, delay: lunge.delay });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one lunge for one attack
  }, [lunge?.key]);
  useLayoutEffect(() => {
    if (hit) anim.current?.animate(hit.crit ? CRIT_SHAKE : SHAKE, { duration: 320, delay: hit.delay });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one shake for one hit
  }, [hit?.key]);
  // falling and dying, when the blow that does it lands (declared after the shake: it plays over it)
  const fallen = t.dead ? 2 : t.down ? 1 : 0;
  const stood = useRef(fallen);
  useLayoutEffect(() => {
    if (animate && fallen > stood.current) anim.current?.animate(FALL, { duration: 600, delay: hit?.delay ?? 0 });
    stood.current = fallen;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the token falls
  }, [fallen]);
  const R = SIZE * 0.68;
  const hpPct = t.hp !== undefined && t.maxHp ? Math.max(0, Math.min(1, t.hp / t.maxHp)) : null;
  const states = [
    t.wild && { id: 'wild', icon: '🐾' },
    t.dodging && { id: 'dodging', icon: '🌀' },
    t.disengaged && { id: 'disengaged', icon: '🛡' },
    t.helpedBy && { id: 'helped', icon: '🤝' },
  ].filter(Boolean) as { id: string; icon: string }[];
  const conds = [...conditions.filter((c) => t.conditions.includes(c.id)), ...states].slice(0, 6) as { id: string; icon: string }[];
  const dying = t.kind === 'pc' && !t.dead && !!t.down;
  const fails = t.deathSaves?.failures ?? 0;
  const wins = t.deathSaves?.successes ?? 0;
  const [clawsAtFirst] = useState(fails); // the marks made since the token is on screen are drawn stroke by stroke
  // the token's face: the hero's portrait, or the picture of the monster's bestiary entry
  const picture = !imageKey ? null : t.portrait ? portraitUrl(t.portrait, imageKey) : t.monsterImage ? catalogImageUrl(t.monsterImage, imageKey) : null;
  // a picture that does not load leaves the token as it is without one, not an empty cell
  const [broken, setBroken] = useState<string | null>(null);
  const face = picture === broken ? null : picture;
  return (
    <g
      transform={`translate(${x} ${y})`}
      className={`token ${t.hidden ? 'hidden-token' : ''} ${t.down ? 'down' : ''} ${t.dead ? 'dead' : ''}`}
      pointerEvents="none"
    >
      <g ref={anim}>
        <g transform={turned ? UPRIGHT : undefined}>
          {turn && <circle r={R + 6} className="ring-turn" />}
          {selected && <circle r={R + 3} className="ring-sel" />}
          {target && <circle r={R + 8} className="ring-target" />}
          {/* the way the hero looks: an arrowhead just outside the token, pointing where it faces */}
          {facing !== null && (
            <g transform={`rotate(${facingAngle(facing) + (turned ? 90 : 0)})`} className="facing-arrow">
              <title>Ebbe néz</title>
              <path d={`M${R + 11} 0 L${R + 1} -7 L${R + 4} 0 L${R + 1} 7 Z`} />
            </g>
          )}
          {/* a token with a picture has no disc and no rim of its own: the picture brings its frame, and the map shows through its clear parts */}
          {face ? <circle r={R} fill="none" /> : <circle r={R} fill={t.color} className={`body ${t.kind}`} />}
          {face && (
            <>
              <clipPath id={`face-${t.id}`}>
                <circle r={R} />
              </clipPath>
              <image
                className="face"
                href={face}
                x={-R}
                y={-R}
                width={R * 2}
                height={R * 2}
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#face-${t.id})`}
                onError={() => setBroken(picture)}
              />
            </>
          )}
          {!face && (
            <text className="tok-initials" dy=".35em" textAnchor="middle">
              {t.dead ? '' : t.down && !dying ? '✕' : initials(t.name)}
            </text>
          )}
          {t.dead && (
            <text className="tok-skull" dy=".36em" textAnchor="middle">
              ☠
            </text>
          )}
          {/* a dying hero: a claw mark for every failed death save, a pip for every success, a bandage when stable */}
          {dying &&
            !t.stable &&
            Array.from({ length: Math.min(3, fails) }, (_, k) => (
              <Claw key={k} x={(k - 1) * R * 0.55} R={R} fresh={k >= clawsAtFirst} delay={hit?.delay ?? 0} />
            ))}
          {dying && !t.stable && (
            <g transform={`translate(0 ${R + 12})`}>
              {[0, 1, 2].map((k) => (
                <circle key={k} cx={(k - 1) * 8} r="3" className={k < wins ? 'pip-win' : 'pip-empty'} />
              ))}
            </g>
          )}
          {dying && t.stable && (
            <text className="tok-stable" dy=".35em" textAnchor="middle" y={-R * 0.05}>
              🩹
            </text>
          )}
          {hpPct !== null && (
            <g transform={`translate(${-R * 0.8} ${R * 0.95})`}>
              <rect width={R * 1.6} height="4" rx="2" fill="#000a" />
              <rect className="hp-fill" width={R * 1.6 * hpPct} height="4" rx="2" fill={hpPct > 0.5 ? '#5cb85c' : hpPct > 0.25 ? '#e6a23c' : '#e0524d'} />
            </g>
          )}
          {hpPct === null && t.bloodied && !t.down && <circle r={R} className="bloodied" fill="none" />}
          {face && (
            <text className="tok-name" y={R + (dying && !t.stable ? 24 : 15)} textAnchor="middle">
              {t.name}
            </text>
          )}
          {/* the economy of the turn: action, bonus action, reaction as three dots at the right (the token whose turn it is; a spent reaction of the others) */}
          {combat && !t.dead && (turn || t.reactionUsed) && (
            <g transform={`translate(${R + 6} ${-6})`}>
              {turn && <circle cy={-6} r="2.6" className={t.actionUsed && !t.attacksLeft ? 'eco-dot used' : 'eco-dot action'} />}
              {turn && <circle cy={0} r="2.6" className={t.bonusUsed ? 'eco-dot used' : 'eco-dot bonus'} />}
              <circle cy={6} r="2.6" className={t.reactionUsed ? 'eco-dot used' : 'eco-dot reaction'} />
            </g>
          )}
          {/* the light it carries */}
          {t.carries && (
            <g transform={`translate(${-R * 0.86} ${R * 0.5})`} className="tok-light" data-carries={t.carries}>
              <circle r="7" />
              <path d={iconPath('flame')} transform="scale(.5) translate(-12 -11.5)" />
            </g>
          )}
          {/* conditions: a badge each in a row above the token, with the turns left when timed */}
          {conds.map((c, i) => {
            const left = t.conditionTurns?.[c.id];
            return (
              <g key={c.id} transform={`translate(${(i - (conds.length - 1) / 2) * 15} ${-R - 9})`}>
                <circle r="7.5" fill="#111d" stroke="#fff7" strokeWidth=".7" />
                <text className="cond-icon" dy=".36em" textAnchor="middle">
                  {c.icon}
                </text>
                {left !== undefined && (
                  <g transform="translate(5.5 5.5)">
                    <circle r="4.2" fill="#c9a227" stroke="#000" strokeWidth=".6" />
                    <text className="cond-left" dy=".36em" textAnchor="middle">
                      {left}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </g>
    </g>
  );
}
