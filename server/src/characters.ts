import path from 'node:path';
import type { Character } from '@rpg/shared';
import { JsonStore } from './jsonstore';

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

export class FileBook implements CharacterBook {
  private store: JsonStore<{ characters: Record<string, Character> }>;

  constructor(dataDir: string) {
    this.store = new JsonStore(path.join(dataDir, 'characters.json'), () => ({ characters: {} }));
  }

  get = (id: string) => this.store.data.characters[id];

  put = (c: Character) => {
    this.store.data.characters[c.id] = c;
    this.store.save();
  };

  remove = (id: string) => {
    delete this.store.data.characters[id];
    this.store.save();
  };

  byOwner = (userId: string) => Object.values(this.store.data.characters).filter((c) => c.ownerId === userId);

  flush = () => this.store.flush();
}
