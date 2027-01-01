import {
  type SceneBattle,
  type SceneToken,
  type SystemTokenExt,
  cleanSheet,
  getRuleset,
  type Scene,
  cleanArc,
  sanitizeSceneBattle,
  terrainToRows,
  parseTerrainRows,
  FOG_LIMITS,
  inBounds,
  hexKey,
} from '@rpg/shared';
import { type Room, feetPerHex, UserError, catalogOf, heroCells } from './room-core';
import { atlasMapById, makeToken, freeSpot, nearestFree, resetMovement, discover } from './rooms';

/** The enemies on the table as they are saved (into a scene, into a map of the atlas): whole and rested, where they stand. */
export const enemiesOf = (room: Room): SceneToken[] =>
  room.battle.tokens
    .filter((t) => t.kind === 'npc')
    .map((t) => ({
      monsterId: t.monsterId ?? null,
      name: t.name,
      hp: t.maxHp,
      maxHp: t.maxHp,
      ac: t.ac,
      speed: t.speed,
      initBonus: t.initBonus,
      color: t.color,
      hidden: t.hidden,
      q: t.q,
      r: t.r,
      ...(getRuleset(room.rulesetId).system && t.ext?.sheet ? { sheet: structuredClone((t.ext as SystemTokenExt).sheet) } : {}),
    }));

/** Put saved enemies on the table, each on its own cell (a cell that is taken twice or outside the grid is left out). */
export function placeEnemies(room: Room, tokens: SceneToken[]): void {
  const b = room.battle;
  const { system } = getRuleset(room.rulesetId);
  const taken = new Set<string>();
  for (const { q, r, sheet, ...t } of tokens) {
    if (!inBounds(b.cols, b.rows, q, r) || taken.has(hexKey(q, r))) continue;
    taken.add(hexKey(q, r));
    const token = makeToken(room, { ...t, kind: 'npc', q, r });
    if (system && sheet) token.ext = { sheet: cleanSheet(system, sheet) };
    b.tokens.push(token);
  }
}

// ---------- scenes saved from a battle ----------
/** The battle on the table as a scene snapshot: the picture, the grid, the terrain, the enemies and the party's start. */
export function snapshotBattle(room: Room): SceneBattle {
  const b = room.battle;
  const bg = b.background;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  const party = b.entrance
    ? { q: b.entrance.q, r: b.entrance.r }
    : heroes.length
      ? { q: Math.round(heroes.reduce((s, t) => s + t.q, 0) / heroes.length), r: Math.round(heroes.reduce((s, t) => s + t.r, 0) / heroes.length) }
      : null;
  const snapshot = sanitizeSceneBattle({
    mapId: bg?.mapId ?? '',
    atlas: !!bg?.atlas,
    opacity: bg?.opacity ?? 1,
    frame: bg?.frame,
    land: bg?.land,
    style: bg?.style,
    walls: b.walls,
    cols: b.cols,
    rows: b.rows,
    feetPerHex: feetPerHex(room),
    terrain: terrainToRows(b.terrain, b.cols, b.rows),
    locks: b.locks,
    chests: b.chests,
    furniture: b.furniture,
    ambient: b.ambient,
    tokens: enemiesOf(room),
    party,
    fog: b.fog?.enabled,
    visionFt: b.fog?.visionFt ?? FOG_LIMITS.defaultFt,
    arc: cleanArc(b.fog?.arc),
  });
  if (!snapshot) throw new UserError('A pálya nem menthető.');
  return snapshot;
}
/** Put the table back into a saved battle: the picture, grid, terrain and enemies of the scene; the heroes are moved next to the party's start.
 * `building`: what is missing by now (the picture, a stat block) does not stop the DM from opening the scene to put it right. */
export function applySceneBattle(room: Room, s: SceneBattle, building = false): void {
  const b = room.battle;
  const mapOk = !s.mapId || (s.atlas ? !!atlasMapById(room, s.mapId)?.file : !!room.world.maps.find((m) => m.id === s.mapId)?.file);
  if (!mapOk && !building) throw new UserError('A jelenet térképképe már nincs meg ebben a kalandban.');
  const monsters = catalogOf(room.rulesetId, room.worldId).monsters;
  const unknown = (t: SceneToken) => !!t.monsterId && !monsters.some((m) => m.id === t.monsterId);
  const missing = [...new Set(s.tokens.filter(unknown).map((t) => t.monsterId))];
  if (missing.length && !building) throw new UserError(`Hiányzik a bestiaryból: ${missing.join(', ')}`);
  b.cols = s.cols;
  b.rows = s.rows;
  b.feetPerHex = s.feetPerHex;
  b.terrain = parseTerrainRows(s.terrain, s.cols, s.rows);
  if (s.walls) b.walls = structuredClone(s.walls);
  else delete b.walls;
  if (s.locks) b.locks = structuredClone(s.locks);
  else delete b.locks;
  if (s.chests) b.chests = structuredClone(s.chests);
  else delete b.chests;
  const furniture = (s.furniture ?? []).filter((f) => !f.image || room.furnitureImages?.some((i) => i.file === f.image));
  if (furniture.length) b.furniture = structuredClone(furniture);
  else delete b.furniture;
  if (s.ambient) b.ambient = s.ambient;
  else delete b.ambient;
  b.background =
    s.mapId && mapOk
      ? {
          mapId: s.mapId,
          opacity: s.opacity,
          ...(s.atlas ? { atlas: true } : {}),
          ...(s.frame ? { frame: s.frame } : {}),
          ...(s.land ? { land: s.land } : {}),
          ...(s.style ? { style: s.style } : {}),
        }
      : null;
  b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: [] }; // a place the party has not seen yet
  if (s.visionFt !== undefined) {
    b.fog.visionFt = s.visionFt;
    if (s.fog === undefined) delete b.fog.enabled;
    else b.fog.enabled = s.fog;
  }
  if (s.arc !== undefined && s.arc < 360) b.fog.arc = s.arc;
  else if (s.arc !== undefined) delete b.fog.arc;
  b.tokens = b.tokens.filter((t) => t.kind === 'pc');
  b.combat = { active: false, round: 0, turnTokenId: null };
  for (const t of b.tokens) {
    t.initiative = null;
    t.movementUsed = 0;
  }
  placeEnemies(
    room,
    s.tokens.map((t) => (unknown(t) ? { ...t, monsterId: null } : t)),
  );
  if (s.party && inBounds(s.cols, s.rows, s.party.q, s.party.r)) b.entrance = { q: s.party.q, r: s.party.r };
  else delete b.entrance;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  if (heroes.length) {
    const at = s.party && inBounds(s.cols, s.rows, s.party.q, s.party.r) ? s.party : (freeSpot(room) ?? { q: 0, r: 0 });
    const spots = nearestFree(room, at.q, at.r, heroes.length, new Set(heroes.map((h) => h.id)));
    heroes.forEach((h, i) => {
      if (spots[i]) {
        h.q = spots[i].q;
        h.r = spots[i].r;
      }
    });
  }
  resetMovement(room);
  discover(room, heroCells(room));
}

/** The adventure's own maps that its table or a saved scene shows (`except`: not counting that scene). */
export const mapsInUse = (room: Room, except?: string): string[] => {
  const shown = room.adventure.scenes.filter((s) => s.id !== except).map((s) => s.battle);
  return [...new Set([...shown, room.battle.background].flatMap((x) => (x && !x.atlas && x.mapId ? [x.mapId] : [])))];
};

/** The pictures made for a scene go when nothing shows them any more: with their scene, or (`sceneId`) when its building is finished. */
export function tidySceneMaps(room: Room, sceneId?: string): void {
  const used = new Set(mapsInUse(room));
  const there = new Set(room.adventure.scenes.map((s) => s.id));
  room.world.maps = room.world.maps.filter(
    (m) => !m.forScene || used.has(m.id) || m.shared || m.pins.length > 0 || (there.has(m.forScene) && m.forScene !== sceneId),
  );
}

/** A scene as the DM's screen needs it: its saved map only in numbers and creatures, not cell by cell (every change on the table sends the view). */
export const sceneBrief = (s: Scene): Scene => {
  if (!s.battle) return s;
  const { walls: _w, locks: _l, furniture: _f, ...battle } = s.battle;
  return { ...s, battle: { ...battle, terrain: [] } };
};
