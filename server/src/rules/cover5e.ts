// Cover on the table: what the map puts between an attacker (or a spell's point of origin) and its target, and the cover the DM marks on a
// token by hand. Half cover +2, three-quarters +5 to the AC and the Dexterity saves; total cover: no attack or spell reaches it.
import { COVER_BONUS, COVER_NAMES, blocksSight, coverBetween, hexKey, strongerCover, terrainAt, type CoverMark, type Hex, type Token } from '@rpg/shared';
import type { Room } from '../room-core';

export interface Cover {
  mark: CoverMark | null;
  /** What it adds to the AC / the Dexterity save (0 for none and for total cover). */
  bonus: number;
  /** In words for the log ("félfedezék (+2)"); empty for none. */
  label: string;
}

export const NO_COVER: Cover = { mark: null, bonus: 0, label: '' };

/**
 * The cover of `tgt` against something at `from`. Creatures other than `skip` (the attacker, the target) stand in the way; the dead do not. `ignore`: the cover a feat lets the attacker ignore (Sharpshooter, Spell Sniper: half and three-quarters). `at`: where the target
 * stands for this (an opportunity attack strikes it where it left the reach).
 */
export function coverOf(room: Room, from: Hex, tgt: Token, skip: string[] = [], ignore = false, at: Hex = tgt): Cover {
  // swallowed: nothing outside the monster reaches it (the monster itself, a creature inside with it do)
  if (
    tgt.swallowedBy &&
    !skip.includes(tgt.swallowedBy.by) &&
    !skip.some((id) => room.battle.tokens.find((o) => o.id === id)?.swallowedBy?.by === tgt.swallowedBy!.by)
  )
    return { mark: 'total', bonus: 0, label: COVER_NAMES.total };
  const b = room.battle;
  const bodies = new Set(b.tokens.filter((o) => o.id !== tgt.id && !skip.includes(o.id) && !o.dead && !o.swallowedBy).map((o) => hexKey(o.q, o.r)));
  const mapped =
    from.q === at.q && from.r === at.r
      ? null
      : coverBetween(from, at, { solid: (q, r) => blocksSight(terrainAt(b.terrain, q, r)), walls: b.walls, creature: (q, r) => bodies.has(hexKey(q, r)) });
  const mark = strongerCover(mapped, tgt.cover);
  if (!mark || (ignore && mark !== 'total')) return NO_COVER;
  return { mark, bonus: COVER_BONUS[mark], label: COVER_NAMES[mark] };
}
