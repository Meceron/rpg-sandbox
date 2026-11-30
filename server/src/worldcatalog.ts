import { randomBytes } from 'node:crypto';
import { sanitizeItemDef, sanitizeMonsterDef, type Catalog, type ItemDef, type MonsterDef } from '@rpg/shared';
import { openDb, type Db } from './db';

interface Data {
  items: ItemDef[]; // entries made or changed by editors (override imported ones by id)
  monsters: MonsterDef[];
  removed: { items: string[]; monsters: string[] }; // imported entries editors took out
}

export class CatalogError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** The editors' changes in the database (tables catalog_entries and catalog_removed), saved debounced; a save rewrites them as a whole (they are few). */
class CatalogRows {
  data: Data;
  private timer: NodeJS.Timeout | undefined;

  constructor(private db: Db) {
    const entries = db.prepare('SELECT kind, data FROM catalog_entries ORDER BY rowid').all() as { kind: string; data: string }[];
    const removed = db.prepare('SELECT kind, id FROM catalog_removed ORDER BY rowid').all() as { kind: string; id: string }[];
    this.data = { items: [], monsters: [], removed: { items: [], monsters: [] } };
    for (const e of entries) if (e.kind === 'items' || e.kind === 'monsters') (this.data[e.kind] as unknown[]).push(JSON.parse(e.data));
    for (const r of removed) if (r.kind === 'items' || r.kind === 'monsters') this.data.removed[r.kind].push(r.id);
  }

  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      try {
        this.flush();
      } catch (e) {
        console.error('Catalog save failed:', (e as Error).message);
      }
    }, 300);
    this.timer.unref?.();
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!this.db.open) return;
    const d = this.data;
    const put = this.db.prepare('INSERT OR REPLACE INTO catalog_entries (kind, id, data) VALUES (?, ?, ?)');
    const gone = this.db.prepare('INSERT OR IGNORE INTO catalog_removed (kind, id) VALUES (?, ?)');
    this.db.transaction(() => {
      this.db.exec('DELETE FROM catalog_entries; DELETE FROM catalog_removed;');
      for (const kind of ['items', 'monsters'] as const) {
        for (const e of d[kind]) put.run(kind, e.id, JSON.stringify(e));
        for (const id of d.removed[kind]) gone.run(kind, id);
      }
    })();
  }
}

/**
 * What world editors changed in the rules catalog: new items and monsters, edited versions of imported ones, and
 * removed ones. It lives in the database, apart from (never inside) the imported files, so a re-import of
 * the rulebooks does not wipe the editors' work, and "reset" brings the imported original back.
 */
export class WorldCatalog {
  private store: CatalogRows;
  private rand = () => randomBytes(3).toString('hex');

  constructor(dataDir: string) {
    this.store = new CatalogRows(openDb(dataDir));
  }

  /** The imported catalog with the editors' changes laid over it. */
  apply(base: Catalog): Catalog {
    const d = this.store.data;
    // an edited imported entry keeps its place in the list; new ones come after the imported ones
    const overlay = <T extends { id: string }>(list: T[], own: T[], removed: string[]): T[] => {
      const byId = new Map(own.map((e) => [e.id, e]));
      const gone = new Set(removed);
      const known = new Set(list.map((e) => e.id));
      return [...list.filter((e) => !gone.has(e.id)).map((e) => byId.get(e.id) ?? e), ...own.filter((e) => !known.has(e.id))];
    };
    return {
      ...base,
      items: overlay(base.items, d.items, d.removed.items),
      monsters: overlay(base.monsters, d.monsters, d.removed.monsters),
    };
  }

  /** Ids that editors changed or made (the UI marks them, and offers "reset" for the imported ones). */
  editedIds(): { items: string[]; monsters: string[] } {
    return { items: this.store.data.items.map((e) => e.id), monsters: this.store.data.monsters.map((e) => e.id) };
  }

  saveItem(input: Partial<ItemDef>, current: ItemDef | undefined): ItemDef {
    const d = this.store.data;
    const item = sanitizeItemDef(input, current ?? null, this.rand);
    d.items = [...d.items.filter((e) => e.id !== item.id), item];
    d.removed.items = d.removed.items.filter((id) => id !== item.id);
    this.store.save();
    return item;
  }

  saveMonster(input: Partial<MonsterDef>, current: MonsterDef | undefined): MonsterDef {
    const d = this.store.data;
    const monster = sanitizeMonsterDef(input, current ?? null, this.rand);
    d.monsters = [...d.monsters.filter((e) => e.id !== monster.id), monster];
    d.removed.monsters = d.removed.monsters.filter((id) => id !== monster.id);
    this.store.save();
    return monster;
  }

  /** Set (or clear, with null) the picture of an entry; an imported entry becomes an edited one. Returns the file it replaced. */
  setImage(kind: 'items' | 'monsters', current: ItemDef | MonsterDef, file: string | null): string | null {
    const d = this.store.data;
    const own = d[kind] as (ItemDef | MonsterDef)[];
    const old = own.find((e) => e.id === current.id)?.image ?? current.image ?? null;
    const next = { ...current };
    if (file) next.image = file;
    else delete next.image;
    (d[kind] as (ItemDef | MonsterDef)[]) = [...own.filter((e) => e.id !== current.id), next];
    d.removed[kind] = d.removed[kind].filter((x) => x !== current.id);
    this.store.save();
    return old;
  }

  /** Picture files some entry still uses (the rest of the folder is garbage). */
  usedImages(): Set<string> {
    const d = this.store.data;
    return new Set([...d.items, ...d.monsters].map((e) => e.image).filter((f): f is string => !!f));
  }

  /** Take an entry out: an editor-made one disappears, an imported one is hidden (reset brings it back). */
  remove(kind: 'items' | 'monsters', id: string, importedIds: Set<string>): void {
    const d = this.store.data;
    const own = d[kind] as { id: string }[];
    (d[kind] as { id: string }[]) = own.filter((e) => e.id !== id);
    if (importedIds.has(id) && !d.removed[kind].includes(id)) d.removed[kind].push(id);
    this.store.save();
  }

  /** Forget the editors' changes to one imported entry: the original is back. Returns whether anything was reset. */
  reset(kind: 'items' | 'monsters', id: string): boolean {
    const d = this.store.data;
    const before = d[kind].length + d.removed[kind].length;
    (d[kind] as { id: string }[]) = (d[kind] as { id: string }[]).filter((e) => e.id !== id);
    d.removed[kind] = d.removed[kind].filter((x) => x !== id);
    const changed = d[kind].length + d.removed[kind].length !== before;
    if (changed) this.store.save();
    return changed;
  }

  flush(): void {
    this.store.flush();
  }
}
