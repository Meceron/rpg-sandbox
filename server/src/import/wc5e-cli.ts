// Importer: the Warcraft 5E supplement's bestiary (github.com/orjanbp/wc5etools, MIT licence) -> DATA_DIR/catalog/wc5e.json
//   docker compose exec server npm run import:wc5e -w server            (add --refresh to download again)
//   ... -- --images                                                      (download the 5e.tools token pictures too, see tokens.ts)
// The stat blocks are markdown files (about 180 files, ~260 KB in all) downloaded from raw.githubusercontent.com into
// DATA_DIR/import-cache/wc5e. Nothing is copied into the repository.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MonsterDef } from '@rpg/shared';
import { WC5E_TOKEN_BOOKS, attachTokensFromBooks } from './tokens';
import { WC5E_REPO, WC5E_SOURCE, parseWc5eStatblock } from './wc5e';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const cacheDir = path.join(dataDir, 'import-cache', 'wc5e');
const outDir = path.join(dataDir, 'catalog');
const refresh = process.argv.includes('--refresh');
const UA = { 'User-Agent': 'hexa-rpg-importer' };
const { owner, name: repo, branch, dir } = WC5E_REPO;

async function fileList(): Promise<string[]> {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`, { headers: UA });
  if (!res.ok) throw new Error(`a fájllista nem tölthető le: HTTP ${res.status}`);
  const tree = (await res.json()) as { tree: { path: string; type: string }[] };
  return tree.tree.filter((x) => x.type === 'blob' && x.path.startsWith(dir) && x.path.endsWith('.md')).map((x) => x.path);
}

async function download(rel: string): Promise<string> {
  const slug = rel.slice(dir.length).replace(/\.md$/, '');
  const file = path.join(cacheDir, `${slug}.md`);
  if (!refresh && existsSync(file)) return readFileSync(file, 'utf8');
  const res = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rel}`, { headers: UA });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  const text = await res.text();
  writeFileSync(file, text);
  return text;
}

mkdirSync(cacheDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
console.log(`Forrás: github.com/${owner}/${repo} (MIT), ${dir}`);
const paths = await fileList();
console.log(`${paths.length} statblock fájl`);

const monsters: MonsterDef[] = [];
const warnings: string[] = [];
let bytes = 0;
const queue = [...paths];
// four at a time: polite to the host, still quick
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let rel = queue.shift(); rel; rel = queue.shift()) {
      try {
        const md = await download(rel);
        bytes += md.length;
        const r = parseWc5eStatblock(md, rel.slice(dir.length).replace(/\.md$/, ''));
        warnings.push(...r.warnings);
        if (r.monster) monsters.push(r.monster);
      } catch (e) {
        warnings.push(`${rel}: ${(e as Error).message}`);
      }
    }
  }),
);
// creatures the 5etools WoW import already has (by name) are not added a second time
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const existing = new Set<string>();
for (const f of readdirSync(outDir).filter((x) => x.endsWith('.json') && x !== 'wc5e.json')) {
  try {
    for (const m of JSON.parse(readFileSync(path.join(outDir, f), 'utf8')).monsters ?? []) existing.add(norm(m.name));
  } catch {
    /* an unreadable catalog file is the loader's problem, not ours */
  }
}
const fresh = monsters.filter((m) => !existing.has(norm(m.name)));
const skipped = monsters.length - fresh.length;
monsters.length = 0;
monsters.push(...fresh);
monsters.sort((a, b) => a.name.localeCompare(b.name));
await attachTokensFromBooks(dataDir, monsters, WC5E_TOKEN_BOOKS, { download: process.argv.includes('--images'), label: 'wc5e' });

writeFileSync(
  path.join(outDir, 'wc5e.json'),
  JSON.stringify(
    { _meta: { generatedAt: new Date().toISOString(), from: `github.com/${owner}/${repo}`, license: 'MIT', source: WC5E_SOURCE }, monsters },
    null,
    1,
  ),
);
console.log(
  `\n${monsters.length} új szörny (${skipped} név szerint már megvolt a többi katalógusban, azok kimaradtak; ${(bytes / 1024).toFixed(0)} KB feldolgozva)  ->  ${path.join(outDir, 'wc5e.json')}`,
);
if (warnings.length) {
  console.log(`\n${warnings.length} figyelmeztetés:`);
  for (const w of [...new Set(warnings)].slice(0, 60)) console.log('  - ' + w);
}
console.log('\nKész. A szerver magától újratölti a katalógust.');
