// What the rarer subclass features do when they are used: the buttons of the Features panel (subclassFeature, from doFeature), and the
// abilities aimed on the map that are neither a save nor damage (heroSpecial, from doCast).
import {
  areaBounds,
  areaCells,
  distance,
  hexLine,
  parseDice,
  rollDamage,
  spellReachFeet,
  type Ability,
  type DamagePart,
  type DamageRoll,
  type FeatureRule,
  type HeroAbility,
  type Hex,
  type Token,
} from '@rpg/shared';
import { fxMove } from '../fx';
import { addLog, feetPerHex, publicName, UserError, type Actor, type Room } from '../room-core';
import { afterHurt, breakConcentration, damageTaken, evades, hurt, partsOf, saveEdge } from './damage5e';
import { saveThen } from './decisions5e';
import { attackRng } from './dnd5e';
import { addCondition } from './dying5e';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { describeParts } from './spells5e';
import { blessDie, dropRiders, repel, saveBonusOf, saveD20 } from './zones5e';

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
    case 'corona-of-light':
    case 'corona-of-light-2014':
      settle(rule.uses ? 1 : 0);
      state(t, 'Corona of Light', 10, 'fényárban áll: 60 lábon belüli ellenségei hátránnyal mentenek a tűz- és sugárzó varázslatok ellen');
      addLog(room, `☀️ ${name}: Corona of Light, 1 percig (10 kör).`, t.hidden);
      return true;
    case 'destructive-wrath':
      // armed (or put away): the use goes when the damage is rolled
      if (t.destructive) delete t.destructive;
      else t.destructive = true;
      addLog(room, `⚡ ${name} ${t.destructive ? 'élesíti' : 'leveszi'} a Destructive Wrath-ot.`, t.hidden);
      return true;
    case 'trickery-cloak':
      settle(1);
      veil(room, t, 'Cloak of Shadows', 2);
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

/** A state of the hero that lasts so many of its turns, shown on the token like a spell's effect. */
export function state(t: Token, name: string, rounds: number, note: string): void {
  dropRiders(t, (r) => r.spell === name && r.by === t.id);
  (t.riders ??= []).push({ spell: name, by: t.id, dice: '', type: '', note, rounds });
}
export const inState = (t: Token, name: string): boolean => !!t.riders?.some((r) => r.spell === name && r.by === t.id);

/** Invisible until it attacks or casts (or for so many of its turns). */
export function veil(room: Room, t: Token, name: string, turns?: number): void {
  addCondition(room, t, 'invisible');
  if (turns) (t.conditionTurns ??= {}).invisible = turns;
  t.veil = name;
  addLog(room, `🌫 ${publicName(t)} láthatatlan lesz (${name}).`, t.hidden);
}
export function unveil(room: Room, t: Token): void {
  if (!t.veil) return;
  const name = t.veil;
  delete t.veil;
  if (!t.conditions.includes('invisible')) return;
  t.conditions = t.conditions.filter((c) => c !== 'invisible');
  if (t.conditionTurns) {
    delete t.conditionTurns.invisible;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  addLog(room, `🌫 ${publicName(t)} láthatóvá válik (${name}).`, t.hidden);
}

/** Destructive Wrath: the lightning and thunder dice of this damage at their highest (the use is spent now). */
export function destructive<T extends { damage: DamageRoll[]; total: number }>(room: Room, by: Token, rolled: T): T {
  if (!by.destructive || !rolled.damage.some((d) => d.part.dice && /^(?:lightning|thunder)$/i.test(d.part.type))) return rolled;
  const hero = heroOf(room, by);
  const rule = hero?.rules.find((r) => r.key === 'destructive-wrath');
  delete by.destructive;
  if (!hero || !rule || (usesLeft(by, rule, hero.ctx) ?? 0) <= 0) return rolled;
  spendUses(by, rule, 1);
  const damage = rolled.damage.map((d) => {
    const sides = /^(?:lightning|thunder)$/i.test(d.part.type) ? (parseDice(d.part.dice)?.sides ?? 0) : 0;
    if (!sides) return d;
    const values = d.values.map(() => sides);
    const extra = d.extra.map(() => sides);
    return { ...d, values, extra, total: Math.max(0, sum(values) + sum(extra) + d.part.flat) };
  });
  addLog(room, `   ⚡ Destructive Wrath: ${publicName(by)} villám- és mennydörgés-kockái a legnagyobbat érik.`, by.hidden);
  return { ...rolled, damage, total: rolled.total + sum(damage.map((d, i) => d.total - rolled.damage[i].total)) };
}

/** Thunderbolt Strike: lightning damage pushes a Large or smaller creature 10 feet away. */
export function thunderbolt(room: Room, by: Token, t: Token, types: string[], dealt: number): void {
  if (dealt <= 0 || t.id === by.id || t.dead || !types.some((x) => /^lightning$/i.test(x))) return;
  if (heroOf(room, by)?.rules.some((r) => r.key === 'thunderbolt-strike')) repel(room, by, t, { pushFt: 10, pushMaxSize: 'L' }, 'Thunderbolt Strike');
}

/** One creature saves against a feature: damage (half on a success, when so), then what a failure brings. */
export function burst(
  room: Room,
  by: Token,
  o: Token,
  e: { name: string; ability: Ability; dc: number; parts: DamagePart[]; half?: boolean; conditions?: string[]; failed?: () => string; magic?: boolean },
): void {
  const secret = by.hidden || o.hidden;
  const rolled = e.parts.length ? destructive(room, by, rollDamage(e.parts, undefined, attackRng)) : { damage: [], total: 0 };
  const blessed = blessDie(o);
  const { d20, note } = saveD20(o, e.ability, false, saveEdge(room, o, e.ability, { magic: e.magic ?? true, conditions: e.conditions ?? [] }));
  saveThen(room, o, e.ability, e.dc, d20 + saveBonusOf(room, o, e.ability) + blessed.add, (total) => {
    const ok = total >= e.dc;
    const evade = !!e.half && e.parts.length > 0 && evades(room, o, e.ability, true);
    const taken =
      !e.parts.length || (ok && (!e.half || evade))
        ? { total: 0, note: '' }
        : damageTaken(room, o, partsOf(rolled.damage), rolled.total, { magical: true, half: ok || evade });
    const h = hurt(o, taken.total);
    const more = ok ? '' : (e.failed?.() ?? '');
    addLog(
      room,
      `   ↳ ${e.name}: ${publicName(o)} ${e.ability.toUpperCase()}-mentője ${d20}${note} → ${total}${blessed.note} (DC ${e.dc}) – ${ok ? 'sikeres' : 'sikertelen'}${taken.total ? `, ${taken.total} sebzés (${describeParts(rolled.damage)}${taken.note})` : ''}${more ? `; ${more}` : ''}.`,
      secret,
    );
    if (taken.total <= 0) return;
    addLog(room, `   ↳ ${publicName(o)}: ${h.before} → ${o.hp}/${o.maxHp} HP`, true);
    afterHurt(room, o, h, taken.total, false, by);
    thunderbolt(room, by, o, partTypes(e.parts), taken.total);
  });
}
const partTypes = (parts: DamagePart[]): string[] => parts.map((p) => p.type);

/** Why a creature saves against this spell with disadvantage ('' when it does not). */
export function spellSaveDis(room: Room, _caster: Token, o: Token, types: string[]): string {
  // Corona of Light: the enemies within 60 feet of the light, against any spell that deals fire or radiant damage
  if (types.some((x) => /^(?:fire|radiant)$/i.test(x))) {
    const light = room.battle.tokens.find((c) => inState(c, 'Corona of Light') && c.kind !== o.kind && distance(c, o) * feetPerHex(room) <= 60);
    if (light) return 'Corona of Light';
  }
  return '';
}

/** An ability aimed at a cell of the map: a teleport, the illusion of Invoke Duplicity. */
export function heroSpecial(room: Room, actor: Actor, t: Token, hero: Hero, own: HeroAbility, rule: FeatureRule | undefined, msg: { aim?: Hex }): void {
  const b = room.battle;
  const strict = actor.role !== 'dm';
  const inCombat = b.combat.active;
  const ownTurn = b.combat.turnTokenId === t.id;
  const bonus = own.castingTime === 'bonus';
  if (inCombat && !own.noCost && (strict || ownTurn)) {
    if (!ownTurn) throw new UserError('Nem a te köröd.');
    if (bonus ? t.bonusUsed : t.actionUsed)
      throw new UserError(bonus ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
  }
  if (!msg.aim || !Number.isFinite(msg.aim.q) || !Number.isFinite(msg.aim.r)) throw new UserError('Jelöld ki a helyet a térképen.');
  const at = { q: Math.round(msg.aim.q), r: Math.round(msg.aim.r) };
  const ft = feetPerHex(room);
  const far = distance(t, at) * ft;
  const range = spellReachFeet(own.range) ?? 0;
  if (far > range) throw new UserError(`Túl messze van (${far} láb, legfeljebb ${range}).`);
  const bounds = areaBounds(b.terrain, b.cols, b.rows);
  if (!areaCells({ shape: 'sphere', size: 0, origin: 'point' }, t, at, ft, bounds).length) throw new UserError('Oda nem lehet: fal, vagy a pályán kívül van.');
  if (b.tokens.some((o) => o.id !== t.id && !o.dead && o.q === at.q && o.r === at.r)) throw new UserError('Ott már áll valaki.');
  if (
    strict &&
    hexLine(t, at)
      .slice(1, -1)
      .some((h) => bounds.opaque?.(h.q, h.r))
  )
    throw new UserError('Oda nem látsz.');
  if (own.special === 'duplicate' && t.duplicate && distance(t.duplicate, at) * ft > 30) throw new UserError('Az illúzió egyszerre 30 lábat mozog.');
  // from here on nothing fails
  if (inCombat && !own.noCost) {
    if (bonus) t.bonusUsed = true;
    else {
      t.actionUsed = true;
      delete t.attacksLeft;
    }
  }
  if (rule?.uses && own.uses) spendUses(t, rule, own.uses);
  if (own.special === 'duplicate') return placeDuplicate(room, t, hero, own, at);
}

function placeDuplicate(room: Room, t: Token, hero: Hero, own: HeroAbility, at: Hex): void {
  const old = t.duplicate;
  const conc = hero.rules.some((r) => r.key === 'invoke-duplicity-2014');
  if (!old && conc) concentrate(room, t, 'Invoke Duplicity');
  t.duplicate = { ...at, rounds: old?.rounds ?? 10, ...(conc ? { conc: true } : {}) };
  addLog(room, `🎭 ${publicName(t)} ${old ? 'arrébb küldi az illúzióját' : 'megidézi az illúzió-mását (Invoke Duplicity, 1 perc)'}.`, t.hidden);
  if (!own.swap) return;
  const from = { q: t.q, r: t.r };
  jump(room, t, at);
  t.duplicate = { ...t.duplicate, ...from };
  addLog(room, `   ↔ Trickster's Transposition: ${publicName(t)} helyet cserél vele.`, t.hidden);
}
/** The creature is somewhere else at once: no opportunity attack, the cells between are not crossed. */
export function jump(room: Room, t: Token, at: Hex): void {
  fxMove(t, 'push', [{ q: t.q, r: t.r }, at]);
  t.q = at.q;
  t.r = at.r;
}
/** Start concentrating on a feature that needs it (a spell going on ends). */
export function concentrate(room: Room, t: Token, what: string): void {
  if (t.conditions.includes('concentrating')) breakConcentration(room, t, `új koncentráció: ${what}`);
  if (!t.conditions.includes('concentrating')) t.conditions.push('concentrating');
  t.concentration = what;
  addLog(room, `🧠 ${publicName(t)} koncentrál: ${what}.`, t.hidden);
}
/** Whether the illusion of Invoke Duplicity distracts the target: it and its cleric are both next to it. */
export const distracts = (t: Token, tgt: Token): boolean => !!t.duplicate && distance(t.duplicate, tgt) <= 1 && distance(t, tgt) <= 1;
/** A turn of the cleric is over: the illusion's minute runs. */
export function duplicateAtTurnEnd(room: Room, t: Token): void {
  if (!t.duplicate) return;
  t.duplicate = { ...t.duplicate, rounds: t.duplicate.rounds - 1 };
  if (t.duplicate.rounds <= 0) endDuplicate(room, t);
}
export function endDuplicate(room: Room, t: Token): void {
  if (!t.duplicate) return;
  const conc = t.duplicate.conc;
  delete t.duplicate;
  addLog(room, `🎭 ${publicName(t)} illúziója szertefoszlik.`, t.hidden);
  if (conc && t.concentration === 'Invoke Duplicity') breakConcentration(room, t, 'az illúzió véget ért');
}
