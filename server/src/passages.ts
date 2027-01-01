// Passages between scenes, and what becomes of a place the party leaves. The DM sends the party through a passage; the place they leave is
// remembered as it is (the fallen stay fallen, opened chests open, the explored parts explored), and is there like that when they return.
// "Jelenet indítása" always starts a scene from the beginning. When the DM changes a scene's map after the party was there, the changed
// map counts: what was remembered of the old one is dropped.
import { createHash } from 'node:crypto';
import {
  PASSAGE_LIMITS,
  atlasPath,
  fractionToCell,
  furnitureEffects,
  groundCost,
  hexKey,
  inBounds,
  parseTerrainRows,
  reachable,
  sanitizePassage,
  terrainAt,
  terrainToRows,
  type ClientMsg,
  type PassageEnd,
  type PassageView,
  type PictureFrame,
  type Scene,
  type Token,
} from '@rpg/shared';
import { type Actor, type Place, type Room, UserError, addLog, homeOf } from './room-core';
import { atlasMapById, atlasMaps, freeSpot, nearestFree, newId, resetMovement, travel } from './rooms';
import { trainOf } from './movement';
import { applySceneBattle } from './scenes';

/** The map a scene is played on: its own, else the battle map of the world it is linked to. */
export interface SceneMap {
  mapId: string;
  atlas: boolean;
  cols: number;
  rows: number;
  frame?: PictureFrame;
  terrain: string[];
  /** Where the party starts. */
  entrance: { q: number; r: number } | null;
}
export function sceneMap(room: Room, scene: Scene): SceneMap | null {
  if (scene.battle) {
    const { mapId, atlas, cols, rows, frame, terrain, party } = scene.battle;
    return { mapId, atlas, cols, rows, ...(frame ? { frame } : {}), terrain, entrance: party };
  }
  const map = scene.atlasMapId ? atlasMapById(room, scene.atlasMapId) : undefined;
  if (map?.kind !== 'battle' || !map.battle || !map.file) return null;
  const { cols, rows, frame, terrain, entrance } = map.battle;
  return { mapId: map.id, atlas: true, cols, rows, ...(frame ? { frame } : {}), terrain, entrance: fractionToCell(cols, rows, entrance.x, entrance.y, frame) };
}

/** Tells two versions of a scene's map apart. */
const madeOf = (room: Room, scene: Scene): string =>
  createHash('sha1')
    .update(JSON.stringify(scene.battle ?? (scene.atlasMapId ? atlasMapById(room, scene.atlasMapId)?.battle : null) ?? null))
    .digest('hex')
    .slice(0, 16);

/** The scene whose map lies on the table. A game that was started before the table remembered this is recognized by its map. */
export function sceneOnTable(room: Room): Scene | undefined {
  const { scenes, currentSceneId } = room.adventure;
  const known = room.scene?.id ?? room.battle.scene?.id;
  const there = known ? scenes.find((s) => s.id === known) : undefined;
  if (there || room.workshop) return there;
  const b = room.battle;
  const fits = (s: Scene) => {
    const m = sceneMap(room, s);
    return !!m && m.mapId === (b.background?.mapId ?? '') && m.atlas === !!b.background?.atlas && m.cols === b.cols && m.rows === b.rows;
  };
  const current = scenes.find((s) => s.id === currentSceneId);
  if (current && fits(current)) return current;
  if (!b.background) return undefined;
  const same = scenes.filter(fits);
  return same.length === 1 ? same[0] : undefined;
}

/** The table shows this scene's map, in the version the scene has now. */
export const onScene = (room: Room, scene: Scene): void => void (room.battle.scene = { id: scene.id, made: madeOf(room, scene) });

/**
 * The party is about to leave the place on the table. What comes back puts it among the remembered ones: to be called when the new place
 * is there (a place that cannot be opened leaves everything as it was). `along`: who goes with the heroes and so is not left behind.
 */
export function leaving(room: Room, along: Set<string> = new Set()): () => void {
  const scene = room.scene || room.workshop ? undefined : sceneOnTable(room);
  if (!scene || !sceneMap(room, scene)) return () => undefined;
  const { terrain, tokens, combat: _c, zones: _z, scene: on, ...rest } = room.battle;
  const left = tokens.filter((t) => t.kind !== 'pc' && !along.has(t.id));
  const ids = new Set(left.map((t) => t.id));
  const place: Place = structuredClone({
    made: on?.made ?? madeOf(room, scene),
    battle: {
      ...rest,
      terrain: terrainToRows(terrain, rest.cols, rest.rows).map((l) => l.replace(/\.+$/, '')),
      tokens: left.map(({ follows, ...t }) => ({ ...t, ...(follows && ids.has(follows) ? { follows } : {}), initiative: null, movementUsed: 0 })),
    },
  });
  return () => void ((room.places ??= {})[scene.id] = place);
}

/** On a map of the world the party is there on the world's maps too. */
function locate(room: Room, map: SceneMap): void {
  room.atlas.locationId = map.atlas ? map.mapId : null;
  if (!map.atlas) return;
  for (const p of atlasPath({ maps: atlasMaps(room) }, map.mapId)) if (!room.atlas.visited.includes(p.id)) room.atlas.visited.push(p.id);
}

/** The party gets to a scene that starts from the beginning. */
export function enterScene(room: Room, scene: Scene, along?: Set<string>): void {
  const map = sceneMap(room, scene);
  if (!map) throw new UserError('Ennek a jelenetnek nincs pályája.');
  const left = leaving(room, along);
  if (scene.battle) applySceneBattle(room, scene.battle);
  else travel(room, map.mapId, true);
  left();
  delete room.places?.[scene.id];
  onScene(room, scene);
  locate(room, map);
}

/** The place as the party left it; null = there is nothing to return to (they never were there, or the DM changed the map since). */
function placeOf(room: Room, scene: Scene): Place | null {
  const place = room.places?.[scene.id];
  const bg = place?.battle.background;
  if (!place || place.made !== madeOf(room, scene)) return null;
  const picture = !bg || (bg.atlas ? atlasMapById(room, bg.mapId)?.file : room.world.maps.find((m) => m.id === bg.mapId)?.file);
  return picture ? place : null;
}

/** The party returns to a scene: everything is there as they left it. */
function returnTo(room: Room, scene: Scene, place: Place, along: Set<string>): void {
  const left = leaving(room, along);
  const { terrain, tokens, furniture, ...rest } = structuredClone(place.battle);
  const things = (furniture ?? []).filter((f) => !f.image || room.furnitureImages?.some((i) => i.file === f.image));
  room.battle = {
    ...rest,
    ...(things.length ? { furniture: things } : {}),
    terrain: parseTerrainRows(terrain, rest.cols, rest.rows),
    tokens: [...room.battle.tokens.filter((t) => t.kind === 'pc'), ...tokens],
    combat: { active: false, round: 0, turnTokenId: null },
  };
  left();
  delete room.places![scene.id];
  room.battle.scene = { id: scene.id, made: place.made };
  locate(room, sceneMap(room, scene)!);
}

/** The party stands beside the end of the passage they came out of: on the cells they can walk to from it, the nearest first. */
function arrive(room: Room, end: PassageEnd, party: Token[]): void {
  const b = room.battle;
  const inside = (q: number, r: number) => inBounds(b.cols, b.rows, q, r);
  // (the map may have got smaller since the passage was made)
  const at = inside(end.q, end.r) ? end : (b.entrance ?? freeSpot(room) ?? { q: 0, r: 0 });
  const ids = new Set(party.map((t) => t.id));
  const here = hexKey(at.q, at.r);
  const taken = new Set(b.tokens.filter((t) => !ids.has(t.id)).map((t) => hexKey(t.q, t.r)));
  const blocked = furnitureEffects(b.furniture);
  const near = [...reachable(at, Infinity, { inBounds: inside, cost: groundCost(b) })]
    .filter(([k]) => k !== here && !taken.has(k) && blocked.get(k) !== 'block')
    .sort((x, y) => x[1] - y[1])
    .map(([k]) => k.split(',').map(Number))
    .map(([q, r]) => ({ q, r }));
  // too little room there: wherever there is some
  const more = near.length < party.length ? nearestFree(room, at.q, at.r, party.length * 2, ids) : [];
  const spots = [...near, ...more.filter((c) => !near.some((n) => n.q === c.q && n.r === c.r))];
  if (spots.length < party.length) throw new UserError('A túloldalon nincs elég hely a csapatnak.');
  party.forEach((t, i) => Object.assign(t, { q: spots[i].q, r: spots[i].r }));
}

/** The party goes through a passage: the heroes, and whoever follows them. */
function goThrough(room: Room, id: unknown): void {
  const passage = room.adventure.passages?.find((p) => p.id === id);
  const here = sceneOnTable(room);
  const from = passage?.ends.findIndex((e) => e.sceneId === here?.id) ?? -1;
  if (!passage || from < 0) throw new UserError('Ez az átjáró nem erről a pályáról nyílik.');
  if (room.battle.combat.active) throw new UserError('Harc közben nem lehet átmenni: előbb fejezd be a harcot.');
  const end = passage.ends[1 - from];
  const scene = room.adventure.scenes.find((s) => s.id === end.sceneId);
  if (!scene || !sceneMap(room, scene)) throw new UserError('A túloldali jelenetnek nincs pályája.');
  const before = { battle: structuredClone(room.battle), places: structuredClone(room.places), atlas: structuredClone(room.atlas), log: [...room.log] };
  const heroes = room.battle.tokens.filter((t) => t.kind === 'pc');
  const followers = [...new Set(heroes.flatMap((h) => trainOf(room, h)))].filter((t) => t.kind !== 'pc');
  const along = new Set(followers.map((t) => t.id));
  try {
    const place = placeOf(room, scene);
    if (place) returnTo(room, scene, place, along);
    else {
      enterScene(room, scene, along);
      if (room.battle.fog) room.battle.fog.explored = []; // they never stood at the scene's start, so they have not seen it
    }
    room.battle.tokens.push(...followers);
    const party = [...heroes, ...followers];
    arrive(room, end, party);
    // an area that was laid on the other map stays there; one around its caster comes along
    const zones = (room.battle.zones ?? before.battle.zones ?? []).filter((z) => !z.aim && party.some((t) => t.id === z.casterId));
    if (zones.length) room.battle.zones = zones;
    else delete room.battle.zones;
    for (const t of party) t.initiative = null;
    resetMovement(room);
  } catch (e) {
    Object.assign(room, before);
    throw e;
  }
  delete passage.secret; // now they know it
  room.adventure.currentSceneId = scene.id;
  addLog(room, `🚪 A csapat átment: ${passage.name} → ${scene.title}.`);
}

/** The ends of the passages on the map of the table, as one side sees them. */
export function passageViews(room: Room, dm: boolean): PassageView[] {
  const { passages, scenes } = room.adventure;
  const here = passages?.length ? sceneOnTable(room) : undefined;
  if (!here) return [];
  return passages!.flatMap(({ id, kind, name, secret, ends }) => {
    const i = ends.findIndex((e) => e.sceneId === here.id);
    if (i < 0 || (secret && !dm) || !inBounds(room.battle.cols, room.battle.rows, ends[i].q, ends[i].r)) return [];
    const to = scenes.find((s) => s.id === ends[1 - i].sceneId)?.title ?? '';
    return [{ id, q: ends[i].q, r: ends[i].r, kind, name, ...(dm ? { to, ...(secret ? { secret } : {}) } : {}) }];
  });
}

/** Scenes were deleted: nothing is remembered of them. */
export function dropLostPlaces(room: Room): void {
  const there = new Set(room.adventure.scenes.map((s) => s.id));
  for (const id of Object.keys(room.places ?? {})) if (!there.has(id)) delete room.places![id];
}

/** Change something in the scenes' maps that is no change of the place (a picture that is gone): what is remembered stays good. */
export function keepingPlaces(table: Room, change: () => void): void {
  const room = homeOf(table);
  const marks = [
    ...Object.entries(room.places ?? {}).map(([id, mark]) => ({ id, mark })),
    ...(room.battle.scene ? [{ id: room.battle.scene.id, mark: room.battle.scene }] : []),
  ];
  const scene = (id: string) => room.adventure.scenes.find((s) => s.id === id);
  const good = marks.filter((m) => scene(m.id) && m.mark.made === madeOf(room, scene(m.id)!));
  change();
  for (const m of good) m.mark.made = madeOf(room, scene(m.id)!);
}

export function passageMessage(room: Room, actor: Actor, msg: ClientMsg): boolean {
  if (msg.type !== 'savePassage' && msg.type !== 'removePassage' && msg.type !== 'usePassage') return false;
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
  const list = room.adventure.passages ?? [];
  if (msg.type === 'usePassage') goThrough(room, msg.id);
  else if (msg.type === 'removePassage') room.adventure.passages = list.filter((p) => p.id !== msg.id);
  else {
    const old = list.findIndex((p) => p.id === msg.passage?.id);
    const passage = sanitizePassage(old < 0 ? { ...msg.passage, id: undefined } : msg.passage, () => newId(4));
    if (!passage) throw new UserError('Az átjáró két különböző jelenetet köt össze.');
    for (const end of passage.ends) {
      const scene = room.adventure.scenes.find((s) => s.id === end.sceneId);
      const map = scene && sceneMap(room, scene);
      if (!map) throw new UserError('Az átjáró mindkét oldalán olyan jelenet kell, aminek van pályája.');
      if (!inBounds(map.cols, map.rows, end.q, end.r)) throw new UserError('A pályán kívül van.');
      if (terrainAt(parseTerrainRows(map.terrain, map.cols, map.rows), end.q, end.r) === 'wall')
        throw new UserError(`Falra nem lehet átjárót tenni (${scene.title}): válaszd a mellette lévő szabad mezőt.`);
      const there = list.find((p) => p.id !== passage.id && p.ends.some((e) => e.sceneId === end.sceneId && e.q === end.q && e.r === end.r));
      if (there) throw new UserError(`Ezen a mezőn már van egy átjáró: ${there.name}.`);
    }
    if (old < 0 && list.length >= PASSAGE_LIMITS.passages) throw new UserError(`Legfeljebb ${PASSAGE_LIMITS.passages} átjáró lehet egy kalandban.`);
    room.adventure.passages = old < 0 ? [...list, passage] : list.map((p, i) => (i === old ? passage : p));
  }
  return true;
}
