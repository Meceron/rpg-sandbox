// What the rarer subclass features do when they are used: the buttons of the Features panel (subclassFeature, from doFeature), and the
// abilities aimed on the map that are neither a save nor damage (heroSpecial, from doCast).
import { distance, type FeatureRule, type Token } from '@rpg/shared';
import { addLog, feetPerHex, publicName, UserError, type Room } from '../room-core';
import { attackRng } from './dnd5e';
import { type Hero } from './features5e';

/** The turn going on ("round:token"), '' out of combat. */
export const turnOf = (room: Room): string => (room.battle.combat.active ? `${room.battle.combat.round}:${room.battle.combat.turnTokenId}` : '');

export interface FeatureUse {
  room: Room;
  t: Token;
  hero: Hero;
  rule: FeatureRule;
  p: Record<string, unknown>;
  strict: boolean;
  /** Pay for it: the turn's economy and so many uses (called once it is certain to happen). */
  settle: (uses: number) => void;
  /** The creature picked. */
  target: () => Token;
}

const roll = (n: number, sides: number): number[] => Array.from({ length: n }, () => 1 + Math.floor(attackRng() * sides));
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
/** Temporary hit points do not add up: the bigger stays. */
export function giveTemp(t: Token, n: number): void {
  if (n > (t.tempHp ?? 0)) t.tempHp = n;
}

/** Use a feature of subclassRules.ts; false: it is not one of them. */
export function subclassFeature(u: FeatureUse): boolean {
  const { room, t, hero, rule, settle, strict } = u;
  const b = room.battle;
  const name = publicName(t);
  const level = hero.ctx.level;
  const feet = (o: Token) => distance(t, o) * feetPerHex(room);
  if (rule.aimed) throw new UserError('Ezt a pályán kell megcélozni: a Varázslatok panelen használd.');
  switch (rule.key) {
    case 'inspiring-smite': {
      if (t.smitedOn !== turnOf(room)) throw new UserError('Az Inspiring Smite közvetlenül egy Isteni sújtás után jár.');
      const near = b.tokens.filter((o) => !o.dead && o.kind === t.kind && feet(o) <= 30 && !(strict && o.hidden));
      settle(1);
      const dice = roll(2, 8);
      const total = sum(dice) + level;
      // an even share, the first ones get what is left over
      const each = Math.floor(total / near.length);
      near.forEach((o, i) => giveTemp(o, each + (i < total % near.length ? 1 : 0)));
      addLog(
        room,
        `✨ ${name}: Inspiring Smite – 2d8 [${dice.join(', ')}] +${level} = ${total} ideiglenes HP elosztva: ${near.map(publicName).join(', ')}.`,
        t.hidden,
      );
      return true;
    }
    case 'wilds-eagle':
      if (!t.raging) throw new UserError('Az Eagle bónusz cselekvése dühöngés közben jár.');
      settle(0);
      eagle(room, t);
      return true;
    default:
      return false;
  }
}

/** The Wild Heart's Eagle: Disengage and Dash at once. */
export function eagle(room: Room, t: Token): void {
  t.disengaged = true;
  t.dashes = (t.dashes ?? 0) + 1;
  addLog(room, `🦅 ${publicName(t)}: Eagle – kitér (Disengage) és rohan (Dash).`, t.hidden);
}
