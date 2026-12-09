// The biomes of the map generator. A biome is DATA: how the terrain is laid out (shares of wall / water / difficult
// ground, how big the blobs are) and how it is painted (palette, what a "wall" cell looks like ...). Every biome is
// painted by the SAME renderer (render.ts), so the maps share one hand: same light (from the north-west), same shading,
// same outlines, same sprite scale. Only the palette and the sprites change.

export type RGB = [number, number, number];

/** What a wall cell is drawn as. */
export type WallKind = 'canopy' | 'deadtree' | 'rock';
/** What a difficult-ground cell is drawn as. */
export type DifficultKind = 'bush' | 'reeds' | 'rubble';
/** The little things scattered over open ground (and water). */
export type ScatterKind = 'flower' | 'pebble' | 'tuft' | 'lily';

export interface Scatter {
  kind: ScatterKind;
  colors: RGB[];
  /** Chance per cell [0,1], about how many cells carry one. */
  density: number;
}

export interface BiomeStyle {
  /** Open ground: two tones the texture blends between, and the colour of the lighter patches. */
  ground: [RGB, RGB];
  patch: RGB;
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
  water: { shallow: RGB; deep: RGB; foam: RGB };
  /** Scattered over open ground. */
  floorScatter: Scatter[];
  /** Scattered over water. */
  waterScatter: Scatter[];
}

export interface BiomeGen {
  /** Size of the blobs in hexes: bigger = fewer, larger clumps. */
  scale: number;
  /** The default share of the cells (0..1) that are walls, difficult ground and water. The user can change them. */
  wall: number;
  difficult: number;
  water: number;
  /** A river running across the map with a few fords (a ford is a crossing: open ground). */
  river: boolean;
  /** What the map edge leans to: a dense tree line, a flooded margin, nothing. */
  edge: 'wall' | 'water' | 'none';
  /** What a pocket of ground the party could never reach (cut off by walls / water) turns into. */
  pocket: 'wall' | 'water';
  /** How strongly difficult ground gathers around walls / around water (0..1). */
  nearWall: number;
  nearWater: number;
}

export interface BiomeDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  gen: BiomeGen;
  style: BiomeStyle;
}

export const FOREST: BiomeDef = {
  id: 'forest',
  name: 'Erdő',
  icon: '🌲',
  description: 'Sűrű lombkoronák tisztásokkal, aljnövényzet a fák alatt, egy-két patak.',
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

/** Every biome; a new one is one more entry (data), the renderer and the generator need no change. */
export const BIOMES: BiomeDef[] = [FOREST, SWAMP];

export const biomeById = (id: string): BiomeDef | undefined => BIOMES.find((b) => b.id === id);
