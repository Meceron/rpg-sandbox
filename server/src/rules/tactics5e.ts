// The table's tactical states the DM (or a creature's player) sets by hand: cover marked on a token.
import { COVER_NAMES, cleanCover } from '@rpg/shared';
import { UserError, addLog, findToken, publicName, type Actor, type Room } from '../room-core';

const record = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};

/** The DM marks the cover a creature stands in (a low wall, a tree, an arrow slit); none: only what the map gives. */
export function doCover(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('A fedezéket a DM jelöli.');
  const p = record(payload);
  const t = findToken(room, String(p.id ?? ''));
  const mark = cleanCover(p.cover);
  if (mark === t.cover) return;
  if (mark) t.cover = mark;
  else delete t.cover;
  addLog(room, mark ? `🧱 ${publicName(t)}: ${COVER_NAMES[mark]}.` : `🧱 ${publicName(t)}: nincs több (kézzel jelölt) fedezéke.`, t.hidden);
}
