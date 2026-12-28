import {
  type SceneBattle,
  type SceneToken,
  type SystemTokenExt,
  cleanSheet,
  getRuleset,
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
  const bg = b.background!;
  const heroes = b.tokens.filter((t) => t.kind === 'pc');
  const party = b.entrance
    ? { q: b.entrance.q, r: b.entrance.r }
    : heroes.length
      ? { q: Math.round(heroes.reduce((s, t) => s + t.q, 0) / heroes.length), r: Math.round(heroes.reduce((s, t) => s + t.r, 0) / heroes.length) }
      : null;
  const snapshot = sanitizeSceneBattle({
    mapId: bg.mapId,
    atlas: !!bg.atlas,
    opacity: bg.opacity,
    frame: bg.frame,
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
  });
  if (!snapshot) throw new UserError('A pálya nem menthető.');
  return snapshot;
}
/** Put the table back into a saved battle: the picture, grid, terrain and enemies of the scene; the heroes are moved next to the party's start. */
export function applySceneBattle(room: Room, s: SceneBattle): void {
  const b = room.battle;
  const mapOk = s.atlas ? !!atlasMapById(room, s.mapId)?.file : !!room.world.maps.find((m) => m.id === s.mapId)?.file;
  if (!mapOk) throw new UserError('A jelenet térképképe már nincs meg ebben a kalandban.');
  const monsters = catalogOf(room.rulesetId, room.worldId).monsters;
  const missing = [...new Set(s.tokens.filter((t) => t.monsterId && !monsters.some((m) => m.id === t.monsterId)).map((t) => t.monsterId))];
  if (missing.length) throw new UserError(`Hiányzik a bestiaryból: ${missing.join(', ')}`);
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
  b.background = { mapId: s.mapId, opacity: s.opacity, ...(s.atlas ? { atlas: true } : {}), ...(s.frame ? { frame: s.frame } : {}) };
  b.fog = { ...(b.fog ?? { visionFt: FOG_LIMITS.defaultFt }), explored: [] }; // a place the party has not seen yet
  b.tokens = b.tokens.filter((t) => t.kind === 'pc');
  b.combat = { active: false, round: 0, turnTokenId: null };
  for (const t of b.tokens) {
    t.initiative = null;
    t.movementUsed = 0;
  }
  placeEnemies(room, s.tokens);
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
