// Downloads the pages of the two D&D 5e wikis into DATA_DIR/import-cache/wikidot/<edition>/ (see wikidot.ts for what is made of them):
//   2024 rules  https://dnd2024.wikidot.com        2014 rules  https://dnd5e.wikidot.com
// Polite: two requests at a time with a pause, an honest User-Agent; robots.txt only disallows the paged "/p/" views, which are never
// asked for. The forums and the wiki's own furniture (navigation, css, help, templates) are skipped, and a page that is already on the
// disk is not asked for again, so an interrupted run goes on where it stopped. The files stay on this machine (never committed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Edition } from './wikidot';

export const WIKIS: Record<Edition, string> = { '2014': 'https://dnd5e.wikidot.com', '2024': 'https://dnd2024.wikidot.com' };
const SKIP_CATEGORIES = new Set(['forum', 'help', 'system', 'nav', 'template', 'css', 'search', 'main', 'home', 'redirect-hub', 'technical', 'admin']);
const UA = 'hexa-rpg-personal-import/1.0 (hobby project, local copy for personal use)';
const WORKERS = 2;
const PAUSE_MS = 500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET with retries (429 and 5xx wait longer each time); the body text, or null for a 404. */
export async function get(url: string): Promise<string | null> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, signal: AbortSignal.timeout(30000) });
      if (res.status === 404) return null;
      if (res.ok) return await res.text();
      if (res.status !== 429 && res.status < 500) throw new Error(`${url}: HTTP ${res.status}`);
    } catch (e) {
      if (attempt === 6) throw e;
    }
    await sleep(2000 * attempt * attempt);
  }
  throw new Error(`${url}: nincs válasz`);
}

const locs = (xml: string): string[] => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

/** Every wanted page address of a wiki, from its sitemap (and the page sitemaps it lists; the forum ones are not read). */
async function pageUrls(base: string): Promise<string[]> {
  const urls: string[] = [];
  for (const u of locs((await get(`${base}/sitemap.xml`)) ?? '')) {
    if (/sitemap_page_\d+\.xml$/.test(u)) urls.push(...locs((await get(u)) ?? ''));
    else if (!/sitemap_\w+\.xml$/.test(u)) urls.push(u);
  }
  const seen = new Set<string>();
  return urls.filter((u) => {
    const slug = u.slice(base.length + 1);
    const category = slug.split(/[:/]/)[0];
    if (!slug || seen.has(slug) || SKIP_CATEGORIES.has(category) || slug.includes('/') || slug.startsWith('_')) return false;
    seen.add(slug);
    return true;
  });
}

export const cacheDir = (dataDir: string, edition: Edition): string => path.join(dataDir, 'import-cache', 'wikidot', edition);
/** The file a wiki page is cached in: the address with ":" written "__" (spell:fireball -> spell__fireball.html.gz). */
export const cacheFile = (dir: string, slug: string): string => path.join(dir, `${slug.replaceAll(':', '__')}.html.gz`);

export function readPage(dir: string, slug: string): string | null {
  const file = cacheFile(dir, slug);
  return existsSync(file) ? gunzipSync(readFileSync(file)).toString('utf8') : null;
}

/** Download one wiki (what is not cached yet, or everything with `refresh`); returns the page names and the failures. */
export async function fetchWiki(dataDir: string, edition: Edition, refresh: boolean, log: (s: string) => void): Promise<{ pages: string[]; failed: string[] }> {
  const base = WIKIS[edition];
  const dir = cacheDir(dataDir, edition);
  mkdirSync(dir, { recursive: true });
  const urls = await pageUrls(base);
  const slugs = urls.map((u) => u.slice(base.length + 1));
  const todo = urls.filter((u) => refresh || !existsSync(cacheFile(dir, u.slice(base.length + 1))));
  log(`${edition}: ${urls.length} oldal (${base}), ${urls.length - todo.length} már megvan, ${todo.length} letöltendő`);
  const failed: string[] = [];
  let done = 0;
  const worker = async () => {
    for (let u = todo.shift(); u; u = todo.shift()) {
      try {
        const html = await get(u);
        if (html) writeFileSync(cacheFile(dir, u.slice(base.length + 1)), gzipSync(html));
        else failed.push(`${u} (404)`);
      } catch (e) {
        failed.push(`${u} (${(e as Error).message})`);
      }
      if (++done % 200 === 0) log(`${edition}: ${done} letöltve…`);
      await sleep(PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ site: base, fetchedAt: new Date().toISOString(), pages: slugs, failed }, null, 1));
  return { pages: slugs, failed };
}

/** The page names of a wiki that is on the disk (null when it has not been downloaded). */
export function cachedPages(dataDir: string, edition: Edition): string[] | null {
  const index = path.join(cacheDir(dataDir, edition), 'index.json');
  if (!existsSync(index)) return null;
  try {
    return (JSON.parse(readFileSync(index, 'utf8')) as { pages: string[] }).pages;
  } catch {
    return null;
  }
}
