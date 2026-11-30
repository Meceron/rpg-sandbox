// Downloads the official WoW book maps (the world and 7 dungeons, webp) from the public 5etools image mirror into DATA_DIR/import-cache/img.
//   docker compose exec server npm run import:maps -w server
// The images are Blizzard / Wizards artwork: they stay on this machine (the import-cache is git-ignored and never part of
// the repository). The demo adventure uses them when present and falls back to generated maps otherwise.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MAX_IMAGE_BYTES, detectImage } from '../images';

const IMG_MIRROR = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-img/main';

export interface WowMap {
  key: string; // short name used by the demo content
  file: string; // path inside the mirror (and inside the cache)
  title: string;
  credit: string;
}

/** The maps of the WoW book that the demo and the atlas use (the world map and the dungeons). "Player version" = the same map without the DM's secrets. */
export const WOW_MAPS: WowMap[] = [
  { key: 'azeroth-dm', file: 'book/WoW/074-05-009.azeroth.webp', title: 'World Map of Azeroth', credit: 'Joseph Lacroix' },
  { key: 'azeroth-player', file: 'book/WoW/075-05-009.azeroth-player.webp', title: 'World Map of Azeroth (Player Version)', credit: 'Joseph Lacroix' },
  { key: 'deadmines-dm', file: 'book/WoW/100-06-031.map-deadmines.webp', title: 'Map: Deadmines', credit: 'Wizards of the Coast / Blizzard Entertainment' },
  {
    key: 'deadmines-player',
    file: 'book/WoW/101-06-031.map-deadmines-player.webp',
    title: 'Map: Deadmines (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'azjol-nerub-dm',
    file: 'book/WoW/090-06-029.map-azjol-nerub.webp',
    title: 'Map: Azjol-Nerub',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'azjol-nerub-player',
    file: 'book/WoW/091-06-029.map-azjol-nerub-player.webp',
    title: 'Map: Azjol-Nerub (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'blackfathom-dm',
    file: 'book/WoW/096-06-030.map-blackfathom-deeps.webp',
    title: 'Map: Blackfathom Deeps',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'blackfathom-player',
    file: 'book/WoW/097-06-030.map-blackfathom-deeps-player.webp',
    title: 'Map: Blackfathom Deeps (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  { key: 'dire-maul-dm', file: 'book/WoW/103-06-032.map-dire-maul.webp', title: 'Map: Dire Maul', credit: 'Wizards of the Coast / Blizzard Entertainment' },
  {
    key: 'dire-maul-player',
    file: 'book/WoW/104-06-032.map-dire-maul-player.webp',
    title: 'Map: Dire Maul (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  { key: 'onyxia-dm', file: 'book/WoW/110-06-033.map-onyxias-lair.webp', title: "Map: Onyxia's Lair", credit: 'Wizards of the Coast / Blizzard Entertainment' },
  {
    key: 'onyxia-player',
    file: 'book/WoW/111-06-033.map-onyxias-lair-player.webp',
    title: "Map: Onyxia's Lair (Player Version)",
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'scarlet-dm',
    file: 'book/WoW/113-06-034.map-scarlet-monastery.webp',
    title: 'Map: Scarlet Monastery',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'scarlet-player',
    file: 'book/WoW/114-06-034.map-scarlet-monastery-player.webp',
    title: 'Map: Scarlet Monastery (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'shadowfang-dm',
    file: 'book/WoW/119-06-035.map-shadowfang-keep.webp',
    title: 'Map: Shadowfang Keep',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
  {
    key: 'shadowfang-player',
    file: 'book/WoW/120-06-035.map-shadowfang-keep-player.webp',
    title: 'Map: Shadowfang Keep (Player Version)',
    credit: 'Wizards of the Coast / Blizzard Entertainment',
  },
];

export const mapCacheDir = (dataDir: string) => path.join(dataDir, 'import-cache', 'img');
export const cachedMapPath = (dataDir: string, m: WowMap) => path.join(mapCacheDir(dataDir), m.file);

export async function downloadMaps(dataDir: string, refresh = false, log: (s: string) => void = console.log): Promise<number> {
  let fetched = 0;
  for (const m of WOW_MAPS) {
    const dest = cachedMapPath(dataDir, m);
    if (!refresh && existsSync(dest)) {
      log(`  megvan: ${m.file}`);
      continue;
    }
    const res = await fetch(`${IMG_MIRROR}/${m.file}`, { headers: { 'User-Agent': 'hexa-rpg-importer' } });
    if (!res.ok) throw new Error(`${m.file}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_IMAGE_BYTES) throw new Error(`${m.file}: túl nagy (${buf.length} bájt)`);
    if (!detectImage(buf)) throw new Error(`${m.file}: a letöltött fájl nem kép`); // never keep (or later upload) something that is not an image
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, buf);
    fetched++;
    log(`  letöltve: ${m.file} (${(buf.length / 1024).toFixed(0)} KB) – ${m.title}, ${m.credit}`);
  }
  return fetched;
}
