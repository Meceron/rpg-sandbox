import { sorcerousRestoration } from './capstone5e';
import { rollPortent } from './subclass5e';
import { applyPendingPrepared, type Token, usageKey, featureRecharge, casterKind, chargedItem, chargeKey } from '@rpg/shared';
import { type Room, type Actor, findToken, UserError, addLog, publicName, getCharacterBook, clampInt } from '../room-core';
import { restoreUses, attackRng } from './dnd5e';
import { breakConcentration } from './damage5e';
import { wakeUp, rageEnds } from './dying5e';
import { heroOf, hitDiceOf } from './features5e';
import { shedForm } from './wildshape5e';
import { restExhaustion } from './exhaustion5e';

// ---------- long rest ----------
export function doLongRest(room: Room, actor: Actor, msg: { id: string }): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (b.combat.active && actor.role !== 'dm') throw new UserError('Harc közben nem lehet pihenni.');
  shedForm(t);
  delete t.slotsUsed;
  delete t.tempHp;
  delete t.ward; // an Arcane Ward lasts until a long rest
  delete t.auraSafe; // a monster aura's 24 hours of immunity
  delete t.heroism;
  delete t.riders;
  delete t.burning;
  delete t.smiteReady;
  delete t.bastion;
  for (const o of b.tokens) if (o.bastion?.by === t.id) delete o.bastion;
  delete t.tides;
  delete t.foretold;
  rollPortent(room, t);
  restoreUses(room, t, true);
  breakConcentration(room, t, 'pihenő');
  if (t.kind !== 'pc') restExhaustion(room, t);
  if (t.kind === 'pc') {
    t.hp = t.maxHp;
    wakeUp(room, t);
    // the class features come back, a rage and a die of inspiration are over, and half of the hit dice (at least one) are back;
    // a wand's or a staff's charges come back by its dice (a day's regain), not all of them
    const charges = chargesAfterRest(room, t);
    delete t.featureUsed;
    if (Object.keys(charges).length) t.featureUsed = charges;
    rageEnds(room, t);
    // a level of exhaustion off (a 2014 maximum halved by it comes back), and the hit points to the maximum it leaves
    restExhaustion(room, t);
    t.hp = t.maxHp;
    delete t.inspiration;
    delete t.sneakOn;
    delete t.savageOn;
    // a 2024 Human's Resourceful: its own point with every long rest, apart from the DM's Heroic Inspiration (one of each at most)
    const hero = heroOf(room, t);
    if (hero?.d.features.some((f) => /^resourceful$/i.test(f.name.trim())) && !t.resourceful) {
      t.resourceful = true;
      addLog(room, `✨ ${publicName(t)} Resourceful-pontot kapott (hősi ihlet).`, t.hidden);
    }
    // the prepared spells the player asked for take effect
    const c = t.characterId ? getCharacterBook().get(t.characterId) : undefined;
    if (c && applyPendingPrepared(c)) {
      getCharacterBook().put(c);
      addLog(room, `📖 ${publicName(t)} új varázslatokat készített fel.`, t.hidden);
    }
    if (t.hitDiceUsed) {
      t.hitDiceUsed = hero ? Math.max(0, t.hitDiceUsed - Math.max(1, Math.floor(hero.ctx.level / 2))) : 0;
      if (!t.hitDiceUsed) delete t.hitDiceUsed;
    }
  }
  addLog(room, `🛏 ${publicName(t)} hosszan pihent: a varázshelyek, a képességek és az életerő visszatértek.`, t.hidden);
}
/** The charges a hero's wands and staves still miss after a long rest: each regains its dice (1d6+1 ...), logged. */
function chargesAfterRest(room: Room, t: Token): Record<string, number> {
  const out: Record<string, number> = {};
  const hero = heroOf(room, t);
  for (const e of hero?.c.equipment ?? []) {
    const item = chargedItem(e.name);
    const spent = t.featureUsed?.[chargeKey(e.id)] ?? 0;
    if (!item || !spent) continue;
    const m = /^(\d+)d(\d+)(?:\+(\d+))?$/.exec(item.regain);
    let back = Number(m?.[3] ?? 0);
    for (let i = 0; i < Number(m?.[1] ?? 0); i++) back += 1 + Math.floor(attackRng() * Number(m![2]));
    const left = Math.max(0, spent - back);
    if (left) out[chargeKey(e.id)] = left;
    addLog(room, `🔋 ${e.name}: +${Math.min(back, spent)} töltet (${item.regain}: ${back}) → ${item.max - left}/${item.max}.`, t.hidden);
  }
  return out;
}
// ---------- Heroic Inspiration ----------
/**
 * Heroic Inspiration: the DM gives or takes it ("grant"); its holder spends it ("use": a reroll, the table reads the new die) or hands it to
 * a companion who has none ("give"). kind "resourceful": the 2024 Human's Resourceful point, a second one held apart, the same way.
 */
export function doHeroic(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (t.kind !== 'pc' || t.summon) throw new UserError('Hősi ihletet csak hős kaphat.');
  const name = publicName(t);
  const field = p.kind === 'resourceful' ? 'resourceful' : 'heroicInspiration';
  const whatOf = field === 'resourceful' ? 'Resourceful-pontját' : 'hősi ihletét';
  if (p.op === 'grant') {
    if (actor.role !== 'dm') throw new UserError('Hősi ihletet a DM ad.');
    if (t[field]) delete t[field];
    else t[field] = true;
    addLog(
      room,
      t[field] ? `✨ A DM ${field === 'resourceful' ? 'Resourceful-pontot' : 'hősi ihletet'} adott: ${name}.` : `✨ A DM elvette ${name} ${whatOf}.`,
      t.hidden,
    );
    return;
  }
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!t[field]) throw new UserError(`${t.name} nem rendelkezik ${field === 'resourceful' ? 'Resourceful-ponttal' : 'hősi ihlettel'}.`);
  if (p.op === 'use') {
    delete t[field];
    addLog(room, `✨ ${name} felhasználta a ${whatOf}: egy kockáját újradobhatja.`, t.hidden);
    return;
  }
  if (p.op === 'give') {
    const to = findToken(room, String(p.targetId ?? ''));
    if (to.id === t.id || to.kind !== 'pc' || to.summon || to.dead) throw new UserError('Csak egy másik élő hősnek adhatod át.');
    if (to[field]) throw new UserError(`${to.name} már rendelkezik ${field === 'resourceful' ? 'Resourceful-ponttal' : 'hősi ihlettel'}.`);
    delete t[field];
    to[field] = true;
    addLog(room, `✨ ${name} átadta a ${whatOf}: ${publicName(to)}.`, t.hidden && to.hidden);
    return;
  }
  throw new UserError('Ismeretlen művelet.');
}
// ---------- short rest ----------
/** The payload a hero's own rule actions carry: the token (the player's own, or any for the DM) and its features. */
export function heroForUse(room: Room, actor: Actor, payload: unknown) {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const hero = heroOf(room, t);
  if (!hero) throw new UserError('Ehhez karakterlap kell.');
  return { t, hero, p };
}
/** Hit points back: a hero at 0 who gets above it wakes up. Says how many were really gained. */
export function healToken(room: Room, t: Token, amount: number): number {
  const before = t.hp;
  t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + Math.max(0, amount)));
  if (before === 0 && t.hp > 0) wakeUp(room, t);
  return t.hp - before;
}
/** A short rest: the hero spends hit dice to heal (a die + the Constitution modifier each), the features of a short rest and a warlock's pact slots come back. */
export function doShortRest(room: Room, actor: Actor, payload: unknown): void {
  const { t, hero, p } = heroForUse(room, actor, payload);
  if (room.battle.combat.active && actor.role !== 'dm') throw new UserError('Harc közben nem lehet pihenni.');
  if (t.dead || t.hp <= 0) throw new UserError(`${t.name} most nem pihenhet (eszméletlen vagy halott).`);
  if (t.wild?.own.maxHp !== undefined) throw new UserError('Előbb alakulj vissza: a pihenő a saját életerődre megy.');
  const dice = hitDiceOf(t, hero);
  const want = clampInt(p.dice, 0, dice.max, 0);
  if (want > dice.left) throw new UserError(`Csak ${dice.left} életerő-kockád maradt.`);
  const rolls: number[] = [];
  let healed = 0;
  while (rolls.length < want && t.hp < t.maxHp) {
    const roll = 1 + Math.floor(attackRng() * dice.die);
    rolls.push(roll);
    healed += healToken(room, t, Math.max(0, roll + hero.d.mods.con));
    t.hitDiceUsed = (t.hitDiceUsed ?? 0) + 1;
  }
  const back: string[] = [];
  const done = new Set<string>(); // a pool (Channel Divinity's two effects) comes back once
  for (const rule of hero.rules) {
    const key = usageKey(rule);
    if (done.has(key)) continue;
    done.add(key);
    if (featureRecharge(rule, hero.ctx) === 'short' && t.featureUsed?.[key]) {
      delete t.featureUsed[key];
      if (!back.includes(rule.names[0])) back.push(rule.names[0]);
    } else if (rule.shortRegain && t.featureUsed?.[key]) {
      // the 2024 Channel Divinity: one use back
      t.featureUsed[key] = Math.max(0, t.featureUsed[key] - rule.shortRegain);
      if (!t.featureUsed[key]) delete t.featureUsed[key];
      const label = `${rule.names[0]} (${rule.shortRegain})`;
      if (!back.includes(label)) back.push(label);
    }
  }
  const points = sorcerousRestoration(t, hero);
  if (points) back.push(points);
  if (t.featureUsed && !Object.keys(t.featureUsed).length) delete t.featureUsed;
  const cls = hero.d.cls;
  if (casterKind(cls?.id ?? '', cls?.spellcasting, cls?.caster) === 'pact' && t.slotsUsed) {
    delete t.slotsUsed;
    back.push('paktum-varázshelyek');
  }
  addLog(
    room,
    `☕ ${publicName(t)} rövid pihenőt tart${rolls.length ? `: ${rolls.length} életerő-kocka (d${dice.die} [${rolls.join(', ')}] + ${hero.d.mods.con} / kocka) → +${healed} HP` : ''}${back.length ? `; visszatért: ${back.join(', ')}` : ''}.`,
    t.hidden,
  );
}
