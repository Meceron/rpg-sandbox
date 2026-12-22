// The paladin's auras: who stands in the aura of an ally that can act, and what it gives (saves, no charm, resistance, speed).
import { distance, type Token } from '@rpg/shared';
import { addLog, feetPerHex, publicName, type Room } from '../room-core';
import { sideOf } from './auras5e';
import { CANNOT_ACT } from './dnd5e';
import { heroOf, type Hero } from './features5e';

/** The paladins whose aura (the feature `key`) the creature stands in now: its own side's, the paladin included, 10 feet (30 from level 18). */
function aurasOver(room: Room, t: Token, key: string): { t: Token; hero: Hero }[] {
  const out: { t: Token; hero: Hero }[] = [];
  for (const o of room.battle.tokens) {
    if (o.kind !== 'pc' || !o.characterId || o.dead || o.hp <= 0 || o.conditions.some((c) => CANNOT_ACT.includes(c))) continue;
    if (sideOf(room, o) !== sideOf(room, t)) continue;
    const hero = heroOf(room, o);
    if (!hero?.rules.some((r) => r.key === key)) continue;
    if (distance(o, t) * feetPerHex(room) <= (hero.ctx.level >= 18 ? 30 : 10)) out.push({ t: o, hero });
  }
  return out;
}

/** Aura of Protection: the best Charisma modifier of the auras it stands in (they do not add up), at least +1. */
export const auraSaveBonus = (room: Room, t: Token): number =>
  Math.max(0, ...aurasOver(room, t, 'aura-of-protection').map(({ hero }) => Math.max(1, hero.d.mods.cha)));

/** Aura of Devotion: no charm. */
export const auraNoCharm = (room: Room, t: Token): boolean => aurasOver(room, t, 'aura-of-devotion').length > 0;

/** Aura of Warding: the damage types resisted (2024), and whether every spell's damage is (2014). */
export const auraWarding = (room: Room, t: Token): string[] => (aurasOver(room, t, 'aura-of-warding').length > 0 ? ['necrotic', 'psychic', 'radiant'] : []);
export const auraSpellWarding = (room: Room, t: Token): boolean => aurasOver(room, t, 'aura-of-warding-2014').length > 0;

/** Aura of Alacrity: an ally that starts its turn in the aura, or walks into it, is 10 feet faster until the end of its next turn. */
export function alacrity(room: Room, t: Token, rounds: number): void {
  const by = aurasOver(room, t, 'aura-of-alacrity').find((a) => a.t.id !== t.id);
  if (!by) return;
  const had = t.riders?.find((r) => r.spell === 'Aura of Alacrity');
  if (had) {
    had.rounds = Math.max(had.rounds ?? 0, rounds);
    return;
  }
  // it counts the holder's own turns, so the holder is its `by`
  (t.riders ??= []).push({ spell: 'Aura of Alacrity', by: t.id, dice: '', type: '', speed: 10, rounds });
  addLog(room, `💨 ${publicName(t)}: Aura of Alacrity (${publicName(by.t)}), +10 láb sebesség.`, t.hidden);
}
