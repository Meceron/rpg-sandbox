// The reactions (and other choices) that change an attack: before the roll (disadvantage), after it (a miss turned into a hit, a hit into a
// miss) and on its damage. doAttack asks them one after another; the attack goes on with the answers.
import { CAPSTONE, distance, inspirationDie, psiDie, type AskKind, type Token } from '@rpg/shared';
import { addLog, feetPerHex, publicName, type Room } from '../room-core';
import { canReact, offerOpportunity } from './damage5e';
import { ask } from './decisions5e';
import { attackRng, CANNOT_ACT, monsterOf } from './dnd5e';
import { interceptorOf, protectorOf, stillProtected } from './guard5e';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { burst, giveTemp, inState, turnOf } from './subclass5e';

/** What was asked about an attack before its roll, and what came of it (doAttack runs again with it). */
export interface Guard {
  asked: string[];
  /** The reasons of the disadvantage it got. */
  dis: string[];
  /** The protector that raised its shield (Protection). */
  protector?: string;
  /** Restore Balance: neither advantage nor disadvantage. */
  even?: boolean;
  /** The Entropic Ward was used: a miss gives its warlock advantage. */
  entropic?: boolean;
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

/** What may still be asked before the attack is rolled. `edge`: how it would be rolled now. */
export function preRollAsk(
  room: Room,
  att: Token,
  tgt: Token,
  guard: Guard,
  edge: { mode: 'adv' | 'dis' | 'normal'; dis: boolean },
  attack: string,
): PreRoll | undefined {
  const text = `${publicName(att)} megtámadja ${publicName(tgt)} lényt (${attack})`;
  // Protection: a companion of the target next to it may raise its shield (its reaction)
  if (!guard.asked.includes('protect') && !stillProtected(room, tgt)) {
    const t = protectorOf(room, att, tgt);
    if (t) return { key: 'protect', t, kind: 'protect', text, use: (g) => void (g.protector = t.id) };
  }
  if (att.hidden) return undefined;
  // Warding Flare (Light Domain): the reaction gives disadvantage; 2014: only against the cleric's own attacker (Improved Flare: an ally's)
  const { dis, mode } = edge;
  // Restore Balance (Clockwork): an enemy's advantage or a companion's disadvantage goes
  if (!guard.even && mode !== 'normal')
    for (const h of helpers(room, 'restore-balance', att, 60)) {
      if (guard.asked.includes(`balance:${h.t.id}`) || (mode === 'adv') === (h.t.kind === att.kind)) continue;
      return {
        key: `balance:${h.t.id}`,
        t: h.t,
        kind: 'balance',
        text: `${text}, ${mode === 'adv' ? 'előnnyel' : 'hátránnyal'}`,
        use: (g) => {
          h.t.reactionUsed = true;
          spend(h, 'restore-balance');
          g.even = true;
          addLog(room, `   ⚖ Restore Balance (${publicName(h.t)}): se előny, se hátrány.`, h.t.hidden);
        },
      };
    }
  // Entropic Ward (the 2014 Great Old One): the warlock's own
  const entropic = !dis && !guard.even && !guard.asked.includes('entropic') ? helpers(room, 'entropic-ward', tgt, 0).find((h) => h.t.id === tgt.id) : undefined;
  if (entropic)
    return {
      key: 'entropic',
      t: tgt,
      kind: 'entropic',
      text,
      use: (g) => {
        tgt.reactionUsed = true;
        spend(entropic, 'entropic-ward');
        g.dis.push('Entropic Ward');
        g.entropic = true;
      },
    };
  if (!dis && !guard.even)
    for (const key of ['warding-flare', 'warding-flare-2014'])
      for (const h of helpers(room, key, att, 30)) {
        if (guard.asked.includes(`flare:${h.t.id}`) || h.t.kind !== tgt.kind || h.t.kind === att.kind) continue;
        const has = (k: string) => h.hero.rules.some((r) => r.key === k);
        if (key === 'warding-flare-2014' && ((h.t.id !== tgt.id && !has('improved-flare')) || conditionImmune(room, att, 'blinded'))) continue;
        return {
          key: `flare:${h.t.id}`,
          t: h.t,
          kind: 'flare',
          text,
          use: (g) => {
            h.t.reactionUsed = true;
            spend(h, key);
            g.dis.push('Warding Flare');
            if (!has('improved-warding-flare')) return;
            const temp = Math.max(0, die(6) + die(6) + h.hero.d.mods.wis);
            giveTemp(tgt, temp);
            addLog(room, `   ☀️ Improved Warding Flare: ${publicName(tgt)} ${temp} ideiglenes HP-t kap.`, tgt.hidden);
          },
        };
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
  /** The attack option used. */
  attackId: string;
  /** With a weapon. */
  weapon: boolean;
}

/** A choice that changes the total of an attack roll already made. */
export interface RollChange {
  key: string;
  t: Token;
  kind: AskKind;
  text: string;
  /** Use it (spent here): what is added to the roll. */
  use: () => { name: string; delta: number; die?: string; miss?: boolean; /** A hit whatever was rolled, or the d20 as a 20. */ sure?: 'hit' | 'd20' };
  /** What follows once the change is counted. */
  after?: (hit: boolean) => void;
}

interface Helper {
  t: Token;
  hero: Hero;
}

const die = (sides: number): number => 1 + Math.floor(attackRng() * sides);
/** A monster whose stat block makes it immune to a condition. */
const conditionImmune = (room: Room, t: Token, c: string): boolean =>
  !!(t.monsterId ? monsterOf(room, t) : undefined)?.conditionImmune.some((x) => x.toLowerCase().includes(c));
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
  // Cutting Words (Lore): a die of Bardic Inspiration off the roll of an enemy within 60 feet that can be charmed
  if (a.kept < 20 && !conditionImmune(room, a.att, 'charmed'))
    for (const h of helpers(room, 'cutting-words', a.att, 60)) {
      const sides = inspirationDie(h.hero.ctx.level);
      if (h.t.kind === a.att.kind || sides < short || !open('cutting', h)) continue;
      return {
        key: `cutting:${h.t.id}`,
        t: h.t,
        kind: 'cutting',
        text: what,
        use: () => {
          h.t.reactionUsed = true;
          spend(h, 'cutting-words');
          return { name: 'Cutting Words', delta: -die(sides), die: `1d${sides}` };
        },
      };
    }
  // Bend Luck (Wild Magic): a d4 off an enemy's roll
  if (a.kept < 20 && short <= 4) {
    const luck = bendLuck(room, a.att, asked, (h) => h.t.kind !== a.att.kind, -1, what);
    if (luck) return luck;
  }
  // Combat Inspiration (Valor): the die the target holds goes on its AC
  const held = a.tgt.inspirationFight ? a.tgt.inspiration : undefined;
  if (a.kept < 20 && held && held >= short && room.battle.combat.active && canReact(a.tgt) && !asked.has('combatinsp'))
    return {
      key: 'combatinsp',
      t: a.tgt,
      kind: 'combatinsp',
      text: what,
      use: () => {
        a.tgt.reactionUsed = true;
        delete a.tgt.inspiration;
        return { name: 'Combat Inspiration', delta: -die(held), die: `1d${held}` };
      },
    };
  // Illusory Self (an Illusionist): the attack misses, whatever was rolled
  const self = asked.has('illusory') ? undefined : helpers(room, 'illusory-self', a.tgt, 0).find((h) => h.t.id === a.tgt.id);
  if (self)
    return {
      key: 'illusory',
      t: a.tgt,
      kind: 'illusory',
      text: what,
      use: () => {
        a.tgt.reactionUsed = true;
        spend(self, 'illusory-self');
        return { name: 'Illusory Self', delta: 0, miss: true };
      },
    };
  return undefined;
}

/** Bend Luck: 1d4 on or off another creature's roll, for the sorcery points of its edition. */
function bendLuck(room: Room, att: Token, asked: ReadonlySet<string>, fits: (h: Helper) => boolean, sign: 1 | -1, text: string): RollChange | undefined {
  for (const [key, cost] of [
    ['bend-luck', 1],
    ['bend-luck-2014', 2],
  ] as const)
    for (const h of helpers(room, key, att, 600)) {
      const rule = h.hero.rules.find((r) => r.key === key)!;
      if (h.t.id === att.id || !fits(h) || asked.has(`luck:${h.t.id}`) || (usesLeft(h.t, rule, h.hero.ctx) ?? 0) < cost) continue;
      return {
        key: `luck:${h.t.id}`,
        t: h.t,
        kind: 'luck',
        text,
        use: () => {
          h.t.reactionUsed = true;
          spend(h, key, cost);
          return { name: 'Bend Luck', delta: sign * die(4), die: '1d4' };
        },
      };
    }
  return undefined;
}

/** A miss that is a hit all the same, a natural 1 too: a Living Legend's (once on its turn), a rogue's Stroke of Luck. */
function fatefulHit(room: Room, a: AttackSeen, asked: ReadonlySet<string>): RollChange | undefined {
  const text = `${publicName(a.att)} mellé támad (${a.toHit}): ${publicName(a.tgt)}`;
  const now = turnOf(room);
  const ownTurn = room.battle.combat.turnTokenId === a.att.id;
  if (a.weapon && ownTurn && inState(a.att, CAPSTONE.legend) && a.att.unerringOn !== now && !asked.has('unerring'))
    return {
      key: 'unerring',
      t: a.att,
      kind: 'unerring',
      text,
      use: () => {
        a.att.unerringOn = now;
        return { name: 'Unerring Strike', delta: 0, sure: 'hit' };
      },
    };
  if (asked.has('stroke')) return undefined;
  for (const [key, sure] of [
    ['stroke-of-luck', 'd20'],
    ['stroke-of-luck-2014', 'hit'],
  ] as const) {
    const rogue = helpers(room, key, a.att, 0, false).find((h) => h.t.id === a.att.id);
    if (!rogue) continue;
    return {
      key: 'stroke',
      t: a.att,
      kind: 'stroke',
      text,
      use: () => {
        spend(rogue, key);
        return { name: 'Stroke of Luck', delta: 0, sure };
      },
    };
  }
  return undefined;
}

/** A miss that somebody may still turn into a hit. */
export function rescuerOf(room: Room, a: AttackSeen, asked: ReadonlySet<string>): RollChange | undefined {
  const fate = fatefulHit(room, a, asked);
  if (fate) return fate;
  if (a.kept === 1) return undefined;
  const short = a.ac - a.toHit; // this much more and it hits
  const text = `${publicName(a.att)} mellé támad (${a.toHit}): ${publicName(a.tgt)}`;
  // the attacker's own first: they cost no reaction
  const self = (key: string): Helper | undefined => helpers(room, key, a.att, 0, false)[0];
  const lore = self('peerless-skill');
  if (lore && !asked.has('peerless')) {
    const sides = inspirationDie(lore.hero.ctx.level);
    if (sides >= short)
      return {
        key: 'peerless',
        t: a.att,
        kind: 'peerless',
        text,
        use: () => ({ name: 'Peerless Skill', delta: die(sides), die: `1d${sides}` }),
        after: (hit) => hit && spend(lore, 'peerless-skill'),
      };
  }
  // Homing Strikes: a Psychic Blade that misses
  const soul = a.attackId === 'psyblade' ? self('homing-strikes') : undefined;
  if (soul && !asked.has('homing')) {
    const sides = psiDie(soul.hero.ctx.level);
    if (sides >= short)
      return {
        key: 'homing',
        t: a.att,
        kind: 'homing',
        text,
        use: () => ({ name: 'Homing Strikes', delta: die(sides), die: `1d${sides}` }),
        after: (hit) => hit && spend(soul, 'homing-strikes'),
      };
  }
  if (short <= 4) {
    const luck = bendLuck(room, a.att, asked, (h) => h.t.kind === a.att.kind, 1, text);
    if (luck) return luck;
  }
  if (short > 10) return undefined;
  const war = self('guided-strike') ?? self('guided-strike-2014');
  if (war && !asked.has(`guided:${war.t.id}`))
    return {
      key: `guided:${war.t.id}`,
      t: a.att,
      kind: 'guided',
      text,
      use: () => {
        spend(war, war.hero.rules.some((r) => r.key === 'guided-strike') ? 'guided-strike' : 'guided-strike-2014');
        return { name: 'Guided Strike', delta: 10 };
      },
    };
  for (const [key, kind, name] of [
    ['guided-strike', 'guided', 'Guided Strike'],
    ['war-gods-blessing-2014', 'blessing', "War God's Blessing"],
  ] as const)
    for (const h of helpers(room, key, a.att, 30)) {
      if (h.t.id === a.att.id || h.t.kind !== a.att.kind || asked.has(`${kind}:${h.t.id}`)) continue;
      return {
        key: `${kind}:${h.t.id}`,
        t: h.t,
        kind,
        text,
        use: () => {
          h.t.reactionUsed = true;
          spend(h, key);
          return { name, delta: 10 };
        },
      };
    }
  return undefined;
}

/** What a hit draws from the creature it hurt: Wrath of the Storm (Tempest), on an attacker next to it. */
export function hitDraws(room: Room, att: Token, tgt: Token): void {
  if (tgt.dead || tgt.hp <= 0 || att.dead || att.hidden || distance(att, tgt) > 1) return;
  const storm = helpers(room, 'wrath-of-the-storm', tgt, 0)[0];
  if (!storm) return;
  ask(room, tgt, 'wrath', `${publicName(att)} eltalált`, (use) => {
    if (!use || !canReact(tgt)) return;
    tgt.reactionUsed = true;
    spend(storm, 'wrath-of-the-storm');
    const dc = storm.hero.d.spellSaveDc ?? 8 + storm.hero.d.proficiency + storm.hero.d.mods.wis;
    burst(room, tgt, att, { name: 'Wrath of the Storm', ability: 'dex', dc, parts: [{ dice: '2d8', flat: 0, type: 'lightning' }], half: true });
  });
}

/** A reaction that takes some of a hit's damage off: Interception, Protective Field (asked one after the other). */
export interface Shield {
  t: Token;
  kind: AskKind;
  /** Use it (spent here): how much comes off the damage, and what is said. */
  use: (damage: number) => { cut: number; line: string };
}
export function shieldsOf(room: Room, att: Token, tgt: Token): Shield[] {
  const out: Shield[] = [];
  const guard = interceptorOf(room, att, tgt);
  if (guard)
    out.push({
      t: guard.t,
      kind: 'intercept',
      use: (damage) => {
        const n = die(10);
        return { cut: Math.min(damage, n + guard.proficiency), line: `Interception (reakció) – 1d10 [${n}] +${guard.proficiency}` };
      },
    });
  if (!att.hidden)
    for (const h of helpers(room, 'protective-field', tgt, 30)) {
      if (h.t.kind !== tgt.kind || h.t.id === att.id) continue;
      out.push({
        t: h.t,
        kind: 'field',
        use: (damage) => {
          spend(h, 'protective-field');
          const sides = psiDie(h.hero.ctx.level);
          const n = die(sides);
          const int = h.hero.d.mods.int;
          return { cut: Math.min(damage, Math.max(1, n + int)), line: `Protective Field (reakció) – 1d${sides} [${n}] ${int < 0 ? '−' : '+'}${Math.abs(int)}` };
        },
      });
    }
  return out;
}
