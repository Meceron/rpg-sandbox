// A Universal VTT file (Dungeon Alchemist, Dungeondraft ...) onto the battle map: its picture, its grid, its walls and doors.
import { gridOnPicture, readUvtt, uvttLights, uvttWalls, type ClientMsg, type HexGridFound } from '@rpg/shared';
import { uploadRoomMap, type Session } from './api';
import { drawnGrid, loadImage } from './BattleTools';

/** The server takes 8 MB and 50 megapixels; a picture bigger than this is only slower on the table. */
const LONG_SIDE = 7000;
const MAX_BYTES = 7.5 * 1024 * 1024;

const typeOf = (b: Uint8Array): string => (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : 'image/webp');

/** The picture as a file the server takes: as it is when it fits, else smaller. */
async function pictureFile(bytes: Uint8Array<ArrayBuffer>, img: HTMLImageElement, name: string): Promise<File> {
  const type = typeOf(bytes);
  const k = Math.min(1, LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  if (k === 1 && bytes.length <= MAX_BYTES) return new File([bytes], name, { type });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * k);
  canvas.height = Math.round(img.naturalHeight * k);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.9, 0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_BYTES) return new File([blob], name, { type: 'image/jpeg' });
  }
  throw new Error('A térkép képe túl nagy.');
}

/** Read the file, upload its picture as a map of the adventure and play on it. Returns what to tell the DM. */
export async function importUvtt(send: (m: ClientMsg) => void, session: Session, file: File, opacity: number): Promise<string> {
  const map = readUvtt(await file.text());
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(map.image.replace(/^data:[^,]*,/, '')), (c) => c.charCodeAt(0));
  } catch {
    throw new Error('A fájlban lévő kép sérült.');
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: typeOf(bytes) }));
  try {
    const img = await loadImage(url);
    const [w, h] = [img.naturalWidth, img.naturalHeight];
    // a square of the file is as wide as a hex; where the hexes lie is seen on the picture, when it has a hex grid
    const size = w / map.width;
    const drawn = await drawnGrid(img);
    const k = drawn ? w / drawn.width : 1;
    const fits = drawn && !drawn.found.flat && Math.abs(drawn.found.size * k - size) < size * 0.02;
    // (without one: like Dungeon Alchemist draws it, so the map with and without the grid lie the same)
    const found: HexGridFound = { size, flat: false, x: fits ? drawn.found.x * k : size / 2, y: fits ? drawn.found.y * k : size * 0.04, clarity: 0 };
    const grid = gridOnPicture(found, w, h);
    if (!grid) throw new Error('A térkép túl nagy vagy túl kicsi a harci pályához.');
    const walls = uvttWalls(map, grid.cols, grid.rows, grid.frame);
    const lights = uvttLights(map, grid.cols, grid.rows, grid.frame, walls);
    const name = file.name.replace(/\.[^.]+$/, '');
    const up = await uploadRoomMap(session, await pictureFile(bytes, img, name), { name });
    send({ type: 'setBattleBackground', mapId: up.id, ...grid, feetPerHex: 5, opacity, walls, lights });
    send({ type: 'setTerrainRows', rows: [] }); // what was painted belonged to the old map
    const doors = walls.filter((x) => x.kind !== 'wall').length;
    const flat = drawn?.found.flat ? ' A képen fekvő hatszögek vannak, a játék rácsa álló: a kettő nem esik egybe.' : '';
    return `Kész: ${grid.cols} × ${grid.rows} mező, ${walls.length - doors} faldarab, ${doors} ajtó, ${lights.length} fény.${lights.length ? ' A fények akkor látszanak, ha a Köd fülön félhomályt vagy sötétet állítasz.' : ''}${flat}`;
  } finally {
    URL.revokeObjectURL(url);
  }
}
