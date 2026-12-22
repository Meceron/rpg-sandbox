import {
  getRuleset,
  type Token,
  rollDamage,
  type SpellDef,
  type DamagePart,
  durationRounds,
  smitePush,
  massiveDamage,
  noDeathSaves,
  damageAtZero,
  tickConditions,
  type ClientMsg,
  rollDeathSave,
} from '@rpg/shared';
import { type Room, publicName, addLog, UserError, type Actor, findToken } from '../room-core';
import { addExhaustion } from './exhaustion5e';
import { attackRng, CANNOT_ACT, featureTextOf } from './dnd5e';
import { treeWithers } from './subclass5e';
import { hurt, afterHurt, breakConcentration, incapacitatedEndsConcentration, saveEdge } from './damage5e';
import { dismissSummons } from './summons5e';
import { saveThen } from './decisions5e';
import { blessDie, saveD20, failedSave, saveBonusOf, repel, immuneTo } from './zones5e';
import { featureUsedOf, heroOf, usesLeft, spendUses } from './features5e';
import { describeParts, CasterInfo } from './spells5e';

// ---------- dying, death saves, timed conditions ----------
export const IMMOBILE = ['paralyzed', 'petrified', 'stunned', 'unconscious'];
export const conditionName = (room: Room, id: string): string => getRuleset(room.rulesetId).conditions.find((c) => c.id === id)?.name ?? id;
/** Searing Smite's flames at the start of the burning creature's turn: the dice and the save (2024), or the save and the dice (2014). */
export function burnAtTurnStart(room: Room, t: Token): void {
  const f = t.burning;
  if (!f || t.dead) return;
  const T = publicName(t);
  const burn = () => {
    const rolled = rollDamage([{ dice: f.dice, flat: 0, type: f.type }], undefined, attackRng);
    const h = hurt(t, rolled.total);
    addLog(room, `🔥 ${T} ég (${f.spell}): ${describeParts(rolled.damage)} → ${t.hp}/${t.maxHp} HP`, t.hidden);
    afterHurt(room, t, h, rolled.total, false);
  };
  const save = () => {
    const blessed = blessDie(t);
    const { d20, note } = saveD20(t, f.ability, false, saveEdge(room, t, f.ability, { magic: true }));
    const total = failedSave(room, t, f.ability, f.dc, d20 + saveBonusOf(room, t, f.ability) + blessed.add);
    const ok = total >= f.dc;
    addLog(room, `   ↳ ${T} ${f.ability.toUpperCase()}-mentője: ${d20}${note} → ${total} (DC ${f.dc}) – ${ok ? 'a láng kialszik' : 'tovább ég'}.`, t.hidden);
    if (ok) delete t.burning;
    return ok;
  };
  if (f.saveFirst) {
    if (!save()) burn();
  } else {
    burn();
    if (t.burning && !t.dead && t.hp > 0) save();
  }
}
/**
 * Pact of the Chain / the Legion: the master of a familiar that attacks in place of one of the master's attacks. It is the master's turn
 * in combat, the master has the pact and an attack of its Attack action left, the familiar has its reaction.
 */
export function forgoMaster(room: Room, fam: Token): Token {
  const b = room.battle;
  const by = fam.summon?.by;
  const master = by ? b.tokens.find((t) => t.id === by) : undefined;
  if (!master) throw new UserError('Ez nem egy hős familiárisa.');
  if (!heroOf(room, master)?.rules.some((r) => r.key === 'familiar-attack'))
    throw new UserError(`${master.name} nem engedheti át a támadását (Pact of the Chain / the Legion kell hozzá).`);
  if (!b.combat.active || b.combat.turnTokenId !== master.id) throw new UserError(`Csak ${master.name} körében, az Attack akciójában.`);
  if (master.actionUsed && !master.attacksLeft) throw new UserError(`${master.name} akciója már elfogyott.`);
  if (master.conditions.some((c) => CANNOT_ACT.includes(c))) throw new UserError(`${master.name} most nem tud cselekedni.`);
  if (fam.reactionUsed) throw new UserError(`${fam.name} reakciója már elfogyott.`);
  return master;
}
/** A smite spell hit: its log line, the concentration it takes, and the save against its condition (Blinding, Wrathful, Staggering Smite ...). */
export function smiteLands(
  room: Room,
  att: Token,
  tgt: Token,
  spell: SpellDef,
  slot: number,
  info: CasterInfo,
  part: DamagePart | null,
  secret: boolean,
  armed = false,
): void {
  const A = publicName(att);
  const T = publicName(tgt);
  addLog(
    room,
    `   ✨ ${spell.name}${slot > spell.level ? ` (${slot}. szintű hellyel)` : ''}: +${part ? `${part.dice}${part.type ? ` ${part.type}` : ''}` : ''} sebzés.`,
    secret,
  );
  if (spell.concentration && !armed) {
    if (att.conditions.includes('concentrating')) breakConcentration(room, att, `új varázslat: ${spell.name}`);
    if (!att.conditions.includes('concentrating')) att.conditions.push('concentrating');
    att.concentration = spell.name;
    addLog(room, `🧠 ${A} koncentrál: ${spell.name}.`, att.hidden);
  }
  // Searing Smite: the flames burn at the start of each of the target's turns until a save puts them out
  if (spell.save && /\bat the start of each of its turns until the spell ends\b/i.test(spell.text ?? '') && !tgt.dead && tgt.hp > 0) {
    const later = /\ball the damage increases\b/i.test(spell.higher ?? '') ? part : (spell.damage?.[1] ?? part);
    const rounds = spell.concentration ? null : durationRounds(spell.duration);
    tgt.burning = {
      spell: spell.name,
      by: att.id,
      dice: later?.dice || '1d6',
      type: later?.type || 'fire',
      ability: spell.save.ability,
      dc: info.saveDc,
      ...(/\bmust make an? \w+ saving throw\. On a failed save, it takes\b/i.test(spell.text ?? '') ? { saveFirst: true } : {}),
      ...(spell.concentration ? { concentration: true } : {}),
      ...(rounds ? { rounds } : {}),
    };
    addLog(
      room,
      `   🔥 ${T} lángra kap: minden köre elején ${tgt.burning.dice} ${tgt.burning.type}, ${spell.save.ability.toUpperCase()}-mentő (DC ${info.saveDc}) oltja el.`,
      secret,
    );
    return;
  }
  // Thunderous Smite: a failed Strength save pushes the target away and knocks it prone
  const push = spell.save ? smitePush(spell) : null;
  if (push && spell.save && !tgt.dead && tgt.hp > 0) {
    const blessed = blessDie(tgt);
    const { d20, note } = saveD20(tgt, spell.save.ability, false, saveEdge(room, tgt, spell.save.ability, { magic: true }));
    const ability = spell.save.ability;
    saveThen(room, tgt, ability, info.saveDc, d20 + saveBonusOf(room, tgt, ability) + blessed.add, (total) => {
      const failed = total < info.saveDc;
      addLog(
        room,
        `   ↳ ${T} ${ability.toUpperCase()}-mentője: ${d20}${note} → ${total} (DC ${info.saveDc}) – ${failed ? (push.prone ? 'ellökik és elesik' : 'ellökik') : 'sikerült'}.`,
        secret,
      );
      if (failed) {
        repel(room, att, tgt, { pushFt: push.ft }, spell.name);
        if (push.prone && !tgt.dead) addCondition(room, tgt, 'prone');
      }
    });
    return;
  }
  const ruleset = getRuleset(room.rulesetId);
  const conditions = (spell.conditions ?? []).filter((c) => ruleset.conditions.some((x) => x.id === c));
  if (!spell.save || !conditions.length || tgt.dead || tgt.hp <= 0) {
    if (spell.save)
      addLog(room, `   ↳ ${T} ${spell.save.ability.toUpperCase()}-mentőt dob a varázslat további hatása ellen (DC ${info.saveDc}); a DM alkalmazza.`, secret);
    return;
  }
  const { d20: roll } = saveD20(tgt, spell.save.ability, false, saveEdge(room, tgt, spell.save.ability, { conditions, magic: true }));
  const blessed = blessDie(tgt);
  const ability = spell.save.ability;
  saveThen(room, tgt, ability, info.saveDc, roll + saveBonusOf(room, tgt, ability) + blessed.add, (total) => {
    const failed = total < info.saveDc;
    if (failed) {
      for (const c of conditions) {
        if (immuneTo(room, tgt, c)) continue;
        addCondition(room, tgt, c);
        if (spell.conditionRounds) (tgt.conditionTurns ??= {})[c] = spell.conditionRounds;
      }
      incapacitatedEndsConcentration(room, tgt);
    }
    const names = conditions.map((c) => ruleset.conditions.find((x) => x.id === c)?.name ?? c).join(', ');
    addLog(room, `   ↳ ${T} ${ability.toUpperCase()}-mentője: ${roll} → ${total} (DC ${info.saveDc}) – ${failed ? names : 'sikerült'}.`, secret);
  });
}
export function addCondition(room: Room, t: Token, id: string): void {
  if (immuneTo(room, t, id)) return;
  if (!t.conditions.includes(id)) t.conditions.push(id);
}
/** A rage is over (ended, run out, fallen, the fight or a rest over): the 2014 Frenzy leaves a level of exhaustion (2014's table). */
export function rageEnds(room: Room, t: Token): void {
  if (t.raging && t.frenzy) addExhaustion(room, t, 'a Frenzy vége', '2014');
  delete t.raging;
  delete t.rageFed;
  delete t.rageOn;
  delete t.frenzy;
  delete t.mindless;
  treeWithers(room, t);
}
/** Relentless Rage: a raging barbarian's Constitution save (DC 10, 5 more for each use until a rest) keeps it up: 2014 1 HP, 2024 twice its level. */
function relentlessRage(room: Room, t: Token): boolean {
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'relentless-rage');
  if (!hero || !rule) return false;
  const dc = 10 + 5 * featureUsedOf(t, rule.key);
  const blessed = blessDie(t);
  const { d20, note } = saveD20(t, 'con');
  const total = d20 + saveBonusOf(room, t, 'con') + blessed.add;
  const ok = total >= dc;
  spendUses(t, rule, 1);
  if (ok) t.hp = Math.min(t.maxHp, /\btwice your barbarian level\b/i.test(featureTextOf(hero, rule.key)) ? 2 * hero.ctx.level : 1);
  addLog(
    room,
    `😡 ${publicName(t)} Relentless Rage: CON-mentő d20 [${d20}]${note}${blessed.note} → ${total} vs DC ${dc} – ${ok ? `talpon marad, ${t.hp} HP-val` : 'elesik'}.`,
    t.hidden,
  );
  return ok;
}
/** The token's HP just ran out: a monster dies; a hero goes down (unconscious, death saves), or dies at once when the overflow is at least their maximum HP. */
export function fallToZero(room: Room, t: Token, overflow: number, endurable = true): void {
  const name = publicName(t);
  if (endurable && t.raging && !massiveDamage(overflow, t.maxHp) && relentlessRage(room, t)) return;
  rageEnds(room, t); // a fallen hero cannot rage on
  if (t.summon) {
    // a summoned thing or creature is not a hero: at 0 HP it is gone
    room.battle.tokens = room.battle.tokens.filter((x) => x.id !== t.id);
    addLog(room, `✨ ${publicName(t)} szertefoszlott.`, t.hidden);
    return;
  }
  if (t.kind === 'npc') {
    killToken(room, t);
    return;
  }
  if (massiveDamage(overflow, t.maxHp)) {
    killToken(room, t, 'a sebzés megölte egy csapásra');
    return;
  }
  // a half-orc's Relentless Endurance: one HP instead of falling (not when the DM set the hit points by hand)
  const hero = endurable ? heroOf(room, t) : null;
  const endure = hero?.rules.find((r) => r.key === 'relentless-endurance');
  if (hero && endure && (usesLeft(t, endure, hero.ctx) ?? 0) > 0) {
    t.hp = 1;
    spendUses(t, endure, 1);
    addLog(room, `🪨 ${name} Kitartása: 0 HP helyett 1 HP-val áll talpon.`, t.hidden);
    return;
  }
  // a paladin's Undying Sentinel (the Ancients): the same, and in 2024 three times the paladin's level back
  const sentinel = hero?.rules.find((r) => r.key === 'undying-sentinel');
  if (hero && sentinel && (usesLeft(t, sentinel, hero.ctx) ?? 0) > 0) {
    const back = /regain/i.test(featureTextOf(hero, 'undying-sentinel')) ? 3 * hero.ctx.level : 0;
    t.hp = Math.min(t.maxHp, 1 + back);
    spendUses(t, sentinel, 1);
    addLog(room, `🌿 ${name}: Undying Sentinel – 0 HP helyett ${t.hp} HP-val áll talpon.`, t.hidden);
    return;
  }
  addCondition(room, t, 'unconscious');
  t.deathSaves = noDeathSaves();
  t.stable = false;
  delete t.deathSaveRound;
  addLog(room, `🩸 ${name} elesett: haldoklik (0 HP). Halálmentők jönnek.`, t.hidden);
}
export function killToken(room: Room, t: Token, why = ''): void {
  t.hp = 0;
  t.dead = true;
  t.stable = false;
  if (t.kind === 'pc') {
    addCondition(room, t, 'unconscious');
    t.deathSaves = { successes: t.deathSaves?.successes ?? 0, failures: 3 };
  }
  addLog(room, `${t.kind === 'pc' ? '☠' : '💀'} ${publicName(t)} ${t.kind === 'pc' ? 'meghalt' : 'elesett'}${why ? ` (${why})` : ''}.`, t.hidden);
  // the dead caster's summons go with it (a familiar, a spirit, Mage Hand ...)
  dismissSummons(room, t.id, () => true);
}
/** Back above 0 HP: the dying state is over (the saves reset, the token is awake). */

export function wakeUp(room: Room, t: Token): void {
  if (!t.dead && !t.deathSaves && !t.stable && !t.conditions.includes('unconscious')) return;
  t.dead = false;
  t.stable = false;
  delete t.deathSaves;
  delete t.deathSaveRound;
  t.conditions = t.conditions.filter((c) => c !== 'unconscious');
  if (t.conditionTurns) {
    delete t.conditionTurns.unconscious;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  addLog(room, `💚 ${publicName(t)} magához tért.`, t.hidden);
}
/** A hit on a hero who is already down: a failed death save (two for a critical hit), massive damage kills. */
export function damageWhileDown(room: Room, t: Token, damage: number, crit: boolean): void {
  if (t.kind !== 'pc' || t.dead) return;
  const r = damageAtZero(t.stable ? noDeathSaves() : (t.deathSaves ?? noDeathSaves()), damage, t.maxHp, crit);
  t.stable = false;
  t.deathSaves = r.saves;
  if (r.dead) killToken(room, t, damage >= t.maxHp ? 'a sebzés megölte egy csapásra' : 'három kudarc');
  else addLog(room, `🩸 ${publicName(t)}: a földön ért sebzés ${crit ? 'két kudarc' : 'kudarc'} (${r.saves.failures}/3).`, t.hidden);
}
/** The turn of a downed hero (not stable, not dead) comes: remind the table of the death save. */
export function announceDying(room: Room, t: Token): void {
  if (t.kind === 'pc' && t.hp <= 0 && !t.dead && !t.stable)
    addLog(room, `🩸 ${publicName(t)} haldoklik: halálmentő! (${t.deathSaves?.successes ?? 0}/3 siker, ${t.deathSaves?.failures ?? 0}/3 kudarc)`, t.hidden);
}
/** One of the token's turns is over: its timed conditions count down and the finished ones end. */
export function tickConditionTimers(room: Room, t: Token): void {
  if (!t.conditionTurns) return;
  const r = tickConditions(t.conditionTurns, t.conditions);
  t.conditions = r.conditions;
  if (Object.keys(r.turns).length) t.conditionTurns = r.turns;
  else delete t.conditionTurns;
  for (const id of r.expired) addLog(room, `⏳ ${publicName(t)}: ${conditionName(room, id)} véget ért.`, t.hidden);
}
export function doDeathSave(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'deathSave' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm') {
    if (t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
  }
  if (t.kind !== 'pc' || t.hp > 0 || t.dead) throw new UserError('Ennek a tokennek nincs halálmentője.');
  if (t.stable) throw new UserError(`${t.name} stabil, nem kell halálmentőt dobnia.`);
  if (b.combat.active && t.deathSaveRound === b.combat.round) throw new UserError('Ebben a körben már dobtál halálmentőt.');
  const given = Number(msg.d20);
  const first = Number.isInteger(given) && given >= 1 && given <= 20 ? given : 1 + Math.floor(attackRng() * 20);
  // Defy Death (2024 Champion's Survivor): advantage, and an 18 or 19 counts as a 20
  const hero = heroOf(room, t);
  const defy = !!hero?.rules.some((r) => r.key === 'survivor') && /defy death/i.test(featureTextOf(hero, 'survivor'));
  const second = defy ? 1 + Math.floor(attackRng() * 20) : 0;
  const best = Math.max(first, second);
  const d20 = defy && best >= 18 ? 20 : best;
  if (defy) addLog(room, `   💪 Defy Death: előny (${first}, ${second})${best >= 18 && best < 20 ? `, a ${best} 20-nak számít` : ''}.`, t.hidden);
  const r = rollDeathSave(t.deathSaves ?? noDeathSaves(), d20);
  const name = publicName(t);
  if (b.combat.active) t.deathSaveRound = b.combat.round;
  t.deathSaves = r.saves;
  let text: string;
  if (r.revived) {
    t.hp = 1;
    text = `természetes 20: feláll 1 HP-val`;
    wakeUp(room, t);
  } else if (r.dead) {
    text = `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} – ${r.saves.failures}/3 kudarc: meghalt`;
    killToken(room, t, 'három kudarc');
  } else if (r.stable) {
    t.stable = true;
    text = `siker – ${r.saves.successes}/3 siker: stabilizálódott`;
    addLog(room, `🩹 ${name} stabilizálódott (0 HP, eszméletlen, de nem hal meg).`, t.hidden);
  } else {
    text =
      r.kind === 'success'
        ? `siker (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)`
        : `${r.kind === 'nat1' ? 'természetes 1: két kudarc' : 'kudarc'} (${r.saves.successes}/3 siker, ${r.saves.failures}/3 kudarc)`;
  }
  addLog(room, `🩸 ${name} halálmentője: d20 [${d20}] – ${text}`, t.hidden);
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Halálmentő: ${name}`,
    text: `d20 [${d20}] – ${text}`,
    total: d20,
    secret: t.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}
