import type { Character } from '@rpg/shared';
import { openDb, type Db } from './db';

/**
 * The account-level character library. A character belongs to a user and is shared ("live") by every adventure
 * the user brings it to, so what it gains in one adventure (level, items) is there in the others too.
 */
export interface CharacterBook {
  get(id: string): Character | undefined;
  /** Insert or replace; callers mutate a character they got from get() and call put() to persist the change. */
  put(c: Character): void;
  remove(id: string): void;
  byOwner(userId: string): Character[];
  flush?(): void;
}

export class MemoryBook implements CharacterBook {
  private map = new Map<string, Character>();
  get = (id: string) => this.map.get(id);
  put = (c: Character) => void this.map.set(c.id, c);
  remove = (id: string) => void this.map.delete(id);
  byOwner = (userId: string) => [...this.map.values()].filter((c) => c.ownerId === userId);
}

/** The character library in the database. Characters are small and read all the time, so they live in memory too (written through). */
export class SqliteBook implements CharacterBook {
  private db: Db;
  private cache = new Map<string, Character>();

  constructor(dataDir: string) {
    this.db = openDb(dataDir);
    for (const row of this.db.prepare('SELECT data FROM characters').all() as { data: string }[]) {
      const c = JSON.parse(row.data) as Character;
      this.cache.set(c.id, c);
    }
  }

  get = (id: string) => this.cache.get(id);

  put = (c: Character) => {
    this.cache.set(c.id, c);
    this.db
      .prepare(
        'INSERT INTO characters (id, owner_id, ruleset_id, name, data, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET owner_id = excluded.owner_id, ruleset_id = excluded.ruleset_id, name = excluded.name, data = excluded.data, updated_at = excluded.updated_at',
      )
      .run(c.id, c.ownerId ?? null, c.rulesetId, c.name, JSON.stringify(c), Date.now());
  };

  /** Remove the character and its pictures (they belong to the character alone). */
  remove = (id: string) => {
    const { portrait, figure } = this.cache.get(id) ?? {};
    this.cache.delete(id);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM characters WHERE id = ?').run(id);
      for (const file of [portrait, figure]) if (file) this.db.prepare('DELETE FROM portraits WHERE file = ?').run(file);
    })();
  };

  byOwner = (userId: string) => [...this.cache.values()].filter((c) => c.ownerId === userId);

  /** How many characters were made for a rulebook. */
  withRuleset = (rulesetId: string): number => [...this.cache.values()].filter((c) => c.rulesetId === rulesetId).length;

  flush = () => undefined;
}
