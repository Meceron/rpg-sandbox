import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { BUILTIN_CATALOG, mergeCatalogs, type Catalog } from '@rpg/shared';

/** Built-in catalog + every DATA_DIR/catalog/*.json (written by the importer), later files override by id. */
export function loadCatalog(dataDir: string): Catalog {
  const dir = path.join(dataDir, 'catalog');
  const parts: Partial<Catalog>[] = [BUILTIN_CATALOG];
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      try {
        parts.push(JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Partial<Catalog>);
      } catch (e) {
        console.warn(`Catalog ${f} skipped:`, (e as Error).message);
      }
    }
  }
  const merged = mergeCatalogs(...parts);
  console.log(`Catalog: ${merged.races.length} races, ${merged.classes.length} classes`);
  return merged;
}
