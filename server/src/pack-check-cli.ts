// Checks a pack that was written as plain files (by hand, or by an AI from docs/AI-SZABALYKONYV.md) and makes the zip of it:
//   npm run pack:check -w server -- <mappa> [--out <mappa-a-zipnek>] [--rules dnd5e-wow]
// The folder holds pack.json, catalog.json and (when entries have pictures) images/. The zip goes next to the folder unless --out says
// otherwise. What the installer would drop or change is listed, so a field an AI made up does not vanish without a word.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import './modules'; // loads the module folders into the registry
import { getRuleset } from '@rpg/shared';
import { PackError } from './packs';
import { checkPackFolder } from './pack-check';

// npm runs a workspace script in the workspace's folder: paths are the caller's, so they are read from where npm was started
const here = process.env.INIT_CWD ?? process.cwd();
const args = process.argv.slice(2);
const opt = (name: string, fb: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fb;
};
const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!dir) {
  console.log('Használat: npm run pack:check -w server -- <mappa> [--out <mappa>] [--rules dnd5e-wow]');
  process.exit(1);
}
const folder = path.resolve(here, dir);
const out = path.resolve(here, opt('out', path.dirname(folder)));

try {
  const r = checkPackFolder(folder, getRuleset(opt('rules', 'dnd5e-wow')).conditions);
  console.log(
    `\n✔ A csomag rendben van: ${Object.entries(r.counts)
      .map(([k, v]) => `${v} ${k}`)
      .join(', ')}`,
  );
  if (r.working.length) console.log(`\n⚙ Gépi hatású osztályképességek (név alapján felismerve):\n  ${r.working.join('\n  ')}`);
  if (r.textOnly.length) console.log(`\n📄 Csak szövegként jelennek meg a lapon: ${r.textOnly.length} osztályképesség (a motor nem ismeri őket)`);
  if (r.warnings.length) {
    console.log(`\n⚠ ${r.warnings.length} figyelmeztetés (a telepítő ezeket kihagyja vagy átírja; nézd át, ezt akartad-e):`);
    for (const w of r.warnings) console.log(`  - ${w}`);
  }
  mkdirSync(out, { recursive: true });
  const file = path.join(out, r.file);
  writeFileSync(file, r.zip);
  console.log(`\nZip: ${file} (${(r.zip.length / 1024).toFixed(0)} KB). Telepítés: 🌍 Világszerkesztő → 📦 Csomagok → 📚 Szabálykönyvek.\n`);
} catch (e) {
  console.error(`\n✘ ${e instanceof PackError ? e.message : (e as Error).message}\n`);
  process.exit(1);
}
