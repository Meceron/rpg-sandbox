import { randomBytes } from 'node:crypto';
import {
  sanitizeBackgroundEdit,
  sanitizeFeatEdit,
  sanitizeItemDef,
  sanitizeMonsterDef,
  sanitizeRaceEdit,
  sanitizeSpellEdit,
  type BackgroundDef,
  type Catalog,
  type FeatDef,
  type ItemDef,
  type MonsterDef,
  type RaceDef,
  type SpellDef,
} from '@rpg/shared';
import { openDb, type Db } from './db';

/** The parts of the rules catalog world editors can change, with what an entry of each is. */
interface Entries {
  items: ItemDef;
  monsters: MonsterDef;
  spells: SpellDef;
  races: RaceDef;
  backgrounds: BackgroundDef;
  feats: FeatDef;
}
export type EditableKind = keyof Entries;
export const EDITABLE_KINDS: EditableKind[] = ['items', 'monsters', 'spells', 'races', 'backgrounds', 'feats'];
/** The ones an entry of which can have a picture. */
export type PicturedKind = 'items' | 'monsters' | 'spells';
export const PICTURED_KINDS: PicturedKind[] = ['items', 'monsters', 'spells'];

/** The form of each kind cleaned: `base` is the entry being edited (null: a new one). */
const CLEAN: { [K in EditableKind]: (input: Partial<Entries[K]>, base: Entries[K] | null, rand: () => string) => Entries[K] } = {
  items: sanitizeItemDef,
  monsters: sanitizeMonsterDef,
  spells: sanitizeSpellEdit,
  races: sanitizeRaceEdit,
  backgrounds: sanitizeBackgroundEdit,
  feats: sanitizeFeatEdit,
};

/** Entries made or changed by editors (they override imported ones by id), and the imported entries editors took out. */
type Data = { [K in EditableKind]: Entries[K][] } & { removed: Record<EditableKind, string[]> };
const perKind = <T>(make: () => T): Record<EditableKind, T> => Object.fromEntries(EDITABLE_KINDS.map((k) => [k, make()])) as Record<EditableKind, T>;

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
    this.data = { ...perKind<never[]>(() => []), removed: perKind<string[]>(() => []) };
    for (const e of entries) if ((EDITABLE_KINDS as string[]).includes(e.kind)) (this.data[e.kind as EditableKind] as unknown[]).push(JSON.parse(e.data));
    for (const r of removed) if ((EDITABLE_KINDS as string[]).includes(r.kind)) this.data.removed[r.kind as EditableKind].push(r.id);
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
      for (const kind of EDITABLE_KINDS) {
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
    const out = { ...base };
    for (const kind of EDITABLE_KINDS) (out as Record<string, { id: string }[]>)[kind] = overlay<{ id: string }>(base[kind] ?? [], d[kind], d.removed[kind]);
    return out;
  }

  /** Ids that editors changed or made (the UI marks them, and offers "reset" for the imported ones). */
  editedIds(): Record<EditableKind, string[]> {
    const d = this.store.data;
    return Object.fromEntries(EDITABLE_KINDS.map((k) => [k, d[k].map((e) => e.id)])) as Record<EditableKind, string[]>;
  }

  /** Save what an editor wrote: a new entry (no `current`), or a changed one, which keeps its id and book. */
  saveEntry<K extends EditableKind>(kind: K, input: Partial<Entries[K]>, current: Entries[K] | undefined): Entries[K] {
    const d = this.store.data;
    const entry = CLEAN[kind](input, current ?? null, this.rand);
    const own = d[kind] as Entries[K][];
    (d[kind] as Entries[K][]) = [...own.filter((e) => e.id !== entry.id), entry];
    d.removed[kind] = d.removed[kind].filter((id) => id !== entry.id);
    this.store.save();
    return entry;
  }

  /** Set (or clear, with null) the picture of an entry; an imported entry becomes an edited one. Returns the file it replaced. */
  setImage(kind: PicturedKind, current: ItemDef | MonsterDef | SpellDef, file: string | null): string | null {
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
