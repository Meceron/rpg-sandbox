// What the home page says of an account's adventures and heroes: short lines, not the table itself.
import { raceLabel, type Character } from '@rpg/shared';
import { atlasMapById, catalogOf, type Room } from './rooms';

/** One adventure of the list; `heroes`: the user's own characters in it, `place`: where the party is on the atlas. */
export function roomSummary(room: Room, userId: string, owner: string) {
  const place = atlasMapById(room, room.atlas.locationId)?.name;
  return {
    code: room.code,
    name: room.name,
    rulesetId: room.rulesetId,
    role: room.ownerUserId === userId ? ('dm' as const) : ('player' as const),
    owner,
    players: Object.keys(room.players).length,
    heroes: room.attached[userId] ?? [],
    ...(place ? { place } : {}),
  };
}

/** A hero's race and class by name (the sheet holds only their ids, and the home page does not load the whole catalog for two words). */
export function heroNames(c: Character): { id: string; race: string; className: string } {
  const cat = catalogOf(c.rulesetId, c.worldId);
  return { id: c.id, race: raceLabel(c, cat), className: cat.classes.find((k) => k.id === c.classId)?.name ?? '' };
}
