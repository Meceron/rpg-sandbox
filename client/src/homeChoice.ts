// The home page's choice: an adventure and the hero one plays in it go together, so picking one brings the other.
import type { RoomSummary } from './api';

export interface HomeChoice {
  /** Code of the picked adventure. */
  room: string | null;
  /** Id of the picked character. */
  hero: string | null;
}

/** What stands on the page at first: the adventure played last (or the first one) with the hero in it. */
export function firstChoice(rooms: RoomSummary[], heroIds: string[], last: string | null): HomeChoice {
  const room = rooms.find((r) => r.code === last) ?? rooms[0];
  return room ? pickRoom(room, heroIds) : { room: null, hero: heroIds[0] ?? null };
}

/** A picked adventure: with the player's own hero in it (a DM's characters there are extras: the DM is the DM). */
export const pickRoom = (room: RoomSummary, heroIds: string[]): HomeChoice => ({
  room: room.code,
  hero: room.role === 'player' ? (room.heroes.find((id) => heroIds.includes(id)) ?? null) : null,
});

/** A picked hero: with the adventure they are in, the one already picked if they are in that too. */
export function pickHero(hero: string, rooms: RoomSummary[], now: HomeChoice): HomeChoice {
  const at = rooms.filter((r) => r.heroes.includes(hero));
  return { hero, room: (at.find((r) => r.code === now.room) ?? at[0])?.code ?? null };
}

/** The choice after the lists changed (an adventure or a hero was deleted, or new ones came). */
export function keepChoice(now: HomeChoice, rooms: RoomSummary[], heroIds: string[], last: string | null): HomeChoice {
  const room = rooms.find((r) => r.code === now.room);
  if (now.hero && heroIds.includes(now.hero)) return room?.heroes.includes(now.hero) ? now : pickHero(now.hero, rooms, now);
  return room ? pickRoom(room, heroIds) : firstChoice(rooms, heroIds, last);
}

export type FigureKind = 'robe' | 'mail' | 'leather' | 'teller';

/** The figure and the colour of a class, by its (English or Hungarian) name; an unknown one is a hooded traveller. */
const LOOKS: [RegExp, FigureKind, string][] = [
  [/paladin|lovag/i, 'mail', '#b0506f'],
  [/death ?knight|halállovag/i, 'mail', '#8e2434'],
  [/fighter|warrior|harcos/i, 'mail', '#8a6a3f'],
  [/barbar/i, 'leather', '#9a4a22'],
  [/ranger|hunter|vadász|kósza/i, 'leather', '#4d7a34'],
  [/rogue|zsivány|tolvaj/i, 'leather', '#6b5d2a'],
  [/monk|szerzetes/i, 'leather', '#1f7f68'],
  [/wizard|mage|varázsló|mágus/i, 'robe', '#43298a'],
  [/sorcerer|sámán|shaman/i, 'robe', '#1f5a9a'],
  [/warlock|boszorkány/i, 'robe', '#5e2f7d'],
  [/cleric|priest|pap/i, 'robe', '#8c8470'],
  [/druid/i, 'robe', '#8a4f1d'],
  [/bard/i, 'leather', '#8a3a62'],
  [/artificer/i, 'leather', '#40707c'],
];
export function lookOf(className: string): { kind: FigureKind; color: string } {
  const look = LOOKS.find(([re]) => re.test(className));
  return look ? { kind: look[1], color: look[2] } : { kind: 'leather', color: '#5a5648' };
}
