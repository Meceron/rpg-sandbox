// The token pictures of 5e.tools (the round portrait at the top of a bestiary page) as catalog pictures of the imported monsters.
//   https://5e.tools/img/bestiary/tokens/<book>/<name>.webp, fetched from the public GitHub mirror of the images (5etools-img).
// The originals are 100-350 KB each (a book of 450 monsters would not fit in a pack zip), so each is shrunk to a 256 px WebP (~20 KB)
// with sharp. Only the shrunk copy is kept: DATA_DIR/import-cache/bestiary-tokens/<book>/<name>.webp (git-ignored, like the texts:
// the art belongs to its publisher, for your own table only); a token the mirror does not have leaves a ".404" mark, asked once.
// The picture goes into DATA_DIR/catalog-images under a name made of its content (the same picture is one file), like an upload.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MonsterDef } from '@rpg/shared';
import { catalogImagesDir, detectImage } from '../images';

const MIRROR = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-img/main/bestiary/tokens';
const SIZE = 256;
const WORKERS = 4;
const PAUSE_MS = 100;

/** Where 5e.tools keeps a creature's token: its book and its name. */
export interface TokenRef {
  source: string;
  name: string;
}

/** 5e.tools' token file name of a creature: the name in plain ASCII ("Deep Rothé" -> "Deep Rothe"), without quotes. */
export function tokenFileName(name: string): string {
  return name
    .replace(/Æ/g, 'AE')
    .replace(/æ/g, 'ae')
    .replace(/Œ/g, 'OE')
    .replace(/œ/g, 'oe')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”"]/g, '')
    .replace(/[–—]/g, '-');
}

export const tokenUrl = (t: TokenRef): string => `${MIRROR}/${encodeURIComponent(t.source)}/${encodeURIComponent(tokenFileName(t.name))}.webp`;

/** A cache file name of a token: only safe characters, the book a folder of its own. */
const cacheFile = (cacheDir: string, t: TokenRef): string =>
  path.join(cacheDir, t.source.replace(/[^a-z0-9_-]+/gi, '_'), `${tokenFileName(t.name).replace(/[^a-z0-9 _'(),-]+/gi, '_')}.webp`);

type Shrink = (buf: Buffer) => Promise<Buffer>;

/** sharp, loaded only when a token has to be downloaded (the server itself never needs it). */
async function loadShrink(): Promise<Shrink> {
  const id = 'sharp';
  let sharp: any;
  try {
    sharp = (await import(id)).default;
  } catch {
    throw new Error('A tokenképek kicsinyítéséhez kell a sharp csomag: npm install sharp -w server');
  }
  return (buf) => sharp(buf).resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The shrunk token: from the cache, or (when `download`) from the mirror. Null when there is none (or it is not cached yet). */
async function getToken(cacheDir: string, t: TokenRef, download: boolean, shrink: () => Promise<Shrink>): Promise<{ data: Buffer | null; fetched: boolean }> {
  const file = cacheFile(cacheDir, t);
  if (existsSync(file)) return { data: readFileSync(file), fetched: false };
  if (!download || existsSync(`${file}.404`)) return { data: null, fetched: false };
  let res: Response | null = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      res = await fetch(tokenUrl(t), { headers: { 'User-Agent': 'hexa-rpg-importer' }, signal: AbortSignal.timeout(30000) });
      if (res.ok || res.status === 404 || (res.status < 500 && res.status !== 429)) break;
    } catch (e) {
      if (attempt === 4) throw e;
    }
    await sleep(1500 * attempt * attempt);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  if (!res?.ok) {
    if (res?.status === 404) writeFileSync(`${file}.404`, '');
    else throw new Error(`HTTP ${res?.status ?? '?'}`);
    return { data: null, fetched: true };
  }
  const raw = Buffer.from(await res.arrayBuffer());
  if (!detectImage(raw)) throw new Error('nem kép');
  const small = await (await shrink())(raw);
  writeFileSync(file, small);
  return { data: small, fetched: true };
}

/**
 * Give the monsters their 5e.tools token as `image`. `refOf` says where a monster's token is (null: it has none). The tokens already in the
 * cache are always used (a re-run without --images keeps the pictures); the missing ones are downloaded only when `download` is set.
 * A monster that already has a picture keeps it.
 */
export async function attachTokens(
  dataDir: string,
  monsters: MonsterDef[],
  refOf: (m: MonsterDef) => TokenRef | null,
  opts: { download: boolean; label: string },
): Promise<void> {
  const cacheDir = path.join(dataDir, 'import-cache', 'bestiary-tokens');
  const imagesDir = catalogImagesDir(dataDir);
  let shrinkP: Promise<Shrink> | null = null;
  const shrink = () => (shrinkP ??= loadShrink());
  const todo = monsters
    .filter((m) => !m.image)
    .map((m) => ({ m, ref: refOf(m) }))
    .filter((x): x is { m: MonsterDef; ref: TokenRef } => !!x.ref);
  let done = 0;
  let found = 0;
  const failed: string[] = [];
  const worker = async () => {
    for (let it = todo.shift(); it; it = todo.shift()) {
      try {
        const { data, fetched } = await getToken(cacheDir, it.ref, opts.download, shrink);
        if (data) {
          const kind = detectImage(data);
          if (kind) {
            const file = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${kind.ext}`;
            const to = path.join(imagesDir, file);
            if (!existsSync(to)) writeFileSync(to, data);
            it.m.image = file;
            found++;
          }
        }
        if (fetched) await sleep(PAUSE_MS);
      } catch (e) {
        if ((e as Error).message.includes('sharp')) throw e; // no point in going on without it
        failed.push(`${it.ref.name}|${it.ref.source} (${(e as Error).message})`);
      }
      if (++done % 200 === 0) console.log(`  ${opts.label} tokenek: ${done}…`);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  console.log(`  ${found} szörny kapott tokenképet${opts.download ? '' : ' (a gyorsítótárból; a hiányzók letöltése: --images)'}`);
  if (failed.length) console.log(`  ${failed.length} token nem jött le (újrapróbálható), pl.: ${failed.slice(0, 3).join('; ')}`);
}

/**
 * The Warcraft 5E supplement has no pictures of its own: a creature gets the token of the 5e.tools WoW book under the same name, or else
 * the one of the classic creature it is a Warcraft take on (Monster Manual 2014, then 2025: "Abominable Yeti", "Air Elemental").
 */
export const WC5E_TOKEN_BOOKS = ['WoW', 'MM', 'XMM'];

/** attachTokens with the first of these books that has a token under the monster's name. */
export async function attachTokensFromBooks(
  dataDir: string,
  monsters: MonsterDef[],
  books: string[],
  opts: { download: boolean; label: string },
): Promise<void> {
  for (const book of books) await attachTokens(dataDir, monsters, (m) => ({ source: book, name: m.name }), { ...opts, label: `${opts.label} (${book})` });
}
