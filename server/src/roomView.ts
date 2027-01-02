import {
  type Token,
  type TokenView,
  type WorldMapView,
  pinKey,
  type AtlasMap,
  atlasBrief,
  type AtlasPinView,
  type AtlasRoomView,
  atlasPath,
  type LootRollView,
  type PartyMember,
  raceLabel,
  type RoomView,
  fogEnabled,
  rowsToCells,
  hexKey,
  neighbors,
  type BattleView,
  terrainToRows,
  FOG_LIMITS,
  fogRows,
  areaCells,
  areaBounds,
  cellsAlong,
  type Character,
  lightRows,
  offsetToAxial,
  nightSight,
  builtOf,
  type BuiltPart,
} from '@rpg/shared';
import {
  getCatalog,
  type Room,
  type Actor,
  catalogOf,
  getCharacterBook,
  isDmCharacter,
  openCells,
  sightFrom,
  heroCells,
  visionArc,
  feetPerHex,
  litMap,
  lampsOf,
  darkvisionOf,
} from './room-core';
import { atlasMapById, mapFileOf, atlasMaps, engineFor, atlasImageFile, worldOf, attachedIds } from './rooms';
import { mapsInUse, sceneBrief } from './scenes';
import { passageViews, sceneOnTable } from './passages';
import { shopView } from './shop';

// ---------- per-client views ----------
/** The buildings on the table's picture: noted with it, or, on a generated map of the atlas, worked out of its recipe (once for a recipe). */
const builtByRecipe = new WeakMap<object, BuiltPart[]>();
function builtShown(room: Room): BuiltPart[] | undefined {
  const { background: bg, cols, rows } = room.battle;
  if (!bg?.atlas) return bg?.built;
  const gen = atlasMapById(room, bg.mapId)?.gen;
  if (!gen?.areas?.length || gen.cols !== cols || gen.rows !== rows) return undefined;
  if (!builtByRecipe.has(gen)) builtByRecipe.set(gen, builtOf(gen.biome, gen.areas, cols, rows));
  return builtByRecipe.get(gen);
}
/**
 * The pictures of the monsters by id, made once per catalog (a view is made for every client on every change, and catalogOf filters
 * anew each time). The whole catalog is asked: a monster's id is unique in it, and the token's entry came from it.
 */
const monsterImages = new WeakMap<object, Map<string, string>>();
function monsterImageOf(monsterId: string): string | undefined {
  const monsters = getCatalog().monsters;
  let byId = monsterImages.get(monsters);
  if (!byId) {
    byId = new Map(monsters.filter((m) => m.image).map((m) => [m.id, m.image!]));
    monsterImages.set(monsters, byId);
  }
  return byId.get(monsterId);
}
function tokenView(t: Token, role: 'dm' | 'player'): TokenView {
  const bloodied = t.hp > 0 && t.hp <= t.maxHp / 2;
  const down = t.hp <= 0;
  if (role === 'dm') return { ...t, bloodied, down };
  // Players never learn which bestiary entry hides behind a token (the DM may have renamed it).
  const { monsterId: _monsterId, ...visible } = t;
  if (t.kind === 'pc') return { ...visible, bloodied, down };
  const {
    hp: _hp,
    maxHp: _maxHp,
    ac: _ac,
    tempHp: _tempHp,
    abilityUsed: _abilityUsed,
    resistArmed: _resistArmed,
    asks: _asks,
    resistUsed: _resistUsed,
    inLair: _inLair,
    lairLast: _lairLast,
    aurasOff: _aurasOff,
    ...rest
  } = visible;
  return { ...rest, bloodied, down };
}
/** Players only get shared maps, and on them only revealed pins with their public text (no DM notes, no scene links). */
function worldView(room: Room, dm: boolean) {
  const maps: WorldMapView[] = room.world.maps
    .filter((m) => dm || m.shared)
    .map((m) => {
      const linked = m.atlasId ? atlasMapById(room, m.atlasId) : null;
      // an imported map: the picture and the pins are the atlas's (the pins public: their text is for everybody, only hidden ones are left out)
      const pins = linked
        ? (() => {
            const hidden = new Set(room.atlas.hiddenPins);
            return linked.pins.map((p) => ({
              id: p.id,
              x: p.x,
              y: p.y,
              kind: p.kind,
              title: p.title,
              publicNote: p.note,
              note: '',
              revealed: !hidden.has(pinKey(linked.id, p.id)),
              sceneId: null,
            }));
          })()
        : m.pins.map((p) => ({ ...p }));
      return {
        id: m.id,
        name: m.name,
        shared: m.shared,
        image: mapFileOf(room, m),
        ...(m.atlasId ? { atlasId: m.atlasId, ...(linked ? { atlasKind: linked.kind } : {}) } : {}),
        ...(dm && m.forScene ? { forScene: m.forScene } : {}),
        pins: pins.filter((p) => dm || p.revealed).map((p) => (dm ? p : { id: p.id, x: p.x, y: p.y, kind: p.kind, title: p.title, publicNote: p.publicNote })),
      };
    });
  const focus = room.world.focusMapId;
  return { maps, focusMapId: focus && maps.some((m) => m.id === focus) ? focus : null };
}
/** The pins of a map as one side sees them: players do not get the hidden ones, the DM gets all (the links too) and which are hidden. */
function pinViews(room: Room, map: AtlasMap, dm: boolean): AtlasPinView[] {
  const hidden = new Set(room.atlas.hiddenPins);
  return map.pins
    .filter((p) => dm || !hidden.has(pinKey(map.id, p.id)))
    .map((p) => ({
      id: p.id,
      x: p.x,
      y: p.y,
      kind: p.kind,
      title: p.title,
      note: p.note,
      ...(dm ? { linkMapId: p.linkMapId, ...(hidden.has(pinKey(map.id, p.id)) ? { hidden: true } : {}) } : {}),
    }));
}
/** DM: the pins of every map a scene is linked to (they come along with the imported map). */
function scenePins(room: Room): Record<string, AtlasPinView[]> {
  const out: Record<string, AtlasPinView[]> = {};
  for (const s of room.adventure.scenes) {
    const m = s.atlasMapId ? atlasMapById(room, s.atlasMapId) : null;
    if (m && !out[m.id]) out[m.id] = pinViews(room, m, true);
  }
  return out;
}
/** DM: who was put on those maps in the world editor. */
function sceneFoes(room: Room): Record<string, { monsterId: string | null; name: string }[]> {
  const maps = room.adventure.scenes.map((s) => (s.atlasMapId ? atlasMapById(room, s.atlasMapId) : null));
  return Object.fromEntries(
    maps.flatMap((m) => (m?.battle?.tokens?.length ? [[m.id, m.battle.tokens.map((t) => ({ monsterId: t.monsterId, name: t.name }))]] : [])),
  );
}
/** The atlas as this adventure sees it: the DM every map, players the maps the party has been to (all pins are public, links DM-only). */
function atlasView(room: Room, dm: boolean): AtlasRoomView {
  const all = atlasMaps(room);
  const loc = atlasMapById(room, room.atlas.locationId);
  const known = (m: AtlasMap) => dm || room.atlas.visited.includes(m.id) || m.id === loc?.id;
  return {
    locationId: loc?.id ?? null,
    location: loc
      ? {
          id: loc.id,
          name: loc.name,
          parentId: loc.parentId,
          kind: loc.kind,
          description: loc.description,
          image: loc.file,
          crop: loc.crop ?? null,
          pins: pinViews(room, loc, dm),
        }
      : null,
    path: loc ? atlasPath({ maps: all }, loc.id).map(atlasBrief) : [],
    marks: room.atlas.marks,
    ...(dm ? { scenePins: scenePins(room), sceneFoes: sceneFoes(room) } : {}),
    maps: all.filter(known).map(atlasBrief),
  };
}
/** The open need / greed rolls; a player only those one of their heroes takes part in. */
function lootRollViews(room: Room, actor: Actor): LootRollView[] {
  const own = new Set(room.attached[actor.playerId ?? ''] ?? []);
  return (room.lootRolls ?? [])
    .filter((r) => actor.role === 'dm' || r.eligible.some((e) => own.has(e.characterId)))
    .map((r) => ({
      id: r.id,
      item: r.item,
      eligible: r.eligible.map((e) => {
        const mine = own.has(e.characterId);
        const answer = r.choices[e.characterId];
        return { ...e, mine, answered: !!answer, ...(mine && answer ? { choice: answer.choice } : {}) };
      }),
    }));
}
/** The public cards of the party: every hero brought into the adventure, with their picture. */
function partyOf(room: Room): PartyMember[] {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const out: PartyMember[] = [];
  for (const [playerId, ids] of Object.entries(room.attached)) {
    for (const id of ids) {
      const c = getCharacterBook().get(id);
      if (!c) continue;
      const token = room.battle.tokens.find((t) => t.characterId === c.id);
      out.push({
        characterId: c.id,
        playerName: room.players[playerId]?.name ?? (isDmCharacter(room, c) ? 'DM' : ''),
        ...(isDmCharacter(room, c) ? { npc: true } : {}),
        name: c.name,
        ...(c.portrait ? { portrait: c.portrait } : {}),
        race: raceLabel(c, cat),
        className: cat.classes.find((k) => k.id === c.classId)?.name ?? '',
        level: c.level,
        ...(token ? { tokenId: token.id } : {}),
      });
    }
  }
  return out;
}

export function buildView(room: Room, actor: Actor, online: Set<string>): RoomView {
  const dm = actor.role === 'dm';
  const b = room.battle;
  // Fog of war: the heroes' own tokens are always shown; enemies only while in sight; unexplored terrain is not sent at all.
  const foggy = fogEnabled(b);
  const visible = foggy ? openCells(room, sightFrom(room, heroCells(room))) : new Set<string>();
  const explored = foggy ? rowsToCells(b.fog?.explored, b.cols, b.rows) : new Set<string>();
  for (const k of visible) explored.add(k);
  const hideFromPlayers = !dm && foggy;
  const shown = b.tokens.filter((t) => dm || !t.hidden).filter((t) => !hideFromPlayers || t.kind === 'pc' || visible.has(hexKey(t.q, t.r)));
  const tokens = shown.map((t) => {
    const v = tokenView(t, actor.role);
    if (!dm && t.ownerId !== actor.playerId) delete v.opportunity; // the offers are for the owner's panel only
    if (!dm && v.follows && !shown.some((x) => x.id === v.follows)) delete v.follows; // nothing about a token they do not see
    const picture = t.monsterId && !t.portrait ? monsterImageOf(t.monsterId) : undefined;
    if (picture) v.monsterImage = picture;
    if (t.kind === 'pc') v.darkvisionFt = darkvisionOf(room, t);
    else if (!dm) delete v.darkvision;
    const own = { ...v, ...engineFor(room).viewToken(room, t) };
    if (!dm && t.ownerId !== actor.playerId) delete own.handItems; // what somebody else carries is on their sheet
    return own;
  });
  // what the heroes see without light is dim to them; the DM sees the light as it is. A player learns of light only where the heroes look now.
  const night =
    hideFromPlayers && b.ambient === 'dark'
      ? nightSight(
          visible,
          heroCells(room).map((h) => ({ ...h, hexes: Math.floor((h.dark ?? 0) / feetPerHex(room)) })),
        )
      : undefined;
  let known = b.terrain;
  if (hideFromPlayers) {
    // known cells and the rock right next to them (the walls that bound what the heroes have seen)
    known = {};
    for (const [k, v] of Object.entries(b.terrain)) {
      const [q, r] = k.split(',').map(Number);
      if (explored.has(k) || neighbors({ q, r }).some((n) => explored.has(hexKey(n.q, n.r)))) known[k] = v;
    }
  }
  const { terrain: _full, scene: _scene, ...battleRest } = b; // the terrain goes out as text rows, not as an object per cell
  const turn = b.combat.turnTokenId;
  const bgFile = !b.background
    ? null
    : b.background.atlas
      ? atlasImageFile(room, b.background.mapId)
      : (room.world.maps.find((m) => m.id === b.background!.mapId)?.file ?? null);
  const houses = b.background && builtShown(room);
  // a player knows the buildings their heroes have seen a part of
  const seen = ({ col, row, w, h }: BuiltPart) => {
    for (let r = row; r < row + h; r++)
      for (let c = col; c < col + w; c++) {
        const at = offsetToAxial(c, r);
        if (explored.has(hexKey(at.q, at.r))) return true;
      }
    return false;
  };
  const battle: BattleView = {
    ...battleRest,
    ...(houses ? { background: { ...b.background!, built: hideFromPlayers ? houses.filter(seen) : houses } } : {}),
    // a player knows the thin walls beside the cells their heroes have seen
    ...(b.walls && hideFromPlayers ? { walls: b.walls.filter((w) => cellsAlong(w, b.cols, b.rows).some((c) => explored.has(hexKey(c.q, c.r)))) } : {}),
    furniture: (b.furniture ?? []).filter((f) => dm || (f.kind !== 'glow' && (!hideFromPlayers || explored.has(hexKey(f.q, f.r))))),
    passages: passageViews(room, dm).filter((p) => dm || !hideFromPlayers || explored.has(hexKey(p.q, p.r))),
    light: b.ambient ? lightRows(litMap(room), lampsOf(room), hideFromPlayers ? visible : undefined, night) : null,
    chests: (b.chests ?? []).filter((c) => dm || c.revealed).map((c) => (dm ? c : { id: c.id, q: c.q, r: c.r, name: c.name, opened: c.opened })),
    // trailing floor is the default and left out: an empty row costs nothing on the wire (parseTerrainRows reads missing cells as floor)
    terrainRows: terrainToRows(known, b.cols, b.rows).map((l) => l.replace(/\.+$/, '')),
    locks: Object.fromEntries(
      Object.entries(b.locks ?? {})
        .filter(([k]) => known[k] === 'lockeddoor')
        .map(([k, l]) => [k, dm ? l : {}]),
    ),
    fog: foggy
      ? {
          enabled: true,
          visionFt: b.fog?.visionFt ?? FOG_LIMITS.defaultFt,
          arc: visionArc(room),
          rows: fogRows(b.cols, b.rows, explored, visible).map((l) => l.replace(/0+$/, '')),
        } // a missing cell = never seen
      : null,
    backgroundImage: bgFile,
    zones: (b.zones ?? []).flatMap((z) => {
      const caster = b.tokens.find((x) => x.id === z.casterId);
      // a player sees an area only where they can see its caster (a follow-the-caster aura would give the unseen enemy away)
      if (!caster || (!dm && (caster.hidden || !tokens.some((x) => x.id === caster.id)))) return [];
      const at = { q: caster.q, r: caster.r };
      const cells = areaCells(z.area, at, z.aim ?? at, feetPerHex(room), areaBounds(b.terrain, b.cols, b.rows, b.walls));
      // the spared creatures of a slowing area are told (the movement preview), the caster of an aura is never slowed by it
      const spares = z.difficult ? [...z.exclude, ...(z.area.origin === 'point' ? [] : [z.casterId])].filter((id) => tokens.some((x) => x.id === id)) : [];
      const damageType = z.parts[0]?.type.toLowerCase();
      return [
        {
          id: z.id,
          name: z.name,
          cells,
          ...(damageType ? { damageType } : {}),
          ...(z.aim ? {} : { follows: z.casterId }),
          ...(z.difficult ? { difficult: true, spares } : {}),
        },
      ];
    }),
    tokens,
    combat: {
      ...room.battle.combat,
      turnTokenId: turn && tokens.some((t) => t.id === turn) ? turn : null,
      afterTurnOf: tokens.some((t) => t.id === room.battle.combat.afterTurnOf) ? room.battle.combat.afterTurnOf : null,
    },
  };
  return {
    code: room.code,
    name: room.name,
    rulesetId: room.rulesetId,
    worldId: worldOf(room),
    you: {
      role: actor.role,
      playerId: actor.playerId,
      name: dm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? ''),
    },
    ...(room.scene ? { scene: { id: room.scene.id, trial: b.combat.active, inUse: mapsInUse(room.scene.of, room.scene.id) } } : {}),
    ...(room.workshop ? { workshop: { mapId: room.workshop.mapId, trial: b.combat.active } } : {}),
    players: Object.values(room.players).map((p) => ({ id: p.id, name: p.name, online: online.has(p.id) })),
    banned: dm ? (room.banned ?? []) : [],
    furnitureImages: dm ? (room.furnitureImages ?? []) : [],
    battle,
    log: room.log.filter((l) => dm || !l.dmOnly).slice(-80),
    rolls: room.rolls.filter((r) => dm || !r.secret || r.playerId === actor.playerId),
    party: partyOf(room),
    characters: (dm ? [...attachedIds(room)] : (room.attached[actor.playerId ?? ''] ?? []))
      .map((id) => getCharacterBook().get(id))
      .filter((c): c is Character => !!c),
    // The adventure never leaves the DM's view; players only get what was shared into the journal.
    adventure: dm ? { ...room.adventure, scenes: room.adventure.scenes.map(sceneBrief) } : null,
    ...(dm && sceneOnTable(room) ? { sceneOnTable: sceneOnTable(room)!.id } : {}),
    journal: room.journal,
    world: worldView(room, dm),
    atlas: atlasView(room, dm),
    lootRolls: lootRollViews(room, actor),
    shop: shopView(room, actor),
  };
}
