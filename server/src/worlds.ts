// The atlases of the worlds: one AtlasStore per world module, opened when first needed.
import { modules } from '@rpg/shared';
import { AtlasStore, DEFAULT_WORLD } from './atlas';

export class Worlds {
  private stores = new Map<string, AtlasStore>();

  constructor(private dataDir: string) {}

  /** Is there a world module with this id? */
  has(worldId: string): boolean {
    return !!modules.get('world', worldId);
  }

  /** The atlas of a world (an unknown id gives the default world's). */
  atlas(worldId: string | null | undefined): AtlasStore {
    const id = worldId && this.has(worldId) ? worldId : DEFAULT_WORLD;
    let s = this.stores.get(id);
    if (!s) this.stores.set(id, (s = new AtlasStore(this.dataDir, id)));
    return s;
  }

  /** Drop the opened atlas of a world that was removed (its folder is gone). */
  forget(worldId: string): void {
    this.stores.get(worldId)?.discard();
    this.stores.delete(worldId);
  }

  /** Every atlas opened so far (to save them on shutdown). */
  opened(): AtlasStore[] {
    return [...this.stores.values()];
  }
}
