// Importer: bestiary books from three places -> DATA_DIR/catalog/bestiary-<from>.json, then `npm run pack:build-books -w server` makes a
// lexicon zip of each book (the "Bestiary" packs on the 📦 Csomagok tab).
//   docker compose exec server npm run import:bestiary -w server                                (all three, the default books)
//   docker compose exec server npm run import:bestiary -w server -- --from 5etools --books MM,XMM
//   docker compose exec server npm run import:bestiary -w server -- --books ALL                 (every 5e.tools book and adventure)
//   ... -- --refresh                                                                            (download everything again)
//   ... -- --images                                                                             (download the 5e.tools token pictures too)
// The three places, in order of trust (a creature that an earlier one already has under the same book is not added again):
//   5etools  the public GitHub mirror of 5e.tools (structured data; the book codes of everything else come from its books.json)
//   dd2024   dd2024.fr/monsters: the 330 monsters of the SRD 5.2.1 (CC BY 4.0), as a book of its own (SRD52)
//   dndroll  dndroll.wikidot.com/creatures: a wiki of 2014 creatures; each page names its book, the creature goes to that book
// The downloads stay in DATA_DIR/import-cache (git-ignored): apart from the SRD the text belongs to its publisher, for your own table only.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { MonsterDef } from '@rpg/shared';
import { convertMonsters, type ConvertOptions } from './convert';
import { SRD52_SOURCE, dd2024Slugs, dndrollSlugs, parseDd2024Monster, parseDndrollCreature, slugOf } from './bestiary';
import { attachTokens } from './tokens';
import { get } from './wikidot-fetch';
import { sourceCode } from './wikidot';

const MIRROR = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data';
const DD2024 = 'https://dd2024.fr';
const DNDROLL = 'https://dndroll.wikidot.com';
const DNDROLL_CATEGORIES = [
  'aberrations',
  'beasts',
  'celestials',
  'constructs',
  'dragons',
  'elementals',
  'fey',
  'fiends',
  'giants',
  'humanoids',
  'monstrosities',
  'oozes',
  'plants',
  'undead',
];
/** The 5e.tools books imported without --books: the monster books and the rule books with a bestiary chapter (the PHBs come with their own import). */
const DEFAULT_BOOKS = ['MM', 'XMM', 'VGM', 'MTF', 'MPMM', 'FTD', 'BGG', 'BMT', 'MOT', 'MPP', 'DMG', 'XDMG', 'TCE', 'XGE', 'EGW', 'GGR', 'ERLW', 'VRGR', 'SCC'];
/** The 2024 rules start with the 2024 PHB: a book published after it is a 2024 book. */
const EDITION_2024_FROM = '2024-09-01';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const cacheRoot = path.join(dataDir, 'import-cache');
const outDir = path.join(dataDir, 'catalog');
const args = process.argv.slice(2);
const opt = (name: string, fb: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};
const refresh = args.includes('--refresh');
/** Download the missing token pictures (the ones already in the cache are attached anyway, see tokens.ts). */
const images = args.includes('--images');
const from = opt('from', '5etools,dd2024,dndroll')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const bookArg = opt('books', DEFAULT_BOOKS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export interface BookInfo {
  name: string;
  edition: '2014' | '2024';
  /** Short, for the pack's license field (at most 120 characters). */
  license?: string;
  /** The notice the license asks for: it goes into the pack's description. */
  attribution?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const keyOf = (name: string, source: string) => `${slugOf(name.replace(/\s*\(legacy\)\s*$/i, '')).replace(/-/g, '')}|${source.toLowerCase()}`;
const tally = (list: { source: string }[]) =>
  Object.entries(list.reduce<Record<string, number>>((m, e) => ({ ...m, [e.source]: (m[e.source] ?? 0) + 1 }), {}))
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');

/** A 5e.tools data file, from the cache or the mirror. */
async function getJson(rel: string): Promise<any> {
  const file = path.join(cacheRoot, rel);
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const res = await fetch(`${MIRROR}/${rel}`, { headers: { 'User-Agent': 'hexa-rpg-importer' } });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`  letöltve: ${rel} (${(text.length / 1024).toFixed(0)} KB)`);
  return JSON.parse(text);
}

/** A web page, from the cache (gzipped) or the site: politely, one at a time per worker with a pause. Null when it is not there. */
async function getPage(dir: string, name: string, url: string): Promise<string | null> {
  const file = pageFile(dir, name);
  if (!refresh && existsSync(file)) return gunzipSync(readFileSync(file)).toString('utf8');
  if (!refresh && existsSync(`${file}.404`)) return null; // a link to a page the wiki does not have (asked once, not again)
  const html = await get(url);
  mkdirSync(dir, { recursive: true });
  if (html) writeFileSync(file, gzipSync(html));
  else writeFileSync(`${file}.404`, '');
  return html;
}
const pageFile = (dir: string, name: string) => path.join(dir, `${name.replace(/[^a-z0-9_-]+/gi, '_')}.html.gz`);

/** Download a list of pages with a few workers; what came back, in the order asked. */
async function getPages(dir: string, items: { name: string; url: string }[], workers: number, pauseMs: number, label: string) {
  const out = new Map<string, string>();
  const failed: string[] = [];
  let missing = 0;
  const todo = [...items];
  let done = 0;
  const worker = async () => {
    for (let it = todo.shift(); it; it = todo.shift()) {
      const cached = !refresh && (existsSync(pageFile(dir, it.name)) || existsSync(`${pageFile(dir, it.name)}.404`));
      try {
        const html = await getPage(dir, it.name, it.url);
        if (html) out.set(it.name, html);
        else missing++;
      } catch (e) {
        failed.push(`${it.name} (${(e as Error).message})`);
      }
      if (++done % 100 === 0) console.log(`  ${label}: ${done}/${items.length}…`);
      if (!cached) await sleep(pauseMs);
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
  if (missing) console.log(`  ${missing} link nem létező oldalra mutat (404)`);
  if (failed.length) console.log(`  ${failed.length} oldal nem jött le (pl. ${failed.slice(0, 3).join('; ')})`);
  return out;
}

/** What the catalog files other than `except` already hold (name + book), so a creature is not added twice. */
function knownKeys(except: string[]): Set<string> {
  const keys = new Set<string>();
  if (!existsSync(outDir)) return keys;
  for (const f of readdirSync(outDir).filter((x) => x.endsWith('.json') && !except.includes(x))) {
    try {
      const c = JSON.parse(readFileSync(path.join(outDir, f), 'utf8')) as { monsters?: MonsterDef[] };
      for (const m of c.monsters ?? []) keys.add(keyOf(m.name, m.source));
    } catch {
      /* an unreadable catalog file is the loader's problem */
    }
  }
  return keys;
}

function write(file: string, fromSite: string, monsters: MonsterDef[], books: Record<string, BookInfo>) {
  monsters.sort((a, b) => a.source.localeCompare(b.source) || a.name.localeCompare(b.name));
  const used = new Set(monsters.map((m) => m.source));
  const meta = { generatedAt: new Date().toISOString(), from: fromSite, books: Object.fromEntries(Object.entries(books).filter(([k]) => used.has(k))) };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, file), JSON.stringify({ _meta: meta, monsters }, null, 1));
  console.log(`  ${monsters.length} szörny  ->  ${path.join(outDir, file)}\n  könyvenként: ${tally(monsters) || '–'}`);
}

// ---------- the books of 5e.tools: codes, names, editions ----------

const bookList: { id: string; name: string; published?: string; adventure: boolean }[] = [
  ...((await getJson('books.json')).book ?? []).map((b: any) => ({ id: b.id, name: b.name, published: b.published, adventure: false })),
  ...((await getJson('adventures.json')).adventure ?? []).map((b: any) => ({ id: b.id, name: b.name, published: b.published, adventure: true })),
];
const bookById = new Map(bookList.map((b) => [b.id.toLowerCase(), b]));
const normBook = (s: string) =>
  s
    .toLowerCase()
    .replace(/\((19|20)\d\d\)/g, '')
    .replace(/[^a-z0-9]+/g, '');
const exactName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
/**
 * A book by its name: the exact name first ("Monster Manual (2025)"); a name without the year ("Monster Manual") is the earliest edition of
 * that title, as the 2014 wiki means it.
 */
const bookByName = new Map<string, (typeof bookList)[number]>();
for (const b of [...bookList].sort((x, y) => (x.published ?? '').localeCompare(y.published ?? ''))) {
  if (!bookByName.has(normBook(b.name))) bookByName.set(normBook(b.name), b);
}
for (const b of bookList) bookByName.set(`=${exactName(b.name)}`, b);
const findBook = (name: string) => bookByName.get(`=${exactName(name)}`) ?? bookByName.get(normBook(name));
const infoOf = (code: string, fallbackName = code): BookInfo => {
  const b = bookById.get(code.toLowerCase());
  return { name: b?.name ?? fallbackName, edition: (b?.published ?? '') >= EDITION_2024_FROM ? '2024' : '2014' };
};

// ---------- 5e.tools ----------

if (from.includes('5etools')) {
  console.log('\n=== 5e.tools ===');
  const index = (await getJson('bestiary/index.json')) as Record<string, string>;
  const codeOf = (s: string) => Object.keys(index).find((k) => k.toLowerCase() === s.toLowerCase());
  const wanted = bookArg.some((b) => b.toUpperCase() === 'ALL')
    ? Object.keys(index).filter((k) => k !== 'WoW')
    : bookArg.map((b) => codeOf(b) ?? (console.log(`  (nincs bestiary a(z) ${b} könyvhöz)`), '')).filter(Boolean);
  // a creature may be a copy of one in another book ("_copy"): those books are read too, but not exported
  const files = new Map<string, any>();
  for (let todo = [...wanted]; todo.length;) {
    const code = todo.shift()!;
    if (files.has(code)) continue;
    const f = await getJson(`bestiary/${index[code]}`);
    files.set(code, f);
    for (const m of f.monster ?? []) {
      const base = m._copy?.source && codeOf(m._copy.source);
      if (base && !files.has(base)) todo.push(base);
    }
  }
  const report = { warnings: [] as string[] };
  // the first source would get bare ids: a placeholder there keeps every id "<name>-<book>" (no clash with the WoW import's bare ids)
  // the lair actions live apart from the stat blocks, in the legendary groups
  const groups = ((await getJson('bestiary/legendarygroups.json')) as { legendaryGroup?: any[] }).legendaryGroup ?? [];
  const all = convertMonsters([...files.values()], { sources: ['-', ...wanted] } as ConvertOptions, report, groups);
  const known = knownKeys(['bestiary-5etools.json', 'bestiary-dd2024.json', 'bestiary-dndroll.json']);
  const monsters = all.filter((m) => !known.has(keyOf(m.name, m.source)));
  if (all.length > monsters.length) console.log(`  ${all.length - monsters.length} kimaradt: egy másik katalógusfájl már tartalmazza (pl. a PHB-import)`);
  await attachTokens(dataDir, monsters, (m) => ({ source: m.source, name: m.name }), { download: images, label: '5e.tools' });
  write('bestiary-5etools.json', '5etools-mirror-3/5etools-src', monsters, Object.fromEntries(wanted.map((c) => [c, infoOf(c)])));
  if (report.warnings.length) console.log(`  ${report.warnings.length} figyelmeztetés, pl.: ${[...new Set(report.warnings)].slice(0, 5).join('; ')}`);
}

// ---------- dd2024.fr ----------

if (from.includes('dd2024')) {
  console.log('\n=== dd2024.fr (SRD 5.2.1) ===');
  const dir = path.join(cacheRoot, 'dd2024');
  const indexHtml = await getPage(dir, '_index', `${DD2024}/monsters`);
  const slugs = dd2024Slugs(indexHtml ?? '');
  console.log(`  ${slugs.length} szörny-oldal a listában`);
  const pages = await getPages(
    dir,
    slugs.map((s) => ({ name: s, url: `${DD2024}/monsters/${s}` })),
    1,
    1000,
    'dd2024',
  );
  const monsters: MonsterDef[] = [];
  const warnings: string[] = [];
  for (const s of slugs) {
    const html = pages.get(s);
    if (!html) continue;
    const r = parseDd2024Monster(html, s);
    if (r.warning) warnings.push(r.warning);
    if (r.monster) monsters.push(r.monster);
  }
  // the SRD 5.2.1 creatures are those of the 2025 Monster Manual: its tokens
  await attachTokens(dataDir, monsters, (m) => ({ source: 'XMM', name: m.name }), { download: images, label: 'dd2024' });
  write('bestiary-dd2024.json', 'dd2024.fr', monsters, {
    [SRD52_SOURCE]: {
      name: 'System Reference Document 5.2.1',
      edition: '2024',
      license: 'CC-BY-4.0 (SRD 5.2.1, Wizards of the Coast LLC; via dd2024.fr)',
      attribution:
        'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License.',
    },
  });
  if (warnings.length) console.log(`  ${warnings.length} figyelmeztetés, pl.: ${warnings.slice(0, 5).join('; ')}`);
}

// ---------- dndroll.wikidot.com ----------

if (from.includes('dndroll')) {
  console.log('\n=== dndroll.wikidot.com ===');
  const dir = path.join(cacheRoot, 'dndroll');
  const slugs = new Set<string>();
  for (const c of DNDROLL_CATEGORIES) {
    const html = await getPage(dir, `_category_${c}`, `${DNDROLL}/creatures:${c}`);
    for (const s of dndrollSlugs(html ?? '', [...DNDROLL_CATEGORIES, 'environments', 'sidekicks', 'templates'])) slugs.add(s);
  }
  console.log(`  ${slugs.size} lény-oldal a kategóriákban`);
  const pages = await getPages(
    dir,
    [...slugs].map((s) => ({ name: s, url: `${DNDROLL}/creatures:${s}` })),
    2,
    500,
    'dndroll',
  );
  const books: Record<string, BookInfo> = {};
  const bookCode = (name: string): string => {
    const b = findBook(name);
    const code = b?.id ?? sourceCode(name ? `Source: ${name}` : null, '2014');
    books[code] ??= b ? infoOf(code) : { name: name || 'Homebrew', edition: '2014' };
    return code;
  };
  const known = knownKeys(['bestiary-dndroll.json']);
  const monsters: MonsterDef[] = [];
  const seen = new Set<string>();
  const warnings: string[] = [];
  let skipped = 0;
  for (const s of slugs) {
    const html = pages.get(s);
    if (!html) continue;
    const r = parseDndrollCreature(html, s, bookCode);
    if (r.warning) warnings.push(r.warning);
    if (!r.monster) continue;
    const key = keyOf(r.monster.name, r.monster.source);
    if (known.has(key)) {
      skipped++;
      continue;
    }
    if (seen.has(key)) continue; // the same creature under two addresses
    seen.add(key);
    monsters.push(r.monster);
  }
  if (skipped) console.log(`  ${skipped} kimaradt: az 5e.tools-import (vagy más katalógusfájl) már tartalmazza ugyanabból a könyvből`);
  // a creature of a book 5e.tools knows (an adventure, mostly) may have a token there
  await attachTokens(dataDir, monsters, (m) => (bookById.has(m.source.toLowerCase()) ? { source: m.source, name: m.name } : null), {
    download: images,
    label: 'dndroll',
  });
  write('bestiary-dndroll.json', 'dndroll.wikidot.com', monsters, books);
  if (warnings.length) console.log(`  ${warnings.length} figyelmeztetés, pl.: ${warnings.slice(0, 6).join('; ')}`);
}

console.log('\nKész. A könyvek zipjei: npm run pack:build-books -w server -- --bestiary');
