// Installs pack zips from files on the server's disk, the way the "📦 Csomagok" tab does it, but for the operator who has no sign-in at hand
// (a fresh dev server, a script): the same reader and the same installer, so every check and every limit is the same.
//   docker compose cp ./data/pack-build/. server:/tmp/packs
//   docker compose exec server npm run pack:install -w server -- /tmp/packs/dnd5e-2014-phb.zip /tmp/packs/dnd5e-2024-phb.zip
// A running server does not see a pack that another process installed until it is restarted (it reads the packs at start):
//   docker compose restart server
// A pack that is installed already is skipped; with --update it is replaced by the newer version of the file (a lexicon pack: the entries are
// replaced, the ids of the ones that stay are the same; the tab's ⬆ Frissítés does the same).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import './modules'; // loads the module folders into the registry
import { modules } from '@rpg/shared';
import { PackError, installPack, loadPacks, readPack, updatePack } from './packs';

const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const update = process.argv.includes('--update');
if (!files.length) {
  console.log('Használat: npm run pack:install -w server -- <csomag.zip> [<másik.zip> ...]');
  process.exit(1);
}

loadPacks(DATA_DIR); // what is installed already (so a pack with a taken id or source is refused, not overwritten)
let failed = 0;
for (const file of files) {
  try {
    const pack = readPack(readFileSync(file));
    if (update && modules.isPack(pack.manifest.kind, pack.manifest.id)) {
      // only lexicon packs here: a world's update needs the atlas store and the adventures' map references (the tab does that)
      if (pack.manifest.kind !== 'lexicon') throw new PackError('Világ-csomag frissítése a Csomagok fülön megy.');
      const info = updatePack(DATA_DIR, pack, {
        atlasOf: () => {
          throw new PackError('nincs atlasz');
        },
        mapInUse: () => false,
        by: 'operator',
      });
      console.log(`  ↻ ${path.basename(file)}: ${info.kind} ${info.id} frissítve`);
    } else {
      const info = installPack(DATA_DIR, pack, 'operator');
      console.log(`  ✓ ${path.basename(file)}: ${info.kind} ${info.id} telepítve`);
    }
  } catch (e) {
    if (e instanceof PackError && e.status === 409) console.log(`  – ${path.basename(file)}: kihagyva (${e.message})`);
    else {
      failed++;
      console.log(`  ✗ ${path.basename(file)}: ${(e as Error).message}`);
    }
  }
}
console.log('\nA futó szerver újraindítás után látja az új csomagokat (docker compose restart server).');
process.exit(failed ? 1 : 0);
