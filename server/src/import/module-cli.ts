// Fill lexicon modules:
//   docker compose exec server npm run import:module -w server                 (every lexicon that has an importer)
//   docker compose exec server npm run import:module -w server -- wow wc5e     (the named ones)
//   ... -- --refresh                                                           (download again; passed on to the tools)
// The plan comes from the lexicons' manifests (modules/*/module.json -> "import"); the tools are the old importers.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { modules } from '@rpg/shared';
import '../modules';
import { planImports } from './tools';

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const ids = args.filter((a) => !a.startsWith('--'));

const { steps, notes } = planImports(modules, ids);
for (const n of notes) console.log(`  (${n})`);
if (!steps.length) {
  console.log('Nincs mit importálni.');
  process.exit(0);
}
let failed = 0;
for (const s of steps) {
  console.log(`\n=== ${s.lexicon}: ${s.tool} ${s.args.join(' ')} ===`);
  const r = spawnSync(process.execPath, ['--import', 'tsx', path.join(dir, s.script), ...s.args, ...(refresh ? ['--refresh'] : [])], {
    stdio: 'inherit',
    env: process.env,
  });
  if (r.status !== 0) {
    failed++;
    console.log(`  ✗ ${s.lexicon}: az import hibával állt le (${r.status})`);
  }
}
process.exit(failed ? 1 : 0);
