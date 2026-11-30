import { emptyAdventure, emptyRoomAtlas, emptyWorld } from '@rpg/shared';
import { openDb, type Db } from './db';
import { ROOM_PARTS, joinRoom, splitRoom, type RoomPart } from './roomparts';
import type { Room } from './rooms';

/**
 * The adventures, in the database. Every room is kept in memory (the game logic works on the live object) and written a moment after
 * it changed: the changes of a busy table are one write, not one per message. The row of table `rooms` has the columns that matter
 * for finding a room (code, owner, name, ruleset, world); the state itself is cut into parts (see roomparts.ts, table room_parts) and a
 * save writes only the parts that differ from what was saved last, in one transaction.
 */
export class Store {
  private rooms = new Map<string, Room>();
  private timers = new Map<string, NodeJS.Timeout>();
  /** room code -> part -> the text last written (to skip the parts that did not change). */
  private saved = new Map<string, Map<RoomPart, string>>();
  private db: Db;

  constructor(dataDir: string) {
    this.db = openDb(dataDir);
    const parts = new Map<string, Partial<Record<RoomPart, string>>>();
    for (const r of this.db.prepare('SELECT code, part, data FROM room_parts').all() as { code: string; part: RoomPart; data: string }[]) {
      if (!parts.has(r.code)) parts.set(r.code, {});
      parts.get(r.code)![r.part] = r.data;
    }
    for (const row of this.db.prepare('SELECT code, data FROM rooms').all() as { code: string; data: string }[]) {
      try {
        // a room is in its parts; a row with a whole document (imported from an old JSON file, or one that could not be cut up) is read whole
        const have = parts.get(row.code);
        const room = have ? joinRoom(have) : (JSON.parse(row.data) as Room);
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
        if (have) this.saved.set(room.code, new Map(Object.entries(have) as [RoomPart, string][]));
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

  /** Remove a room for good: from memory, from the database (its parts go with it), and any save still waiting (so it cannot come back). */
  delete(code: string): boolean {
    const key = code.toUpperCase();
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    this.saved.delete(key);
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

  /** Which parts a save would write now (for tests). */
  dirtyParts(code: string): RoomPart[] {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return [];
    const now = splitRoom(room);
    const last = this.saved.get(room.code);
    return ROOM_PARTS.filter((p) => last?.get(p) !== now[p]);
  }

  private saveNow(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    try {
      const now = Date.now();
      const text = splitRoom(room);
      const last = this.saved.get(code) ?? new Map<RoomPart, string>();
      const changed = ROOM_PARTS.filter((p) => last.get(p) !== text[p]);
      this.db.transaction(() => {
        this.db
          .prepare(
            "INSERT INTO rooms (code, owner_user_id, name, ruleset_id, world_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, '') ON CONFLICT(code) DO UPDATE SET owner_user_id = excluded.owner_user_id, name = excluded.name, ruleset_id = excluded.ruleset_id, world_id = excluded.world_id, updated_at = excluded.updated_at, data = ''",
          )
          .run(room.code, room.ownerUserId ?? null, room.name, room.rulesetId, room.worldId ?? null, room.createdAt ?? now, now);
        const put = this.db.prepare('INSERT INTO room_parts (code, part, data) VALUES (?, ?, ?) ON CONFLICT(code, part) DO UPDATE SET data = excluded.data');
        for (const p of changed) put.run(room.code, p, text[p]);
      })();
      for (const p of changed) last.set(p, text[p]); // only after the transaction went through
      this.saved.set(code, last);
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
