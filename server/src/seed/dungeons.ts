// The WoW book's dungeon maps as battle maps of the atlas (hex grid, terrain, entrance), each below the zone it lies in.
// The pictures come from `npm run import:maps` (the official book maps, local only); the walkable layout is in
// dungeon-terrain.ts. The Deadmines are older and are made by the zone importer / demo seed.
import { WOW_MAPS } from '../import/maps';
import { DUNGEON_LAYOUTS } from './dungeon-terrain';

export interface DungeonSpec {
  /** Key in DUNGEON_LAYOUTS. */
  key: string;
  name: string;
  /** Name of the atlas map it is a part of (the zone; Azjol-Nerub has none in Classic, it hangs below the world). */
  parent: string;
  /** The pin of the parent map that leads here (matched by title); made at `pinAt` when the parent has none. */
  pin: RegExp | null;
  pinAt?: { x: number; y: number; note: string };
  /** WOW_MAPS key of the picture (the Player Version: no secrets of the DM). */
  image: string;
  description: string;
}

export const DUNGEONS: DungeonSpec[] = [
  {
    key: 'azjolNerub',
    name: 'Azjol-Nerub',
    parent: 'Azeroth',
    pin: null,
    image: 'azjol-nerub-player',
    description: 'A nerubiak földalatti királysága: két nagy barlangrendszer, hidak, odúk és a trónterem. 10 láb / mező.',
  },
  {
    key: 'blackfathom',
    name: 'Blackfathom Deeps',
    parent: 'Ashenvale',
    pin: /Blackfathom/i,
    pinAt: { x: 0.12, y: 0.3, note: 'A tengerparton, Zoram’gar közelében.' },
    image: 'blackfathom-player',
    description: 'Az Ashenvale partvidékén elsüllyedt templom és barlangjai, Aku’mai és a Twilight’s Hammer fészke. 10 láb / mező.',
  },
  {
    key: 'direMaul',
    name: 'Dire Maul',
    parent: 'Feralas',
    pin: /Dire Maul/i,
    image: 'dire-maul-player',
    description: 'Az ősi elf város romjai: három negyed (Warpwood, Capital Gardens, Gordok Commons) és a Pusilin-kert. 10 láb / mező.',
  },
  {
    key: 'onyxia',
    name: "Onyxia's Lair",
    parent: 'Dustwallow Marsh',
    pin: /Onyxia/i,
    image: 'onyxia-player',
    description: 'A sárkány barlangja a Dustwallow Marsh szikláiban: alagút, lávás kamrák és Onyxia fészke. 10 láb / mező.',
  },
  {
    key: 'scarlet',
    name: 'Scarlet Monastery',
    parent: 'Tirisfal Glades',
    pin: /Scarlet Monastery/i,
    image: 'scarlet-player',
    description: 'A Skarlát Keresztes Hadjárat kolostora: könyvtár, fegyvertár, katedrális és temető. 10 láb / mező.',
  },
  {
    key: 'shadowfang',
    name: 'Shadowfang Keep',
    parent: 'Silverpine Forest',
    pin: /Shadowfang/i,
    image: 'shadowfang-player',
    description: 'Arugal és a farkasemberek vára a Silverpine Forest dombján: udvar, kriptabörtön és a lenti barlangok. 10 láb / mező.',
  },
];

export const dungeonLayout = (d: DungeonSpec) => DUNGEON_LAYOUTS[d.key];
export const dungeonImage = (d: DungeonSpec) => WOW_MAPS.find((m) => m.key === d.image)!;
