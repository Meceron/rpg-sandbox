// Our own drawing of a banded, domed treasure chest, centred on (0, 0) in a 48 x 40 box.
const BAND = '#d2ae45';
const BAND_DARK = '#7d6222';
const WOOD = '#6b4226';
const LINE = '#17120c';

const RIVETS: [number, number][] = [
  [-17, -1],
  [17, -1],
  [-17, 13],
  [17, 13],
  [-8, 13],
  [8, 13],
];

function Body({ open }: { open: boolean }) {
  return (
    <g stroke={LINE} strokeWidth={1.4} strokeLinejoin="round">
      {open ? (
        <>
          {/* the lid tipped back, the dark inside */}
          <path d="M-20 -6 L-18 -16 Q0 -23 18 -16 L20 -6 Z" fill={BAND_DARK} />
          <path d="M-20 -6 H20 V0 H-20 Z" fill="#0c0906" />
        </>
      ) : (
        <>
          <path d="M-21 0 V-6 Q-19 -18 0 -18 Q19 -18 21 -6 V0 Z" fill={BAND} />
          <path d="M-14 0 V-6 Q-13 -14 0 -14 Q13 -14 14 -6 V0 Z" fill={WOOD} />
          <path d="M-8 0 V-13 M8 0 V-13" stroke={BAND} strokeWidth={3} />
        </>
      )}
      <path d="M-21 0 H21 V16 Q21 18 19 18 H-19 Q-21 18 -21 16 Z" fill={BAND} />
      <path d="M-14 3 H14 V15 H-14 Z" fill={WOOD} />
      <path d="M-8 3 V15 M8 3 V15" stroke={BAND} strokeWidth={3} />
      <path d="M-5 -3 H5 V5 L0 9 L-5 5 Z" fill={BAND_DARK} />
      <circle cx={0} cy={1} r={1.6} fill={LINE} stroke="none" />
      <path d="M-0.8 1 H0.8 V5 H-0.8 Z" fill={LINE} stroke="none" />
      {RIVETS.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={1.5} fill="#e8f6ff" strokeWidth={0.6} />
      ))}
    </g>
  );
}

/** Inside the map's SVG: draw it around a point. */
export function ChestShape({ x, y, size, open }: { x: number; y: number; size: number; open: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 48})`}>
      <Body open={open} />
    </g>
  );
}

/** In running text. */
export function ChestIcon({ size = 22, open = false }: { size?: number; open?: boolean }) {
  return (
    <svg className="chest-icon" width={size} height={size} viewBox="-24 -24 48 48" aria-hidden="true">
      <Body open={open} />
    </svg>
  );
}
