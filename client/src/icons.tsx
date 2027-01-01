// The drawings of the command card: line icons on small coloured plates, our own work (no game's art is used).

const PATHS = {
  bed: 'M3 6v13M3 15h18v4M21 15v-2a3 3 0 00-3-3H9v5M6 12.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z',
  bell: 'M6 17V11a6 6 0 0112 0v6l2 2H4l2-2zM10 21h4M12 3v2',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6l1-7z',
  book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1V5zM12 6v14',
  bow: 'M7 3c9 3 11 9 11 9s-2 6-11 9M7 3v18M4 12h16M17 9l3 3-3 3',
  brush: 'M19 4l-9 9M10 13c-3 0-4 2-4 4s-1 2-2 3c5 1 9-1 9-4M10 13l3 3',
  cart: 'M4 6h3l2 9h9l2-6H8M10 19v.5M17 19v.5',
  chest: 'M4 10a4 4 0 014-4h8a4 4 0 014 4v9H4v-9zM4 12h16M12 11v4',
  claw: 'M5 4c1 6 1 10-1 16M11 3c1 7 1 11-1 18M17 4c1 6 1 10-1 16',
  cone: 'M12 20L4 6c5-3 11-3 16 0l-8 14z',
  cup: 'M7 4h10v5a5 5 0 01-10 0V4zM12 14v4M8 20h8M7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4',
  d20: 'M12 2.5l8.5 5v9l-8.5 5-8.5-5v-9l8.5-5zM12 8l5 8H7l5-8zM12 2.5V8M3.5 7.5L12 8l8.5-.5M7 16l-3.5.5M17 16l3.5.5M7 16l5 5.5 5-5.5',
  door: 'M6 21V5a6 6 0 0112 0v16H6zM15 13v1',
  end: 'M5 5l9 7-9 7V5zM18 5v14',
  eye: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM12 10v4',
  fill: 'M6 11l7-7 7 7-7 7-7-7zM4 15c-1 2-1.5 3-1.5 4a1.5 1.5 0 003 0c0-1-.5-2-1.5-4zM10 7L7 4',
  find: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M7.5 15h9',
  floor: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z',
  fog: 'M4 8c3-3 5 2 8 0s5 1 8-1M4 13c3-3 5 2 8 0s5 1 8-1M4 18c3-3 5 2 8 0s5 1 8-1',
  grid: 'M4 4h16v16H4V4zM4 12h16M12 4v16',
  hide: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM4 4l16 16',
  hourglass: 'M6 3h12M6 21h12M7 3c0 5 3 7 5 9 2-2 5-4 5-9M7 21c0-5 3-7 5-9 2 2 5 4 5 9',
  img: 'M4 5h16v14H4V5zM4 16l5-5 4 4 3-3 4 4',
  key: 'M8 11a4 4 0 100 8 4 4 0 000-8zM11 12l8-8M16 7l3 3',
  line: 'M5 19L19 5',
  link: 'M9 12h6M10 7H8a5 5 0 000 10h2M14 7h2a5 5 0 010 10h-2',
  lock: 'M6 11h12v9H6v-9zM8 11V8a4 4 0 018 0v3M12 14v3',
  log: 'M4 5h16v11H10l-4 4v-4H4V5zM8 9h8M8 12h5',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6zM9 4v14M15 6v14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  moon: 'M19 14A8 8 0 0110 4a8 8 0 109 10z',
  pin: 'M12 21s-6-6-6-11a6 6 0 0112 0c0 5-6 11-6 11zM12 9v2',
  play: 'M12 4a3 3 0 100 6 3 3 0 000-6zM6 20c0-5 2-8 6-8s6 3 6 8H6z',
  plus: 'M12 5v14M5 12h14',
  rect: 'M4 7h16v10H4z',
  ring: 'M12 9a6 6 0 100 12 6 6 0 000-12zM9 5l3-2 3 2-3 4-3-4z',
  robe: 'M9 3l3 2 3-2 5 5-3 3v10H7V11L4 8l5-5z',
  rock: 'M3 19l5-9 4 4 4-8 5 13H3z',
  sack: 'M9 7h6M9 3h6l-1 4c3 2 5 5 5 9 0 3-2 5-5 5h-4c-3 0-5-2-5-5 0-4 2-7 5-9L9 3z',
  save: 'M5 4h11l3 3v13H5V4zM8 4v5h7V4M8 20v-6h8v6',
  scroll: 'M6 4h11v13a3 3 0 003 3H8a3 3 0 01-3-3V5a1 1 0 011-1zM9 9h5M9 13h5',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z',
  skull: 'M5 11a7 7 0 0114 0c0 3-1 4-2 5v4H7v-4c-1-1-2-2-2-5zM9 11v1M15 11v1M10 20v-2M14 20v-2',
  staff: 'M8 21L15 8M15 8a3 3 0 113-3',
  star: 'M12 3v18M3 12h18M6 6l12 12M18 6L6 18',
  sword: 'M19 4l-9 9M19 4h-4l-8 8 4 4 8-8V4zM5 14l5 5M7.5 16.5L4 20',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  wall: 'M3 6h18v12H3V6zM3 12h18M9 6v6M15 12v6',
  wave: 'M3 9c3-3 5 2 9 0s6-2 9 0M3 15c3-3 5 2 9 0s6-2 9 0',
};
export type IconName = keyof typeof PATHS;
/** The strokes of an icon, for a drawing on the map. */
export const iconPath = (name: IconName): string => PATHS[name];
/** The colour of the plate an icon stands on. */
export type Plate = 'steel' | 'fire' | 'arcane' | 'frost' | 'nature' | 'gold' | 'blood' | 'wood' | 'stone';

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" aria-hidden width={size} height={size} viewBox="0 0 24 24">
      <path d={PATHS[name]} />
    </svg>
  );
}

export const IconPlate = ({ name, plate }: { name: IconName; plate: Plate }) => (
  <span className={`icon-plate plate-${plate}`} aria-hidden>
    <Icon name={name} size={28} />
  </span>
);
