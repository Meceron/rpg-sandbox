// The reactions (and other choices) that change an attack: before the roll (disadvantage), after it (a miss turned into a hit, a hit into a
// miss) and on its damage. doAttack asks them one after another; the attack goes on with the answers.
import { distance, type AskKind, type Token } from '@rpg/shared';
import { feetPerHex, publicName, type Room } from '../room-core';
import { canReact, offerOpportunity } from './damage5e';
import { CANNOT_ACT } from './dnd5e';
import { protectorOf, stillProtected } from './guard5e';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';

/** What was asked about an attack before its roll, and what came of it (doAttack runs again with it). */
export interface Guard {
  asked: string[];
  /** The reasons of the disadvantage it got. */
  dis: string[];
  /** The protector that raised its shield (Protection). */
  protector?: string;
}

/** A choice before the roll. */
export interface PreRoll {
  key: string;
  t: Token;
  kind: AskKind;
  text: string;
  /** Used: what it does to the attack (`guard`). */
  use: (guard: Guard) => void;
}

/** What may still be asked before the attack is rolled. `dis`: it goes with disadvantage already. */
export function preRollAsk(room: Room, att: Token, tgt: Token, guard: Guard, _dis: boolean, attack: string): PreRoll | undefined {
  const text = `${publicName(att)} megtámadja ${publicName(tgt)} lényt (${attack})`;
  // Protection: a companion of the target next to it may raise its shield (its reaction)
  if (!guard.asked.includes('protect') && !stillProtected(room, tgt)) {
    const t = protectorOf(room, att, tgt);
    if (t) return { key: 'protect', t, kind: 'protect', text, use: (g) => void (g.protector = t.id) };
  }
  return undefined;
}

/** The attack as the reactions see it. */
export interface AttackSeen {
  att: Token;
  tgt: Token;
  /** The present result: the d20 that counts, the total, the armor class it has to reach. */
  hit: boolean;
  kept: number;
  toHit: number;
  ac: number;
}

/** A choice that changes the total of an attack roll already made. */
export interface RollChange {
  key: string;
  t: Token;
  kind: AskKind;
  text: string;
  /** Use it (spent here): what is added to the roll. */
  use: () => { name: string; delta: number; die?: string };
  /** What follows once the change is counted. */
  after?: (hit: boolean) => void;
}

interface Helper {
  t: Token;
  hero: Hero;
}

const awake = (t: Token) => !t.dead && t.hp > 0 && !t.conditions.some((c) => CANNOT_ACT.includes(c));
/** The heroes that could use a feature on this attack now, with a use left: in a fight, within `ft` feet of `near`. */
function helpers(room: Room, key: string, near: Token, ft: number, reaction = true): Helper[] {
  if (!room.battle.combat.active) return [];
  const out: Helper[] = [];
  for (const t of room.battle.tokens) {
    if (t.kind !== 'pc' || !t.characterId || !(reaction ? canReact(t) : awake(t))) continue;
    if (distance(t, near) * feetPerHex(room) > ft) continue;
    const hero = heroOf(room, t);
    const rule = hero?.rules.find((r) => r.key === key);
    if (hero && rule && (usesLeft(t, rule, hero.ctx) ?? 1) > 0) out.push({ t, hero });
  }
  return out;
}
const spend = ({ t, hero }: Helper, key: string, n = 1) => {
  const rule = hero.rules.find((r) => r.key === key);
  if (rule?.uses) spendUses(t, rule, n);
};

/** A hit that somebody may still turn into a miss (only what could matter is asked). */
export function spoilerOf(room: Room, a: AttackSeen, asked: ReadonlySet<string>): RollChange | undefined {
  if (a.att.hidden) return undefined;
  const A = publicName(a.att);
  const T = publicName(a.tgt);
  const open = (key: string, h: Helper) => !asked.has(`${key}:${h.t.id}`);
  const short = a.toHit - a.ac + 1; // this much less and it misses
  const what = `${A} eltalálta ${T} lényt (${a.toHit} vs AC ${a.ac})`;
  // Glorious Defense: Charisma on the AC of the paladin or an ally within 10 feet; a miss lets it strike back
  if (a.kept < 20)
    for (const h of helpers(room, 'glorious-defense', a.tgt, 10)) {
      const plus = Math.max(1, h.hero.d.mods.cha);
      if (h.t.kind !== a.tgt.kind || h.t.id === a.att.id || plus < short || !open('glorious', h)) continue;
      return {
        key: `glorious:${h.t.id}`,
        t: h.t,
        kind: 'glorious',
        text: what,
        use: () => {
          h.t.reactionUsed = true;
          spend(h, 'glorious-defense');
          return { name: 'Glorious Defense', delta: -plus };
        },
        after: (hit) => {
          if (hit) return;
          offerOpportunity(room, h.t, a.att, `${A} mellé üt: Glorious Defense (${publicName(h.t)})`, true);
          h.t.opportunity = h.t.opportunity!.map((o) => (o.id === a.att.id ? { ...o, paid: true } : o));
        },
      };
    }
  return undefined;
}

/** A miss that somebody may still turn into a hit. */
export function rescuerOf(_room: Room, _a: AttackSeen, _asked: ReadonlySet<string>): RollChange | undefined {
  return undefined;
}
