// The isometric view of a generated map on the table. The game is played on it as on the top-down one (HexMap.tsx): what a click means comes from
// useMapPlay, what just happened from useMapFx. The scene draws the land and the creatures, an svg over it their marks and the numbers.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import {
  biomeById,
  catalogImageUrl,
  facingAngle,
  hexToPixel,
  measureBuilt,
  PASSAGE_KINDS,
  portraitUrl,
  type BattleView,
  type ClientMsg,
  type Hex,
} from '@rpg/shared';
import { lockAim } from '../aimStore';
import { loadImage } from '../BattleTools';
import { useImageKey } from '../imageKey';
import { Flying, Pulsing, Rising } from '../MapFxLayer';
import { shotColor, type FxBatch } from '../mapfx';
import { MAP_CELL } from '../mapView';
import { AnimButton, Carried, Conditions, conditionsOf, DeathSaves, Economy, HpBar, MapChips } from '../tokenMarks';
import { useMapFx } from '../useMapFx';
import { useMapPlay, type PlayProps } from '../useMapPlay';
import type { Ink } from './isoMarks';
import type { IsoScene, IsoToken, Mark } from './isoScene';
import { SIDES, type Side } from './isoPlan';
import './iso.css';

/** The corner it was last looked at from, as long as the page is open. */
let lastSide: Side = 'sw';

/** The radius the marks of a creature are drawn around, as on the top-down map. */
const R = MAP_CELL * 0.68;
/** A press that moves less than this (pixels) is a click. */
const STILL = 5;

/** The looks of marked cells come from the style sheets, as on the top-down map. */
const INKS = {
  reach: 'hex reach',
  hover: 'hex hover',
  area: 'hex area',
  'area-aim': 'hex area-aim',
  'area-out': 'hex area-out',
  entrance: 'hex entrance',
} as const;
type Inks = Record<keyof typeof INKS, Ink>;
function readInks(svg: SVGSVGElement): Inks {
  const out = {} as Inks;
  for (const el of svg.querySelectorAll<SVGPathElement>('[data-ink]')) {
    const s = getComputedStyle(el);
    const plain = (c: string): [string, number] => {
      const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(c);
      return m ? [`rgb(${m[1]}, ${m[2]}, ${m[3]})`, Number(m[4])] : c === 'none' ? ['rgb(0, 0, 0)', 0] : [c, 1];
    };
    const [fill, a] = plain(s.fill);
    const [stroke, b] = plain(s.stroke);
    out[el.dataset.ink as keyof Inks] = { fill, fillOpacity: a * Number(s.fillOpacity), stroke, strokeOpacity: b * Number(s.strokeOpacity) };
  }
  return out;
}

interface Props extends PlayProps {
  targetId: string | null;
  pickingTarget: boolean;
  /** The landscape (a biome's id). */
  land: string | undefined;
  imageUrl: string;
  heroId: string | null;
  /** What just happened on the map, to animate. */
  fx?: FxBatch;
  send: (m: ClientMsg) => void;
  /** Where the top-down map was looking (map units); null = the view opens as for a new place. */
  centre: [number, number] | null;
  /** The view goes: where it was looking (map units), null = at the whole map. */
  onView: (at: [number, number] | null) => void;
  onLeave: () => void;
}

export function IsoMap(props: Props) {
  const { battle, isDm, selectedId, targetId, pickingTarget, land, imageUrl, heroId, fx, send, centre, onView, onLeave, onPickCell } = props;
  const { ruleset, feet, hover, setHover, selected, aim, aimAt, aimOut, aimCells, aimHits, reachKeys, known, dist, showFacing, ...act } = useMapPlay(props);
  const { animate, toggleAnimate, live, timeline, floats, shots, bursts, pulses, done } = useMapFx(battle, fx);
  const { cols, rows, tokens } = battle;
  const { combat } = battle;
  const holder = useRef<HTMLDivElement>(null);
  const over = useRef<SVGSVGElement>(null);
  const [scene, setScene] = useState<IsoScene | null>(null);
  const [ready, setReady] = useState<IsoScene | null>(null); // its ground is there
  const [error, setError] = useState('');
  const [side, setSide] = useState<Side>(lastSide);
  const [roofs, setRoofs] = useState(true);
  const imageKey = useImageKey();

  const left = useRef(onView);
  useEffect(() => {
    left.current = onView;
  });
  useEffect(() => {
    let gone = false;
    let made: IsoScene | null = null;
    import('./isoScene')
      .then((m) => {
        if (gone) return;
        made = new m.IsoScene(holder.current!, () => placeOver(over.current, made));
        setScene(made);
      })
      .catch(() => !gone && setError('Ez a böngésző nem tudja megmutatni az izometrikus nézetet (nincs vagy le van tiltva a 3D rajzolás, a WebGL).'));
    return () => {
      gone = true;
      if (made) left.current(made.centre);
      made?.dispose();
      setScene(null);
      setReady(null);
    };
  }, []);

  // the picture's file, without the key of its address: that changes from time to time, the picture does not
  const file = `${battle.background?.mapId}/${battle.backgroundImage}`;
  const now = useRef({ imageUrl, centre, hero: tokens.find((t) => t.id === heroId) });
  useEffect(() => {
    now.current = { imageUrl, centre: now.current.centre, hero: tokens.find((t) => t.id === heroId) };
  });
  useEffect(() => {
    if (!scene) return;
    let gone = false;
    const { hero } = now.current;
    const at = now.current.centre?.map((v) => v / MAP_CELL) ?? (hero ? ((p) => [p.x, p.y])(hexToPixel(hero.q, hero.r, 1)) : null);
    now.current.centre = null; // for the first place only
    loadImage(now.current.imageUrl)
      .then((img) => {
        if (gone) return;
        scene.setPicture(img, cols, rows, at && [at[0], at[1]]);
        setReady(null);
        setTimeout(() => !gone && setReady(scene));
      })
      .catch(() => !gone && setError('A pálya képe nem töltődött be.'));
    return () => void (gone = true);
  }, [scene, file, cols, rows]);

  // the table's state arrives anew with every message: only what is really another one builds the scene again
  const biome = biomeById(land ?? '');
  const key = JSON.stringify([
    battle.terrainRows,
    isDm ? null : battle.fog?.rows,
    battle.background?.built,
    battle.furniture,
    battle.chests,
    battle.walls ?? [],
  ]);
  const data = useMemo(() => {
    const [terrain, fog, built, furniture, chests, walls] = JSON.parse(key) as [string[], string[] | null, BattleView['background'] extends infer B ? NonNullable<B> extends { built?: infer P } ? P : never : never, BattleView['furniture'], BattleView['chests'], NonNullable<BattleView['walls']>]; // prettier-ignore
    return { terrain, fog: fog ?? null, built: built ?? measureBuilt(terrain, cols, rows, furniture), furniture, chests, walls };
  }, [key, cols, rows]);
  useEffect(() => {
    ready?.setMap({ ...data, cols, rows, wall: biome?.style.wall.kind, rough: biome?.style.difficult.kind });
  }, [ready, data, cols, rows, biome]);

  const aimed = new Set(aimHits.map((t) => t.id));
  const people = tokens.flatMap((t): IsoToken[] => {
    const own: IsoToken = {
      id: t.id,
      name: t.name,
      q: t.q,
      r: t.r,
      color: t.color,
      ring: t.kind === 'pc' ? '#4f9fe0' : '#c8433a',
      face: t.portrait ? portraitUrl(t.portrait, imageKey) : t.monsterImage ? catalogImageUrl(t.monsterImage, imageKey) : null,
      faint: !!t.hidden,
      down: !!t.down,
      dead: !!t.dead,
      turn: combat.active && combat.turnTokenId === t.id,
      selected: t.id === selectedId,
      target: t.id === targetId,
      hit: aimed.has(t.id),
      facing: showFacing && t.kind === 'pc' ? facingAngle(t.facing ?? 0) : null,
    };
    // the illusion of Invoke Duplicity: a faint double of its cleric
    const double = { ...own, ...t.duplicate, id: `${t.id}-double`, name: '🎭', face: null, faint: true, turn: false, selected: false, target: false, hit: false, facing: null }; // prettier-ignore
    return t.duplicate ? [own, double] : [own];
  });
  useLayoutEffect(() => {
    scene?.setTokens(people, animate, (id) => timeline.hits.find((h) => h.id === id && h.kind === 'damage')?.delay ?? 0);
  });
  // after the creatures have got their new places: how they came there
  useLayoutEffect(() => {
    if (live) scene?.act(timeline);
  }, [scene, live, timeline]);
  useEffect(() => {
    for (const b of bursts) {
      scene?.burst(b);
      done.burst(b.key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each new area
  }, [scene, bursts]);

  // what is marked on the ground, the later ones over the earlier
  const [inks, setInks] = useState<Inks | null>(null);
  useLayoutEffect(() => {
    const read = () => over.current && setInks(readInks(over.current));
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  const marks = (): Mark[] => {
    if (!inks) return [];
    const list: Mark[] = [{ id: 'reach', cells: reachKeys.map(cellOf), ink: inks.reach }];
    for (const z of battle.zones ?? []) {
      const fill = z.damageType ? shotColor(z.damageType) : '#b05cf0';
      const ink = { fill, stroke: z.damageType ? fill : '#d9a8ff', fillOpacity: z.difficult ? 0.34 : 0.26, strokeOpacity: 0.8 };
      list.push({ id: `zone-${z.id}`, cells: z.cells.filter(known), ink, soft: true, follows: z.follows });
    }
    const door = { ...inks.entrance, fill: '#7fb2ff', stroke: '#9cc4ff' };
    list.push({ id: 'passages', cells: battle.passages, ink: door });
    if (battle.entrance && known(battle.entrance)) list.push({ id: 'entrance', cells: [battle.entrance], ink: inks.entrance });
    if (aim && aimCells && !aimOut) {
      list.push({ id: 'area', cells: aimCells.filter(known), ink: { ...inks.area, fillOpacity: aim.locked ? 0.55 : inks.area.fillOpacity } });
      if (aim.area.origin === 'point' && aimAt && known(aimAt)) list.push({ id: 'aim', cells: [aimAt], ink: inks['area-aim'], through: true });
    }
    if (aim && aimOut && aimAt) list.push({ id: 'out', cells: [aimAt], ink: inks['area-out'], through: true });
    if (hover && !aim && known(hover)) list.push({ id: 'hover', cells: [hover], ink: inks.hover, through: true });
    return list;
  };
  useEffect(() => ready?.setMarks(marks(), animate));
  // what lies over the scene is put in its place again when there is something new in it
  useLayoutEffect(() => placeOver(over.current, scene));

  useEffect(() => scene?.setLight(battle.ambient), [scene, battle.ambient]);
  useEffect(() => scene?.setSide(side), [scene, side]);
  useEffect(() => scene?.setRoofs(roofs), [scene, roofs]);

  // the wheel zooms to where the pointer is (a listener of its own: the page must not scroll)
  useEffect(() => {
    const el = holder.current;
    if (!scene || !el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const notches = Math.max(-1, Math.min(1, (e.deltaMode ? e.deltaY * 33 : e.deltaY) / 100));
      scene.zoomBy(1.2 ** notches, ...fromMiddle(el, e));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scene]);

  const cellAt = (e: { clientX: number; clientY: number }, doors = false) => {
    const box = holder.current!.getBoundingClientRect();
    return ready?.pick(e.clientX - box.left, e.clientY - box.top, doors) ?? { hex: null, thin: null };
  };
  // one finger or the mouse moves the map, two fingers zoom it; a press that does not move is a click
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const onMove = (e: ReactPointer) => {
    const was = fingers.current.get(e.pointerId);
    const to = { x: e.clientX, y: e.clientY };
    if (!was || !press.current?.moved) {
      const { hex } = cellAt(e);
      setHover((prev) => (prev && hex && prev.q === hex.q && prev.r === hex.r ? prev : hex));
    }
    if (!was || !scene || !press.current) return;
    const [other] = [...fingers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    if (!press.current.moved) {
      if (!other && Math.hypot(to.x - press.current.x, to.y - press.current.y) < STILL) return;
      press.current.moved = true;
      setHover(null);
    }
    fingers.current.set(e.pointerId, to);
    if (!other) return scene.pan(to.x - was.x, to.y - was.y);
    const gap = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
    scene.pan((to.x - was.x) / 2, (to.y - was.y) / 2);
    scene.zoomBy(gap(was) / gap(to), ...fromMiddle(holder.current!, { clientX: (to.x + other.x) / 2, clientY: (to.y + other.y) / 2 }), true);
  };
  const onUp = (e: ReactPointer) => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size) return;
    const p = press.current;
    press.current = null;
    // only the left button selects, moves and aims: the right one targets (onContextMenu)
    if (p && !p.moved && e.button === 0 && ready) act.click(cellAt(e).hex);
  };

  const chosen = new Set([selectedId, targetId, combat.active ? combat.turnTokenId : null]);
  const under = hover && tokens.filter((t) => t.q === hover.q && t.r === hover.r);

  return (
    <div className="iso-map" data-ready={!!ready || undefined}>
      <div
        ref={holder}
        className={`iso-view ${aim || onPickCell || pickingTarget ? 'aiming' : ''}`}
        role="img"
        aria-label="A pálya izometrikus nézete"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          if (fingers.current.size) press.current = { x: 0, y: 0, moved: true };
          else press.current = { x: e.clientX, y: e.clientY, moved: false };
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={(e) => {
          fingers.current.delete(e.pointerId);
          press.current = null;
        }}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => act.open(cellAt(e).hex)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (aim?.locked) return lockAim(null); // a right click takes the template back
          // a long touch ends with a lifted finger: that is no click any more
          fingers.current.clear();
          press.current = null;
          const { hex, thin } = cellAt(e, true);
          if (thin) send({ type: 'toggleThinDoor', id: thin, ...(isDm && e.shiftKey ? { lock: true } : {}) });
          else act.rightClick(hex, e);
        }}
      />
      <svg ref={over} className={`iso-over ${animate ? 'anim' : ''}`}>
        <defs>
          {Object.entries(INKS).map(([ink, look]) => (
            <path key={ink} data-ink={ink} className={look} />
          ))}
        </defs>
        {ready && (
          <>
            {battle.passages.map((p) => (
              <g key={p.id} {...groundAt(p)} className={`passage-mark ${p.secret ? 'secret' : ''}`}>
                <text y={8} textAnchor="middle" fontSize={24}>
                  {PASSAGE_KINDS[p.kind].icon}
                </text>
                <text y={28} textAnchor="middle" className="passage-name">
                  {p.name}
                </text>
              </g>
            ))}
            {battle.entrance && known(battle.entrance) && (
              <g {...groundAt(battle.entrance)}>
                <text y={7} textAnchor="middle" fontSize={22}>
                  📍
                </text>
              </g>
            )}
            {tokens.map((t) => {
              const hit = timeline.hits.find((h) => h.id === t.id && h.kind === 'damage');
              const named = chosen.has(t.id) || !!under?.includes(t);
              return (
                <g key={t.id} data-token={t.id} className="token iso-token">
                  {t.dead && (
                    <text className="tok-skull" dy=".36em" textAnchor="middle">
                      ☠
                    </text>
                  )}
                  <DeathSaves t={t} R={R} delay={hit?.delay ?? 0} />
                  {t.kind === 'pc' && t.down && !t.dead && t.stable && (
                    <text className="tok-stable" dy=".35em" textAnchor="middle">
                      🩹
                    </text>
                  )}
                  {(t.hp === undefined || !t.maxHp) && t.bloodied && !t.down && <circle r={R} className="bloodied" fill="none" />}
                  {combat.active && <Economy t={t} turn={combat.turnTokenId === t.id} R={R} />}
                  <Carried t={t} R={R} />
                  {/* the plate over its head: readable from far, not in the way from near */}
                  <g data-plate>
                    <HpBar t={t} R={R} y={-7} />
                    <Conditions t={t} all={ruleset.conditions} y={-17} />
                    {named && (
                      <text className="tok-name" y={conditionsOf(t, ruleset.conditions).length ? -28 : -11} textAnchor="middle">
                        {t.name}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
            {animate && (
              <>
                {pulses.map((p) => (
                  <g key={p.key} {...headAt(p)}>
                    <Pulsing pulse={p} x={0} y={0} size={MAP_CELL} onDone={() => done.pulse(p.key)} />
                  </g>
                ))}
                {shots.map((shot) => {
                  const size = MAP_CELL;
                  const [a, b] = [shot.from, shot.to].map((p) => ready.spot(p.x / size, p.y / size, R));
                  const to = { x: (b.x - a.x) / a.k, y: (b.y - a.y) / a.k };
                  return (
                    <g key={shot.key} {...headAt(shot.from)}>
                      <Flying shot={{ ...shot, from: { x: 0, y: 0 }, to }} size={size} onDone={() => done.shot(shot.key)} />
                    </g>
                  );
                })}
                {floats.map((f) => (
                  <g key={f.key} {...headAt(f)}>
                    <Rising float={{ ...f, x: 0, y: 0 }} size={MAP_CELL} onDone={() => done.float(f.key)} />
                  </g>
                ))}
              </>
            )}
          </>
        )}
      </svg>
      {error ? <p className="iso-note error">{error}</p> : !ready && <p className="iso-note">Az izometrikus nézet készül…</p>}
      <div className="map-hud iso-hud" role="group" aria-label="Nézet">
        <MapChips battle={battle} dist={dist} feet={feet} />
        {!error && (
          <>
            {SIDES.map((s) => (
              <button
                key={s.id}
                className={`chip btn-mini ${side === s.id ? 'on' : ''}`}
                aria-pressed={side === s.id}
                aria-label={`Nézet ${s.name} felől`}
                title={`Nézet ${s.name} felől`}
                onClick={() => setSide((lastSide = s.id))}
              >
                {s.arrow}
              </button>
            ))}
            <button
              className={`chip btn-mini ${roofs ? 'on' : ''}`}
              aria-pressed={roofs}
              title="A házak teteje; ahol áll valaki, ott magától lekerül"
              onClick={() => setRoofs(!roofs)}
            >
              Tetők
            </button>
          </>
        )}
        {ready && (
          <button className="chip btn-mini" title="Az egész pálya" aria-label="Az egész pálya" onClick={() => ready.whole()}>
            ⌖
          </button>
        )}
        <AnimButton on={animate} toggle={toggleAnimate} />
        <button className="chip btn-mini" title="Vissza a felülnézetre" onClick={onLeave}>
          Felülnézet
        </button>
      </div>
    </div>
  );
}

/** A place in the window as pixels from its middle, upwards positive. */
function fromMiddle(el: HTMLElement, e: { clientX: number; clientY: number }): [number, number] {
  const box = el.getBoundingClientRect();
  return [e.clientX - box.left - box.width / 2, box.top + box.height / 2 - e.clientY];
}

const cellOf = (key: string): Hex => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
};
/** What is drawn at a place of the map (map units): on the ground, or at the height of the creatures' faces. See `placeOver`. */
const headAt = (p: { x: number; y: number }) => ({ 'data-head': `${p.x / MAP_CELL},${p.y / MAP_CELL}` });
const groundAt = (h: Hex) => {
  const p = hexToPixel(h.q, h.r, 1);
  return { 'data-ground': `${p.x},${p.y}` };
};

/** Puts what is drawn over the scene where its place is in the window now: this goes with every frame, so nothing is rendered for it. */
function placeOver(svg: SVGSVGElement | null, scene: IsoScene | null): void {
  if (!svg || !scene) return;
  for (const el of svg.querySelectorAll<SVGGElement>('[data-token], [data-head], [data-ground]')) {
    const { token, head, ground } = el.dataset;
    const at = token ? scene.placeOf(token) : (head ?? ground)!.split(',').map(Number);
    if (!at) continue;
    const { x, y, k } = scene.spot(at[0], at[1], R);
    el.setAttribute('transform', `translate(${x} ${ground ? y : y - scene.rise}) scale(${k})`);
    if (!token) continue;
    const plate = el.querySelector<SVGGElement>('[data-plate]')!;
    plate.setAttribute('transform', `translate(0 ${-R}) scale(${Math.min(1.6, Math.max(1.2, k)) / k})`);
    plate.setAttribute('visibility', k < 0.25 ? 'hidden' : 'visible');
  }
}
