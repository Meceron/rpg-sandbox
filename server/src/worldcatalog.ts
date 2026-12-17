import { randomBytes } from 'node:crypto';
import { sanitizeItemDef, sanitizeMonsterDef, sanitizeSpellEdit, type Catalog, type ItemDef, type MonsterDef, type SpellDef } from '@rpg/shared';
import { openDb, type Db } from './db';

/** The parts of the rules catalog world editors can change. */
export type EditableKind = 'items' | 'monsters' | 'spells';
const KINDS: EditableKind[] = ['items', 'monsters', 'spells'];

interface Data {
  items: ItemDef[]; // entries made or changed by editors (override imported ones by id)
  monsters: MonsterDef[];
  spells: SpellDef[];
  removed: Record<EditableKind, string[]>; // imported entries editors took out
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
    this.data = { items: [], monsters: [], spells: [], removed: { items: [], monsters: [], spells: [] } };
    for (const e of entries) if ((KINDS as string[]).includes(e.kind)) (this.data[e.kind as EditableKind] as unknown[]).push(JSON.parse(e.data));
    for (const r of removed) if ((KINDS as string[]).includes(r.kind)) this.data.removed[r.kind as EditableKind].push(r.id);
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
      for (const kind of KINDS) {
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
      spells: overlay(base.spells, d.spells, d.removed.spells),
    };
  }

  /** Ids that editors changed or made (the UI marks them, and offers "reset" for the imported ones). */
  editedIds(): Record<EditableKind, string[]> {
    const d = this.store.data;
    return { items: d.items.map((e) => e.id), monsters: d.monsters.map((e) => e.id), spells: d.spells.map((e) => e.id) };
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

  saveSpell(input: Partial<SpellDef>, current: SpellDef | undefined): SpellDef {
    const d = this.store.data;
    const spell = sanitizeSpellEdit(input, current ?? null, this.rand);
    d.spells = [...d.spells.filter((e) => e.id !== spell.id), spell];
    d.removed.spells = d.removed.spells.filter((id) => id !== spell.id);
    this.store.save();
    return spell;
  }

  /** Set (or clear, with null) the picture of an entry; an imported entry becomes an edited one. Returns the file it replaced. */
  setImage(kind: EditableKind, current: ItemDef | MonsterDef | SpellDef, file: string | null): string | null {
    const d = this.store.data;
    const own = d[kind] as (ItemDef | MonsterDef | SpellDef)[];
    const old = own.find((e) => e.id === current.id)?.image ?? current.image ?? null;
    const next = { ...current };
    if (file) next.image = file;
    else delete next.image;
    (d[kind] as (ItemDef | MonsterDef | SpellDef)[]) = [...own.filter((e) => e.id !== current.id), next];
    d.removed[kind] = d.removed[kind].filter((x) => x !== current.id);
    this.store.save();
    return old;
  }

  /** Picture files some entry still uses (the rest of the folder is garbage). */
  usedImages(): Set<string> {
    const d = this.store.data;
    return new Set([...d.items, ...d.monsters, ...d.spells].map((e) => e.image).filter((f): f is string => !!f));
  }

  /** Take an entry out: an editor-made one disappears, an imported one is hidden (reset brings it back). */
  remove(kind: EditableKind, id: string, importedIds: Set<string>): void {
    const d = this.store.data;
    const own = d[kind] as { id: string }[];
    (d[kind] as { id: string }[]) = own.filter((e) => e.id !== id);
    if (importedIds.has(id) && !d.removed[kind].includes(id)) d.removed[kind].push(id);
    this.store.save();
  }

  /** Forget the editors' changes to one imported entry: the original is back. Returns whether anything was reset. */
  reset(kind: EditableKind, id: string): boolean {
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
