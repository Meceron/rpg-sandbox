import { Canvas, hash01, type RGB } from './png';

const c = (r: number, g: number, b: number): RGB => [r, g, b];

/** Elwynn Forest: forest, lake, river, roads and Goldshire (1200x800). */
export function elwynnMap(): Buffer {
  const m = new Canvas(1200, 800, c(58, 96, 48)).noise(14, 3);
  // tree blotches
  for (let i = 0; i < 1400; i++) {
    const x = hash01(i, 1, 11) * 1200;
    const y = hash01(i, 2, 11) * 800;
    m.ellipse(x, y, 8 + hash01(i, 3, 11) * 10, 7 + hash01(i, 4, 11) * 9, c(36 + hash01(i, 5, 11) * 20, 74 + hash01(i, 6, 11) * 26, 38), 0);
  }
  // mountains in the north-east
  for (const [x, y, r] of [
    [980, 130, 90],
    [1080, 210, 80],
    [900, 60, 70],
    [1130, 90, 70],
  ] as const)
    m.ellipse(x, y, r, r * 0.7, c(112, 108, 100), 0.6, x).ellipse(x, y - 10, r * 0.5, r * 0.35, c(150, 148, 144), 0.4, y);
  // clearings
  m.ellipse(560, 380, 150, 100, c(92, 128, 64), 0.8, 5).ellipse(300, 600, 120, 80, c(84, 120, 60), 0.8, 9);
  // lake + river
  m.ellipse(900, 540, 120, 80, c(40, 92, 140), 1.2, 3).ellipse(900, 540, 95, 60, c(52, 112, 162), 1, 4);
  m.polyline(
    [
      [800, 500],
      [700, 440],
      [610, 470],
      [540, 560],
      [520, 680],
      [530, 800],
    ],
    22,
    c(46, 102, 150),
  );
  // roads (packed earth)
  const road = c(168, 140, 96);
  m.polyline(
    [
      [330, 0],
      [350, 120],
      [430, 240],
      [540, 340],
      [570, 400],
      [600, 520],
      [640, 660],
      [650, 800],
    ],
    16,
    road,
  );
  m.polyline(
    [
      [570, 400],
      [450, 430],
      [330, 470],
      [220, 560],
      [190, 640],
    ],
    11,
    road,
  );
  m.polyline(
    [
      [570, 400],
      [700, 330],
      [830, 290],
      [960, 260],
    ],
    11,
    road,
  );
  // Goldshire: a handful of houses and the inn
  for (const [x, y] of [
    [520, 350],
    [560, 340],
    [600, 360],
    [540, 400],
    [590, 410],
    [630, 395],
    [500, 390],
  ] as const)
    m.rect(x - 14, y - 10, x + 14, y + 10, c(120, 74, 44)).rect(x - 14, y - 14, x + 14, y - 8, c(150, 54, 40));
  m.rect(600, 436, 640, 462, c(132, 82, 46)).rect(600, 430, 640, 438, c(166, 62, 44)); // the inn
  // Stormwind (north): walls and towers
  m.rect(250, 30, 400, 110, c(150, 148, 150)).rect(262, 40, 388, 100, c(178, 172, 160));
  for (const x of [250, 325, 400]) m.ellipse(x, 30, 14, 14, c(128, 126, 130)).ellipse(x, 110, 14, 14, c(128, 126, 130));
  // abbey (north-west)
  m.rect(150, 160, 200, 200, c(176, 168, 150)).rect(160, 140, 190, 162, c(150, 60, 46));
  // mine entrances
  m.ellipse(200, 600, 20, 14, c(24, 20, 18)).ellipse(1040, 280, 18, 13, c(24, 20, 18));
  return m
    .vignette(0.5)
    .frame(c(70, 48, 22))
    .toPng();
}

/** The Deadmines: stone corridors, halls, a flooded dock and a pirate ship (1000x700). */
export function deadminesMap(): Buffer {
  const m = new Canvas(1000, 700, c(26, 22, 20)).noise(10, 5);
  const floor = c(86, 70, 52);
  const hall = c(104, 86, 62);
  // corridors
  m.polyline(
    [
      [70, 350],
      [200, 350],
      [300, 250],
      [440, 250],
    ],
    34,
    floor,
  );
  m.polyline(
    [
      [300, 250],
      [330, 400],
      [500, 400],
    ],
    34,
    floor,
  );
  m.polyline(
    [
      [500, 400],
      [640, 380],
      [760, 300],
      [860, 190],
    ],
    34,
    floor,
  );
  m.polyline(
    [
      [500, 400],
      [560, 540],
      [720, 560],
    ],
    34,
    floor,
  );
  // halls
  m.rect(40, 300, 130, 400, hall); // entrance cave
  m.rect(400, 190, 560, 310, hall); // foreman's hall
  m.rect(440, 350, 600, 450, hall); // the workshop
  m.rect(780, 120, 940, 250, hall); // VanCleef's cabin
  // the flooded dock + the ship
  m.ellipse(760, 560, 190, 110, c(34, 70, 110), 1, 3).ellipse(760, 560, 150, 80, c(44, 88, 130), 1, 4);
  m.rect(680, 540, 840, 580, c(112, 74, 40))
    .rect(690, 548, 830, 572, c(138, 94, 52))
    .rect(752, 470, 760, 548, c(96, 64, 36))
    .rect(716, 480, 796, 520, c(200, 190, 170));
  // machinery and crates in the workshop
  for (const [x, y] of [
    [470, 380],
    [520, 420],
    [570, 380],
  ] as const)
    m.rect(x - 14, y - 14, x + 14, y + 14, c(130, 98, 56)).rect(x - 8, y - 8, x + 8, y + 8, c(98, 70, 40));
  // pillars in the foreman's hall
  for (const [x, y] of [
    [430, 215],
    [530, 215],
    [430, 285],
    [530, 285],
  ] as const)
    m.ellipse(x, y, 11, 11, c(60, 52, 46));
  // torches
  for (const [x, y] of [
    [48, 308],
    [124, 392],
    [410, 200],
    [550, 300],
    [790, 130],
    [930, 240],
  ] as const)
    m.ellipse(x, y, 9, 9, c(255, 190, 80)).ellipse(x, y, 4, 4, c(255, 240, 160));
  return m
    .vignette(0.7)
    .frame(c(48, 34, 20))
    .toPng();
}

/** The Eastern Kingdoms, schematic (1200x800). */
export function kingdomsMap(): Buffer {
  const m = new Canvas(1200, 800, c(34, 78, 126)).noise(8, 9);
  for (let y = 0; y < 800; y += 40) m.line(0, y, 1200, y + 6, 1, c(46, 94, 142)); // sea texture
  const land = c(94, 130, 68);
  m.ellipse(560, 330, 250, 240, land, 1.4, 2)
    .ellipse(520, 600, 200, 150, land, 1.2, 6)
    .ellipse(650, 150, 150, 90, c(160, 172, 168), 1, 1);
  m.ellipse(560, 430, 120, 90, c(86, 118, 60), 0.8, 8).ellipse(420, 300, 90, 70, c(120, 100, 70), 0.9, 3); // highlands, mountains
  m.ellipse(740, 470, 60, 40, c(70, 100, 56), 0.8, 4);
  m.polyline(
    [
      [400, 210],
      [480, 280],
      [560, 330],
      [640, 440],
      [610, 560],
    ],
    8,
    c(160, 134, 92),
  ); // the great road
  return m
    .noise(6, 4)
    .vignette(0.5)
    .frame(c(70, 48, 22))
    .toPng();
}
