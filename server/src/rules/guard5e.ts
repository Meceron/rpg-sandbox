// The fighting styles that guard a companion with the reaction: Protection (a shield raised before the roll: disadvantage on the attack;
// 2024: on every attack at the companion until the protector's next turn) and Interception (after a hit: the damage is less by
// 1d10 + the proficiency bonus).
import { distance, type Token } from '@rpg/shared';
import { publicName, type Room } from '../room-core';
import { canReact } from './damage5e';
import { heroOf, type Hero } from './features5e';

/** The fighting style by its name on the sheet (a class feature, or the 2024 Fighting Style feat). */
const styleOf = (hero: Hero, name: string) => hero.d.features.find((f) => new RegExp(`^(?:fighting style:\\s*)?${name}$`, 'i').test(f.name.trim()));
/** A shield in hand. */
const shielded = (hero: Hero) => hero.c.equipment.some((e) => e.equipped && e.kind === 'shield');
/** A weapon in hand (an equipped catalog item that is no shield). */
const armed = (hero: Hero) => hero.c.equipment.some((e) => e.equipped && e.kind !== 'shield' && e.kind !== 'armor' && !!e.itemId);

/** A companion of the target next to it that may guard it now (not the attacker's side, with its reaction, in a fight). */
function guards(room: Room, att: Token, tgt: Token): { t: Token; hero: Hero }[] {
  if (!room.battle.combat.active || att.hidden) return [];
  const out: { t: Token; hero: Hero }[] = [];
  for (const g of room.battle.tokens) {
    if (g.id === att.id || g.id === tgt.id || g.kind !== tgt.kind || g.kind === att.kind || !canReact(g) || distance(g, tgt) > 1) continue;
    const hero = heroOf(room, g);
    if (hero) out.push({ t: g, hero });
  }
  return out;
}

/** Protection: a guard with the style and a shield, next to the target. */
export function protectorOf(room: Room, att: Token, tgt: Token): Token | undefined {
  for (const { t, hero } of guards(room, att, tgt)) if (styleOf(hero, 'protection') && shielded(hero)) return t;
  return undefined;
}

/** 2024 Protection: the shield stays up for the other attacks at the companion until the protector's next turn. */
export function protectionLasts(room: Room, g: Token): boolean {
  const hero = heroOf(room, g);
  return !!hero && /\buntil the start of your next turn\b/i.test(styleOf(hero, 'protection')?.text ?? '');
}

/** Interception: a guard with the style and a shield or a weapon in hand, next to the target; the damage it takes off (1d10 + proficiency). */
export function interceptorOf(room: Room, att: Token, tgt: Token): { t: Token; proficiency: number } | undefined {
  for (const { t, hero } of guards(room, att, tgt))
    if (styleOf(hero, 'interception') && (shielded(hero) || armed(hero))) return { t, proficiency: hero.d.proficiency };
  return undefined;
}

/** 2024 Protection: the protected creature is attacked with disadvantage while its protector stays next to it (until the protector's turn). */
export function stillProtected(room: Room, tgt: Token): Token | undefined {
  if (!tgt.protectedBy) return undefined;
  const g = room.battle.tokens.find((o) => o.id === tgt.protectedBy);
  return g && !g.dead && g.hp > 0 && distance(g, tgt) <= 1 ? g : undefined;
}

/** The protector's turn starts: its shield is down. */
export function protectionEnds(room: Room, g: Token): void {
  for (const o of room.battle.tokens) if (o.protectedBy === g.id) delete o.protectedBy;
}

export const guardLine = (g: Token, what: string): string => `   🛡 ${publicName(g)}: ${what}`;
