// Theme picture packs: the pictures of a theme (they are third party art, so they are not in the repository or the image) installed from a
// zip into DATA_DIR/theme-assets/<theme>/ and served at /theme-assets/. Pictures only: no CSS, no code, only the file names a theme asks for,
// and each file has to really be a picture.
//   pack.json            { "format": 1, "kind": "theme", "theme": "warcraft", "name": "..." }
//   images/<file>        any of the theme's files
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { strFromU8 } from 'fflate';
import { detectImage, imageProblem, MAX_IMAGE_BYTES } from './images';
import { readZip } from './zipread';

/** The pictures each theme can take (see client/src/theme-warcraft.css). */
export const THEME_FILES: Record<string, string[]> = {
  warcraft: ['page-bg-span.jpg', 'widget-sidebar-header.jpg', 'head-board.jpg', 'manu-main-bg.jpg', 'wow-leg-druidgrove2.webp', 'forever-horde.jpg'],
};

export class ThemePackError extends Error {}
export const THEME_ZIP_BYTES = 40 * 1024 * 1024;

export const themeAssetsDir = (dataDir: string): string => path.join(dataDir, 'theme-assets');

export interface ThemePackInfo {
  theme: string;
  files: string[];
}

export function listThemePacks(dataDir: string): ThemePackInfo[] {
  return Object.keys(THEME_FILES)
    .map((theme) => {
      const dir = path.join(themeAssetsDir(dataDir), theme);
      return { theme, files: existsSync(dir) ? readdirSync(dir).filter((f) => THEME_FILES[theme].includes(f)) : [] };
    })
    .filter((p) => p.files.length);
}

/** Check a theme zip and put its pictures in place (replacing the theme's earlier ones). Nothing is written unless everything is in order. */
export function installThemePack(dataDir: string, zip: Buffer): ThemePackInfo {
  let files: Record<string, Uint8Array>;
  try {
    files = readZip(
      zip,
      { zipBytes: THEME_ZIP_BYTES, entries: 20, totalBytes: THEME_ZIP_BYTES, fileBytes: MAX_IMAGE_BYTES },
      (name) => name === 'pack.json' || /^images\/[a-z0-9-]+\.(png|jpg|gif|webp)$/.test(name),
      'téma-csomag',
      (message) => new ThemePackError(message),
    );
  } catch (e) {
    throw e instanceof ThemePackError ? e : new ThemePackError(`A zip nem olvasható: ${(e as Error).message}`);
  }
  let manifest: { format?: unknown; kind?: unknown; theme?: unknown };
  try {
    manifest = JSON.parse(strFromU8(files['pack.json'] ?? new Uint8Array()));
  } catch {
    throw new ThemePackError('Hiányzik vagy hibás a pack.json.');
  }
  if (manifest.format !== 1 || manifest.kind !== 'theme') throw new ThemePackError('Ez nem téma-csomag (pack.json: format 1, kind "theme").');
  const theme = String(manifest.theme);
  const allowed = Object.hasOwn(THEME_FILES, theme) ? THEME_FILES[theme] : null;
  if (!allowed) throw new ThemePackError(`Nincs ilyen téma, amelynek képei lehetnek: ${theme.slice(0, 40)}`);
  const pictures = Object.entries(files).filter(([name]) => name !== 'pack.json' && !name.endsWith('/'));
  for (const [name, data] of pictures) {
    const file = name.replace(/^images\//, '');
    if (!name.startsWith('images/') || !allowed.includes(file)) throw new ThemePackError(`Ilyen fájl nem lehet a téma-csomagban: ${name.slice(0, 80)}`);
    const buf = Buffer.from(data);
    const img = detectImage(buf);
    const bad = img ? imageProblem(buf, img) : 'nem kép';
    if (bad) throw new ThemePackError(`${file}: ${bad}`);
  }
  if (!pictures.length) throw new ThemePackError('A csomagban nincs kép.');
  const dir = path.join(themeAssetsDir(dataDir), theme);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, data] of pictures) writeFileSync(path.join(dir, name.slice('images/'.length)), data);
  return { theme, files: pictures.map(([name]) => name.slice('images/'.length)) };
}

export function removeThemePack(dataDir: string, theme: string): void {
  if (!Object.hasOwn(THEME_FILES, theme)) throw new ThemePackError('Nincs ilyen téma.');
  rmSync(path.join(themeAssetsDir(dataDir), theme), { recursive: true, force: true });
}
