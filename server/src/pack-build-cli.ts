// The zips of a game system, built from this server's data:
//   docker compose exec server npm run pack:build -w server
//   docker compose exec server npm run pack:build -w server -- --author "Valaki" --version 1.1 --out /data/pack-build
// Defaults: the world "azeroth" becomes wow-dnd-5e-world.zip, the rule set "dnd5e-wow" (its books, items and spells) wow-dnd-5e-rules.zip.
// The files are third party material (the WoW book, its maps): they stay on your machine (DATA_DIR/pack-build, not in git).
// A fresh install then needs only: ADMIN_USERNAME / ADMIN_PASSWORD, and the two zips on the "📦 Csomagok" tab.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import './modules'; // loads the module folders into the registry
import { AtlasStore } from './atlas';
import { loadCatalog } from './catalog';
import { WorldCatalog } from './worldcatalog';
import { buildLexiconPack, buildWorldPack, type BuiltPack } from './pack-build';

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const args = process.argv.slice(2);
const opt = (name: string, fb: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};
const out = opt('out', path.join(DATA_DIR, 'pack-build'));
const author = opt('author', '');
const version = opt('version', '1.0');
const world = opt('world', 'azeroth');
const ruleset = opt('ruleset', 'dnd5e-wow');

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const show = (b: BuiltPack) =>
  console.log(
    `  ${b.file.padEnd(28)} ${mb(b.zip.length).padStart(9)}   ${Object.entries(b.counts)
      .map(([k, v]) => `${v} ${k}`)
      .join(', ')}`,
  );

try {
  mkdirSync(out, { recursive: true });
  const built: BuiltPack[] = [];
  built.push(
    buildWorldPack(DATA_DIR, world, (id) => new AtlasStore(DATA_DIR, id), {
      id: 'wow-dnd-5e-world',
      aliases: [world], // adventure files made on this server (world "azeroth") find the world pack by that id
      name: 'World of Warcraft – világ (D&D 5e)',
      description: 'A Warcraft világa: Azeroth, a zónák és a dungeonok térképei, pinekkel és hexa harctérképekkel.',
      version,
      ...(author ? { author } : {}),
    }),
  );
  const catalog = new WorldCatalog(DATA_DIR).apply(loadCatalog(DATA_DIR));
  built.push(
    buildLexiconPack(DATA_DIR, catalog, ruleset, {
      id: 'wow-dnd-5e-rules',
      name: 'World of Warcraft – szabályok (D&D 5e)',
      description: 'A WoW-témájú 5e lexikon: fajok, osztályok, szörnyek, tárgyak, varázslatok.',
      source: 'WoW5e',
      version,
      ...(author ? { author } : {}),
      rules: ['dnd5e'],
    }),
  );
  console.log(`\nCsomagok (${out}):\n`);
  for (const b of built) {
    writeFileSync(path.join(out, b.file), b.zip);
    show(b);
  }
  console.log('\nA csomagok a telepítő kód olvasóján átmentek (visszaolvastam őket). Telepítés: 🌍 Világszerkesztő → 📦 Csomagok, adminként.');
} catch (e) {
  console.error(`\nHiba: ${(e as Error).message}`);
  process.exit(1);
}
