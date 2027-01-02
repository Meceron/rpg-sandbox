// The isometric view of a generated map on the table: only to look at, the game goes on in the top-down one (HexMap.tsx).
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { biomeById, catalogImageUrl, hexToPixel, measureBuilt, portraitUrl, type BattleView } from '@rpg/shared';
import { loadImage } from '../BattleTools';
import { useImageKey } from '../imageKey';
import { MAP_CELL } from '../mapView';
import type { IsoScene, IsoToken } from './isoScene';
import { SIDES, type Side } from './isoPlan';
import './iso.css';

/** The corner it was last looked at from, as long as the page is open. */
let lastSide: Side = 'sw';

export function IsoMap({
  battle,
  isDm,
  land,
  imageUrl,
  heroId,
  centre,
  onView,
  onLeave,
}: {
  battle: BattleView;
  isDm: boolean;
  /** The landscape (a biome's id). */
  land: string | undefined;
  imageUrl: string;
  heroId: string | null;
  /** Where the top-down map was looking (map units); null = the view opens as for a new place. */
  centre: [number, number] | null;
  /** The view goes: where it was looking (map units), null = at the whole map. */
  onView: (at: [number, number] | null) => void;
  onLeave: () => void;
}) {
  const { cols, rows, tokens } = battle;
  const holder = useRef<HTMLDivElement>(null);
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
        made = new m.IsoScene(holder.current!);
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
  const key = JSON.stringify([battle.terrainRows, isDm ? null : battle.fog?.rows, battle.background?.built, battle.furniture, battle.chests]);
  const data = useMemo(() => {
    const [terrain, fog, built, furniture, chests] = JSON.parse(key) as [string[], string[] | null, BattleView['background'] extends infer B ? NonNullable<B> extends { built?: infer P } ? P : never : never, BattleView['furniture'], BattleView['chests']]; // prettier-ignore
    return { terrain, fog: fog ?? null, built: built ?? measureBuilt(terrain, cols, rows, furniture), furniture, chests };
  }, [key, cols, rows]);
  useEffect(() => {
    ready?.setMap({ ...data, cols, rows, wall: biome?.style.wall.kind, rough: biome?.style.difficult.kind });
  }, [ready, data, cols, rows, biome]);

  const people = JSON.stringify(
    tokens.map((t): IsoToken => ({
      id: t.id,
      name: t.name,
      q: t.q,
      r: t.r,
      color: t.color,
      ring: t.kind === 'pc' ? '#4f9fe0' : '#c8433a',
      face: t.portrait ? portraitUrl(t.portrait, imageKey) : t.monsterImage ? catalogImageUrl(t.monsterImage, imageKey) : null,
      faint: !!t.hidden,
      dead: !!t.dead,
    })),
  );
  useEffect(() => scene?.setTokens(JSON.parse(people) as IsoToken[]), [scene, people]);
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

  // one finger or the mouse moves the map, two fingers zoom it
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const onMove = (e: ReactPointer) => {
    const was = fingers.current.get(e.pointerId);
    if (!was || !scene) return;
    const to = { x: e.clientX, y: e.clientY };
    const [other] = [...fingers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    fingers.current.set(e.pointerId, to);
    if (!other) return scene.pan(to.x - was.x, to.y - was.y);
    const gap = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y));
    scene.pan((to.x - was.x) / 2, (to.y - was.y) / 2);
    scene.zoomBy(gap(was) / gap(to), ...fromMiddle(holder.current!, { clientX: (to.x + other.x) / 2, clientY: (to.y + other.y) / 2 }), true);
  };
  const onUp = (e: ReactPointer) => void fingers.current.delete(e.pointerId);

  return (
    <div className="iso-map" data-ready={!!ready || undefined}>
      <div
        ref={holder}
        className="iso-view"
        role="img"
        aria-label="A pálya izometrikus nézete"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {error ? <p className="iso-note error">{error}</p> : !ready && <p className="iso-note">Az izometrikus nézet készül…</p>}
      <div className="map-hud iso-hud" role="group" aria-label="Nézet">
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
        <button className="chip btn-mini" title="Vissza a felülnézetre: lépni és harcolni ott lehet" onClick={onLeave}>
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
