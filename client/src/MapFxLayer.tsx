// What flies and rises above the tokens of the battle map (arrows, spells, numbers) and what spreads under them (areas, zones).
// Each effect takes itself away when it is done.
import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import { hexKey, type ZoneView } from '@rpg/shared';
import { FLIGHT_MS, followFrames, moveDuration, moveEasing, shotColor, shotFrames, type Burst, type Hit, type MoveFx, type Pulse, type Strike } from './mapfx';

export type Placed = Hit & { x: number; y: number };
export type Shot = Strike & { from: { x: number; y: number }; to: { x: number; y: number }; nth: number };

export function Flying({ shot, size, onDone }: { shot: Shot; size: number; onDone: () => void }) {
  const ref = useRef<SVGGElement>(null);
  const { from, to, style, result, nth } = shot;
  useLayoutEffect(() => {
    const flight = ref.current?.animate(shotFrames(from, to, style, result === 'miss', nth, size), { duration: FLIGHT_MS, delay: shot.delay });
    if (flight) flight.onfinish = onDone;
    return () => flight?.cancel();
    // one flight for one shot
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one flight for one shot
  }, []);
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const color = shotColor(shot.damageType);
  return (
    <g transform={`translate(${from.x} ${from.y})`}>
      {/* unseen until its turn to fly comes: the animation shows it */}
      <g ref={ref} opacity={0} className={`fx-shot ${style}`}>
        {style === 'arrow' ? (
          <g transform={`rotate(${angle})`} className="fx-arrow">
            <path d="M-14 0 H8" />
            <path d="M-14 0 l-5 -4 M-14 0 l-5 4" />
            <path d="M14 0 L5 -5 L5 5 Z" className="head" />
          </g>
        ) : (
          <>
            <circle r="9" fill={color} opacity="0.35" />
            <circle r="5" fill={color} />
            <circle r="2" fill="#fff" />
          </>
        )}
      </g>
    </g>
  );
}

const words = (f: Placed): string => {
  if (f.kind === 'miss') return 'Mellé';
  if (f.kind === 'saved') return 'Kivédte';
  return `${f.kind === 'damage' ? '−' : '+'}${f.amount}${f.crit ? '!' : ''}`;
};

const tint = (damageType?: string) => ({ '--fx': shotColor(damageType) }) as CSSProperties;

/** The template of an area spell going off: its cells light up one ring after the other. */
export function Bursting({ burst, points, onDone }: { burst: Burst; points: Map<string, string>; onDone: () => void }) {
  const last = Math.max(...burst.cells.map((c) => c.delay));
  return (
    <g className="fx-burst" style={tint(burst.damageType)}>
      {burst.cells.map((c) => {
        const key = hexKey(c.q, c.r);
        return <polygon key={key} points={points.get(key)} style={{ animationDelay: `${c.delay}ms` }} onAnimationEnd={c.delay === last ? onDone : undefined} />;
      })}
    </g>
  );
}

/** A ring going out from a creature that a zone struck. */
export function Pulsing({ pulse, x, y, size, onDone }: { pulse: Pulse; x: number; y: number; size: number; onDone: () => void }) {
  return (
    <g transform={`translate(${x} ${y})`} style={tint(pulse.damageType)}>
      <circle r={size * 0.95} className="fx-pulse" style={{ animationDelay: `${pulse.delay}ms` }} onAnimationEnd={onDone} />
    </g>
  );
}

/** An area that stays. It fades in, breathes, follows its caster if it is an aura, and fades out when it is gone. */
export function ZoneShape({
  zone,
  points,
  size,
  motion,
  onGone,
}: {
  zone: ZoneView;
  points: Map<string, string>;
  size: number;
  /** The way its caster just came, when it moves with them. */
  motion?: { n: number; move: MoveFx; delay: number };
  /** It has left the map: it fades out, then this is called. */
  onGone?: () => void;
}) {
  const ref = useRef<SVGGElement>(null);
  const moving = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (!motion || motion.move.kind === 'teleport' || motion.move.path.length < 2) return;
    moving.current?.cancel();
    moving.current =
      ref.current?.animate(followFrames(motion.move, size), {
        duration: moveDuration(motion.move),
        delay: motion.delay,
        easing: moveEasing(motion.move),
        fill: 'backwards',
      }) ?? null;
    // one walk for one message
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one walk for one message
  }, [motion?.n]);
  return (
    <g ref={ref}>
      <g
        className={`zone-group${onGone ? ' leaving' : ''}`}
        style={zone.damageType ? ({ '--zone': shotColor(zone.damageType) } as CSSProperties) : undefined}
        onAnimationEnd={onGone ? (e) => e.animationName === 'zone-out' && onGone() : undefined}
      >
        {zone.cells.map((c) => {
          const key = hexKey(c.q, c.r);
          return <polygon key={key} points={points.get(key)} className={`hex zone${zone.difficult ? ' zone-slow' : ''}`} />;
        })}
      </g>
    </g>
  );
}

export function Rising({ float: f, size, upright, onDone }: { float: Placed; size: number; upright?: string; onDone: () => void }) {
  const delay = { animationDelay: `${f.delay}ms` };
  const crit = f.crit ? ' crit' : '';
  return (
    <g transform={`translate(${f.x} ${f.y})`}>
      {(f.kind === 'damage' || f.kind === 'heal') && <circle r={size * (f.crit ? 1 : 0.68)} className={`fx-flash ${f.kind}${crit}`} style={delay} />}
      <g transform={upright}>
        <text className={`fx-num ${f.kind}${crit}`} textAnchor="middle" style={delay} onAnimationEnd={onDone}>
          {words(f)}
        </text>
      </g>
    </g>
  );
}
