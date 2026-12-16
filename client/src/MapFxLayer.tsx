// What flies and rises above the tokens of the battle map: arrows, spells, numbers. Each takes itself away when it is done.
import { useLayoutEffect, useRef } from 'react';
import { FLIGHT_MS, shotColor, shotFrames, type Hit, type Strike } from './mapfx';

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

export function Rising({ float: f, size, onDone }: { float: Placed; size: number; onDone: () => void }) {
  const delay = { animationDelay: `${f.delay}ms` };
  const crit = f.crit ? ' crit' : '';
  return (
    <g transform={`translate(${f.x} ${f.y})`}>
      {(f.kind === 'damage' || f.kind === 'heal') && <circle r={size * (f.crit ? 1 : 0.68)} className={`fx-flash ${f.kind}${crit}`} style={delay} />}
      <text className={`fx-num ${f.kind}${crit}`} textAnchor="middle" style={delay} onAnimationEnd={onDone}>
        {words(f)}
      </text>
    </g>
  );
}
