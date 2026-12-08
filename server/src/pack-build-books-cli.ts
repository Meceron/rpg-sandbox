// One lexicon zip per book of the catalog (the wiki import, the 5e.tools import): what a bare framework installs on the "📦 Csomagok" tab to
// play the 2014 or the 2024 D&D 5e rules.
//   docker compose exec server npm run pack:build-books -w server
//   docker compose exec server npm run pack:build-books -w server -- --books PHB,XPHB --version 1.1 --author "Valaki" --out /data/pack-build
//   docker compose exec server npm run pack:build-books -w server -- --bestiary      (only the bestiary books of `npm run import:bestiary`)
// Each book is a pack of its own (a pack has one source code), so a table installs only the ones it wants. The zips are read back with the
// installer's own code. They are third party material (the rulebooks' text): they stay on your machine (DATA_DIR/pack-build, not in git).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Catalog } from '@rpg/shared';
import { loadCatalog } from './catalog';
import { buildLexiconPackFrom, type BuiltPack } from './pack-build';

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const args = process.argv.slice(2);
const opt = (name: string, fb: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};
const out = opt('out', path.join(DATA_DIR, 'pack-build'));
const version = opt('version', '1.0');
const author = opt('author', '');

/** The books: the source code in the catalog, and the id / source code / name the pack gets (not the module ids or sources of the repo, so a dev server can install them too). */
const BOOKS: { source: string; id: string; code: string; name: string; license?: string; attribution?: string }[] = [
  { source: 'PHB', id: 'dnd5e-2014-phb', code: 'PHB14', name: "Player's Handbook (2014)" },
  { source: 'XPHB', id: 'dnd5e-2024-phb', code: 'PHB24', name: "Player's Handbook (2024)" },
  { source: 'DMG', id: 'dnd5e-2014-dmg', code: 'DMG14', name: "Dungeon Master's Guide (2014)" },
  { source: 'XDMG', id: 'dnd5e-2024-dmg', code: 'DMG24', name: "Dungeon Master's Guide (2024)" },
  { source: 'XGE', id: 'dnd5e-2014-xge', code: 'XGE14', name: "Xanathar's Guide to Everything" },
  { source: 'TCE', id: 'dnd5e-2014-tce', code: 'TCE14', name: "Tasha's Cauldron of Everything" },
];

/**
 * The bestiary books (`npm run import:bestiary`): each catalog/bestiary-*.json names its books in `_meta.books` (name, edition, license).
 * A book that is already above (DMG, XGE...) keeps its pack: its monsters simply join it. The pack's edition picks the rule book that
 * shows it (the dnd5e-2014- / dnd5e-2024- prefix); the source code gets the edition too (MM14, MM24 = the 2025 Monster Manual).
 */
function bestiaryBooks(): typeof BOOKS {
  const dir = path.join(DATA_DIR, 'catalog');
  const found = new Map<string, { name: string; edition: string; license?: string; attribution?: string }>();
  for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => /^bestiary-.*\.json$/.test(x)) : []) {
    try {
      const meta = JSON.parse(readFileSync(path.join(dir, f), 'utf8'))._meta as {
        books?: Record<string, { name: string; edition: string; license?: string; attribution?: string }>;
      };
      for (const [code, info] of Object.entries(meta?.books ?? {})) if (!found.has(code)) found.set(code, info);
    } catch {
      /* the loader reports a broken catalog file */
    }
  }
  const taken = new Set(BOOKS.map((b) => b.source.toLowerCase()));
  return [...found]
    .filter(([code]) => !taken.has(code.toLowerCase()))
    .map(([code, info]) => {
      const ed = info.edition === '2024' ? '2024' : '2014';
      const bare = /^SRD\d/i.test(code) ? code : `${code.replace(/^X(?=MM$)/, '')}${ed.slice(2)}`;
      return {
        source: code,
        id: `dnd5e-${ed}-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        code: bare.slice(0, 16),
        name: info.name,
        ...(info.license ? { license: info.license } : {}),
        ...(info.attribution ? { attribution: info.attribution } : {}),
      };
    });
}
const bestiary = bestiaryBooks();
if (args.includes('--bestiary')) BOOKS.length = 0;
BOOKS.push(...bestiary);

const wanted = opt('books', BOOKS.map((b) => b.source).join(','))
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

try {
  const catalog: Catalog = loadCatalog(DATA_DIR);
  mkdirSync(out, { recursive: true });
  const built: BuiltPack[] = [];
  for (const book of BOOKS.filter((b) => wanted.includes(b.source.toLowerCase()))) {
    const of = <T extends { source: string }>(list: T[]): T[] => list.filter((e) => e.source.toLowerCase() === book.source.toLowerCase());
    const entries = {
      races: of(catalog.races),
      classes: of(catalog.classes),
      monsters: of(catalog.monsters),
      items: of(catalog.items),
      spells: of(catalog.spells),
      backgrounds: of(catalog.backgrounds ?? []),
      feats: of(catalog.feats ?? []),
      languages: of(catalog.languages ?? []),
    };
    if (!Object.values(entries).some((l) => l.length)) {
      console.log(`  (${book.source}: nincs egyetlen bejegyzés sem a katalógusban, kihagyom; előbb: npm run import:wikidot -w server)`);
      continue;
    }
    built.push(
      buildLexiconPackFrom(DATA_DIR, entries, {
        id: book.id,
        name: book.name,
        description: `${book.name}: ${[
          entries.spells.length && `${entries.spells.length} varázslat`,
          entries.items.length && `${entries.items.length} tárgy`,
          entries.races.length && `${entries.races.length} faj`,
          entries.classes.length && `${entries.classes.length} osztály`,
          entries.monsters.length && `${entries.monsters.length} szörny`,
          entries.backgrounds.length && `${entries.backgrounds.length} háttér`,
          entries.feats.length && `${entries.feats.length} feat`,
          entries.languages.length && `${entries.languages.length} nyelv`,
        ]
          .filter(Boolean)
          .join(', ')}.${book.attribution ? ` ${book.attribution}` : ''}`,
        source: book.code,
        version,
        ...(author ? { author } : {}),
        ...(book.license ? { license: book.license } : {}),
        rules: ['dnd5e'],
      }),
    );
  }
  console.log(`\nCsomagok (${out}):\n`);
  for (const b of built) {
    writeFileSync(path.join(out, b.file), b.zip);
    console.log(
      `  ${b.file.padEnd(24)} ${`${(b.zip.length / 1024).toFixed(0)} KB`.padStart(9)}   ${Object.entries(b.counts)
        .map(([k, v]) => `${v} ${k}`)
        .join(', ')}`,
    );
  }
  console.log('\nA csomagok a telepítő kód olvasóján átmentek (visszaolvastam őket). Telepítés: 🌍 Világszerkesztő → 📦 Csomagok, adminként.');
} catch (e) {
  console.error(`\nHiba: ${(e as Error).message}`);
  process.exit(1);
}
