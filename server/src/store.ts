import { emptyAdventure, emptyRoomAtlas, emptyWorld } from '@rpg/shared';
import { openDb, type Db } from './db';
import type { Room } from './rooms';

/**
 * The adventures, in the database. Every room is kept in memory (the game logic works on the live object) and written to its row
 * a moment after it changed: the changes of a busy table are one write, not one per message. The row has the columns that matter
 * for finding a room (code, owner, name, ruleset, world) and the whole state as JSON.
 */
export class Store {
  private rooms = new Map<string, Room>();
  private timers = new Map<string, NodeJS.Timeout>();
  private db: Db;

  constructor(dataDir: string) {
    this.db = openDb(dataDir);
    for (const row of this.db.prepare('SELECT code, data FROM rooms').all() as { code: string; data: string }[]) {
      try {
        const room = JSON.parse(row.data) as Room;
        if (!room?.code) continue;
        // rooms saved before these modules existed
        room.attached ??= {}; // account characters replaced the per-room character list
        room.adventure ??= emptyAdventure();
        room.journal ??= [];
        room.world ??= emptyWorld();
        room.atlas ??= emptyRoomAtlas();
        room.rolls ??= [];
        room.rollSeq ??= room.rolls.at(-1)?.id ?? 0;
        room.atlas.hiddenPins ??= [];
        this.rooms.set(room.code, room);
      } catch (e) {
        console.warn(`Could not load room ${row.code}:`, (e as Error).message);
      }
    }
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  put(room: Room): void {
    this.rooms.set(room.code, room);
    this.scheduleSave(room.code);
  }

  touch(room: Room): void {
    this.scheduleSave(room.code);
  }

  /** Remove a room for good: from memory, from the database, and any save still waiting (so it cannot come back). */
  delete(code: string): boolean {
    const key = code.toUpperCase();
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    const had = this.rooms.delete(key);
    this.db.prepare('DELETE FROM rooms WHERE code = ?').run(key);
    return had;
  }

  all(): Room[] {
    return [...this.rooms.values()];
  }

  size(): number {
    return this.rooms.size;
  }

  private scheduleSave(code: string): void {
    if (this.timers.has(code)) return;
    this.timers.set(
      code,
      setTimeout(() => {
        this.timers.delete(code);
        this.saveNow(code);
      }, 500),
    );
  }

  private saveNow(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    try {
      const now = Date.now();
      this.db
        .prepare(
          'INSERT INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET owner_user_id = excluded.owner_user_id, name = excluded.name, ruleset_id = excluded.ruleset_id, world_id = excluded.world_id, updated_at = excluded.updated_at, data = excluded.data',
        )
        .run(room.code, room.ownerUserId ?? null, room.name, room.rulesetId, room.worldId ?? null, room.createdAt ?? now, now, JSON.stringify(room));
    } catch (e) {
      console.error(`Save failed for ${code}:`, (e as Error).message);
    }
  }

  /** Write every waiting change now (before a backup, at shutdown). */
  flush(): void {
    for (const [code, timer] of this.timers) {
      clearTimeout(timer);
      this.saveNow(code);
    }
    this.timers.clear();
  }
}
