// The table on which the DM builds a scene of an adventure: a Room like any other for the message handling and the views, so everything
// a DM has at hand is there (terrain, furniture, creatures, chests, light, a trial fight), but the adventure's own table and the players
// do not notice it. It lives in memory only; the map on it is written into the scene after every change, so there is nothing to save.
import { ADVENTURE_LIMITS, emptyScene, type BattleState, type ClientMsg, type Scene, type SceneBattle } from '@rpg/shared';
import type { MapFx } from './fx';
import { type Actor, type Room, UserError, addLog, atlasMapById, createRoom, getCharacterBook, handleMessage, layOutMap, newCode, newId } from './rooms';
import { applySceneBattle, snapshotBattle, tidySceneMaps } from './scenes';
import { CopyBook, withBook } from './workshop';

interface Table {
  room: Room;
  book: CopyBook;
  /** The map as this table last read or wrote it. */
  saved: string;
  /** The scene's battle this table wrote or read: another one there means it was changed elsewhere (saved from the adventure's own table). */
  base: SceneBattle | undefined;
  idle?: NodeJS.Timeout;
}

/** How long an empty table waits for its DM to come back (a lost connection, a reloaded page). */
const IDLE_MS = 10 * 60_000;

export class SceneTables {
  private tables = new Map<string, Table>(); // room code -> table

  constructor(
    /** An adventure by its code. */
    private adventure: (code: string) => Room | undefined,
    /** Does anybody have this table open now? */
    private watched: (code: string) => boolean,
    private idleMs = IDLE_MS,
  ) {}

  get(code: string): Room | undefined {
    return this.tables.get(code.toUpperCase())?.room;
  }

  /** Put a scene on a table: the one it lies on already, if there is one. With no `sceneId` the adventure gets a new scene. */
  open(of: Room, sceneId?: string, made: { title?: string; atlasMapId?: string } = {}): Room {
    if (sceneId) {
      const there = [...this.tables.values()].find((t) => t.room.scene!.of === of && t.room.scene!.id === sceneId);
      if (there) {
        this.refresh(there);
        this.idle(there.room);
        return there.room;
      }
    }
    let scene = of.adventure.scenes.find((s) => s.id === sceneId);
    if (sceneId && !scene) throw new UserError('Nincs ilyen jelenet.');
    if (!scene) {
      if (of.adventure.scenes.length >= ADVENTURE_LIMITS.scenes) throw new UserError(`Legfeljebb ${ADVENTURE_LIMITS.scenes} jelenet lehet.`);
      const map = made.atlasMapId ? atlasMapById(of, made.atlasMapId) : undefined;
      if (made.atlasMapId && !map) throw new UserError('Nincs ilyen térkép.');
      scene = emptyScene(newId(4));
      scene.title = (made.title?.trim() || map?.name || scene.title).slice(0, 80);
      if (map) scene.atlasMapId = map.id;
      of.adventure.scenes.push(scene);
    }
    const room = createRoom(newCode(), scene.title, of.rulesetId, of.ownerUserId, of.worldId);
    room.scene = { of, id: scene.id, prepared: null };
    // the party is there to be measured against and for a trial fight (with copies of the sheets)
    room.players = structuredClone(of.players);
    room.attached = structuredClone(of.attached);
    const table: Table = { room, book: new CopyBook(getCharacterBook()), saved: '', base: undefined };
    this.tables.set(room.code, table);
    this.share(table);
    this.lay(table, scene);
    this.idle(room);
    return room;
  }

  /** The adventure's texts, maps and furniture pictures are the same ones on this table. */
  private share(t: Table): void {
    const { of } = t.room.scene!;
    t.room.adventure = of.adventure;
    t.room.world = of.world;
    t.room.furnitureImages = of.furnitureImages ??= [];
  }

  private sceneOf(t: Table): Scene | undefined {
    const { of, id } = t.room.scene!;
    return this.adventure(of.code) === of ? of.adventure.scenes.find((s) => s.id === id) : undefined;
  }

  /** The scene's map onto the table: its own, else the world's map it is linked to, else a bare grid. */
  private lay(t: Table, scene: Scene): void {
    const { room } = t;
    const map = scene.atlasMapId ? atlasMapById(room, scene.atlasMapId) : undefined;
    if (scene.battle) applySceneBattle(room, scene.battle, true);
    else if (map?.battle && map.kind === 'battle' && map.file) layOutMap(room, map, map.battle);
    room.scene!.prepared = null;
    t.base = scene.battle;
    t.saved = JSON.stringify(snapshotBattle(room));
  }

  /** Follow what changed in the adventure meanwhile; false = the scene is gone. */
  private refresh(t: Table): boolean {
    const scene = this.sceneOf(t);
    if (!scene) return false;
    this.share(t);
    t.room.name = scene.title;
    if (scene.battle !== t.base && !t.room.battle.combat.active) this.lay(t, scene);
    return true;
  }

  within<T>(room: Room, fn: () => T): T {
    const t = this.tables.get(room.code);
    return t ? withBook(t.book, fn) : fn();
  }

  /** One message on the table; what it changed is written into the scene, except in a trial fight. */
  handle(room: Room, actor: Actor, msg: ClientMsg): MapFx[] {
    const t = this.tables.get(room.code);
    if (!t || !this.refresh(t)) throw new UserError('Ez a jelenet már nincs meg.');
    const table = room.scene!;
    const fought = room.battle.combat.active;
    const before: BattleState | null = !fought && msg.type === 'startCombat' ? structuredClone(room.battle) : null;
    const fx = this.within(room, () => handleMessage(room, actor, msg));
    if (msg.type === 'removeFurnitureImage') {
      // the pictures are the adventure's: what was drawn with this one goes from its own table too
      const { battle } = table.of;
      if (battle.furniture) battle.furniture = battle.furniture.filter((f) => f.image !== msg.file);
    }
    table.of.furnitureImages = room.furnitureImages;
    const fights = room.battle.combat.active;
    if (!fought && fights) {
      table.prepared = before;
      addLog(room, '🎯 Próbaharc: ami közben történik, nem kerül a jelenetbe, a végén minden visszaáll.');
    } else if (fought && !fights) this.restore(t);
    this.save(room);
    return fx;
  }

  /** The trial fight is over: the prepared scene comes back, and the heroes as their sheets say. */
  private restore(t: Table): void {
    const { room } = t;
    const { prepared } = room.scene!;
    t.book.clear();
    delete room.lootRolls;
    if (prepared) {
      room.battle = prepared;
      for (const k of room.battle.tokens) Object.assign(k, { initiative: null, movementUsed: 0 });
    }
    room.scene!.prepared = null;
    addLog(room, '↩ A próbaharc véget ért, a pálya visszaállt.');
  }

  /** Write the table into the scene. A scene that was only looked at stays as it was (one on a map of the world goes on following that map). */
  save(room: Room): void {
    const t = this.tables.get(room.code);
    const scene = t && this.sceneOf(t);
    if (!t || !scene || room.battle.combat.active) return;
    room.name = scene.title;
    const battle = snapshotBattle(room);
    const now = JSON.stringify(battle);
    if (now === t.saved) return;
    t.saved = now;
    t.base = scene.battle = battle;
  }

  /** The last connection went (or none came yet): the table is cleared away if nobody returns. */
  idle(room: Room): void {
    const t = this.tables.get(room.code);
    if (!t) return;
    clearTimeout(t.idle);
    t.idle = setTimeout(() => (this.watched(room.code) ? this.idle(room) : this.close(room)), this.idleMs);
    t.idle.unref();
  }

  close(room: Room): void {
    const t = this.tables.get(room.code);
    if (!t) return;
    clearTimeout(t.idle);
    this.tables.delete(room.code);
    if (this.sceneOf(t)) tidySceneMaps(room.scene!.of, room.scene!.id); // pictures that were tried and replaced
  }

  /** The adventure is deleted: its tables, closed. */
  dropOf(of: Room): Room[] {
    const rooms = [...this.tables.values()].map((t) => t.room).filter((r) => r.scene!.of === of);
    for (const r of rooms) this.close(r);
    return rooms;
  }
}
