import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { emptyAdventure, emptyRoomAtlas, emptyWorld } from '@rpg/shared';
import type { Room } from './rooms';

/**
 * Tiny JSON-file persistence (one file per room) in DATA_DIR.
 * Good enough for a hobby group; swap for Postgres/SQLite when the platform grows
 * (modules, characters, assets) - the interface is just get / put / list.
 */
export class Store {
  private rooms = new Map<string, Room>();
  private timers = new Map<string, NodeJS.Timeout>();
  private dir: string;

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'rooms');
    mkdirSync(this.dir, { recursive: true });
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const room = JSON.parse(readFileSync(path.join(this.dir, f), 'utf8')) as Room;
        if (room?.code) {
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
        }
      } catch (e) {
        console.warn(`Could not load ${f}:`, (e as Error).message);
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

  /** Remove a room for good: from memory, from the disk, and any save still waiting (so it cannot come back). */
  delete(code: string): boolean {
    const key = code.toUpperCase();
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    const had = this.rooms.delete(key);
    rmSync(path.join(this.dir, `${key}.json`), { force: true });
    rmSync(path.join(this.dir, `${key}.json.tmp`), { force: true });
    return had;
  }

  touch(room: Room): void {
    this.scheduleSave(room.code);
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
    const file = path.join(this.dir, `${code}.json`);
    const tmp = `${file}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(room));
      renameSync(tmp, file);
    } catch (e) {
      console.error(`Save failed for ${code}:`, (e as Error).message);
    }
  }

  flush(): void {
    for (const [code, timer] of this.timers) {
      clearTimeout(timer);
      this.saveNow(code);
    }
    this.timers.clear();
  }
}
