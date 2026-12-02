// Importer: the two D&D 5e wikis (dnd5e.wikidot.com = 2014 rules, dnd2024.wikidot.com = 2024 rules) -> DATA_DIR/catalog/wikidot-<edition>.json
//   docker compose exec server npm run import:wikidot -w server                       (both editions)
//   docker compose exec server npm run import:wikidot -w server -- --edition 2014     (one of them)
//   ... -- --refresh                                                                  (download the pages again)
// The pages (about 40 MB, a few thousand files) are downloaded once into DATA_DIR/import-cache/wikidot (git-ignored; the text belongs to
// its publisher and the wiki's authors, so nothing is copied into the repository). What is made of them: every spell, every magic item
// and the weapons, armor and gear tables. An entry that another catalog file already has (same name, same book: the 5e.tools import of the
// 2024 PHB, the WoW book) is not added a second time, so the better structured one stays.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BackgroundDef, FeatDef, ItemDef, SpellDef } from '@rpg/shared';
import { cacheDir, cachedPages, fetchWiki, readPage } from './wikidot-fetch';
import { parseBackground, parseEquipment, parseFeat, parseFeatCategories, parseInvocations, parseMagicItem, parseSpell, type Edition } from './wikidot';

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const outDir = path.join(dataDir, 'catalog');
const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const editionArg = args.indexOf('--edition');
const editions = (editionArg >= 0 && args[editionArg + 1] ? args[editionArg + 1].split(',') : ['2014', '2024']).filter(
  (e): e is Edition => e === '2014' || e === '2024',
);
if (!editions.length) {
  console.log('Ismeretlen kiadás. Használat: --edition 2014,2024');
  process.exit(1);
}

const norm = (name: string, source: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '')}|${source.toLowerCase()}`;

/** What the other catalog files already hold (name + book), so a second copy is not added. */
function existingKeys(): { spells: Set<string>; items: Set<string> } {
  const spells = new Set<string>();
  const items = new Set<string>();
  for (const f of readdirSync(outDir).filter((x) => x.endsWith('.json') && !x.startsWith('wikidot-'))) {
    try {
      const c = JSON.parse(readFileSync(path.join(outDir, f), 'utf8')) as { spells?: SpellDef[]; items?: ItemDef[] };
      for (const s of c.spells ?? []) spells.add(norm(s.name, s.source));
      for (const i of c.items ?? []) items.add(norm(i.name, i.source));
    } catch {
      /* an unreadable catalog file is the loader's problem, not ours */
    }
  }
  return { spells, items };
}

/** Which page holds which equipment table. */
const EQUIPMENT: Record<Edition, [string, 'weapons' | 'armor' | 'gear' | 'tools'][]> = {
  '2014': [
    ['weapons', 'weapons'],
    ['armor', 'armor'],
    ['adventuring-gear', 'gear'],
    ['tools', 'tools'],
  ],
  '2024': [
    ['equipment:weapon', 'weapons'],
    ['equipment:armor', 'armor'],
    ['equipment:adventuring-gear', 'gear'],
    ['equipment:tool', 'tools'],
  ],
};

mkdirSync(outDir, { recursive: true });
for (const edition of editions) {
  console.log(`\n=== ${edition} szabályok ===`);
  if (refresh || !cachedPages(dataDir, edition)) {
    const r = await fetchWiki(dataDir, edition, refresh, (s) => console.log(s));
    if (r.failed.length) console.log(`  ${r.failed.length} oldal nem töltődött le (pl. ${r.failed.slice(0, 3).join('; ')})`);
  }
  const pages = cachedPages(dataDir, edition) ?? [];
  const dir = cacheDir(dataDir, edition);
  const have = existingKeys();
  const warnings: string[] = [];
  const spells: SpellDef[] = [];
  const items: ItemDef[] = [];
  const backgrounds: BackgroundDef[] = [];
  const feats: FeatDef[] = [];
  let skipped = 0;
  const ids = { spells: new Set<string>(), items: new Set<string>(), backgrounds: new Set<string>(), feats: new Set<string>() };
  const add = <T extends { id: string; name: string; source: string }>(list: T[], known: Set<string>, seen: Set<string>, e: T) => {
    if (known.has(norm(e.name, e.source))) return void skipped++;
    if (seen.has(e.id)) return; // the same page under two addresses
    seen.add(e.id);
    list.push(e);
  };

  const spellPrefix = 'spell:';
  const itemPrefix = edition === '2014' ? 'wondrous-items:' : 'magic-item:';
  for (const slug of pages) {
    const isSpell = slug.startsWith(spellPrefix) && !slug.endsWith(':all') && !slug.endsWith('-school');
    const isItem = slug.startsWith(itemPrefix) && !slug.endsWith(':all');
    const isBackground = slug.startsWith('background:') && !slug.endsWith(':all');
    const isFeat = slug.startsWith('feat:') && !slug.endsWith(':all');
    if (!isSpell && !isItem && !isBackground && !isFeat) continue;
    const html = readPage(dir, slug);
    if (!html) continue;
    if (isBackground) {
      const r = parseBackground(html, edition);
      if (r.entry) add(backgrounds, new Set(), ids.backgrounds, r.entry);
      continue;
    }
    if (isFeat) {
      const r = parseFeat(html, edition);
      if (r.entry) add(feats, new Set(), ids.feats, r.entry);
      continue;
    }
    if (isSpell) {
      const r = parseSpell(html, edition, slug);
      if (r.warning) warnings.push(r.warning);
      if (r.entry) add(spells, have.spells, ids.spells, r.entry);
    } else {
      const r = parseMagicItem(html, edition);
      if (r.warning) warnings.push(r.warning);
      if (r.entry) add(items, have.items, ids.items, r.entry);
    }
  }
  for (const [slug, kind] of EQUIPMENT[edition]) {
    const html = readPage(dir, slug);
    if (!html) {
      warnings.push(`${slug}: nincs a letöltött oldalak között`);
      continue;
    }
    const r = parseEquipment(html, edition, kind);
    warnings.push(...r.warnings);
    for (const i of r.items) add(items, have.items, ids.items, i);
  }

  // the categories of the 2024 feats, and the Warlock's invocations
  const categories = parseFeatCategories(readPage(dir, 'feats') ?? '');
  for (const f of feats) {
    const category = categories.get(f.id.slice(0, -(f.source.length + 1)));
    if (category) f.category = category;
  }
  const invocationPage = readPage(dir, edition === '2024' ? 'warlock:eldritch-invocation' : 'warlock:eldritch-invocations');
  if (invocationPage) for (const i of parseInvocations(invocationPage, edition)) add(feats, new Set(), ids.feats, i);
  else warnings.push('az invokációk oldala nincs a letöltött oldalak között');

  spells.sort((a, b) => a.name.localeCompare(b.name));
  items.sort((a, b) => a.name.localeCompare(b.name));
  backgrounds.sort((a, b) => a.name.localeCompare(b.name));
  feats.sort((a, b) => a.name.localeCompare(b.name));
  const file = path.join(outDir, `wikidot-${edition}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        _meta: { generatedAt: new Date().toISOString(), from: edition === '2014' ? 'dnd5e.wikidot.com' : 'dnd2024.wikidot.com', edition },
        items,
        spells,
        backgrounds,
        feats,
      },
      null,
      1,
    ),
  );
  const bySource = (list: { source: string }[]) =>
    Object.entries(list.reduce<Record<string, number>>((m, e) => ({ ...m, [e.source]: (m[e.source] ?? 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
  console.log(`${spells.length} varázslat (${bySource(spells)})`);
  console.log(`${items.length} tárgy (${bySource(items)})`);
  console.log(`${backgrounds.length} háttér (${bySource(backgrounds)})`);
  console.log(`${feats.length} feat (${bySource(feats)})`);
  console.log(`${skipped} elem kimaradt, mert egy másik katalógusfájl már tartalmazza (név + könyv szerint)  ->  ${file}`);
  if (warnings.length) {
    console.log(`${warnings.length} figyelmeztetés:`);
    for (const w of [...new Set(warnings)].slice(0, 40)) console.log('  - ' + w);
  }
}
console.log('\nKész. A szerver magától újratölti a katalógust.');
