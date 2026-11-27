import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BUILTIN_CATALOG, mergeCatalogs, type Catalog } from '@rpg/shared';

/**
 * Every DATA_DIR/catalog/*.json (written by the importer; later files override earlier ones by id).
 * The small built-in catalog is only a fallback for when nothing has been imported yet.
 */
export function loadCatalog(dataDir: string): Catalog {
  const dir = path.join(dataDir, 'catalog');
  const imported: Partial<Catalog>[] = [];
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      try {
        imported.push(JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Partial<Catalog>);
      } catch (e) {
        console.warn(`Catalog ${f} skipped:`, (e as Error).message);
      }
    }
  }
  const merged = mergeCatalogs(...(imported.length ? imported : [BUILTIN_CATALOG]));
  console.log(`Catalog: ${merged.races.length} races, ${merged.classes.length} classes`);
  return merged;
}
