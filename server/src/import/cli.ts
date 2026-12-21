// Importer: downloads 5etools data files from the public GitHub mirror and converts them into DATA_DIR/catalog/<name>.json
//   docker compose exec server npm run import:5etools            (default source: WoW)
//   npm run import:5etools -- --source WoW,XPHB --refresh
//   ... -- --images                                         (download the monsters' 5e.tools token pictures too, see tokens.ts)
// The downloaded files stay in DATA_DIR/import-cache (git-ignored). Nothing is copied into the repository.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { convertCatalog, convertClasses, convertInvocations, convertLanguages, convertMetamagic, convertRaces } from './convert';
import { addSpellClasses, type SpellClassLookup } from './spells';
import { attachTokens } from './tokens';

const MIRROR = 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data';

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const sources = opt('source', 'WoW')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const refresh = args.includes('--refresh');
const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const cacheDir = path.join(dataDir, 'import-cache');
const outDir = path.join(dataDir, 'catalog');
const outFile = path.join(outDir, `${sources[0].toLowerCase()}.json`);

async function getJson(rel: string): Promise<any> {
  const file = path.join(cacheDir, rel);
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const res = await fetch(`${MIRROR}/${rel}`, { headers: { 'User-Agent': 'hexa-rpg-importer' } });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`  downloaded ${rel} (${(text.length / 1024).toFixed(0)} KB)`);
  return JSON.parse(text);
}

// --subclasses picks the books of the subclasses (default: the class books)
const subclassSources = opt('subclasses', sources.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// --classes-only: an earlier import gets the subclasses, starting equipment and spell tables of its classes, everything else in the file stays as it was.
if (args.includes('--classes-only') || args.includes('--subclasses-only')) {
  const index = (await getJson('class/index.json')) as Record<string, string>;
  const files = [];
  for (const file of Object.values(index)) files.push(await getJson(`class/${file}`));
  const old = JSON.parse(readFileSync(outFile, 'utf8'));
  const fresh = convertClasses(files, { sources, subclassSources }, { warnings: [] });
  let n = 0;
  let geared = 0;
  let tabled = 0;
  for (const c of old.classes ?? []) {
    const found = fresh.find((f) => f.name === c.name && f.source === c.source);
    if (found?.subclasses) {
      c.subclasses = found.subclasses;
      n += found.subclasses.length;
    }
    if (found?.startingEquipment) {
      c.startingEquipment = found.startingEquipment;
      geared++;
    }
    if (found?.spellPrep) {
      c.spellPrep = found.spellPrep;
      tabled++;
    } else delete c.spellPrep;
  }
  const races = convertRaces(await getJson('races.json'), { sources }, { warnings: [] });
  let subraces = 0;
  // the races keep their (maybe hand-edited) text; their spells and subraces / lineages are made again
  for (const r of old.races ?? []) {
    const found = races.find((x) => x.name === r.name && x.source === r.source);
    if (found?.spells) r.spells = found.spells;
    else delete r.spells;
    if (found?.subraces) {
      r.subraces = found.subraces;
      subraces += found.subraces.length;
    } else delete r.subraces;
  }
  writeFileSync(outFile, JSON.stringify(old, null, 1));
  console.log(
    `${n} alosztály, ${geared} osztály kezdőfelszerelése, ${tabled} osztály varázslat-táblája és ${subraces} alfaj / leszármazási ág került a(z) ${outFile} fájlba.`,
  );
  process.exit(0);
}

// --invocations WoW,XPHB: the Warlock invocations of these books (optionalfeatures.json) become feats of the catalog, under its own source.
// A WoW Warlock is the 2024 one reskinned: it takes the 2024 invocations too. Without the flag a full import makes no invocations (the PHB
// books get theirs from the wikidot import).
const invocationSources = opt('invocations', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const invocations = async () => (invocationSources.length ? convertInvocations(await getJson('optionalfeatures.json'), invocationSources, sources[0]) : []);

// --invocations-only: only the invocations of an earlier import are made again; its other feats and everything else stay as they were.
if (args.includes('--invocations-only')) {
  if (!invocationSources.length) throw new Error('Add meg a könyveket: --invocations WoW,XPHB');
  const old = JSON.parse(readFileSync(outFile, 'utf8'));
  const fresh = await invocations();
  old.feats = [...(old.feats ?? []).filter((x: { category?: string }) => x.category !== 'invocation'), ...fresh];
  writeFileSync(outFile, JSON.stringify(old, null, 1));
  console.log(`${fresh.length} invocation került a(z) ${outFile} fájlba (${invocationSources.join(', ')}).`);
  process.exit(0);
}

// --metamagic WoW:XPHB (a WoW catalog: the 2024 options under its own source) or --metamagic PHB,TCE,XPHB (each option under its own book):
// the Sorcerer's Metamagic options (optionalfeatures.json) as feats. --metamagic-only puts them into an earlier import and leaves the rest as it was.
const metamagicArg = opt('metamagic', '');
const metamagicOwn = metamagicArg.includes(':') ? metamagicArg.split(':')[0].trim() : undefined;
const metamagicSources = (metamagicArg.includes(':') ? metamagicArg.split(':')[1] : metamagicArg)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const metamagic = async () => (metamagicSources.length ? convertMetamagic(await getJson('optionalfeatures.json'), metamagicSources, metamagicOwn) : []);
if (args.includes('--metamagic-only')) {
  if (!metamagicSources.length) throw new Error('Add meg a könyveket: --metamagic WoW:XPHB vagy --metamagic PHB,TCE,XPHB');
  const old = JSON.parse(readFileSync(outFile, 'utf8'));
  const fresh = await metamagic();
  old.feats = [...(old.feats ?? []).filter((x: { category?: string }) => x.category !== 'metamagic'), ...fresh];
  writeFileSync(outFile, JSON.stringify(old, null, 1));
  console.log(`${fresh.length} metamágia-opció került a(z) ${outFile} fájlba (${metamagicArg}).`);
  process.exit(0);
}

// --languages WoW (or PHB,XPHB): the languages of these books (languages.json), each under its own book. --languages-only puts them into an
// earlier import and leaves the rest of it as it was.
const languageSources = opt('languages', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const languages = async () => (languageSources.length ? convertLanguages(await getJson('languages.json'), languageSources) : []);
if (args.includes('--languages-only')) {
  if (!languageSources.length) throw new Error('Add meg a könyveket: --languages WoW');
  const old = JSON.parse(readFileSync(outFile, 'utf8'));
  old.languages = await languages();
  writeFileSync(outFile, JSON.stringify(old, null, 1));
  console.log(`${old.languages.length} nyelv került a(z) ${outFile} fájlba (${languageSources.join(', ')}).`);
  process.exit(0);
}

// the class lists of the spells (which class may take which spell): a file of their own in 5e.tools
const spellLookup = async () => (await getJson('generated/gendata-spell-source-lookup.json')) as SpellClassLookup;

// --spell-lists-only: the spells of an earlier import get their class lists; everything else in the file stays as it was.
if (args.includes('--spell-lists-only')) {
  const old = JSON.parse(readFileSync(outFile, 'utf8'));
  const n = addSpellClasses(old.spells ?? [], await spellLookup());
  writeFileSync(outFile, JSON.stringify(old, null, 1));
  console.log(`${n} / ${(old.spells ?? []).length} varázslat kapott osztálylistát a(z) ${outFile} fájlban.`);
  process.exit(0);
}

console.log(`Importing sources: ${sources.join(', ')}  ->  ${outFile}`);
const races = await getJson('races.json');
const index = (await getJson('class/index.json')) as Record<string, string>;
const classFiles = [];
for (const file of Object.values(index)) classFiles.push(await getJson(`class/${file}`));

// Bestiary: the index maps a source ("WoW") to its file; only the requested sources are downloaded.
const bestiaryIndex = (await getJson('bestiary/index.json')) as Record<string, string>;
const monsterFiles = [];
for (const src of sources) {
  const file = Object.entries(bestiaryIndex).find(([k]) => k.toLowerCase() === src.toLowerCase())?.[1];
  if (file) monsterFiles.push(await getJson(`bestiary/${file}`));
  else console.log(`  (nincs bestiary fájl a(z) ${src} forráshoz)`);
}
// the lair actions live apart from the stat blocks, in the legendary groups
const legendaryGroups = monsterFiles.length ? (((await getJson('bestiary/legendarygroups.json')) as { legendaryGroup?: unknown[] }).legendaryGroup ?? []) : [];

// Items: mundane gear lives in items-base.json (mostly under the 2024 PHB source), magic items in items.json.
// --items picks the item sources independently (default: the main sources plus XPHB for the basic gear).
const itemSources = opt('items', [...new Set([...sources, 'XPHB'])].join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const itemFiles = { items: await getJson('items.json'), base: await getJson('items-base.json') };

// Spells: --spells picks the spell sources (default: the WoW book and the 2024 PHB, which the Warcraft classes draw on).
const spellSources = opt('spells', [...new Set([...sources, 'XPHB'])].join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const spellIndex = (await getJson('spells/index.json')) as Record<string, string>;
const spellFiles = [];
for (const src of spellSources) {
  const file = Object.entries(spellIndex).find(([k]) => k.toLowerCase() === src.toLowerCase())?.[1];
  if (file) spellFiles.push(await getJson(`spells/${file}`));
  else console.log(`  (nincs varázslat-fájl a(z) ${src} forráshoz)`);
}

const { catalog, report } = convertCatalog(
  { races, classFiles, monsterFiles, legendaryGroups, itemFiles, spellFiles },
  { sources, itemSources, spellSources, subclassSources },
);
const listed = addSpellClasses(catalog.spells ?? [], await spellLookup());
console.log(`${listed} varázslat kapott osztálylistát`);
const invocationFeats = await invocations();
const metamagicFeats = await metamagic();
if (invocationFeats.length || metamagicFeats.length) catalog.feats = [...invocationFeats, ...metamagicFeats];
const languageDefs = await languages();
if (languageDefs.length) catalog.languages = languageDefs;
await attachTokens(dataDir, catalog.monsters, (m) => ({ source: m.source, name: m.name }), { download: args.includes('--images'), label: '5e.tools' });
mkdirSync(outDir, { recursive: true });
writeFileSync(
  outFile,
  JSON.stringify({ _meta: { generatedAt: new Date().toISOString(), from: '5etools-mirror-3/5etools-src', sources }, ...catalog }, null, 1),
);

console.log(`\n${catalog.races.length} faj: ${catalog.races.map((r) => r.name).join(', ')}`);
console.log(`${catalog.classes.length} osztály: ${catalog.classes.map((c) => c.name).join(', ')}`);
console.log(`${catalog.monsters.length} szörny`);
console.log(`${catalog.items.length} tárgy (${itemSources.join(', ')}), ${catalog.spells.length} varázslat (${spellSources.join(', ')})`);
if (report.warnings.length) {
  console.log(`\n${report.warnings.length} figyelmeztetés:`);
  for (const w of [...new Set(report.warnings)].slice(0, 40)) console.log('  - ' + w);
}
console.log('\nKész. A szerver magától újratölti a katalógust.');
