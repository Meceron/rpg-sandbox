// Our own drawings of the furniture, seen from above and lit from the upper left like the generated maps. Each one is centred on (0, 0)
// in a 100 x 100 box, its "front" facing down.
import type { ReactNode } from 'react';

const LINE = '#1d140c';
const WOOD = '#966a40';
const DARK = '#543824';
const LIGHT = '#c49664';
const STONE = '#96948f';
const STONE_DARK = '#5f5d5a';
const STONE_LIGHT = '#bdbbb5';
const IRON = '#4b5058';
const STEEL = '#aab2bc';

/** A box with the dark rim that lifts it off the floor. */
const Box = ({ x, y, w, h, fill, r = 3 }: { x: number; y: number; w: number; h: number; fill: string; r?: number }) => (
  <>
    <rect x={x - 2} y={y - 1} width={w + 6} height={h + 6} rx={r + 2} fill="#000" opacity={0.35} stroke="none" />
    <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} />
  </>
);
const Disc = ({ r, fill, x = 0, y = 0 }: { r: number; fill: string; x?: number; y?: number }) => (
  <>
    <circle cx={x + 2} cy={y + 2} r={r + 2} fill="#000" opacity={0.35} stroke="none" />
    <circle cx={x} cy={y} r={r} fill={fill} />
  </>
);
/** Grain or joints: thin lines inside a shape. */
const Lines = ({ d, color = DARK, w = 1.4 }: { d: string; color?: string; w?: number }) => <path d={d} fill="none" stroke={color} strokeWidth={w} />;
const Fire = ({ x = 0, y = 0, s = 1 }: { x?: number; y?: number; s?: number }) => (
  <g className="flame" transform={`translate(${x} ${y}) scale(${s})`} stroke="none">
    <path d="M0 -17 L5 -8 L15 -10 L11 0 L17 9 L6 9 L0 17 L-6 9 L-17 9 L-11 0 L-15 -10 L-5 -8 Z" fill="#d9481c" />
    <path d="M0 -10 L4 -4 L9 -4 L6 2 L7 7 L0 9 L-7 7 L-6 2 L-9 -4 L-4 -4 Z" fill="#f59a23" />
    <circle r={4} fill="#ffe28a" />
  </g>
);
const spokes = (n: number, from: number, to: number) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return `M${(Math.cos(a) * from).toFixed(1)} ${(Math.sin(a) * from).toFixed(1)}L${(Math.cos(a) * to).toFixed(1)} ${(Math.sin(a) * to).toFixed(1)}`;
  }).join('');

const BOOKS = ['#8f2f2a', '#2f5d8a', '#3c7044', '#b08a2e', '#6d4a86', '#8f2f2a', '#a65a2a', '#2f5d8a', '#3c7044', '#7a3044'];

/** A market stall from above: two side by side make one long awning. */
const Stall = ({ cloth, dark }: { cloth: string; dark: string }) => (
  <>
    <Box x={-51} y={-35} w={102} h={64} fill={cloth} r={0} />
    <path d="M-43 -34 H-26 V28 H-43 Z M-9 -34 H8 V28 H-9 Z M25 -34 H42 V28 H25 Z" fill="#eee6d4" stroke="none" />
    <path d="M-51 -3 H51" stroke={dark} strokeWidth={3} />
  </>
);

const DRAWINGS: Record<string, ReactNode> = {
  bed: (
    <>
      <Box x={-31} y={-48} w={62} h={96} fill={WOOD} />
      <rect x={-27} y={-41} width={54} height={84} rx={4} fill="#e9e1cf" />
      <rect x={-23} y={-38} width={46} height={19} rx={6} fill="#fbf7ec" />
      <path d="M-27 -12 H27 V39 Q27 43 23 43 H-23 Q-27 43 -27 39 Z" fill="#8c3230" />
      <path d="M-27 -12 H27 V-3 H-27 Z" fill="#c9675c" />
      <Lines d="M-10 -2 Q-14 20 -9 42 M12 -2 Q15 18 11 42" color="#6a2122" />
    </>
  ),
  table: (
    <>
      <Disc r={42} fill={WOOD} />
      <circle r={36} fill={LIGHT} strokeWidth={1.2} />
      <Lines d="M-34 -12 H34 M-36 2 H36 M-32 16 H32 M-22 28 H22 M-22 -26 H22" color={WOOD} />
      <circle cx={-13} cy={-10} r={8} fill="#d8d2c4" />
      <circle cx={15} cy={9} r={5} fill={DARK} />
    </>
  ),
  longtable: (
    <>
      <Box x={-48} y={-17} w={96} h={34} fill={WOOD} />
      <Lines d="M-46 -8 H46 M-46 1 H46 M-46 10 H46" />
      <path d="M-40 -17 V17 M40 -17 V17" stroke={DARK} strokeWidth={2.5} />
      <circle cx={-24} cy={-6} r={5} fill="#d8d2c4" strokeWidth={1.2} />
      <circle cx={6} cy={7} r={5} fill="#d8d2c4" strokeWidth={1.2} />
      <circle cx={26} cy={-6} r={3.5} fill={LIGHT} strokeWidth={1.2} />
    </>
  ),
  chair: (
    <>
      <Box x={-30} y={-32} w={60} h={64} fill={LIGHT} r={7} />
      <Lines d="M-10 -20 V30 M10 -20 V30" color={WOOD} w={2.5} />
      <rect x={-36} y={-44} width={72} height={17} rx={6} fill={DARK} strokeWidth={3} />
    </>
  ),
  rug: (
    <>
      <path d="M-48 -28 V28 M48 -28 V28" stroke="#d8c48a" strokeWidth={4} strokeDasharray="2.5 2.5" />
      <rect x={-46} y={-30} width={92} height={60} fill="#7a2230" />
      <rect x={-40} y={-24} width={80} height={48} fill="none" stroke="#d8b45a" strokeWidth={2} />
      <path d="M0 -18 L28 0 L0 18 L-28 0 Z" fill="#234a63" stroke="#d8b45a" />
      <path d="M0 -8 L12 0 L0 8 L-12 0 Z" fill="#d8b45a" stroke="none" />
    </>
  ),
  shelf: (
    <>
      <Box x={-48} y={-17} w={96} h={34} fill={DARK} />
      <rect x={-44} y={-13} width={88} height={8} fill={WOOD} strokeWidth={1} />
      {BOOKS.map((c, i) => (
        <rect key={i} x={-43 + i * 8.7} y={-4 + (i % 3) * 2} width={7.4} height={17 - (i % 3) * 2} fill={c} strokeWidth={1} />
      ))}
    </>
  ),
  wardrobe: (
    <>
      <Box x={-46} y={-26} w={92} h={50} fill={WOOD} />
      <rect x={-40} y={-20} width={80} height={32} rx={2} fill={LIGHT} strokeWidth={1.2} />
      <Lines d="M-40 -10 H40 M-40 1 H40" color={WOOD} />
      <path d="M0 14 V24" />
      <circle cx={-6} cy={19} r={2.4} fill="#e0bd55" strokeWidth={1} />
      <circle cx={6} cy={19} r={2.4} fill="#e0bd55" strokeWidth={1} />
    </>
  ),
  hearth: (
    <>
      <Box x={-46} y={-36} w={92} h={70} fill={STONE} />
      <Lines d="M-46 -20 H46 M-24 -36 V-20 M4 -36 V-20 M28 -36 V-20 M-46 0 H-26 M26 0 H46 M-46 18 H-26 M26 18 H46" color={STONE_DARK} w={1.8} />
      <path d="M-26 34 V-8 Q-26 -14 -20 -14 H20 Q26 -14 26 -8 V34 Z" fill="#241a16" />
      <path d="M-17 20 L17 6 M-17 6 L17 20" stroke={DARK} strokeWidth={7} />
      <Fire y={10} />
    </>
  ),
  workbench: (
    <>
      <Box x={-48} y={-24} w={96} h={48} fill={WOOD} />
      <Lines d="M-46 -12 H46 M-46 0 H46 M-46 12 H46" />
      {/* a saw, a hammer, a vice */}
      <path d="M-40 -15 L-14 -7 L-15 -1 L-41 -7 Z" fill={STEEL} strokeWidth={1.2} />
      <rect x={-15} y={-9} width={12} height={10} rx={3} fill={DARK} strokeWidth={1.2} />
      <path d="M-30 15 L-4 8" stroke={LIGHT} strokeWidth={4} />
      <rect x={-8} y={1} width={8} height={15} rx={1.5} fill={IRON} strokeWidth={1.2} transform="rotate(-15 -4 8)" />
      <path d="M22 -22 H44 V-12 H22 Z M22 -5 H44 V4 H22 Z" fill={IRON} strokeWidth={1.4} />
      <path d="M33 -24 V14 M27 14 H39" stroke={STEEL} strokeWidth={3} />
    </>
  ),
  anvil: (
    <>
      <Disc r={36} fill={WOOD} />
      <circle r={29} fill={LIGHT} strokeWidth={1} />
      <circle r={20} fill="none" stroke={WOOD} />
      <path d="M-24 -13 H22 V-9 Q38 -7 47 0 Q38 7 22 9 V13 H-24 Q-30 13 -30 9 V-9 Q-30 -13 -24 -13 Z" fill={IRON} />
      <path d="M-24 -9 H18 V5 H-24 Z" fill={STEEL} strokeWidth={1} />
      <rect x={-21} y={-5} width={6} height={6} fill={LINE} stroke="none" />
      <path d="M-4 30 L16 -3" stroke={LIGHT} strokeWidth={4.5} />
      <rect x={8} y={-12} width={17} height={11} rx={2} fill="#6d747e" transform="rotate(28 16 -6)" />
    </>
  ),
  grindstone: (
    <>
      <Box x={-38} y={-28} w={76} h={12} fill={WOOD} />
      <Box x={-38} y={14} w={76} h={12} fill={WOOD} />
      <path d="M0 -40 V34" stroke={IRON} strokeWidth={6} />
      <path d="M-2 -40 H18" stroke={DARK} strokeWidth={6} />
      <rect x={-40} y={-13} width={80} height={24} rx={11} fill={STONE} />
      <path d="M-32 -7 H32" stroke={STONE_LIGHT} strokeWidth={4} />
      <Lines d="M-32 4 H32" color={STONE_DARK} />
    </>
  ),
  forge: (
    <>
      <Box x={-46} y={-44} w={92} h={86} fill={STONE} r={8} />
      <Lines
        d="M-46 -24 H-28 M-46 0 H-28 M-46 22 H-28 M28 -24 H46 M28 0 H46 M28 22 H46 M-20 -44 V-30 M8 -44 V-30 M-10 28 V42 M16 28 V42"
        color={STONE_DARK}
        w={2}
      />
      <circle r={29} fill={STONE_DARK} />
      <circle r={23} fill="#2a1712" />
      <path d="M-18 -6 L-8 -16 L4 -13 L16 -10 L18 4 L8 16 L-6 17 L-17 8 Z" fill="#b5361a" stroke="none" />
      <Fire s={0.95} />
      {/* tongs in the coals */}
      <path d="M8 6 L34 38 M12 2 L42 32" stroke={IRON} strokeWidth={3.5} />
    </>
  ),
  weaponrack: (
    <>
      <Box x={-48} y={-14} w={96} h={12} fill={DARK} />
      <Box x={-48} y={12} w={96} h={10} fill={WOOD} />
      <path d="M-34 -32 L-31 -38 L-28 -32 V16 H-34 Z" fill={STEEL} strokeWidth={1.2} />
      <path d="M-40 16 H-22 M-31 16 V30" stroke="#d2ae45" strokeWidth={4} />
      <path d="M-6 -30 V34" stroke={LIGHT} strokeWidth={4} />
      <path d="M-4 -32 Q14 -34 13 -14 Q5 -20 -4 -18 Z" fill={STEEL} strokeWidth={1.2} />
      <path d="M32 -24 V36" stroke={LIGHT} strokeWidth={3.5} />
      <path d="M32 -44 L38 -28 L32 -22 L26 -28 Z" fill={STEEL} strokeWidth={1.2} />
    </>
  ),
  stairsup: (
    <>
      <Box x={-36} y={-44} w={72} h={88} fill={DARK} />
      {['#ecd0a0', '#d8b482', '#c49664', '#ab7f50', '#8f683f', '#745230'].map((c, i) => (
        <rect key={c} x={-30} y={-39 + i * 13} width={60} height={12} fill={c} strokeWidth={1.4} />
      ))}
      <path d="M0 -30 L15 -10 H6 V26 H-6 V-10 H-15 Z" fill="#fff6dc" opacity={0.85} strokeWidth={1.6} />
    </>
  ),
  stairsdown: (
    <>
      <Box x={-36} y={-44} w={72} h={88} fill={DARK} />
      {['#c49664', '#9d7349', '#775534', '#543a24', '#352417', '#1b120c'].map((c, i) => (
        <rect key={c} x={-30} y={-39 + i * 13} width={60} height={12} fill={c} strokeWidth={1.4} />
      ))}
      <path d="M0 30 L15 10 H6 V-26 H-6 V10 H-15 Z" fill="#fff6dc" opacity={0.85} strokeWidth={1.6} />
    </>
  ),
  barrel: (
    <>
      <Disc r={42} fill={DARK} />
      <circle r={38} fill="none" stroke={STEEL} strokeWidth={4} />
      <circle r={33} fill={WOOD} />
      <Lines d="M-19 -27 V27 M-6 -32 V32 M7 -32 V32 M20 -26 V26" w={2} />
      <circle cx={0} cy={18} r={4} fill={LINE} stroke="none" />
    </>
  ),
  crate: (
    <>
      <Box x={-39} y={-39} w={78} h={78} fill={WOOD} />
      <Lines d="M-13 -30 V30 M13 -30 V30" w={2} />
      <path d="M-30 -30 L30 30" stroke={DARK} strokeWidth={15} />
      <path d="M-30 -30 L30 30" stroke={LIGHT} strokeWidth={11} />
      <path d="M-39 -39 H39 V39 H-39 Z M-29 -29 V29 H29 V-29 Z" fill={LIGHT} fillRule="evenodd" />
    </>
  ),
  sacks: (
    <>
      <Disc r={23} x={-19} y={12} fill="#b79a68" />
      <Disc r={21} x={20} y={16} fill="#a88a58" />
      <Disc r={24} x={3} y={-17} fill="#c9ad7a" />
      <Lines d="M3 -17 L-12 -27 M3 -17 L18 -25 M3 -17 L6 1 M-19 12 L-33 5 M-19 12 L-21 28 M20 16 L32 8 M20 16 L22 30" color="#7d6238" w={2} />
      {[
        [3, -17],
        [-19, 12],
        [20, 16],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r={5} fill={DARK} strokeWidth={1.2} />
      ))}
    </>
  ),
  cauldron: (
    <>
      <Disc r={41} fill={IRON} />
      <circle r={33} fill="#22262b" />
      <circle r={29} fill="#4f8a3e" strokeWidth={1} />
      <circle cx={-9} cy={-8} r={6} fill="#86bf5f" strokeWidth={1} />
      <circle cx={11} cy={5} r={4.5} fill="#86bf5f" strokeWidth={1} />
      <circle cx={-3} cy={14} r={3} fill="#86bf5f" strokeWidth={1} />
      <path d="M-46 -7 Q-52 0 -46 7 M46 -7 Q52 0 46 7" fill="none" stroke={IRON} strokeWidth={5} />
    </>
  ),
  campfire: (
    <>
      <circle r={33} fill="#2a211b" stroke="none" opacity={0.75} />
      {Array.from({ length: 10 }, (_, i) => (
        <ellipse key={i} cx={36} rx={8} ry={10} fill={i % 2 ? STONE : STONE_LIGHT} transform={`rotate(${i * 36})`} />
      ))}
      <path d="M-22 -14 L22 14 M-22 14 L22 -14 M0 -25 V25" stroke={LINE} strokeWidth={10} />
      <path d="M-21 -13 L21 13 M-21 13 L21 -13 M0 -24 V24" stroke={WOOD} strokeWidth={6.5} />
      <Fire s={1.15} />
    </>
  ),
  altar: (
    <>
      <Box x={-47} y={-28} w={94} h={56} fill={STONE_DARK} />
      <rect x={-42} y={-23} width={84} height={46} fill={STONE_LIGHT} />
      <path d="M-17 -23 H17 V23 H-17 Z" fill="#6b2741" />
      <path d="M-13 -23 V23 M13 -23 V23" stroke="#d8b45a" strokeWidth={1.8} />
      <circle r={9} fill="none" stroke="#e6c65e" strokeWidth={3} />
      {[-31, 31].map((x) => (
        <g key={x}>
          <circle cx={x} r={7} fill="#f3ead2" strokeWidth={1.4} />
          <circle cx={x} r={2.6} fill="#f59a23" stroke="none" />
        </g>
      ))}
    </>
  ),
  throne: (
    <>
      <Box x={-34} y={-38} w={68} h={76} fill="#a8842f" r={5} />
      <rect x={-22} y={-22} width={44} height={56} rx={5} fill="#8c2433" />
      <Lines d="M-10 -14 V28 M10 -14 V28" color="#641522" w={2} />
      <path d="M-34 -20 H-24 V32 H-34 Z M24 -20 H34 V32 H24 Z" fill="#dcb74f" />
      <path d="M-38 -44 H38 V-24 H-38 Z" fill="#dcb74f" />
      <path d="M0 -41 L6 -34 L0 -27 L-6 -34 Z" fill="#c23a4a" strokeWidth={1.2} />
      <circle cx={-24} cy={-34} r={3.5} fill="#3f7fb0" strokeWidth={1.2} />
      <circle cx={24} cy={-34} r={3.5} fill="#3f7fb0" strokeWidth={1.2} />
    </>
  ),
  statue: (
    <>
      <Box x={-38} y={-38} w={76} h={76} fill={STONE_DARK} />
      <rect x={-31} y={-31} width={62} height={62} fill={STONE} />
      <path d="M-26 4 Q-24 -13 0 -13 Q24 -13 26 4 Q22 14 10 12 L6 19 H-6 L-10 12 Q-22 14 -26 4 Z" fill={STONE_LIGHT} />
      <circle cy={-2} r={10} fill="#d8d6d0" />
      <path d="M23 -26 V26" stroke={STONE_LIGHT} strokeWidth={5} />
      <path d="M16 12 H30" stroke={STONE_LIGHT} strokeWidth={4} />
    </>
  ),
  counter: (
    <>
      <Box x={-51} y={-20} w={102} h={40} fill={LIGHT} r={0} />
      <Lines d="M-51 -11 H51 M-51 11 H51" color={WOOD} />
      <circle cx={-22} cy={-2} r={7} fill="#dcbe78" strokeWidth={1.4} />
      <circle cx={18} cy={4} r={5} fill={DARK} strokeWidth={1.4} />
    </>
  ),
  pew: (
    <>
      <Box x={-51} y={-9} w={102} h={27} fill={WOOD} r={0} />
      <Lines d="M-51 -1 H51" />
      <rect x={-51} y={14} width={102} height={9} fill={DARK} />
    </>
  ),
  stall: <Stall cloth="#b23a32" dark="#6b231e" />,
  stallblue: <Stall cloth="#3c6896" dark="#243e5a" />,
  stallgreen: <Stall cloth="#52824a" dark="#314e2c" />,
  well: (
    <>
      <Disc r={45} fill={STONE} />
      <Lines d={spokes(14, 29, 45)} color={STONE_DARK} w={2} />
      <circle r={28} fill="#173349" />
      <path d="M-18 -8 Q-8 -15 4 -11 M-6 8 Q6 2 17 7" fill="none" stroke="#6fa6c4" strokeWidth={2.4} />
      <rect x={-49} y={-5} width={98} height={10} rx={2} fill={WOOD} />
      <path d="M-7 -6 H7 V6 H-7 Z" fill={LIGHT} />
    </>
  ),
  cart: (
    <>
      <path d="M-9 -18 L-7 -48 M9 -18 L7 -48" stroke={LINE} strokeWidth={6} />
      <path d="M-9 -18 L-7 -48 M9 -18 L7 -48" stroke={WOOD} strokeWidth={3.5} />
      <Box x={-33} y={-8} w={9} h={24} fill={DARK} />
      <Box x={24} y={-8} w={9} h={24} fill={DARK} />
      <Box x={-22} y={-22} w={44} h={68} fill={WOOD} />
      <rect x={-17} y={-17} width={34} height={58} fill={LIGHT} strokeWidth={1.2} />
      <Lines d="M-6 -17 V41 M6 -17 V41" color={WOOD} />
      <circle cx={-6} cy={28} r={8} fill="#c9ad7a" strokeWidth={1.2} />
      <rect x={-1} y={-13} width={15} height={14} fill={WOOD} strokeWidth={1.2} />
    </>
  ),
  torch: (
    <>
      <path d="M0 -6 V44" stroke={LINE} strokeWidth={13} strokeLinecap="round" />
      <path d="M0 -6 V44" stroke={WOOD} strokeWidth={9} strokeLinecap="round" />
      <rect x={-10} y={-14} width={20} height={14} rx={3} fill={IRON} />
      <Fire y={-22} s={1.5} />
    </>
  ),
  lantern: (
    <>
      <Disc r={40} fill={IRON} />
      <circle r={31} fill="#2a211b" strokeWidth={1.2} />
      <g className="flame" stroke="none">
        <circle r={30} fill="#f0a63a" />
        <circle r={19} fill="#ffd774" />
        <circle r={9} fill="#fff4cf" />
      </g>
      <path d="M-40 0 H40 M0 -40 V40" stroke={IRON} strokeWidth={5} />
      <circle r={7} fill={STEEL} />
    </>
  ),
  candle: (
    <>
      <Disc r={34} fill="#a9843c" />
      <circle r={25} fill="#d8b45e" strokeWidth={1.2} />
      <circle r={14} fill="#f4ecd6" strokeWidth={1.2} />
      <Fire s={0.8} />
    </>
  ),
  glow: (
    <>
      <circle r={40} fill="#ffd766" opacity={0.25} strokeDasharray="7 6" />
      <circle r={15} fill="#ffd766" />
      <path className="flame" d={spokes(8, 21, 33)} stroke="#ffd766" strokeWidth={6} strokeLinecap="round" />
    </>
  ),
};

/** The drawing of a built-in piece, in its 100 x 100 box. */
export function FurnitureShape({ kind }: { kind: string }) {
  return (
    <g stroke={LINE} strokeWidth={2} strokeLinejoin="round">
      {DRAWINGS[kind]}
    </g>
  );
}

/** In a button or a list. */
export function FurnitureIcon({ kind, size = 34 }: { kind: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-52 -52 104 104" aria-hidden="true">
      <FurnitureShape kind={kind} />
    </svg>
  );
}

/** The kinds that have a drawing (a test holds the catalogue against it). */
export const DRAWN_KINDS = Object.keys(DRAWINGS);
