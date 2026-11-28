// The WoW Classic zone maps as an interactive atlas: for every zone picture the places on it (towns, cities, dungeons) and
// the neighbouring zones (a pin that leads to the next map, placed where that zone's name is printed on the parchment).
// The PICTURES are not part of the repository: the importer (npm run import:zones) reads them from a folder you saved them to.
// All coordinates are fractions of the picture (x from the left, y from the top).
import type { PinKind } from '@rpg/shared';

export interface ZonePin {
  x: number;
  y: number;
  kind: PinKind;
  title: string;
  note?: string;
  /** Key of the zone this pin leads to ('deadmines' = the existing dungeon map). */
  to?: string;
}

export interface Zone {
  key: string;
  name: string;
  /** Names an existing map may already have (the demo atlas): such a map is reused, not duplicated. */
  aliases?: string[];
  continent: 'kalimdor' | 'eastern';
  /** The picture's file name in the folder (matched without regard to case). */
  file: string;
  /** Where the zone lies on the world map picture (the pin on the continent view). */
  at: { x: number; y: number };
  pins: ZonePin[];
}

export const WORLD_FILE = 'azeroth.jpg';

export const CONTINENTS = {
  kalimdor: { name: 'Kalimdor', aliases: [] as string[], at: { x: 0.27, y: 0.55 }, crop: { x: 0.12, y: 0.12, w: 0.36, h: 0.76 }, note: 'A nyugati kontinens: erdők, sivatagok, a Barrens.' },
  eastern: { name: 'Keleti Királyságok', aliases: ['Eastern Kingdoms'], at: { x: 0.77, y: 0.6 }, crop: { x: 0.6, y: 0.06, w: 0.32, h: 0.78 }, note: 'Stormwind, Elwynn, Westfall és a többi emberi föld.' },
} as const;

const town = (x: number, y: number, title: string, note?: string): ZonePin => ({ x, y, kind: 'town', title, ...(note ? { note } : {}) });
const city = (x: number, y: number, title: string, note?: string): ZonePin => ({ x, y, kind: 'castle', title, ...(note ? { note } : {}) });
const dungeon = (x: number, y: number, title: string, note?: string): ZonePin => ({ x, y, kind: 'dungeon', title, ...(note ? { note } : {}) });
const place = (x: number, y: number, title: string, note?: string): ZonePin => ({ x, y, kind: 'place', title, ...(note ? { note } : {}) });
const peak = (x: number, y: number, title: string): ZonePin => ({ x, y, kind: 'mountain', title });
/** A pin to a neighbouring zone, at the place of its name on the parchment; the title is filled in from the zone's name. */
const to = (x: number, y: number, key: string): ZonePin => ({ x, y, kind: 'place', title: '', to: key });

export const ZONES: Zone[] = [
  // ---------------- Kalimdor ----------------
  {
    key: 'teldrassil', name: 'Teldrassil', continent: 'kalimdor', file: 'Teldrassil.jpg', at: { x: 0.19, y: 0.19 },
    pins: [
      city(0.26, 0.67, 'Darnassus', 'A főváros a hatalmas fa lábánál.'), town(0.55, 0.61, 'Dolanaar'), town(0.6, 0.43, 'Shadowglen'), town(0.66, 0.62, 'Starbreeze Village'),
      place(0.38, 0.28, 'The Oracle Glade'), { x: 0.55, y: 0.88, kind: 'town', title: "Rut'theran Village", note: 'Innen hajó visz Darkshore-ra.', to: 'darkshore' },
    ],
  },
  {
    key: 'darkshore', name: 'Darkshore', continent: 'kalimdor', file: 'Darkshore.webp', at: { x: 0.25, y: 0.31 },
    pins: [
      { x: 0.38, y: 0.47, kind: 'town', title: 'Auberdine', note: 'Innen hajó visz Teldrassilra.', to: 'teldrassil' }, place(0.59, 0.16, 'Ruins of Mathystra'), place(0.46, 0.36, "Bashal'Aran"), place(0.4, 0.55, "Ameth'Aran"), place(0.44, 0.78, 'Grove of the Ancients'),
      to(0.64, 0.61, 'felwood'), place(0.85, 0.27, 'Moonglade', 'Külön térkép nincs hozzá.'),
    ],
  },
  {
    key: 'ashenvale', name: 'Ashenvale', continent: 'kalimdor', file: 'Ashenvale.webp', at: { x: 0.3, y: 0.38 },
    pins: [
      dungeon(0.12, 0.3, 'Blackfathom Deeps', 'A tengerparton, Zoram\u2019gar közelében.'), town(0.38, 0.54, 'Astranaar'), town(0.14, 0.23, "Zoram'gar Outpost"), town(0.29, 0.39, "Maestra's Post"), place(0.61, 0.53, 'Raynewood Retreat'), town(0.72, 0.64, 'Splintertree Post'), town(0.91, 0.58, 'Warsong Lumber Camp'),
      to(0.57, 0.16, 'felwood'), to(0.14, 0.88, 'stonetalon'), to(0.97, 0.62, 'barrens'),
    ],
  },
  {
    key: 'azshara', name: 'Azshara', continent: 'kalimdor', file: 'Azshara.webp', at: { x: 0.37, y: 0.36 },
    pins: [place(0.38, 0.55, 'Ruins of Eldarath'), place(0.78, 0.45, 'Temple of Arkkoran'), place(0.59, 0.58, 'The Bay of Storms'), place(0.29, 0.74, 'The Forlorn Ridge'), to(0.14, 0.24, 'winterspring')],
  },
  {
    key: 'felwood', name: 'Felwood', continent: 'kalimdor', file: 'Felwood.webp', at: { x: 0.3, y: 0.31 },
    pins: [town(0.62, 0.11, 'Talonbranch Glade'), town(0.45, 0.5, 'Bloodvenom Post'), town(0.52, 0.8, 'Emerald Sanctuary'), place(0.35, 0.6, 'Jaedenar'), place(0.49, 0.23, 'Irontree Woods'), to(0.84, 0.15, 'winterspring'), place(0.71, 0.56, 'Mount Hyjal', 'Külön térkép nincs hozzá.')],
  },
  {
    key: 'winterspring', name: 'Winterspring', continent: 'kalimdor', file: 'Winterspring.webp', at: { x: 0.33, y: 0.25 },
    pins: [town(0.61, 0.36, 'Everlook'), place(0.48, 0.13, 'Frostsaber Rock'), town(0.48, 0.28, 'Starfall Village'), place(0.62, 0.83, 'Darkwhisper Gorge'), to(0.13, 0.41, 'felwood'), place(0.36, 0.71, 'Mount Hyjal', 'Külön térkép nincs hozzá.')],
  },
  {
    key: 'stonetalon', name: 'Stonetalon Mountains', continent: 'kalimdor', file: 'Stonetalon.jpg', at: { x: 0.24, y: 0.44 },
    pins: [place(0.37, 0.13, 'Stonetalon Peak'), town(0.44, 0.55, 'Sun Rock Retreat'), place(0.69, 0.46, 'Windshear Crag'), place(0.32, 0.67, 'The Charred Vale'), to(0.82, 0.16, 'ashenvale'), to(0.21, 0.9, 'desolace'), to(0.88, 0.95, 'barrens')],
  },
  {
    key: 'mulgore', name: 'Mulgore', continent: 'kalimdor', file: 'Mulgore.jpg', at: { x: 0.26, y: 0.56 },
    pins: [city(0.39, 0.27, 'Thunder Bluff'), town(0.49, 0.62, 'Bloodhoof Village'), place(0.59, 0.22, 'Red Rocks'), place(0.48, 0.78, 'Red Cloud Mesa'), place(0.64, 0.79, 'Bramblescar'), to(0.85, 0.57, 'barrens')],
  },
  {
    key: 'barrens', name: 'The Barrens', aliases: ['Barrens'], continent: 'kalimdor', file: 'Barrens.webp', at: { x: 0.31, y: 0.52 },
    pins: [
      town(0.49, 0.26, 'Crossroads', 'A kereszteződés erődítménye.'), dungeon(0.47, 0.33, 'Wailing Caverns'), town(0.61, 0.34, 'Ratchet'), town(0.45, 0.61, 'Camp Taurajo'), city(0.59, 0.59, 'Northwatch Hold'),
      dungeon(0.47, 0.87, 'Razorfen Kraul'), dungeon(0.5, 0.9, 'Razorfen Downs'),
      to(0.19, 0.12, 'stonetalon'), to(0.68, 0.22, 'durotar'), to(0.24, 0.47, 'mulgore'), to(0.31, 0.91, 'thousand'),
    ],
  },
  {
    key: 'durotar', name: 'Durotar', continent: 'kalimdor', file: 'Durotar.jpg', at: { x: 0.35, y: 0.49 },
    pins: [city(0.47, 0.05, 'Orgrimmar', 'Az orkok fővárosa.'), town(0.53, 0.46, 'Razor Hill'), place(0.42, 0.63, 'Valley of Trials'), town(0.54, 0.75, "Sen'jin Village"), place(0.66, 0.83, 'Echo Isles'), to(0.11, 0.44, 'barrens')],
  },
  {
    key: 'desolace', name: 'Desolace', continent: 'kalimdor', file: 'Desolace.webp', at: { x: 0.19, y: 0.5 },
    pins: [town(0.64, 0.1, "Nijel's Point"), city(0.55, 0.3, 'Thunder Axe Fortress'), place(0.76, 0.22, 'Sargeron'), place(0.51, 0.59, 'Kodo Graveyard'), place(0.33, 0.57, 'Valley of Spears'), place(0.52, 0.79, 'Mannoroc Coven'), dungeon(0.3, 0.62, 'Maraudon', 'A bejárat a Shadowbreak Ravine környékén van.'), to(0.93, 0.08, 'stonetalon')],
  },
  {
    key: 'feralas', name: 'Feralas', continent: 'kalimdor', file: 'Feralas.webp', at: { x: 0.19, y: 0.62 },
    pins: [city(0.3, 0.49, 'Feathermoon Stronghold'), town(0.75, 0.4, 'Camp Mojache'), dungeon(0.57, 0.41, 'Dire Maul'), place(0.47, 0.25, 'The Twin Colossals'), place(0.59, 0.59, 'The High Wilderness'), place(0.29, 0.78, 'Isle of Dread'), place(0.86, 0.47, 'The Lower Wilds'), to(0.84, 0.13, 'mulgore'), to(0.74, 0.91, 'silithus')],
  },
  {
    key: 'dustwallow', name: 'Dustwallow Marsh', continent: 'kalimdor', file: 'Dustwallow.webp', at: { x: 0.34, y: 0.62 },
    pins: [city(0.68, 0.43, 'Theramore Isle'), town(0.36, 0.28, 'Brackenwall Village'), town(0.42, 0.14, 'Blackhoof Village'), town(0.46, 0.45, 'Direhorn Post'), town(0.41, 0.77, 'Mudsprocket'), place(0.44, 0.63, 'Stonemaul Ruins'), place(0.52, 0.66, 'Wyrmbog'), dungeon(0.53, 0.78, "Onyxia's Lair"), place(0.78, 0.19, 'Alcaz Island'), to(0.11, 0.52, 'barrens')],
  },
  {
    key: 'thousand', name: 'Thousand Needles', continent: 'kalimdor', file: 'ThousandNeeldes.webp', at: { x: 0.26, y: 0.64 },
    pins: [town(0.44, 0.55, 'Freewind Post'), place(0.32, 0.21, 'The Great Lift', 'Lift a Barrens felé.'), place(0.81, 0.72, 'The Shimmering Flats'), to(0.32, 0.12, 'barrens'), to(0.7, 0.23, 'dustwallow'), to(0.22, 0.85, 'ungoro')],
  },
  {
    key: 'tanaris', name: 'Tanaris', continent: 'kalimdor', file: 'Tanaris.webp', at: { x: 0.3, y: 0.75 },
    pins: [dungeon(0.36, 0.14, "Zul'Farrak"), town(0.51, 0.28, 'Gadgetzan'), town(0.65, 0.19, 'Steamwheedle Port'), dungeon(0.64, 0.48, 'Caverns of Time'), place(0.36, 0.79, 'Uldum'), place(0.45, 0.41, 'Abyssal Sands'), to(0.11, 0.26, 'ungoro')],
  },
  {
    key: 'ungoro', name: "Un'Goro Crater", continent: 'kalimdor', file: 'Ungoro.webp', at: { x: 0.24, y: 0.74 },
    pins: [town(0.52, 0.13, "Marshal's Refuge"), peak(0.5, 0.57, 'Fire Plume Ridge'), to(0.04, 0.5, 'silithus'), to(0.9, 0.9, 'tanaris'), to(0.9, 0.1, 'thousand')],
  },
  {
    key: 'silithus', name: 'Silithus', continent: 'kalimdor', file: 'Silithus.webp', at: { x: 0.19, y: 0.78 },
    pins: [town(0.55, 0.33, 'Cenarion Hold'), town(0.64, 0.49, 'Southwind Village'), place(0.6, 0.67, "Hive'Regal"), place(0.48, 0.2, "Hive'Ashi"), place(0.34, 0.53, "Hive'Zora"), town(0.8, 0.18, "Valor's Rest"), dungeon(0.36, 0.83, "Ruins of Ahn'Qiraj"), dungeon(0.22, 0.82, "Temple of Ahn'Qiraj"), place(0.35, 0.35, 'Twilight Post'), to(0.87, 0.54, 'ungoro'), to(0.15, 0.1, 'feralas')],
  },

  // ---------------- Eastern Kingdoms ----------------
  {
    key: 'tirisfal', name: 'Tirisfal Glades', continent: 'eastern', file: 'Tirisfal.jpg', at: { x: 0.7, y: 0.24 },
    pins: [city(0.62, 0.75, 'Undercity', 'A Hátrahagyottak földalatti fővárosa.'), town(0.6, 0.54, 'Brill'), town(0.33, 0.62, 'Deathknell'), place(0.48, 0.36, 'Agamand Mills'), dungeon(0.85, 0.34, 'Scarlet Monastery'), to(0.32, 0.85, 'silverpine'), to(0.85, 0.91, 'alterac'), to(0.97, 0.5, 'wplague')],
  },
  {
    key: 'silverpine', name: 'Silverpine Forest', continent: 'eastern', file: 'Silverpine.jpg', at: { x: 0.68, y: 0.3 },
    pins: [city(0.65, 0.25, 'Fenris Isle'), dungeon(0.61, 0.65, 'Shadowfang Keep', 'Az Ambermill melletti várban.'), town(0.47, 0.77, 'Pyrewood Village'), town(0.41, 0.39, 'The Sepulcher'), to(0.88, 0.4, 'alterac'), to(0.84, 0.83, 'hillsbrad'), to(0.8, 0.05, 'tirisfal')],
  },
  {
    key: 'hillsbrad', name: 'Hillsbrad Foothills', continent: 'eastern', file: 'Hillsbrad.webp', at: { x: 0.73, y: 0.3 },
    pins: [town(0.62, 0.16, 'Tarren Mill'), town(0.48, 0.57, 'Southshore'), place(0.32, 0.37, 'Hillsbrad Fields'), dungeon(0.77, 0.4, 'Durnholde Keep', 'Az Old Hillsbrad-i erőd.'), place(0.27, 0.61, 'Azurelode Mine'), city(0.7, 0.77, 'Dun Garok'), to(0.22, 0.07, 'alterac'), to(0.9, 0.64, 'arathi')],
  },
  {
    key: 'alterac', name: 'Alterac Mountains', continent: 'eastern', file: 'Alterac.webp', at: { x: 0.77, y: 0.27 },
    pins: [city(0.13, 0.67, 'Dalaran', 'A varázslók városa.'), town(0.62, 0.42, 'Strahnbrad'), place(0.4, 0.51, 'Ruins of Alterac'), place(0.15, 0.12, 'Lordamere Lake'), to(0.77, 0.15, 'wplague'), to(0.23, 0.93, 'hillsbrad')],
  },
  {
    key: 'arathi', name: 'Arathi Highlands', continent: 'eastern', file: 'Arathi.webp', at: { x: 0.76, y: 0.34 },
    pins: [city(0.17, 0.63, 'Stromgarde Keep'), town(0.41, 0.44, 'Refuge Pointe'), town(0.7, 0.41, 'Hammerfall'), place(0.5, 0.43, "Dabyrie's Farmstead"), place(0.61, 0.72, 'Witherbark Village'), place(0.12, 0.37, "Galen's Fall"), place(0.26, 0.25, 'Northfold Manor'), place(0.55, 0.58, "Go'Shek Farm"), place(0.22, 0.79, "Faldir's Cove"), to(0.03, 0.4, 'hillsbrad'), to(0.45, 0.97, 'wetlands'), to(0.97, 0.4, 'hinterlands')],
  },
  {
    key: 'hinterlands', name: 'The Hinterlands', continent: 'eastern', file: 'Hintelands.jpg', at: { x: 0.82, y: 0.31 },
    pins: [place(0.63, 0.2, 'Seradane'), town(0.13, 0.49, 'Aerie Peak'), place(0.3, 0.49, "Quel'Danil Lodge"), place(0.55, 0.41, 'Skulk Rock'), place(0.47, 0.65, 'The Altar of Zul'), place(0.59, 0.74, "Jintha'Alor"), town(0.77, 0.82, 'Revantusk Village'), to(0.15, 0.14, 'wplague')],
  },
  {
    key: 'wplague', name: 'Western Plaguelands', continent: 'eastern', file: 'WesternPlaguelands.webp', at: { x: 0.8, y: 0.22 },
    pins: [town(0.42, 0.12, 'Hearthglen'), town(0.43, 0.68, 'Andorhal'), place(0.27, 0.59, 'The Bulwark'), dungeon(0.69, 0.75, 'Scholomance', 'A Caer Darrow szigetén.'), to(0.03, 0.3, 'tirisfal'), to(0.05, 0.9, 'alterac'), to(0.95, 0.9, 'hinterlands'), to(0.97, 0.4, 'eplague')],
  },
  {
    key: 'eplague', name: 'Eastern Plaguelands', continent: 'eastern', file: 'EasternPlaguelands.webp', at: { x: 0.86, y: 0.17 },
    pins: [dungeon(0.27, 0.1, 'Stratholme'), place(0.66, 0.12, "Zul'Mashar"), place(0.29, 0.28, 'Plaguewood'), town(0.55, 0.67, "Corin's Crossing"), town(0.79, 0.71, "Tyr's Hand"), place(0.35, 0.81, 'Darrowshire'), city(0.8, 0.77, "Light's Hope Chapel"), to(0.16, 0.12, 'wplague')],
  },
  {
    key: 'wetlands', name: 'Wetlands', continent: 'eastern', file: 'Wetlands.jpg', at: { x: 0.7, y: 0.4 },
    pins: [town(0.11, 0.58, 'Menethil Harbor'), city(0.48, 0.14, 'Dun Modr'), dungeon(0.83, 0.68, 'Grim Batol'), place(0.35, 0.46, "Whelgar's Excavation Site"), place(0.53, 0.73, 'Dun Algaz'), to(0.08, 0.9, 'dunmorogh'), to(0.5, 0.03, 'arathi'), to(0.7, 0.96, 'lochmodan')],
  },
  {
    key: 'dunmorogh', name: 'Dun Morogh', continent: 'eastern', file: 'DunMorogh.jpg', at: { x: 0.72, y: 0.5 },
    pins: [city(0.54, 0.29, 'Ironforge', 'A törpék hegy-fővárosa.'), town(0.45, 0.52, 'Kharanos'), town(0.29, 0.43, 'Brewnall Village'), place(0.63, 0.58, "Gol'Bolar Quarry"), town(0.26, 0.74, 'Coldridge Valley'), to(0.79, 0.08, 'wetlands'), to(0.59, 0.83, 'searing'), to(0.95, 0.5, 'lochmodan')],
  },
  {
    key: 'lochmodan', name: 'Loch Modan', continent: 'eastern', file: 'LochModan.webp', at: { x: 0.79, y: 0.5 },
    pins: [place(0.47, 0.15, 'Stonewrought Dam'), town(0.35, 0.51, 'Thelsamar'), town(0.71, 0.23, "Mo'grosh Stronghold"), place(0.68, 0.63, "Ironband's Excavation Site"), place(0.51, 0.48, 'The Loch'), to(0.19, 0.91, 'dunmorogh'), to(0.9, 0.95, 'badlands'), to(0.47, 0.03, 'wetlands')],
  },
  {
    key: 'badlands', name: 'Badlands', continent: 'eastern', file: 'Badlands.webp', at: { x: 0.81, y: 0.57 },
    pins: [dungeon(0.43, 0.12, 'Uldaman'), city(0.43, 0.31, 'Angor Fortress'), town(0.04, 0.46, 'Kargath'), place(0.11, 0.84, 'Dustbelch Grotto'), place(0.81, 0.53, 'Lethlor Ravine'), to(0.38, 0.13, 'lochmodan')],
  },
  {
    key: 'searing', name: 'Searing Gorge', continent: 'eastern', file: 'SearingGorge.webp', at: { x: 0.77, y: 0.55 },
    pins: [town(0.37, 0.29, 'Thorium Point'), place(0.55, 0.45, 'The Cauldron'), dungeon(0.46, 0.85, 'Blackrock Mountain'), place(0.81, 0.13, 'Stonewrought Pass', 'Az út Loch Modan felé.'), to(0.5, 0.97, 'burning'), to(0.5, 0.03, 'dunmorogh')],
  },
  {
    key: 'burning', name: 'Burning Steppes', continent: 'eastern', file: 'BurningSteppes.jpg', at: { x: 0.76, y: 0.61 },
    pins: [dungeon(0.31, 0.35, 'Blackrock Mountain', 'Blackrock Depths, Blackrock Spire és a Molten Core bejárata.'), town(0.4, 0.34, "Morgan's Vigil"), place(0.5, 0.55, 'Pillar of Ash'), place(0.64, 0.37, 'Ruins of Thaurissan'), place(0.81, 0.43, 'Dreadmaul Rock'), to(0.36, 0.11, 'searing'), to(0.2, 0.9, 'elwynn'), to(0.79, 0.91, 'redridge')],
  },
  {
    key: 'elwynn', name: 'Elwynn Forest', aliases: ['Elwynn-erdő'], continent: 'eastern', file: 'Elwynn.jpg', at: { x: 0.73, y: 0.67 },
    pins: [city(0.23, 0.22, 'Stormwind', 'Az emberek fővárosa.'), town(0.42, 0.67, 'Goldshire', 'Az Oroszlán Pihenője fogadóval.'), town(0.49, 0.4, 'Northshire Abbey'), town(0.24, 0.81, "Forest's Edge"), town(0.82, 0.64, 'Eastvale Logging Camp'), to(0.81, 0.14, 'burning'), to(0.1, 0.86, 'westfall'), to(0.62, 0.92, 'duskwood'), to(0.96, 0.62, 'redridge')],
  },
  {
    key: 'westfall', name: 'Westfall', continent: 'eastern', file: 'Westfall.webp', at: { x: 0.69, y: 0.69 },
    pins: [
      town(0.52, 0.5, 'Sentinel Hill'), { x: 0.43, y: 0.68, kind: 'dungeon', title: 'Moonbrook – a Halottbánya', note: 'A Defias Testvériség elhagyott bányája, a bejárat a hegy oldalában.', to: 'deadmines' },
      place(0.43, 0.25, 'Jangolode Mine'), place(0.31, 0.47, 'Gold Coast Quarry'), place(0.56, 0.36, "Saldean's Farm"), place(0.27, 0.88, 'Westfall Lighthouse'), to(0.84, 0.13, 'elwynn'), to(0.84, 0.56, 'duskwood'),
    ],
  },
  {
    key: 'duskwood', name: 'Duskwood', continent: 'eastern', file: 'Duskwood.jpg', at: { x: 0.75, y: 0.72 },
    pins: [town(0.75, 0.43, 'Darkshire'), town(0.19, 0.54, 'Raven Hill'), place(0.47, 0.4, 'The Twilight Grove'), place(0.79, 0.64, 'The Tranquil Gardens Cemetery'), to(0.3, 0.08, 'elwynn'), to(0.37, 0.91, 'stranglethorn'), to(0.03, 0.45, 'westfall'), to(0.97, 0.45, 'redridge')],
  },
  {
    key: 'redridge', name: 'Redridge Mountains', continent: 'eastern', file: 'Redridge.jpg', at: { x: 0.79, y: 0.65 },
    pins: [town(0.27, 0.46, 'Lakeshire'), city(0.66, 0.58, 'Stonewatch Keep'), place(0.8, 0.52, 'Tower of Ilgalar'), place(0.44, 0.6, 'Lake Everstill'), place(0.35, 0.1, "Render's Camp"), to(0.69, 0.07, 'burning'), to(0.03, 0.72, 'elwynn'), to(0.15, 0.95, 'duskwood'), to(0.97, 0.9, 'swamp')],
  },
  {
    key: 'swamp', name: 'Swamp of Sorrows', continent: 'eastern', file: 'SwampofSorrows.jpg', at: { x: 0.81, y: 0.7 },
    pins: [town(0.46, 0.56, 'Stonard'), dungeon(0.7, 0.53, "Temple of Atal'Hakkar", 'A Sunken Temple.'), town(0.63, 0.22, 'Fallow Sanctuary'), place(0.11, 0.32, 'Misty Valley'), to(0.17, 0.11, 'redridge'), to(0.39, 0.87, 'blasted')],
  },
  {
    key: 'blasted', name: 'The Blasted Lands', continent: 'eastern', file: 'BlastedLands.webp', at: { x: 0.8, y: 0.76 },
    pins: [dungeon(0.59, 0.58, 'The Dark Portal', 'A kapu Outlandre.'), city(0.62, 0.2, 'Nethergarde Keep'), place(0.43, 0.13, 'Dreadmaul Hold'), place(0.38, 0.6, 'The Tainted Scar'), place(0.23, 0.21, 'Deadwind Pass', 'Külön térkép nincs hozzá.'), to(0.13, 0.67, 'stranglethorn'), to(0.5, 0.03, 'swamp')],
  },
  {
    key: 'stranglethorn', name: 'Stranglethorn Vale', continent: 'eastern', file: 'Stranglethorn.webp', at: { x: 0.73, y: 0.77 },
    pins: [town(0.32, 0.28, "Grom'gol Base Camp"), town(0.26, 0.76, 'Booty Bay'), place(0.41, 0.19, 'Lake Nazferiti'), dungeon(0.59, 0.19, "Zul'Gurub"), place(0.5, 0.31, "Mosh'Ogg Ogre Mound"), place(0.3, 0.46, 'Gurubashi Arena'), to(0.87, 0.15, 'blasted'), to(0.45, 0.03, 'duskwood')],
  },
];

export const ZONE_BY_KEY = new Map(ZONES.map((z) => [z.key, z]));
