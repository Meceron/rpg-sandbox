// Icon packs: a set of small pictures (spell and ability icons) installed from a zip into DATA_DIR/icon-packs/<id>/ and served at
// /icon-packs/<id>/images/<file>. A spell points at one of them by `{ pack, name }` (see SpellDef.icon). Pictures only: no code, no CSS, no SVG, and
// each file has to really be a picture. The pack names its own licence and origin: the art is third party, so no pack is in the
// repository or the Docker image (the World of Warcraft icons stay hotlinked from Wowhead, see client/src/rules/dnd5e/icons.ts).
//   pack.json         { "format": 1, "kind": "icons", "id": "game-icons", "name": "...", "license": "CC BY 3.0", "author"?, "source"?, "description"? }
//   images/<file>     <name>.png | .jpg | .gif | .webp  (lowercase letters, digits, - and _)
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { strFromU8 } from 'fflate';
import { detectImage, imageProblem, imageSize } from './images';
import { readZip } from './zipread';

export class IconPackError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const ICON_LIMITS = {
  zipBytes: 48 * 1024 * 1024,
  /** Icons in one pack. */
  icons: 4000,
  /** One icon file, and its side in pixels (an icon is small: bigger pictures belong to the catalog images). */
  fileBytes: 512 * 1024,
  side: 1024,
  totalBytes: 128 * 1024 * 1024,
  /** Installed packs. */
  packs: 30,
} as const;

const ID = /^[a-z0-9][a-z0-9-]{0,29}$/;
export const ICON_FILE = /^[a-z0-9][a-z0-9_-]{0,60}\.(png|jpg|gif|webp)$/;
const RESERVED = new Set(['wowhead']);

export const iconPacksDir = (dataDir: string): string => path.join(dataDir, 'icon-packs');

export interface IconPackInfo {
  id: string;
  name: string;
  description: string;
  license: string;
  author?: string;
  source?: string;
  /** The file names (with extension) a spell can name. */
  icons: string[];
}

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function readInfo(dir: string): IconPackInfo | null {
  try {
    const m = JSON.parse(readFileSync(path.join(dir, 'pack.json'), 'utf8')) as Record<string, unknown>;
    const imgDir = path.join(dir, 'images');
    const icons = existsSync(imgDir)
      ? readdirSync(imgDir)
          .filter((f) => ICON_FILE.test(f))
          .sort()
      : [];
    const author = text(m.author, 80);
    const source = text(m.source, 200);
    return {
      id: path.basename(dir),
      name: text(m.name, 80) || path.basename(dir),
      description: text(m.description, 400),
      license: text(m.license, 120),
      ...(author ? { author } : {}),
      ...(source ? { source } : {}),
      icons,
    };
  } catch {
    return null;
  }
}

export function listIconPacks(dataDir: string): IconPackInfo[] {
  const root = iconPacksDir(dataDir);
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((id) => ID.test(id))
    .map((id) => readInfo(path.join(root, id)))
    .filter((p): p is IconPackInfo => !!p)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Check an icon zip and put it in place (replacing a pack with the same id). Nothing is written unless everything is in order. */
export function installIconPack(dataDir: string, zip: Buffer): IconPackInfo {
  let files: Record<string, Uint8Array>;
  try {
    files = readZip(
      zip,
      { zipBytes: ICON_LIMITS.zipBytes, entries: ICON_LIMITS.icons + 1, totalBytes: ICON_LIMITS.totalBytes, fileBytes: ICON_LIMITS.fileBytes },
      (name) => name === 'pack.json' || (name.startsWith('images/') && ICON_FILE.test(name.slice('images/'.length))),
      'ikon-csomag',
      (message, status) => new IconPackError(message, status),
    );
  } catch (e) {
    throw e instanceof IconPackError ? e : new IconPackError(`A zip nem olvasható: ${(e as Error).message}`);
  }
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(strFromU8(files['pack.json'] ?? new Uint8Array())) as Record<string, unknown>;
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('not an object');
  } catch {
    throw new IconPackError('Hiányzik vagy hibás a pack.json.');
  }
  if (m.format !== 1 || m.kind !== 'icons') throw new IconPackError('Ez nem ikon-csomag (pack.json: format 1, kind "icons").');
  const id = typeof m.id === 'string' ? m.id : '';
  if (!ID.test(id) || RESERVED.has(id)) throw new IconPackError('A pack.json "id" mezője: kisbetű, szám, kötőjel (legfeljebb 30), és nem lehet "wowhead".');
  const license = text(m.license, 120);
  if (!license) throw new IconPackError('A pack.json-ban a "license" kell (pl. "CC BY 3.0"): a csomag megnevezi, milyen feltétellel használható.');
  const pictures = Object.entries(files).filter(([name]) => name !== 'pack.json');
  if (!pictures.length) throw new IconPackError('A csomagban nincs kép.');
  for (const [name, data] of pictures) {
    const buf = Buffer.from(data);
    const img = detectImage(buf);
    const bad = img ? imageProblem(buf, img) : 'nem kép';
    if (bad) throw new IconPackError(`${name.slice(7)}: ${bad}`);
    const size = img ? imageSize(buf, img.ext) : null;
    if (size && (size.width > ICON_LIMITS.side || size.height > ICON_LIMITS.side))
      throw new IconPackError(`${name.slice(7)}: túl nagy ikon (legfeljebb ${ICON_LIMITS.side}×${ICON_LIMITS.side} képpont).`);
  }
  const root = iconPacksDir(dataDir);
  const dir = path.join(root, id);
  if (!existsSync(dir) && listIconPacks(dataDir).length >= ICON_LIMITS.packs)
    throw new IconPackError(`Legfeljebb ${ICON_LIMITS.packs} ikon-csomag telepíthető.`, 409);
  // write beside, then swap: a failure half way leaves the earlier pack as it was
  const tmp = path.join(root, `.tmp-${id}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(path.join(tmp, 'images'), { recursive: true });
  for (const [name, data] of pictures) writeFileSync(path.join(tmp, name), data);
  const manifest = {
    format: 1,
    kind: 'icons',
    id,
    name: text(m.name, 80) || id,
    description: text(m.description, 400),
    license,
    ...(text(m.author, 80) ? { author: text(m.author, 80) } : {}),
    ...(text(m.source, 200) ? { source: text(m.source, 200) } : {}),
    installedAt: Date.now(),
  };
  writeFileSync(path.join(tmp, 'pack.json'), JSON.stringify(manifest, null, 2));
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  return readInfo(dir)!;
}

export function removeIconPack(dataDir: string, id: string): void {
  if (!ID.test(id)) throw new IconPackError('Nincs ilyen ikon-csomag.', 404);
  const dir = path.join(iconPacksDir(dataDir), id);
  if (!existsSync(dir)) throw new IconPackError('Nincs ilyen ikon-csomag.', 404);
  rmSync(dir, { recursive: true, force: true });
}
