import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BUILTIN_CATALOG, creatureTypeText, mergeCatalogs, type Catalog } from '@rpg/shared';
import { packCatalogs } from './packs';

/**
 * Every DATA_DIR/catalog/*.json (written by the importer; later files override earlier ones by id), then the installed lexicon packs.
 * The small built-in catalog is only a fallback for when nothing has been imported yet AND no installed lexicon pack brings races or classes:
 * once a pack does (the WoW rules zip), the built-in Ember / Harcos entries would stand next to its own races and classes (two Elves ...).
 */
export function loadCatalog(dataDir: string): Catalog {
  const dir = path.join(dataDir, 'catalog');
  const imported: Partial<Catalog>[] = [];
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)
      .filter((x) => x.endsWith('.json'))
      .sort()) {
      try {
        imported.push(JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Partial<Catalog>);
      } catch (e) {
        console.warn(`Catalog ${f} skipped:`, (e as Error).message);
      }
    }
  }
  // the lexicon packs installed from zip files come after the imported books (their ids carry the pack's prefix, so nothing is overridden)
  const packs = packCatalogs(dataDir);
  const packBringsABook = packs.some((p) => (p.races?.length ?? 0) > 0 || (p.classes?.length ?? 0) > 0);
  const merged = mergeCatalogs(...(imported.length ? imported : packBringsABook ? [] : [BUILTIN_CATALOG]), ...packs);
  // an older import kept a "one of several" creature type as an object ({ type: { choose: [...] } }): the bestiary would not show
  for (const m of merged.monsters) if (typeof m.type !== 'string') m.type = creatureTypeText(m.type);
  console.log(`Catalog: ${merged.races.length} races, ${merged.classes.length} classes`);
  return merged;
}
