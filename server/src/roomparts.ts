// An adventure in the database is not one big document but a handful of PARTS (table room_parts: one row per part). The parts follow
// how the state changes: a token that moves rewrites the tokens (and the fog, the log), not the terrain of a 150 x 150 map, the
// adventure's scenes or the world's maps; the DM editing a scene rewrites the adventure part and nothing else. The store compares
// every part with what it saved last and writes only the ones that changed.
//
//   core       who and what the adventure is: code, name, ruleset, world, owner, the players, the attached characters, the bans, the
//              atlas position, the dice counter and anything else the room has that no other part takes
//   adventure  the scenes and the backstory (adventure) and the journal the players read
//   world      the maps the DM uploaded or linked, with their pins
//   grid       the size of the battle grid, its scale and the picture under it
//   terrain    the painted terrain (the biggest part of a large map, and the one that changes least)
//   fog        the fog of war
//   tokens     the tokens, the combat and the spell zones
//   log        the log and the latest dice throws
//   places     the scenes the party has left, as they left them (it changes only when they go somewhere else)
import type { Room } from './rooms';

export const ROOM_PARTS = ['core', 'adventure', 'world', 'grid', 'terrain', 'fog', 'tokens', 'log', 'places'] as const;
export type RoomPart = (typeof ROOM_PARTS)[number];

/** The room cut into parts, each one already as JSON text (what the store writes, and compares). */
export function splitRoom(room: Room): Record<RoomPart, string> {
  const { adventure, journal, world, battle, log, rolls, places, ...core } = room;
  const { terrain, fog, tokens, combat, zones, ...grid } = battle;
  return {
    core: JSON.stringify(core),
    adventure: JSON.stringify({ adventure, journal }),
    world: JSON.stringify(world),
    grid: JSON.stringify(grid),
    terrain: JSON.stringify(terrain),
    fog: JSON.stringify(fog ?? null),
    tokens: JSON.stringify({ tokens, combat, zones: zones ?? null }),
    log: JSON.stringify({ log, rolls }),
    places: JSON.stringify(places ?? null),
  };
}

/** The parts put back together. A missing part leaves the room without it (the caller fills in defaults for old rooms). */
export function joinRoom(parts: Partial<Record<RoomPart, string>>): Room {
  const read = (p: RoomPart): any => (parts[p] === undefined ? undefined : JSON.parse(parts[p]!));
  const core = read('core');
  if (!core?.code) throw new Error('a szoba törzse (core) hiányzik');
  const adv = read('adventure') ?? {};
  const tokens = read('tokens') ?? {};
  const fog = read('fog');
  const room = {
    ...core,
    adventure: adv.adventure,
    journal: adv.journal,
    world: read('world'),
    battle: {
      ...(read('grid') ?? {}),
      terrain: read('terrain') ?? {},
      ...(fog ? { fog } : {}),
      tokens: tokens.tokens ?? [],
      combat: tokens.combat,
      ...(tokens.zones ? { zones: tokens.zones } : {}),
    },
    log: read('log')?.log ?? [],
    rolls: read('log')?.rolls,
    ...(read('places') ? { places: read('places') } : {}),
  };
  return room as Room;
}
