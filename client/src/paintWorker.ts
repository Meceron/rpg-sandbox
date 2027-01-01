// Draws the photo style of a generated map. It takes seconds, so it runs beside the page and not in it.
import { PHOTO_TEXTURES, renderMap, type PhotoName, type PhotoSet, type PhotoTexture } from '@rpg/shared';
import type { PaintAnswer, PaintJob } from './mapPainter';

async function pixels(file: string): Promise<ImageData> {
  const res = await fetch(`/textures/map/${file}`);
  if (!res.ok) throw new Error(`A talaj fotói nem töltődtek be (${file}).`);
  const bitmap = await createImageBitmap(await res.blob());
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** The colours and the heights of a texture are two pictures: the height goes into the fourth byte. */
async function texture(name: PhotoName): Promise<PhotoTexture> {
  const [{ data, width }, heights] = await Promise.all([pixels(`${name}.jpg`), pixels(`${name}-h.jpg`)]);
  for (let i = 0; i < data.length; i += 4) data[i + 3] = heights.data[i];
  return { n: width, data: new Uint8ClampedArray(data) };
}

let photos: Promise<PhotoSet> | null = null;
function load(): Promise<PhotoSet> {
  const names = Object.keys(PHOTO_TEXTURES) as PhotoName[];
  photos ??= Promise.all(names.map(async (n) => [n, await texture(n)] as const)).then((list) => Object.fromEntries(list) as PhotoSet);
  photos.catch(() => (photos = null)); // try again with the next drawing
  return photos;
}

self.onmessage = async ({ data: { id, terrain, cols, rows, opts } }: MessageEvent<PaintJob>) => {
  const answer = (a: PaintAnswer, transfer: Transferable[] = []) => self.postMessage(a, { transfer });
  try {
    const img = renderMap(terrain, cols, rows, { ...opts, textures: await load() });
    answer({ id, img }, [img.data.buffer as ArrayBuffer]);
  } catch (e) {
    answer({ id, error: e instanceof Error ? e.message : 'A térkép rajzolása nem sikerült.' });
  }
};
