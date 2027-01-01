// The workshop: a battle map of the atlas on a table of its own, so a world editor prepares it with everything a DM has in an adventure
// (terrain, thin walls, furniture, enemies, chests, light and fog, dice, even a trial fight). It is a Room like any other for the message
// handling and the views, but it is no adventure: it lives in memory only, and what is on the table is written into the atlas map.
import {
  FOG_LIMITS,
  atlasPath,
  cellCenterFraction,
  chooseWorld,
  cleanArc,
  terrainToRows,
  type AtlasBattle,
  type AtlasMap,
  type BattleState,
  type Character,
  type ClientMsg,
} from '@rpg/shared';
import { AtlasError, type AtlasStore } from './atlas';
import type { CharacterBook } from './characters';
import type { MapFx } from './fx';
import { catalogOf } from './room-core';
import {
  type Actor,
  type Room,
  UserError,
  addLog,
  createRoom,
  feetPerHex,
  getCharacterBook,
  handleMessage,
  layOutMap,
  newCode,
  setCharacterBook,
  outOfWalls,
} from './rooms';
import { enemiesOf } from './scenes';

/** The character library as a workshop sees it: every hero is a copy, so a trial fight never touches the real sheets. */
export class CopyBook implements CharacterBook {
  private copies = new Map<string, Character>();
  constructor(private real: CharacterBook) {}
  get = (id: string) => {
    let c = this.copies.get(id);
    const from = c ? undefined : this.real.get(id);
    if (from) this.copies.set(id, (c = structuredClone(from)));
    return c;
  };
  put = (c: Character) => void this.copies.set(c.id, c);
  remove = (id: string) => void this.copies.delete(id);
  byOwner = (userId: string) => this.real.byOwner(userId);
  /** Forget the copies: the heroes are again as their sheets say. */
  clear = () => this.copies.clear();
}

/** Run something with this library in place of the real one. */
export function withBook<T>(book: CharacterBook, fn: () => T): T {
  const real = getCharacterBook();
  if (real === book) return fn();
  setCharacterBook(book);
  try {
    return fn();
  } finally {
    setCharacterBook(real);
  }
}

/** What is on the table as the atlas keeps it. */
export function battleOf(room: Room): Partial<AtlasBattle> {
  const b = room.battle;
  const arc = cleanArc(b.fog?.arc);
  const frame = b.background?.frame;
  return {
    cols: b.cols,
    rows: b.rows,
    feetPerHex: feetPerHex(room),
    terrain: terrainToRows(b.terrain, b.cols, b.rows),
    entrance: b.entrance ? cellCenterFraction(b.cols, b.rows, b.entrance.q, b.entrance.r, frame) : { x: 0.5, y: 0.5 },
    // (named even when there is none: the atlas keeps what a change does not name)
    frame,
    walls: b.walls,
    locks: b.locks,
    chests: b.chests,
    furniture: b.furniture,
    ambient: b.ambient,
    tokens: enemiesOf(room),
    opacity: b.background?.opacity,
    fog: b.fog?.enabled,
    visionFt: b.fog && b.fog.visionFt !== FOG_LIMITS.defaultFt ? b.fog.visionFt : undefined,
    arc: arc < 360 ? arc : undefined,
  };
}

interface Table {
  room: Room;
  worldId: string;
  userId: string;
  book: CopyBook;
  /** The battle of the map as this table last wrote or read it: another object there means somebody else changed the map. */
  base: AtlasBattle | null;
  idle?: NodeJS.Timeout;
}

/** How long an empty table waits for its editor to come back (a lost connection, a reloaded page). */
const IDLE_MS = 10 * 60_000;

export class Workshops {
  private tables = new Map<string, Table>(); // room code -> table

  constructor(
    /** The atlas of a world; null = there is no such world (any more). */
    private atlasOf: (worldId: string) => AtlasStore | null,
    /** Does anybody have this table open now? */
    private watched: (code: string) => boolean,
    private idleMs = IDLE_MS,
    /** The rule systems the adventures of a world are played with, one entry for each adventure. */
    private playedWith: (worldId: string) => string[] = () => [],
  ) {}

  /**
   * The rule system of a table: it says which creatures, items and heroes can be used on it. A world may fit several; then it is the one most
   * of its adventures are played with, and in a world not played yet the one that knows the most creatures.
   */
  private rulesetFor(worldId: string): string {
    const { ruleset, rulesets, composed } = chooseWorld(worldId, '');
    if (composed || rulesets.length < 2) return ruleset;
    const played = this.playedWith(worldId);
    const rank = rulesets.map((id) => ({ id, adventures: played.filter((r) => r === id).length, creatures: catalogOf(id, worldId).monsters.length }));
    // (the world's usual one wins a tie)
    rank.sort((a, b) => b.adventures - a.adventures || b.creatures - a.creatures || Number(b.id === ruleset) - Number(a.id === ruleset));
    return rank[0]!.id;
  }

  get(code: string): Room | undefined {
    return this.tables.get(code.toUpperCase())?.room;
  }

  /** Who has this map on their table right now, if anybody else than `userId`. */
  heldBy(worldId: string, mapId: string, userId: string): string | null {
    const t = this.find(worldId, mapId);
    return t && t.userId !== userId && this.watched(t.room.code) ? t.userId : null;
  }

  private find(worldId: string, mapId: string): Table | undefined {
    return [...this.tables.values()].find((t) => t.worldId === worldId && t.room.workshop!.mapId === mapId);
  }

  private mapOf(t: Table): AtlasMap | undefined {
    const m = this.atlasOf(t.worldId)?.get(t.room.workshop!.mapId);
    return m?.kind === 'battle' && m.battle ? m : undefined;
  }

  /** Put a battle map on the table of an editor (the one they have it on already, if there is one). */
  open(worldId: string, mapId: string, userId: string): Room {
    const map = this.atlasOf(worldId)?.get(mapId);
    if (!map) throw new AtlasError('Nincs ilyen térkép.', 404);
    if (map.kind !== 'battle' || !map.battle) throw new AtlasError('Ez nem harci térkép.');
    if (this.heldBy(worldId, mapId, userId)) throw new AtlasError('Ezt a térképet most más szerkeszti.', 409);
    const there = this.find(worldId, mapId);
    if (there?.userId === userId) {
      this.refresh(there);
      this.idle(there);
      return there.room;
    }
    if (there) this.close(there.room);
    const room = createRoom(newCode(), map.name, this.rulesetFor(worldId), userId, worldId);
    room.worldId = worldId; // also when no rule system names this world
    room.workshop = { mapId, file: map.file, prepared: null };
    const table: Table = { room, worldId, userId, book: new CopyBook(getCharacterBook()), base: null };
    this.tables.set(room.code, table);
    this.lay(table, map);
    this.idle(table);
    return room;
  }

  /** The map from the atlas onto the table. */
  private lay(t: Table, map: AtlasMap): void {
    const { room } = t;
    room.furnitureImages = structuredClone(map.furnitureImages ?? []);
    layOutMap(room, map, map.battle!);
    room.workshop!.file = map.file;
    room.workshop!.prepared = null;
    t.base = map.battle;
    this.follow(t, map);
  }

  private follow(t: Table, map: AtlasMap): void {
    t.room.name = map.name;
    t.room.atlas.locationId = map.id;
    t.room.atlas.visited = atlasPath(this.atlasOf(t.worldId)!, map.id).map((m) => m.id);
  }

  /** Take over what was changed in the atlas meanwhile; false = the map is gone (or is no battle map any more). */
  private refresh(t: Table): boolean {
    const map = this.mapOf(t);
    if (!map) return false;
    // (in a trial fight the changed map waits for its end)
    if (map.battle !== t.base && !t.room.battle.combat.active) {
      const redrawn = map.battle!.terrain.join('\n') !== t.base?.terrain.join('\n');
      this.lay(t, map);
      if (redrawn && outOfWalls(t.room)) this.save(t.room);
    } else this.follow(t, map);
    return true;
  }

  /** The tables of a world after a change of its atlas: the ones to draw again, and the ones whose map is gone (they are closed). */
  changed(worldId: string): { live: Room[]; gone: Room[] } {
    const out = { live: [] as Room[], gone: [] as Room[] };
    for (const t of [...this.tables.values()]) {
      if (t.worldId !== worldId) continue;
      if (this.refresh(t)) out.live.push(t.room);
      else {
        this.close(t.room);
        out.gone.push(t.room);
      }
    }
    return out;
  }

  /** Run something with the heroes this room sees: a workshop has copies, every other room the real library. */
  within<T>(room: Room, fn: () => T): T {
    const t = room.workshop && this.tables.get(room.code);
    if (!t) return fn();
    return withBook(t.book, fn);
  }

  /** One message on a workshop's table; what it changed is written into the atlas, except in a trial fight. */
  handle(room: Room, actor: Actor, msg: ClientMsg): MapFx[] {
    const t = this.tables.get(room.code);
    if (!t || !this.refresh(t)) throw new UserError('Ez a térkép már nincs meg.');
    const table = room.workshop!;
    const fought = room.battle.combat.active;
    const before: BattleState | null = !fought && msg.type === 'startCombat' ? structuredClone(room.battle) : null;
    const fx = this.within(room, () => handleMessage(room, actor, msg));
    const fights = room.battle.combat.active;
    if (!fought && fights) {
      table.prepared = before;
      addLog(room, '🎯 Próbaharc: ami közben történik, nem kerül a térképre, a végén minden visszaáll.');
    } else if (fought && !fights) this.restore(t);
    this.save(room);
    return fx;
  }

  /** The trial fight is over: the prepared map comes back, and the heroes as their sheets say. */
  private restore(t: Table): void {
    const { room } = t;
    const map = this.mapOf(t);
    const { prepared } = room.workshop!;
    t.book.clear();
    delete room.lootRolls;
    if (map && map.battle !== t.base) this.lay(t, map);
    else if (prepared) {
      room.battle = prepared;
      for (const k of room.battle.tokens) Object.assign(k, { initiative: null, movementUsed: 0 });
    }
    room.workshop!.prepared = null;
    addLog(room, '↩ A próbaharc véget ért, a pálya visszaállt.');
  }

  /** Write the table into the atlas map (the atlas saves it to the disk a moment later). */
  save(room: Room): void {
    const t = this.tables.get(room.code);
    const map = t && this.mapOf(t);
    if (!t || !map || room.battle.combat.active) return;
    const atlas = this.atlasOf(t.worldId)!;
    if (JSON.stringify(map.furnitureImages ?? []) !== JSON.stringify(room.furnitureImages ?? [])) atlas.setFurnitureImages(map.id, room.furnitureImages ?? []);
    t.base = atlas.update(map.id, { battle: battleOf(room) }).battle;
  }

  /** The last connection went (or none came yet): the table is cleared away if nobody returns. */
  idle(of: Room | Table): void {
    const t = 'room' in of ? of : this.tables.get(of.code);
    if (!t) return;
    clearTimeout(t.idle);
    t.idle = setTimeout(() => (this.watched(t.room.code) ? this.idle(t) : this.close(t.room)), this.idleMs);
    t.idle.unref();
  }

  close(room: Room): void {
    clearTimeout(this.tables.get(room.code)?.idle);
    this.tables.delete(room.code);
  }
}
