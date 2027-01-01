// Makes the pictures of the photo style of the map generator (client/public/textures/map) from Poly Haven's CC0 textures:
//   npx tsx scripts/fetch-map-textures.mts
// The results are part of the repository; run it again only after a change in PHOTO_TEXTURES (shared/src/mapgen/render-photo.ts).
// Every texture gives two small files: <name>.jpg = the colours, <name>-h.jpg = the heights, stretched to the full range.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PHOTO_TEXTURES } from '../shared/src/mapgen/render-photo';

const SIZE = 512;
const dest = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/public/textures/map');

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { 'User-Agent': 'map-texture-script/1.0' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

await fs.mkdir(dest, { recursive: true });
await Promise.all(
  Object.entries(PHOTO_TEXTURES).map(async ([name, id]) => {
    const maps = (await (await get(`https://api.polyhaven.com/files/${id}`)).json()) as Record<string, Record<string, { jpg: { url: string } }>>;
    const colour = Object.keys(maps).find((k) => /^(diffuse|col)/i.test(k));
    if (!colour || !maps.Displacement) throw new Error(`${id}: no colour or height picture`);
    const load = async (key: string) =>
      sharp(Buffer.from(await (await get(maps[key]['1k'].jpg.url)).arrayBuffer()))
        .rotate(name === 'wood' ? 90 : 0) // the grain runs along the planks
        .resize(SIZE, SIZE);
    await (await load(colour)).jpeg({ quality: 84 }).toFile(path.join(dest, `${name}.jpg`));
    await (
      await load('Displacement')
    )
      .greyscale()
      .normalise()
      .jpeg({ quality: 80 })
      .toFile(path.join(dest, `${name}-h.jpg`));
  }),
);
