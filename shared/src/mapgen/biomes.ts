// The biomes of the map generator. A biome is DATA: how the terrain is laid out (shares of wall / water / difficult
// ground, how big the blobs are) and how it is painted (palette, what a "wall" cell looks like ...). Every biome is
// painted by the SAME renderer (render.ts), so the maps share one hand: same light (from the north-west), same shading,
// same outlines, same sprite scale. Only the palette and the sprites change.

export type RGB = [number, number, number];

/** What a wall cell is drawn as. */
export type WallKind = 'canopy' | 'deadtree' | 'rock' | 'solid' | 'pine';
/** What a difficult-ground cell is drawn as. */
export type DifficultKind = 'bush' | 'reeds' | 'rubble' | 'dune' | 'drift' | 'marram';
/** The little things scattered over open ground (and water). */
export type ScatterKind =
  | 'flower'
  | 'pebble'
  | 'tuft'
  | 'lily'
  | 'cactus'
  | 'log'
  | 'stump'
  | 'mushroom'
  | 'fern'
  | 'bones'
  | 'skull'
  | 'crystal'
  | 'stalagmite'
  | 'crate'
  | 'barrel'
  | 'beam'
  | 'ore'
  | 'floe'
  | 'shell'
  | 'starfish'
  | 'boat';

export interface Scatter {
  kind: ScatterKind;
  colors: RGB[];
  /** Chance per cell [0,1], about how many cells carry one. */
  density: number;
}

export interface BiomeStyle {
  /** How much noise bends the borders between terrains (hex sizes): 0.95 = organic (default), small = straighter, man-made edges (a mine). */
  warp?: number;
  /** A made floor (buildings): the ground gets this pattern instead of the natural patches. */
  floor?: 'planks' | 'slabs' | 'cobbles' | 'furrows' | 'furrowsdown';
  /** Open ground: two tones the texture blends between, and the colour of the lighter patches. */
  ground: [RGB, RGB];
  patch: RGB;
  /** What shows through where the ground is thin (realistic style); absent = brown earth. */
  bare?: RGB;
  /** Two tones the open ground turns into a few hexes away from the water (the grass behind a beach). */
  inland?: [RGB, RGB];
  wall: {
    kind: WallKind;
    /** The ground under the walls (seen between the sprites). */
    ground: RGB;
    /** Dark -> light: the sprite is shaded from the dark to the light end (light comes from the north-west). */
    colors: [RGB, RGB];
    /** A second hue the sprites vary towards (leaf colour of a dead tree, moss on rock ...). */
    accent: RGB;
  };
  difficult: { kind: DifficultKind; ground: RGB; colors: RGB[] };
  water: {
    shallow: RGB;
    deep: RGB;
    foam: RGB;
    /** How far from the shore the water is fully deep (hex sizes); absent = about one, a pond. */
    reach?: number;
    /** Waves break on the shore: lines of foam in the water, a wide strip of wet sand on land. */
    surf?: boolean;
  };
  /** Scattered over open ground. */
  floorScatter: Scatter[];
  /** Scattered over water. */
  waterScatter: Scatter[];
}

/** How the walkable ground is laid out: open country with clumps of walls, a cave (carved out of solid rock), or rooms joined by corridors with doors. */
export type Layout = 'open' | 'cave' | 'rooms';

export interface BiomeGen {
  /** Default 'open'. */
  layout?: Layout;
  /** Size of the blobs in hexes: bigger = fewer, larger clumps. */
  scale: number;
  /** The default share of the cells (0..1) that are walls, difficult ground and water. The user can change them. */
  wall: number;
  difficult: number;
  water: number;
  /** A river running across the map with a few fords (a ford is a crossing: open ground). */
  river: boolean;
  /** The water is a sea along one side of the map (the seed picks which; never the south, where the party arrives). */
  sea?: boolean;
  /** What the map edge leans to: a dense tree line, a flooded margin, nothing. */
  edge: 'wall' | 'water' | 'none';
  /** What a pocket of ground the party could never reach (cut off by walls / water) turns into. */
  pocket: 'wall' | 'water';
  /** How strongly difficult ground gathers around walls / around water (0..1; below 0 = it stays away). */
  nearWall: number;
  nearWater: number;
}

export interface BiomeDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** What the three sliders of the editor are called for this biome. */
  labels: { wall: string; difficult: string; water: string };
  gen: BiomeGen;
  style: BiomeStyle;
}

export const FOREST: BiomeDef = {
  id: 'forest',
  name: 'Erdő',
  icon: '🌲',
  description: 'Sűrű lombkoronák tisztásokkal, aljnövényzet a fák alatt, egy-két patak.',
  labels: { wall: 'Fák', difficult: 'Aljnövényzet', water: 'Víz' },
  gen: { scale: 4.5, wall: 0.3, difficult: 0.16, water: 0.05, river: true, edge: 'wall', pocket: 'wall', nearWall: 0.7, nearWater: 0.2 },
  style: {
    ground: [
      [64, 98, 46],
      [88, 122, 58],
    ],
    patch: [112, 136, 66],
    wall: {
      kind: 'canopy',
      ground: [26, 46, 30],
      colors: [
        [24, 62, 36],
        [104, 156, 72],
      ],
      accent: [66, 120, 58],
    },
    difficult: {
      kind: 'bush',
      ground: [46, 78, 40],
      colors: [
        [38, 82, 44],
        [78, 130, 58],
        [118, 160, 76],
      ],
    },
    water: { shallow: [96, 150, 152], deep: [38, 88, 116], foam: [196, 218, 204] },
    floorScatter: [
      {
        kind: 'flower',
        colors: [
          [238, 228, 118],
          [234, 234, 242],
          [222, 124, 146],
        ],
        density: 0.1,
      },
      {
        kind: 'tuft',
        colors: [
          [44, 88, 40],
          [96, 144, 64],
        ],
        density: 0.12,
      },
      { kind: 'pebble', colors: [[132, 128, 120]], density: 0.03 },
      {
        kind: 'fern',
        colors: [
          [40, 92, 46],
          [78, 140, 62],
        ],
        density: 0.07,
      },
      {
        kind: 'mushroom',
        colors: [
          [196, 58, 48],
          [214, 176, 120],
          [150, 100, 70],
        ],
        density: 0.035,
      },
      {
        kind: 'log',
        colors: [
          [88, 60, 40],
          [160, 122, 84],
        ],
        density: 0.03,
      },
      {
        kind: 'stump',
        colors: [
          [84, 58, 38],
          [170, 130, 90],
        ],
        density: 0.02,
      },
      { kind: 'bones', colors: [[228, 220, 198]], density: 0.008 },
    ],
    waterScatter: [
      {
        kind: 'lily',
        colors: [
          [72, 132, 74],
          [226, 214, 232],
        ],
        density: 0.03,
      },
    ],
  },
};

export const SWAMP: BiomeDef = {
  id: 'swamp',
  name: 'Mocsár',
  icon: '🐸',
  description: 'Sötét víz, iszapos sás, kidőlt és kiszáradt fák, a szárazabb földek szigetek.',
  labels: { wall: 'Száraz fák', difficult: 'Sás, iszap', water: 'Víz' },
  gen: { scale: 3.6, wall: 0.06, difficult: 0.3, water: 0.34, river: false, edge: 'water', pocket: 'water', nearWall: 0.1, nearWater: 0.75 },
  style: {
    ground: [
      [72, 84, 52],
      [96, 102, 62],
    ],
    patch: [120, 112, 68],
    wall: {
      kind: 'deadtree',
      ground: [62, 62, 44],
      colors: [
        [56, 48, 40],
        [136, 124, 100],
      ],
      accent: [92, 114, 54],
    },
    difficult: {
      kind: 'reeds',
      ground: [78, 68, 46],
      colors: [
        [96, 86, 46],
        [164, 152, 84],
        [190, 178, 104],
      ],
    },
    water: { shallow: [92, 120, 86], deep: [36, 60, 52], foam: [156, 174, 116] },
    floorScatter: [
      {
        kind: 'tuft',
        colors: [
          [58, 90, 44],
          [112, 128, 64],
        ],
        density: 0.16,
      },
      { kind: 'pebble', colors: [[118, 114, 104]], density: 0.05 },
      {
        kind: 'flower',
        colors: [
          [212, 196, 232],
          [232, 222, 140],
        ],
        density: 0.04,
      },
      {
        kind: 'mushroom',
        colors: [
          [190, 180, 140],
          [150, 168, 110],
          [200, 110, 90],
        ],
        density: 0.06,
      },
      {
        kind: 'log',
        colors: [
          [70, 60, 48],
          [132, 118, 92],
        ],
        density: 0.045,
      },
      {
        kind: 'stump',
        colors: [
          [70, 60, 46],
          [140, 124, 96],
        ],
        density: 0.03,
      },
      {
        kind: 'fern',
        colors: [
          [58, 96, 50],
          [104, 134, 66],
        ],
        density: 0.05,
      },
      { kind: 'bones', colors: [[214, 206, 184]], density: 0.022 },
    ],
    waterScatter: [
      {
        kind: 'lily',
        colors: [
          [70, 128, 66],
          [236, 204, 224],
        ],
        density: 0.12,
      },
    ],
  },
};

export const MEADOW: BiomeDef = {
  id: 'meadow',
  name: 'Mező',
  icon: '🌾',
  description: 'Nyílt, virágos rét magas fűvel, szikla-kibúvásokkal, egy patakkal és tóval.',
  labels: { wall: 'Sziklák', difficult: 'Magas fű, bokrok', water: 'Víz' },
  gen: { scale: 6, wall: 0.07, difficult: 0.14, water: 0.06, river: true, edge: 'none', pocket: 'wall', nearWall: 0.5, nearWater: 0.3 },
  style: {
    ground: [
      [98, 140, 64],
      [124, 162, 74],
    ],
    patch: [152, 172, 86],
    wall: {
      kind: 'rock',
      ground: [72, 100, 52],
      colors: [
        [92, 90, 86],
        [176, 172, 160],
      ],
      accent: [98, 132, 72],
    },
    difficult: {
      kind: 'bush',
      ground: [80, 118, 54],
      colors: [
        [62, 114, 52],
        [104, 152, 62],
        [146, 178, 84],
      ],
    },
    water: { shallow: [112, 172, 178], deep: [52, 112, 142], foam: [204, 226, 218] },
    floorScatter: [
      {
        kind: 'flower',
        colors: [
          [240, 226, 110],
          [238, 238, 244],
          [226, 124, 150],
          [150, 130, 214],
          [112, 160, 232],
        ],
        density: 0.3,
      },
      {
        kind: 'tuft',
        colors: [
          [70, 120, 52],
          [124, 164, 70],
        ],
        density: 0.2,
      },
      { kind: 'pebble', colors: [[140, 136, 126]], density: 0.02 },
      {
        kind: 'mushroom',
        colors: [
          [220, 70, 60],
          [220, 190, 140],
        ],
        density: 0.02,
      },
      {
        kind: 'log',
        colors: [
          [96, 68, 44],
          [168, 130, 90],
        ],
        density: 0.01,
      },
      {
        kind: 'stump',
        colors: [
          [90, 62, 40],
          [176, 138, 96],
        ],
        density: 0.008,
      },
      { kind: 'bones', colors: [[230, 222, 200]], density: 0.01 },
    ],
    waterScatter: [
      {
        kind: 'lily',
        colors: [
          [84, 144, 80],
          [240, 226, 236],
        ],
        density: 0.05,
      },
    ],
  },
};

export const DESERT: BiomeDef = {
  id: 'desert',
  name: 'Sivatag',
  icon: '🏜️',
  description: 'Homok dűnékkel, vörös sziklákkal, kaktuszokkal és egy-két oázissal.',
  labels: { wall: 'Sziklák', difficult: 'Dűnék', water: 'Oázis' },
  gen: { scale: 5.5, wall: 0.1, difficult: 0.28, water: 0.03, river: false, edge: 'none', pocket: 'wall', nearWall: 0.4, nearWater: 0.6 },
  style: {
    ground: [
      [214, 186, 128],
      [230, 206, 152],
    ],
    patch: [240, 220, 170],
    wall: {
      kind: 'rock',
      ground: [180, 148, 100],
      colors: [
        [116, 80, 56],
        [208, 160, 116],
      ],
      accent: [152, 112, 80],
    },
    difficult: {
      kind: 'dune',
      ground: [202, 170, 114],
      colors: [
        [154, 118, 76],
        [244, 222, 168],
      ],
    },
    water: { shallow: [124, 192, 182], deep: [40, 112, 122], foam: [232, 232, 192] },
    floorScatter: [
      { kind: 'pebble', colors: [[154, 134, 104]], density: 0.1 },
      {
        kind: 'tuft',
        colors: [
          [150, 130, 70],
          [194, 172, 92],
        ],
        density: 0.1,
      },
      {
        kind: 'cactus',
        colors: [
          [70, 122, 72],
          [100, 150, 86],
        ],
        density: 0.05,
      },
      { kind: 'bones', colors: [[238, 230, 208]], density: 0.03 },
      { kind: 'skull', colors: [[240, 232, 212]], density: 0.012 },
      {
        kind: 'log',
        colors: [
          [130, 110, 86],
          [200, 182, 150],
        ],
        density: 0.018,
      },
    ],
    waterScatter: [],
  },
};

export const SNOW: BiomeDef = {
  id: 'snow',
  name: 'Havas táj',
  icon: '❄️',
  description: 'Hófödte táj havas fenyőkkel, mély hóval és hófúvásokkal, jeges tavakkal és patakkal.',
  labels: { wall: 'Fenyők', difficult: 'Mély hó', water: 'Jeges víz' },
  gen: { scale: 5, wall: 0.18, difficult: 0.22, water: 0.06, river: true, edge: 'wall', pocket: 'wall', nearWall: 0.45, nearWater: 0.1 },
  style: {
    ground: [
      [206, 217, 229],
      [228, 236, 243],
    ],
    patch: [244, 248, 251],
    bare: [158, 172, 188],
    wall: {
      kind: 'pine',
      ground: [146, 164, 178],
      colors: [
        [24, 54, 48],
        [72, 112, 84],
      ],
      accent: [238, 245, 250],
    },
    difficult: {
      kind: 'drift',
      ground: [190, 205, 222],
      colors: [
        [138, 160, 190],
        [248, 251, 254],
      ],
    },
    water: { shallow: [168, 206, 220], deep: [44, 92, 124], foam: [236, 246, 250] },
    floorScatter: [
      { kind: 'pebble', colors: [[128, 134, 142]], density: 0.05 },
      {
        kind: 'tuft',
        colors: [
          [142, 126, 88],
          [178, 164, 122],
        ],
        density: 0.08,
      },
      {
        kind: 'log',
        colors: [
          [92, 74, 60],
          [206, 212, 216],
        ],
        density: 0.008,
      },
      {
        kind: 'stump',
        colors: [
          [84, 66, 52],
          [226, 232, 238],
        ],
        density: 0.012,
      },
      {
        kind: 'crystal',
        colors: [
          [150, 206, 238],
          [186, 226, 246],
        ],
        density: 0.01,
      },
      { kind: 'bones', colors: [[222, 212, 188]], density: 0.01 },
    ],
    waterScatter: [
      {
        kind: 'floe',
        colors: [
          [226, 240, 247],
          [202, 226, 238],
        ],
        density: 0.3,
      },
    ],
  },
};

export const COAST: BiomeDef = {
  id: 'coast',
  name: 'Tengerpart',
  icon: '🏖️',
  description: 'Tenger a pálya egyik oldalán hullámveréssel, homokos part, füves dűnék, sziklák, beljebb zöld rét.',
  labels: { wall: 'Sziklák', difficult: 'Füves dűnék', water: 'Tenger' },
  gen: { scale: 5, wall: 0.08, difficult: 0.14, water: 0.3, river: false, sea: true, edge: 'none', pocket: 'wall', nearWall: 0.2, nearWater: -0.4 },
  style: {
    ground: [
      [216, 196, 146],
      [232, 214, 168],
    ],
    patch: [242, 228, 188],
    bare: [186, 164, 118],
    inland: [
      [112, 142, 74],
      [138, 164, 86],
    ],
    wall: {
      kind: 'rock',
      ground: [150, 142, 118],
      colors: [
        [82, 84, 88],
        [180, 178, 170],
      ],
      accent: [108, 122, 92],
    },
    difficult: {
      kind: 'marram',
      ground: [208, 188, 136],
      colors: [
        [160, 134, 90],
        [96, 128, 66],
        [156, 170, 96],
        [246, 232, 190],
      ],
    },
    water: { shallow: [108, 190, 192], deep: [24, 84, 128], foam: [240, 248, 246], reach: 3.2, surf: true },
    floorScatter: [
      { kind: 'pebble', colors: [[150, 146, 138]], density: 0.06 },
      {
        kind: 'tuft',
        colors: [
          [104, 136, 68],
          [160, 172, 98],
        ],
        density: 0.12,
      },
      {
        kind: 'shell',
        colors: [
          [246, 236, 220],
          [234, 190, 172],
          [214, 196, 222],
        ],
        density: 0.08,
      },
      {
        kind: 'starfish',
        colors: [
          [226, 112, 72],
          [214, 84, 92],
        ],
        density: 0.025,
      },
      {
        kind: 'log',
        colors: [
          [138, 122, 102],
          [208, 196, 174],
        ],
        density: 0.014,
      },
      {
        kind: 'boat',
        colors: [
          [128, 84, 50],
          [188, 142, 92],
        ],
        density: 0.004,
      },
      {
        kind: 'flower',
        colors: [
          [238, 226, 120],
          [238, 238, 244],
          [214, 132, 170],
        ],
        density: 0.14,
      },
      { kind: 'bones', colors: [[238, 230, 210]], density: 0.008 },
    ],
    waterScatter: [],
  },
};

export const CAVE: BiomeDef = {
  id: 'cave',
  name: 'Barlang',
  icon: '🕳️',
  description: 'Természetes barlang: kanyargó járatok és termek tömör sziklában, cseppkövek, kristályok, föld alatti tavak.',
  labels: { wall: 'Kőzet', difficult: 'Törmelék', water: 'Tó' },
  gen: { layout: 'cave', scale: 2.8, wall: 0.62, difficult: 0.1, water: 0.07, river: false, edge: 'wall', pocket: 'wall', nearWall: 0.7, nearWater: 0.2 },
  style: {
    ground: [
      [96, 88, 80],
      [118, 108, 94],
    ],
    patch: [136, 124, 106],
    wall: {
      kind: 'solid',
      ground: [58, 52, 50],
      colors: [
        [30, 27, 29],
        [158, 146, 130],
      ],
      accent: [74, 92, 112],
    },
    difficult: {
      kind: 'rubble',
      ground: [84, 76, 68],
      colors: [
        [72, 66, 60],
        [156, 146, 132],
      ],
    },
    water: { shallow: [78, 120, 138], deep: [16, 42, 60], foam: [156, 196, 204] },
    floorScatter: [
      { kind: 'pebble', colors: [[124, 116, 104]], density: 0.06 },
      {
        kind: 'stalagmite',
        colors: [
          [100, 92, 84],
          [176, 166, 150],
        ],
        density: 0.05,
      },
      {
        kind: 'crystal',
        colors: [
          [110, 200, 232],
          [196, 124, 232],
        ],
        density: 0.03,
      },
      {
        kind: 'mushroom',
        colors: [
          [120, 220, 200],
          [200, 140, 230],
          [230, 210, 120],
        ],
        density: 0.035,
      },
      { kind: 'bones', colors: [[222, 214, 192]], density: 0.012 },
    ],
    waterScatter: [],
  },
};

export const MINE: BiomeDef = {
  id: 'mine',
  name: 'Bánya',
  icon: '⛏️',
  description: 'Bánya vagy kazamata: szobák és folyosók ajtókkal, fatámaszok, ládák, hordók, érctömbök, elárasztott aknák.',
  labels: { wall: 'Kőzet', difficult: 'Törmelék', water: 'Víz' },
  gen: { layout: 'rooms', scale: 3.4, wall: 0.55, difficult: 0.05, water: 0.05, river: false, edge: 'wall', pocket: 'wall', nearWall: 0.15, nearWater: 0.4 },
  style: {
    warp: 0.3,
    ground: [
      [112, 98, 80],
      [132, 116, 92],
    ],
    patch: [146, 128, 100],
    wall: {
      kind: 'solid',
      ground: [56, 47, 40],
      colors: [
        [34, 29, 26],
        [146, 124, 100],
      ],
      accent: [96, 78, 56],
    },
    difficult: {
      kind: 'rubble',
      ground: [96, 84, 70],
      colors: [
        [80, 70, 60],
        [158, 142, 120],
      ],
    },
    water: { shallow: [88, 108, 104], deep: [22, 38, 44], foam: [150, 170, 160] },
    floorScatter: [
      { kind: 'pebble', colors: [[130, 118, 100]], density: 0.05 },
      {
        kind: 'beam',
        colors: [
          [124, 88, 54],
          [82, 58, 38],
        ],
        density: 0.05,
      },
      {
        kind: 'crate',
        colors: [
          [154, 114, 70],
          [108, 78, 48],
        ],
        density: 0.03,
      },
      {
        kind: 'barrel',
        colors: [
          [124, 86, 52],
          [72, 72, 80],
        ],
        density: 0.025,
      },
      {
        kind: 'ore',
        colors: [
          [214, 184, 72],
          [124, 176, 224],
        ],
        density: 0.025,
      },
      { kind: 'bones', colors: [[222, 214, 192]], density: 0.008 },
    ],
    waterScatter: [],
  },
};

/** Every biome; a new one is one more entry (data), the renderer and the generator need no change. */
export const BIOMES: BiomeDef[] = [FOREST, SWAMP, MEADOW, DESERT, SNOW, COAST, CAVE, MINE];

export const biomeById = (id: string): BiomeDef | undefined => BIOMES.find((b) => b.id === id);
