// The D&D 5e engine: attacks, damage and dying, death saves, spells and slots, the economy of a turn (action, bonus action,
// reaction), timed conditions. The room core calls it through the RulesEngine interface (see engine.ts).
import { randomBytes } from 'node:crypto';
import {
  heroAbilities,
  martialDie,
  MANEUVERS,
  superiorityDie,
  sanitizeCharacter,
  deriveStats,
  type ClientMsg,
  type Token,
  getRuleset,
  hexKey,
  distance,
  fogEnabled,
  ATTACK_LIMITS,
  rollDamage,
  spellDamage,
  isSmiteSpell,
  smiteAllowsRanged,
  smiteWaits,
  speedOf,
  acOf,
  riderParts,
  TURN_STATES,
  heroAttacksPerAction,
  handItems,
  warMagicUpTo,
  multiattackPlan,
  attackModifiers,
  characterAttacks,
  checkAttackDice,
  combineMode,
  describeDamage,
  describeToHit,
  type ToHitTerm,
  monsterAttacks,
  monsterShapes,
  formAllows,
  parseMonsterAttack,
  parseDamageExpr,
  parseDice,
  resolveAttack,
  abilityBaseName,
  abilityKey,
  abilityLimit,
  abilitySpent,
  legendaryKey,
  legendaryOf,
  legendaryWindow,
  lairActionsOf,
  lairWindow,
  exhaustionD20,
  exhaustionStates,
  WILD,
  monsterSpellcasting,
  resistancePerDay,
  type AbilityLimit,
  type AbilitySection,
  type LegendaryInfo,
  type LegendaryOption,
  type AttackOption,
  type DamagePart,
  isCreatureType,
  type RollMode,
  type TokenView,
  normalizeFeatureName,
  scaleCompanion,
  scaleSpirit,
  type MonsterDef,
  type SpellDef,
  rageDamage,
  sneakDice,
  type SpellHold,
} from '@rpg/shared';
import { registerEngine, type RulesEngine } from './engine';
import { type Hero, featureViews, heroOf, hitDiceOf, spendUses, usesLeft } from './features5e';
import { formOf, shedForm, syncUnderForm } from './wildshape5e';
import { fxStrike } from '../fx';
import {
  UserError,
  addLog,
  catalogOf,
  clampInt,
  cleanStr,
  feetPerHex,
  findToken,
  getCharacterBook,
  heroCells,
  openCells,
  publicName,
  sightFrom,
  type Actor,
  type Room,
} from '../room-core';
import { CasterInfo, casterInfo, doCast } from './spells5e';
import { allyAuraEdge, aurasAtTurnStart, aurasAtTurnEnd, touchAuras } from './auras5e';
import { coverOf } from './cover5e';
import { protectionLasts, stillProtected, protectionEnds, guardLine } from './guard5e';
import { alacrity, auraNotes } from './heroauras5e';
import { angelMenace, capstonesAtTurnStart, initiativeRegains } from './capstone5e';
import { shieldsOf, hitDraws, preRollAsk, rescuerOf, spoilerOf, type Guard } from './reactions5e';
import { bonusAttack, bonusAttacksOf, hitFollows, hitOptions, hitOptionsOf, subclassAttacks, type Strike } from './strikes5e';
import { beastMark, companionStrike, forgoAttack, isCompanion, trainedStrikes } from './companion5e';
import {
  branchesAtTurnStart,
  destructive,
  distracts,
  duplicateAtTurnEnd,
  endDuplicate,
  burst,
  fatedD20,
  featureEdges,
  inState,
  seenConditions,
  spendEdges,
  unveil,
} from './subclass5e';
import { glowAtTurnEnd, isAway, plantAtTurnStart, surgeAtTurnStart } from './surge5e';
import { doAvert, hasGaze } from './gaze5e';
import { doShape, shapeSettle } from './shape5e';
import { doEscape, grappleSettle } from './grapple5e';
import { doSwallow, swallow, swallowAtTurnEnd, swallowAtTurnStart, swallowFollows, swallowOf, swallowSettle } from './swallow5e';
import { doCover, doSurprise, surpriseAtCombatStart, surpriseAtTurnStart, surpriseAtTurnEnd, surpriseRule } from './tactics5e';
import { doExhaustion, exhaustionAfterSync } from './exhaustion5e';
import {
  attacksPerAction,
  doTurnAction,
  doPassOpportunity,
  doSwitchWeapons,
  reachPenalty,
  warnOpportunity,
  noteStruck,
  clearOpportunities,
  resetEconomy,
  hasWarCaster,
} from './economy5e';
import {
  forgoMaster,
  smiteLands,
  addCondition,
  conditionName,
  fallToZero,
  wakeUp,
  rageEnds,
  doDeathSave,
  IMMOBILE,
  tickConditionTimers,
  announceDying,
  burnAtTurnStart,
} from './dying5e';
import { doLongRest, doShortRest, doHeroic } from './rest5e';
import { doFeature, shedWhereForced } from './classfeatures5e';
import {
  resistanceOf,
  ridersFor,
  blessDie,
  riderLine,
  sizeOf,
  saveBonusOf,
  dropRiders,
  repel,
  saveD20,
  dropZones,
  signed,
  rescueNote,
  slowCellsFor,
  zonesOnEntering,
  zonesAtTurnEnd,
  heroismAtTurnStart,
  zonesAtTurnStart,
  creatureTypeOf,
} from './zones5e';
import { ask, saveThen, doConcentrationSave, doAnswerAsk, doDropConcentration, doMoveMark, declineAsks, concentrationEdge } from './decisions5e';
import {
  hasTrait,
  savageMeleeOnly,
  damageTaken,
  partsOf,
  magicalBlow,
  hurt,
  resistLine,
  afterHurt,
  monsterHitFollows,
  applyManeuver,
  canReact,
  offerOpportunity,
  halt,
  sentinelWatch,
  saveEdge,
  regenAtTurnStart,
  breakConcentration,
  incapacitatedEndsConcentration,
} from './damage5e';

// ---------- attacks ----------

/** Dice for attacks come from the roller's 3D dice; tests (and nothing else) swap the random source. */
export let attackRng: () => number = Math.random;
export const setAttackRng = (f: () => number) => (attackRng = f);

/** The bestiary entry behind a token; a Summon spirit as it was scaled when the spell was cast. */
export function monsterOf(room: Room, t: Token): MonsterDef | undefined {
  const m = catalogOf(room.rulesetId, room.worldId).monsters.find((x) => x.id === t.monsterId);
  if (m && t.summon?.wis !== undefined) return scaleCompanion(m, t.summon.level ?? 1, t.summon.attackBonus ?? 0, t.summon.wis) ?? m;
  return m && t.summon?.level !== undefined ? (scaleSpirit(m, t.summon.level, t.summon.attackBonus ?? 0, t.summon.variant) ?? m) : m;
}

// ---------- a monster's limited abilities and legendary actions ----------

interface LimitedUse {
  key: string;
  limit: AbilityLimit;
  name: string;
}

/** The limit on a monster token's entry (Recharge 5–6, X/Day, after a rest) and the key its uses are counted under; null when it has none. */
export function limitedUse(room: Room, t: Token, section: AbilitySection, index: number): LimitedUse | null {
  if (!t.monsterId) return null;
  const entry = monsterOf(room, t)?.[section]?.[index];
  const limit = entry ? abilityLimit(entry.name) : null;
  return entry && limit ? { key: abilityKey(section, index), limit, name: abilityBaseName(entry.name) } : null;
}

export function checkUsable(t: Token, u: LimitedUse | null): void {
  if (!u || !abilitySpent(u.limit, t.abilityUsed?.[u.key])) return;
  const why = u.limit.kind === 'recharge' ? 'még nem töltődött újra' : u.limit.kind === 'rest' ? 'csak pihenő után jön vissza' : 'a mai használatai elfogytak';
  throw new UserError(`${u.name}: ${why}.`);
}

/** Counts a use of a limited ability; says what is left of it (for the DM's log line). */
export function spendUse(t: Token, u: LimitedUse): string {
  const used = (t.abilityUsed?.[u.key] ?? 0) + 1;
  t.abilityUsed = { ...t.abilityUsed, [u.key]: used };
  if (u.limit.kind === 'recharge') return `${u.name} elhasználva (újratöltés ${u.limit.min}–6 a köre elején)`;
  if (u.limit.kind === 'rest') return `${u.name} elhasználva (pihenő után jön vissza)`;
  return `${u.name}: ${Math.max(0, u.limit.per - used)}/${u.limit.per} maradt mára`;
}

/** The legendary option a monster takes now: there is one, it is not the monster's own turn, the pool has enough left. */
export function legendaryChoice(room: Room, t: Token, index: unknown): { info: LegendaryInfo; option: LegendaryOption } {
  const m = monsterOf(room, t);
  const info = m ? legendaryOf(m, t.inLair) : null;
  const option = info?.options.find((o) => o.index === Number(index));
  if (!info || !option) throw new UserError(`${t.name}: nincs ilyen legendás akciója.`);
  const late = legendaryWindow(room.battle.combat, room.battle.tokens, t);
  if (late) throw new UserError(late);
  const left = info.uses - (t.legendaryUsed ?? 0);
  if (option.cost > left) throw new UserError(`${t.name}: ${left} legendás akciója maradt ebben a körben, a(z) ${option.name} ${option.cost}-be kerül.`);
  return { info, option };
}

export function spendLegendary(room: Room, t: Token, l: { info: LegendaryInfo; option: LegendaryOption }): string {
  t.legendaryUsed = (t.legendaryUsed ?? 0) + l.option.cost;
  if (room.battle.combat.active) t.legendaryAt = legendaryKey(room.battle.combat);
  return `legendás akció: ${l.option.name}${l.option.cost > 1 ? ` (${l.option.cost} akció)` : ''}, ${Math.max(0, l.info.uses - t.legendaryUsed)}/${l.info.uses} maradt`;
}

/** At the start of a monster's turn: its legendary actions come back, and each spent Recharge ability rolls its d6 (the DM sees the roll). */
function rechargeAtTurnStart(room: Room, t: Token): void {
  delete t.legendaryUsed;
  if (!t.monsterId || !t.abilityUsed) return;
  for (const key of Object.keys(t.abilityUsed)) {
    const [section, index] = key.split(':');
    const u = limitedUse(room, t, section as AbilitySection, Number(index));
    if (u?.limit.kind !== 'recharge') continue;
    const roll = 1 + Math.floor(attackRng() * 6);
    const back = roll >= u.limit.min;
    if (back) delete t.abilityUsed[key];
    addLog(room, `🔋 ${t.name}: ${u.name} újratöltés d6 = ${roll} (${u.limit.min}–6 kell) → ${back ? 'újra használható' : 'még nem'}.`, true);
  }
  if (!Object.keys(t.abilityUsed).length) delete t.abilityUsed;
}

/** Rest or the end of a fight: drop the uses that come back with it (a long rest: everything; a short rest and a fight's end: recharges and per-rest uses). */
export function restoreUses(room: Room, t: Token, long: boolean): void {
  delete t.legendaryUsed;
  // the Legendary Resistances are per day: a long rest only
  if (long) {
    delete t.resistUsed;
    delete t.resistArmed;
  }
  if (!t.abilityUsed) return;
  if (long) delete t.abilityUsed;
  else {
    for (const key of Object.keys(t.abilityUsed)) {
      // the daily spells of a Spellcasting block ("spell:fireball") come back with a long rest only
      if (key.startsWith('spell:')) continue;
      const [section, index] = key.split(':');
      if (limitedUse(room, t, section as AbilitySection, Number(index))?.limit.kind !== 'day') delete t.abilityUsed[key];
    }
    if (!Object.keys(t.abilityUsed).length) delete t.abilityUsed;
  }
}

/** The DM's Legendary Resistance controls: arm or put away, the count set by hand, in the lair or not. */
function setResistance(room: Room, t: Token, p: Record<string, unknown>): void {
  const info = resistanceOf(room, t);
  if (!info) throw new UserError(`${t.name}: nincs Legendary Resistance-e.`);
  if (p.inLair !== undefined) {
    if (p.inLair && info.lair) t.inLair = true;
    else delete t.inLair;
  }
  const per = resistancePerDay(info, t.inLair);
  if (p.resistUsed !== undefined) {
    const n = clampInt(p.resistUsed, 0, per, 0);
    if (n) t.resistUsed = n;
    else delete t.resistUsed;
  }
  if (p.resistArmed !== undefined) {
    if (p.resistArmed && (t.resistUsed ?? 0) >= per) throw new UserError(`${t.name}: a mai Legendary Resistance-ei elfogytak.`);
    if (p.resistArmed) t.resistArmed = true;
    else delete t.resistArmed;
  }
  // nothing left: an arming would do nothing
  if ((t.resistUsed ?? 0) >= per) delete t.resistArmed;
}

/** The DM sets a monster's uses by hand: an ability's count (0: ready again) or the legendary actions taken this round. */
function doMonsterUses(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM állíthatja.');
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (!t.monsterId) throw new UserError('Ez nem szörnytoken.');
  if (p.legendaryUsed !== undefined) {
    const n = clampInt(p.legendaryUsed, 0, 9, 0);
    if (n) t.legendaryUsed = n;
    else delete t.legendaryUsed;
    return;
  }
  if (p.aurasOff !== undefined) {
    if (p.aurasOff) t.aurasOff = true;
    else delete t.aurasOff;
    addLog(room, `🔥 ${t.name}: az aurái ${p.aurasOff ? 'kikapcsolva (a DM kezeli)' : 'újra működnek'}.`, true);
    return;
  }
  if (p.lairUsed !== undefined) {
    const name = takeLair(room, t, clampInt(p.lairUsed, 0, 99, 0));
    addLog(room, `🏰 ${publicName(t)} odú-akciója: ${name}.`, t.hidden);
    return;
  }
  // in the lair or not: the lair actions and the lair's legendary numbers follow it, a lair Legendary Resistance too
  if (p.inLair !== undefined && p.resistArmed === undefined && p.resistUsed === undefined) {
    const m = monsterOf(room, t);
    const lairy = !!m && (!!lairActionsOf(m) || !!legendaryOf(m)?.lairUses || !!resistanceOf(room, t)?.lair);
    if (p.inLair && lairy) t.inLair = true;
    else delete t.inLair;
    if (resistanceOf(room, t)) setResistance(room, t, {});
    return;
  }
  if (p.resistArmed !== undefined || p.resistUsed !== undefined || p.inLair !== undefined) {
    setResistance(room, t, p);
    return;
  }
  const ref = /^(actions|bonus|reactions|legendary):(\d{1,3})$/.exec(String(p.key ?? ''));
  const u = ref ? limitedUse(room, t, ref[1] as AbilitySection, Number(ref[2])) : null;
  if (!u) throw new UserError('Ennek a képességnek nincs korlátja.');
  const n = clampInt(p.used, 0, 9, 0);
  if (n) t.abilityUsed = { ...t.abilityUsed, [u.key]: n };
  else if (t.abilityUsed) {
    delete t.abilityUsed[u.key];
    if (!Object.keys(t.abilityUsed).length) delete t.abilityUsed;
  }
  addLog(room, `🔋 ${t.name}: ${u.name} ${n ? 'elhasználtnak jelölve' : 'újra használható'} (DM).`, true);
}

/** What a token can attack with: a bestiary entry's attack actions, a character's weapons; nothing for a plain token (use a hand-typed attack). */
export function attackOptionsFor(room: Room, t: Token): AttackOption[] {
  const cat = catalogOf(room.rulesetId, room.worldId);
  if (t.monsterId || t.wild) {
    // a druid in a beast's shape attacks as the beast does
    const m = t.wild ? formOf(room, t) : monsterOf(room, t);
    if (m) {
      // a shapechanger: only what its present form can use ("Bite (Wolf or Hybrid Form Only)")
      const shapes = t.wild ? null : monsterShapes(m);
      const actions = shapes ? m.actions.map((a) => (formAllows(a.name, shapes, t.form) ? a : { ...a, text: '' })) : m.actions;
      const singles = withSwallow(room, t, trainedStrikes(room, t, radiantToo(room, t, monsterAttacks(actions))));
      const plan = multiattackPlan(actions, singles);
      if (plan.length < 2) return singles;
      // the whole Multiattack as the first choice: one click runs every attack of the action
      const byId = new Map(singles.map((o) => [o.id, o]));
      const label = [...new Set(plan)]
        .map((id) => `${plan.filter((x) => x === id).length > 1 ? `${plan.filter((x) => x === id).length}× ` : ''}${byId.get(id)!.name}`)
        .join(' + ');
      return [{ ...byId.get(plan[0])!, id: 'multi', name: `Többtámadás: ${label}`.slice(0, ATTACK_LIMITS.name), steps: plan }, ...singles];
    }
  }
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) {
      const d = deriveStats(c, cat);
      // in a fight: with what is in hand
      const singles = subclassAttacks(
        room,
        t,
        heroOf(room, t)!,
        shillelagh(t, d.mods.str, characterAttacks(c, d, cat.items, { heldOnly: room.battle.combat.active })),
      );
      const n = heroAttacksPerAction(d.features, c.classId, c.level);
      if (n < 2) return singles;
      // Extra Attack: each weapon also as a whole action
      return [
        ...singles,
        ...singles
          .filter((o) => !o.bonusAction)
          .map((o): AttackOption => ({
            ...o,
            id: `${o.id}*`,
            name: `Extra Attack ×${n}: ${o.name}`.slice(0, ATTACK_LIMITS.name),
            steps: Array(n).fill(o.id),
          })),
      ];
    }
  }
  return [];
}

/** A 2014 Swallow ("makes one bite attack against a target it is grappling; if it hits, the target is swallowed"): the bite once more, swallowing. */
function withSwallow(room: Room, t: Token, options: AttackOption[]): AttackOption[] {
  const sw = t.monsterId ? swallowOf(room, t) : null;
  const bite = sw?.kind === 'attack' ? options.find((o) => o.name.toLowerCase().startsWith(sw.attack!.toLowerCase())) : undefined;
  return bite ? [...options, { ...bite, id: 'swallow', name: `${sw!.name} (${bite.name})`.slice(0, ATTACK_LIMITS.name), swallow: true }] : options;
}

/** The 2024 Circle of the Moon from level 6 (Lunar Radiance): every attack of the form also as Radiant damage. */
function radiantToo(room: Room, t: Token, all: AttackOption[]): AttackOption[] {
  if (!t.wild) return all;
  // the 2014 Moon from level 6 (Primal Strike): the form's attacks are magical
  const options = heroOf(room, t)?.rules.some((r) => r.key === 'primal-strike-2014') ? all.map((o) => ({ ...o, magical: true })) : all;
  if (!t.wild?.moon || t.wild.edition !== '2024' || (heroOf(room, t)?.ctx.level ?? 0) < 6) return options;
  return options.flatMap((o) => [
    o,
    {
      ...o,
      id: `${o.id}r`,
      name: `${o.name} (radiant)`.slice(0, ATTACK_LIMITS.name),
      damage: o.damage.map((p, i) => (i === 0 ? { ...p, type: 'radiant' } : p)),
    },
  ]);
}

/**
 * Shillelagh: a club's or quarterstaff's melee use rolls the spell's die, with the spellcasting modifier when it is higher than Strength
 * (a club and a quarterstaff are no finesse weapons: their option uses Strength).
 */
function shillelagh(t: Token, str: number, options: AttackOption[]): AttackOption[] {
  const r = t.riders?.find((x) => x.weaponDie);
  if (!r) return options;
  const up = Math.max(0, (r.castMod ?? str) - str);
  const die = /^\d/.test(r.weaponDie!) ? r.weaponDie! : `1${r.weaponDie}`;
  return options.flatMap((o) => {
    if (o.source !== 'weapon' || o.reach === null || !/\b(club|quarterstaff|bunkó|furkósbot)\b/i.test(o.name)) return [o];
    const made = (type?: string): AttackOption => ({
      ...o,
      id: type ? `${o.id}f` : o.id,
      name: `${o.name} (${r.spell}${type ? `, ${type}` : ''})`.slice(0, ATTACK_LIMITS.name),
      bonus: o.bonus + up,
      damage: o.damage.map((p, i) => (i === 0 ? { ...p, dice: die, flat: p.flat + up, ...(type ? { type } : {}) } : p)),
      ...(o.abilityMod !== undefined ? { abilityMod: o.abilityMod + up } : {}),
    });
    // 2024: the hit may be Force damage instead of the weapon's own type (a second option)
    return r.force ? [made(), made('force')] : [made()];
  });
}

export const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/** A hostile creature that can act stands next to the token (a ranged attack then goes with disadvantage). */
export function hostileNextTo(room: Room, t: Token): Token | undefined {
  const side = (o: Token) => (o.summon ? (room.battle.tokens.find((m) => m.id === o.summon!.by)?.kind ?? o.kind) : o.kind);
  return room.battle.tokens.find(
    (o) =>
      o.id !== t.id &&
      side(o) !== side(t) &&
      !o.dead &&
      o.hp > 0 &&
      !o.conditions.some((c) => CANNOT_ACT.includes(c)) &&
      distance({ q: o.q, r: o.r }, { q: t.q, r: t.r }) <= 1,
  );
}

/**
 * An attack. `guard`: what the reactions before the roll (Protection ...) were asked and answered: the attack waits for each answer first,
 * and is made again with it.
 */
export function doAttack(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'attack' }>, guard: Guard = { asked: [], dis: [] }): void {
  const b = room.battle;
  const att = findToken(room, msg.attackerId);
  const tgt = findToken(room, msg.targetId);
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  if (tgt.dead) throw new UserError(`${tgt.name} már halott.`);
  for (const x of [att, tgt]) if (isAway(x)) throw new UserError(`${x.name} most nincs itt (${WILD.astral}).`);
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  // in combat an attack is the Attack action (the first one; Multiattack / Extra Attack give more), or a reaction out of turn
  const ownTurn = b.combat.active && b.combat.turnTokenId === att.id;
  // Pact of the Chain / the Legion: the familiar's reaction attack, one of its master's attacks given up for it
  // a Beast Master's beast strikes on a command in its ranger's turn
  const beast = companionStrike(room, att, msg, actor.role === 'dm');
  const master = msg.forgo && !beast ? forgoMaster(room, att) : null;
  const asReaction = b.combat.active && !ownTurn && (!!msg.reaction || !!master) && (msg.legendary === undefined || msg.legendary === null);
  if (actor.role !== 'dm') {
    if (att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== att.id && !msg.reaction && !master && !beast)
      throw new UserError('Nem a te köröd. (Lehetőségi támadásnál jelöld a reakciót.)');
    const stuck = att.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${att.name} most nem tud támadni (${condName(stuck)}).`);
    // what a player cannot see, they cannot target: hidden tokens, and (with fog of war) what is out of sight
    if (tgt.hidden || (fogEnabled(b) && !openCells(room, sightFrom(room, heroCells(room))).has(hexKey(tgt.q, tgt.r))))
      throw new UserError('Nem látod a célpontot.');
  }

  // the economy binds the DM too (issue #36): a reaction once a round, and in the token's own turn one action (the DM gives one back with ↺)
  const paid = asReaction && !!att.opportunity?.some((o) => o.id === tgt.id && o.paid); // the strike back of a reaction already spent
  if (asReaction && att.riders?.some((r) => r.noReact === 'all')) throw new UserError('Most nem használhat reakciót (Open Hand Technique).');
  if (asReaction && att.reactionUsed && !paid) throw new UserError('A reakciód már elhasználtad.');
  // a Cleave or the Light property's extra attack costs no attack of the action (checked below)
  const free = !!msg.cleave || !!msg.offhand || !!msg.horde || !!msg.frenzy || !!msg.crossbow || !!msg.bonusAttack || msg.attackId === 'pole';
  if (ownTurn && !att.attacksLeft && !att.flurry && att.actionUsed && !free) throw new UserError('Az akciód már elhasználtad ebben a körben.');

  // an opportunity attack: the target is struck where it stood when it left the reach
  const offer = asReaction && !master ? att.opportunity?.find((o) => o.id === tgt.id) : undefined;
  const tgtAt = offer ? { q: offer.q, r: offer.r } : { q: tgt.q, r: tgt.r };

  // the attack: one of the token's own, or a hand-typed one
  let opt: AttackOption;
  let legend: ReturnType<typeof legendaryChoice> | null = null;
  if (msg.custom) {
    const c = msg.custom;
    const damage = parseDamageExpr(String(c.damage ?? ''), String(c.type ?? ''));
    if (!damage) throw new UserError('Érvénytelen sebzés (pl. 1d8+3).');
    const bonus = clampInt(c.bonus, -ATTACK_LIMITS.bonus, ATTACK_LIMITS.bonus, 0);
    opt = {
      id: 'custom',
      name: cleanStr(c.name, ATTACK_LIMITS.name, 'Támadás'),
      bonus,
      damage: [damage],
      reach: clampInt(c.rangeFt, 5, 600, 5),
      range: null,
      source: 'custom',
    };
  } else if (msg.legendary !== undefined && msg.legendary !== null) {
    // a legendary action: its own attack ("Tail Swipe. Melee Attack Roll ..."), or the action's it names ("makes one Rend attack")
    legend = legendaryChoice(room, att, msg.legendary);
    const own = legend.option.ownAttack ? parseMonsterAttack(monsterOf(room, att)!.legendary[legend.option.index], legend.option.index) : null;
    const named = legend.option.attack ? monsterAttacks(monsterOf(room, att)!.actions).find((o) => o.name === legend!.option.attack) : undefined;
    const found = own ? { ...own, id: `L${legend.option.index}` } : named;
    if (!found) throw new UserError(`A(z) ${legend.option.name} nem támadás: a szörnyképességek panelen használd.`);
    opt = found;
  } else {
    const found = attackOptionsFor(room, att).find((o) => o.id === msg.attackId);
    if (!found) throw new UserError('Ennek a tokennek nincs ilyen támadása.');
    opt = found;
  }
  // swallowed: only the monster it is in can be attacked; the Swallow's bite goes at a creature the monster grapples
  if (att.swallowedBy && tgt.id !== att.swallowedBy.by) throw new UserError('Elnyelve csak az elnyelőt támadhatod (belülről).');
  if (opt.swallow && !(tgt.grappledBy ? tgt.grappledBy.by === att.id : tgt.conditions.includes('grappled')))
    throw new UserError(`A(z) ${opt.name} csak egy általa megragadott lényre megy.`);
  // an action with a limit (Recharge, X/Day): it must be ready
  const limited = !msg.custom && /^m\d+$/.test(opt.id) ? limitedUse(room, att, 'actions', Number(opt.id.slice(1))) : null;
  checkUsable(att, limited);

  // reach: melee within the reach, else the ranged use (disadvantage beyond its normal range)
  const ft = distance({ q: att.q, r: att.r }, tgtAt) * feetPerHex(room);
  if (offer && opt.reach === null) throw new UserError('A lehetőségi támadás közelharci támadás.');
  let melee = false;
  let farShot = false;
  if (opt.reach !== null && ft <= Math.max(opt.reach, feetPerHex(room)))
    melee = true; // at least the next hex, also on a map of 10 ft hexes
  else if (opt.range && ft <= opt.range[1]) farShot = ft > opt.range[0];
  else throw new UserError(`Túl messze van (${ft} láb, a támadás ${opt.range ? `max ${opt.range[1]}` : `hatótávja ${opt.reach ?? 0}`} láb).`);
  // the class features and feats that shape this attack
  const hero = msg.custom ? null : heroOf(room, att);
  const heroHas = (key: string) => !!hero?.rules.some((r) => r.key === key);
  // Sharpshooter: a shot at long range has no disadvantage
  const sharpshooter = farShot && opt.source === 'weapon' && (heroHas('sharpshooter') || heroHas('sharpshooter-power'));
  if (sharpshooter) farShot = false;
  // cover between the attacker and the target: +2 / +5 AC, total cover cannot be attacked (Sharpshooter's ranged weapon shots ignore the
  // half and the three-quarters one)
  const sharpCover = !melee && opt.source === 'weapon' && (heroHas('sharpshooter') || heroHas('sharpshooter-power'));
  const cover = coverOf(room, att, tgt, [att.id], sharpCover, tgtAt);
  if (cover.mark === 'total') throw new UserError(`${publicName(tgt)} teljes fedezékben van: nem támadható.`);
  // the turn an once-a-turn thing is counted by (none out of combat)
  const turnKey = b.combat.active ? `${b.combat.round}:${b.combat.turnTokenId}` : null;
  // Polearm Master: the strike with the butt end is the bonus action after the Attack action
  if (opt.bonusAction && b.combat.active && !legend) {
    if (asReaction) throw new UserError('A nyél végével bónusz cselekvésként ütsz, nem reakcióval.');
    if (!ownTurn) throw new UserError('A nyél végével a saját körödben üthetsz.');
    if (!att.actionUsed) throw new UserError('Előbb támadj az Attack akcióval a rúdfegyverrel.');
    if (att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
  }
  if ([msg.cleave, msg.offhand, msg.horde, msg.frenzy, msg.crossbow, msg.bonusAttack].filter(Boolean).length > 1)
    throw new UserError('Egy támadás csak egyféle plusz támadás lehet (Cleave, könnyű fegyver, Horde Breaker, Frenzy, Crossbow Expert).');
  // Crossbow Expert: the loading property does not bind; (2014) a bonus-action shot with a hand crossbow after the Attack action
  const crossbowExpert = heroHas('crossbow-expert') || heroHas('crossbow-expert-2014');
  if (msg.crossbow) {
    if (!heroHas('crossbow-expert-2014')) throw new UserError('Ehhez a 2014-es Crossbow Expert kell.');
    if (opt.source !== 'weapon' || opt.crossbow !== 'hand') throw new UserError('A bónusz lövés a kézi számszeríjjal (hand crossbow) jár.');
    if (b.combat.active) {
      if (!ownTurn) throw new UserError('A bónusz lövés a saját körödben jár.');
      if (!att.actionUsed || att.attackedOn !== turnKey) throw new UserError('Előbb támadj az Attack akcióval.');
      if (att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    }
  }
  // a subclass's bonus-action attack (War Priest, War Magic, Battle Magic ...)
  const extraAttack = msg.bonusAttack ? bonusAttack(room, att, hero, String(msg.bonusAttack), opt) : null;
  if (extraAttack) opt = extraAttack.opt;
  // the loading property: one shot with such a weapon per action (the other attacks of the Attack action go with something else)
  const inAction = ownTurn && !free && !legend && !opt.bonusAction && !(opt.source === 'unarmed' && att.flurry);
  if (opt.loading && !crossbowExpert && inAction && att.loaded && att.attacksLeft)
    throw new UserError(`${opt.name}: Loading – egy akcióval csak egyszer lőhetsz vele (a többi támadás mással megy).`);
  // an attack with Strength: a melee or thrown weapon, a fist (a finesse weapon goes with the better of Strength and Dexterity)
  const strAttack = !!hero && (opt.source === 'weapon' || opt.source === 'unarmed') && !opt.rangedWeapon && !(opt.finesse && hero.d.mods.dex > hero.d.mods.str);
  // Reckless Attack: chosen with the first attack of the turn; this turn's Strength attacks go with advantage (2014: melee weapon ones)
  if (msg.reckless && !att.reckless) {
    if (!heroHas('reckless-attack')) throw new UserError('Ehhez nincs Vakmerő támadásod (Reckless Attack).');
    if (b.combat.active && !ownTurn) throw new UserError('Vakmerően a saját körödben támadhatsz.');
    if (turnKey && att.attackedOn === turnKey) throw new UserError('Vakmerően a kör első támadásától kezdve támadhatsz.');
  }
  // (2014: during this turn; 2024: until the start of the next turn, so a reaction attack too)
  const reckless14 = !!hero && heroHas('reckless-attack') && /melee weapon attack rolls/i.test(featureTextOf(hero, 'reckless-attack'));
  const recklessNow = !!hero && heroHas('reckless-attack') && (!!msg.reckless || (!!att.reckless && (ownTurn || !reckless14)));
  const recklessAdv = recklessNow && strAttack && (!reckless14 || (melee && opt.source === 'weapon'));
  // the 2014 Frenzy: a melee weapon attack as a bonus action, in the rage's turns after the first
  if (msg.frenzy) {
    if (!heroHas('frenzy-2014') || !att.frenzy || !att.raging) throw new UserError('Most nincs Frenzy-támadásod (dühöngés közben, Frenzy-vel jár).');
    if (b.combat.active) {
      if (!ownTurn) throw new UserError('A Frenzy-támadás a saját körödben jár.');
      if (att.rageOn === turnKey) throw new UserError('A Frenzy-támadás a dühöngés kezdete utáni körökben jár.');
      if (att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    }
    if (!melee || opt.source !== 'weapon') throw new UserError('A Frenzy-támadás közelharci fegyveres támadás.');
  }
  // Horde Breaker: once a turn, after a weapon attack, one more with the same weapon at another creature next to the first target
  if (msg.horde) {
    const h = att.horde;
    if (!heroHas('horde-breaker') || !h || h.turn !== turnKey)
      throw new UserError('Most nincs Horde Breaker-támadásod (egy fegyveres támadás után jár, ugyanabban a körben).');
    if (opt.id !== h.attackId) throw new UserError('A Horde Breaker ugyanazzal a fegyverrel támad.');
    const first = b.tokens.find((o) => o.id === h.from);
    if (tgt.id === h.from || !first || distance({ q: first.q, r: first.r }, { q: tgt.q, r: tgt.r }) > 1)
      throw new UserError('A Horde Breaker célpontja egy másik lény, amely az első célpont mellett (5 lábon belül) áll.');
    if (att.attackedIds?.turn === turnKey && att.attackedIds.ids.includes(tgt.id)) throw new UserError('Erre a lényre ebben a körben már támadtál.');
  }
  if (msg.cleave && msg.offhand) throw new UserError('Egy támadás vagy Cleave, vagy a könnyű fegyver plusz támadása.');
  // Cleave (weapon mastery): after a hit, one more melee attack with the same weapon at a creature next to the first, without the
  // ability modifier on its damage (a negative one stays)
  if (msg.cleave) {
    const c = att.cleave;
    if (!c || c.turn !== turnKey) throw new UserError('Most nincs Cleave-támadásod (egy Cleave-fegyveres találat után jár, ugyanabban a körben).');
    if (opt.id !== c.attackId) throw new UserError('A Cleave ugyanazzal a fegyverrel támad.');
    if (tgt.id === c.from) throw new UserError('A Cleave második célpontja egy másik lény.');
    const first = b.tokens.find((o) => o.id === c.from);
    if (!first || distance({ q: first.q, r: first.r }, { q: tgt.q, r: tgt.r }) > 1)
      throw new UserError('A Cleave második célpontjának az első mellett kell állnia (5 láb).');
    if (!melee) throw new UserError('A Cleave közelharci támadás: a második célpont legyen a hatókörödben.');
    opt = withoutAbilityMod(opt);
  }
  // the extra attack of the Light property: with the other Light weapon after an Attack action with a Light one; a bonus action, or part
  // of the Attack action with Nick (once a turn); no ability modifier on the damage unless Two-Weapon Fighting (a negative one stays)
  let nick = false;
  if (msg.offhand) {
    if (!hero || opt.source !== 'weapon' || !opt.light) throw new UserError('A plusz támadás egy könnyű (Light) fegyverrel jár.');
    if (b.combat.active) {
      if (!ownTurn) throw new UserError('A könnyű fegyver plusz támadása a saját körödben jár.');
      if (att.lightOn?.turn !== turnKey) throw new UserError('Előbb támadj az Attack akcióval egy könnyű fegyverrel.');
      if (att.lightOn.equipmentId === opt.equipmentId) throw new UserError('A plusz támadás a másik könnyű fegyvereddel jár.');
      if (att.offhandOn === turnKey) throw new UserError('A könnyű fegyver plusz támadását ebben a körben már megtetted.');
      nick = (opt.mastery ?? '').toLowerCase() === 'nick';
      if (!nick && att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    }
    const dualCrossbow = heroHas('crossbow-expert') && !!opt.crossbow; // 2024 Crossbow Expert: Dual Wielding
    if (!hero.d.features.some((f) => /^two-weapon fighting$/i.test(f.name.trim())) && !dualCrossbow) opt = withoutAbilityMod(opt);
  }
  // a Battle Master's maneuver: a superiority die on this attack (checked now, spent when it is used)
  // (Riposte: the reaction offered by a melee miss carries it by itself)
  const maneuverKey = msg.maneuver || (offer?.riposte ? 'riposte' : '');
  const maneuver = maneuverKey ? MANEUVERS.find((m) => m.key === maneuverKey) : undefined;
  if (maneuverKey && !maneuver) throw new UserError('Ismeretlen manőver.');
  if (maneuver?.reaction && !offer?.riposte) throw new UserError('A Riposte reakció: akkor jár, ha egy lény közelharcban mellé üt.');
  if (maneuver?.reaction && !melee) throw new UserError('A Riposte közelharci támadás.');
  const supRule = maneuver ? hero?.rules.find((r) => r.key === 'superiority') : undefined;
  const supDie = supRule ? superiorityDie(hero!.ctx.level) : 0;
  if (maneuver) {
    if (!supRule) throw new UserError('Ehhez nincsenek fölénykockáid (Battle Master).');
    if (opt.source !== 'weapon' && opt.source !== 'unarmed') throw new UserError('A manőver fegyveres (vagy pusztakezes) támadásra jár.');
    if ((usesLeft(att, supRule, hero!.ctx) ?? 1) <= 0) throw new UserError('Elfogytak a fölénykockáid (rövid pihenőig).');
    if (maneuver.when === 'bonus' && b.combat.active && att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad (a csel az).');
  }

  const mods = attackModifiers(
    [...seenConditions(room, tgt, att), ...(att.helpedBy ? ['helped'] : []), ...exhaustionStates(att.exhaustion)],
    [...seenConditions(room, att, tgt, true), ...(tgt.dodging ? ['dodging'] : [])],
    ft <= feetPerHex(room) ? Math.min(ft, 5) : ft,
    melee,
  ); // next door counts as 5 ft whatever the hex size
  // a ranged attack with a hostile creature next to the attacker (one that can act) goes with disadvantage (Crossbow Expert: not)
  if (!melee && !crossbowExpert && hostileNextTo(room, att)) mods.dis.push('közeli ellenség');
  // weapon mastery left on the tokens by an earlier hit
  if (att.vexes === tgt.id) mods.adv.push('vex');
  // a feint (Battle Master), a Vow of Enmity on this target, a Distracting Strike of another creature
  if (maneuver?.when === 'bonus') mods.adv.push('Feinting Attack');
  if (att.vow?.targetId === tgt.id) mods.adv.push('Vow of Enmity');
  if (tgt.distracted && tgt.distracted !== att.id) mods.adv.push('Distracting Strike');
  // Pack Tactics: an ally of the monster (not incapacitated) next to the target
  if (opt.source === 'monster' && hasTrait(room, att, /^pack tactics\b/i)) {
    const packMate = b.tokens.some(
      (o) =>
        o.id !== att.id &&
        o.id !== tgt.id &&
        o.kind === att.kind &&
        !o.dead &&
        o.hp > 0 &&
        !o.conditions.some((c) => CANNOT_ACT.includes(c)) &&
        distance({ q: o.q, r: o.r }, { q: tgt.q, r: tgt.r }) <= 1,
    );
    if (packMate) mods.adv.push('Pack Tactics');
  }
  // the Wolf of a raging barbarian (Totem Warrior 2014: melee; Wild Heart 2024: any attack): its allies attack an enemy next to it with advantage
  if (att.kind !== tgt.kind && !tgt.dead) {
    const wolf = b.tokens.find(
      (o) =>
        o.id !== att.id &&
        o.kind === att.kind &&
        o.raging &&
        !o.dead &&
        distance({ q: o.q, r: o.r }, { q: tgt.q, r: tgt.r }) <= 1 &&
        heroOf(room, o)?.d.features.some((f) => /^(?:totem: wolf|wolf)$/i.test(f.name.trim()) && (melee || f.name.trim().toLowerCase() === 'wolf')),
    );
    if (wolf) mods.adv.push(`Wolf (${publicName(wolf)})`);
  }
  // the Eagle totem (2014): opportunity attacks at a raging barbarian go with disadvantage
  if (offer && !offer.react && tgt.raging && tgt.kind === 'pc' && heroOf(room, tgt)?.d.features.some((f) => /^totem: eagle$/i.test(f.name.trim())))
    mods.dis.push('Eagle Totem');
  // Assassinate: a creature that has not had a turn in this fight yet is attacked with advantage (2024: in the first round)
  const assassin = !!hero && heroHas('assassinate');
  const assassin24 = assassin && /\binitiative\b/i.test(featureTextOf(hero!, 'assassinate'));
  if (assassin && b.combat.active && !tgt.hadTurn && (!assassin24 || b.combat.round === 1)) mods.adv.push('Assassinate');
  // Assassinate (2014): a hit on a surprised creature is a critical hit
  const assassinCrit = assassin && !assassin24 && !!tgt.surprised && b.combat.active;
  if (assassinCrit) mods.autoCrit = true;
  if (att.sapped) mods.dis.push('sap');
  // Protection (asked before the roll, below): the protector's raised shield; 2024: a shield still up since an earlier attack
  const shieldUp = guard.protector ? b.tokens.find((o) => o.id === guard.protector) : undefined;
  if (shieldUp || stillProtected(room, tgt)) mods.dis.push('Protection');
  mods.dis.push(...guard.dis);
  // a teleport just made (Shadow Step): the next attack of the turn
  const edged = att.edge && att.edge.turn === (turnKey ?? '') && (melee || !att.edge.melee) ? att.edge : undefined;
  if (edged) mods.adv.push(edged.name);
  if (distracts(att, tgt)) mods.adv.push('Invoke Duplicity');
  featureEdges(att, tgt, mods);
  // an ally's aura (Aura of Authority)
  for (const name of allyAuraEdge(room, att, 'attack')) mods.adv.push(name);
  // averted eyes: the gazer is not seen
  if (att.averting && !att.surprised && hasGaze(room, tgt)) mods.dis.push('elfordított tekintet');
  if (tgt.averting && !tgt.surprised && hasGaze(room, att)) mods.adv.push('elfordított tekintet');
  // Reckless Attack: the barbarian's Strength attacks, and every attack at a reckless barbarian, go with advantage
  if (recklessAdv) mods.adv.push('Reckless Attack');
  if (tgt.reckless) mods.adv.push('Reckless Attack (célpont)');
  // the Hunter's Defensive Tactics: Escape the Horde (an opportunity attack at the hunter), Multiattack Defense (a creature that hit it)
  const tgtHero = tgt.kind === 'pc' ? heroOf(room, tgt) : null;
  const tgtHas = (key: string) => !!tgtHero?.rules.some((r) => r.key === key);
  if (offer && !offer.react && tgtHas('escape-the-horde')) mods.dis.push('Escape the Horde');
  if (offer && !offer.react && tgtHas('speedy')) mods.dis.push('Speedy');
  const mdef = tgt.mdef && tgt.mdef.by === att.id && tgt.mdef.turn === turnKey && tgtHas('multiattack-defense');
  const mdef24 = mdef && tgtHero!.d.features.some((f) => /^defensive tactics$/i.test(f.name.trim()) && /\bMultiattack Defense\b/i.test(f.text ?? ''));
  if (mdef24) mods.dis.push('Multiattack Defense');
  const acPlus = (mdef && !mdef24 ? 4 : 0) + cover.bonus; // the 2014 one: +4 AC against the creature for the rest of the turn; the cover
  // armor the hero is not trained with: disadvantage on every attack roll with Strength or Dexterity (a weapon, a fist)
  if (hero?.d.untrainedArmor && !att.wild && (opt.source === 'weapon' || opt.source === 'unarmed')) mods.dis.push('páncél jártasság nélkül');
  // no advantage against it, whatever gave it: the Trance of Order, the Elusive rogue that can act
  if (inState(tgt, 'Trance of Order') || (tgtHas('elusive') && !tgt.conditions.some((c) => CANNOT_ACT.includes(c)))) mods.adv = [];
  const why = (ids: string[]) => ids.map(condName);
  const dis = [...why(mods.dis), ...(farShot ? ['nagy távolság'] : [])];
  const adv = why(mods.adv);
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';
  const mode = guard.even ? 'normal' : combineMode({ ...mods, dis: farShot ? [...mods.dis, 'far'] : mods.dis }, manual);

  // the roller's dice are used when they fit this attack (the right number of dice); values out of range are refused
  const wantD20 = mode === 'normal' ? 1 : 2;
  const d20In = Array.isArray(msg.d20) && msg.d20.length === wantD20 ? msg.d20 : undefined;
  const fits =
    Array.isArray(msg.dmg) &&
    msg.dmg.length === opt.damage.length &&
    opt.damage.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  let dice: { d20?: number[]; dmg?: number[][] };
  try {
    dice = checkAttackDice({ mode, damage: opt.damage, d20: d20In, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  const fist = opt.source === 'unarmed' && !!att.flurry; // a strike of the Flurry of Blows: no action
  if (ownTurn && !att.attacksLeft && !fist && att.actionUsed && !free) throw new UserError('Az akciód már elhasználtad ebben a körben.');
  // Divine Smite: a spell slot on a melee weapon hit (checked now, spent only if the attack hits)
  let smite = 0;
  if (msg.smite !== undefined && msg.smite !== null) {
    smite = clampInt(msg.smite, 0, 9, 0);
    if (smite) {
      if (!hero?.rules.some((r) => r.key === 'divine-smite')) throw new UserError('Ehhez nincs Isteni sújtásod.');
      if (!melee || opt.source !== 'weapon') throw new UserError('Az Isteni sújtás közelharci fegyveres találatra jár.');
      const slots = maxSlotsOf(room, att) ?? [];
      if ((slots[smite - 1] ?? 0) - (att.slotsUsed?.[smite - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${smite}. szintű varázshelyed.`);
    }
  }
  // Great Weapon Master / Sharpshooter (2014): -5 to hit for +10 damage, with a heavy melee weapon / a ranged weapon
  let power: 'Great Weapon Master' | 'Sharpshooter' | null = null;
  if (msg.power) {
    if (heroHas('gwm-power') && opt.source === 'weapon' && melee && opt.heavy) power = 'Great Weapon Master';
    else if (heroHas('sharpshooter-power') && opt.source === 'weapon' && !melee && opt.rangedWeapon) power = 'Sharpshooter';
    else
      throw new UserError(
        heroHas('gwm-power') || heroHas('sharpshooter-power')
          ? 'A −5 / +10 nehéz közelharci fegyverrel (Great Weapon Master) vagy távolsági fegyverrel (Sharpshooter) jár.'
          : 'Ehhez nincs Great Weapon Master vagy Sharpshooter (2014) feated.',
      );
  }
  // a smite spell (Searing Smite, Shining Smite ...): cast with this hit; the slot and the bonus action go only if it hits
  let smiteSpell: SpellDef | null = null;
  let smiteSlot = 0;
  let smiteInfo: CasterInfo | null = null;
  if (msg.smiteSpell) {
    if (smite) throw new UserError('Egy találatra egy sújtás: az Isteni sújtás vagy a varázslat.');
    const sp = catalogOf(room.rulesetId, room.worldId).spells.find((s) => s.id === String(msg.smiteSpell));
    if (!sp || !isSmiteSpell(sp)) throw new UserError('Ez nem sújtó varázslat.');
    if (smiteWaits(sp)) throw new UserError(`A(z) ${sp.name} előbb elmondandó (bónusz cselekvés): a következő találatod viszi.`);
    const info = casterInfo(room, att);
    if (actor.role !== 'dm' && !info.known?.has(sp.id)) throw new UserError(`A(z) ${sp.name} nincs előkészítve.`);
    if (opt.source !== 'weapon' && opt.source !== 'unarmed') throw new UserError(`A(z) ${sp.name} fegyveres (vagy pusztakezes) találatra jár.`);
    if (!melee && !smiteAllowsRanged(sp)) throw new UserError(`A(z) ${sp.name} közelharci találatra jár.`);
    smiteSlot = clampInt(msg.smiteSlot ?? sp.level, sp.level, 9, sp.level);
    if (info.kind === 'pc' && (info.slots[smiteSlot - 1] ?? 0) - (att.slotsUsed?.[smiteSlot - 1] ?? 0) <= 0)
      throw new UserError(`Nincs szabad ${smiteSlot}. szintű varázshelyed.`);
    if (b.combat.active && att.bonusUsed && (actor.role !== 'dm' || ownTurn)) throw new UserError('A bónusz cselekvésedet már elhasználtad (a sújtás az).');
    smiteSpell = sp;
    smiteInfo = info;
  }
  // a 2014 smite cast earlier: this weapon hit carries it (its slot and bonus action are already spent)
  let armed = false;
  const ready = !smiteSpell && att.smiteReady ? catalogOf(room.rulesetId, room.worldId).spells.find((s) => s.id === att.smiteReady!.spellId) : undefined;
  if (ready && opt.source === 'weapon' && (melee || smiteAllowsRanged(ready))) {
    smiteSpell = ready;
    smiteSlot = att.smiteReady!.slot;
    smiteInfo = casterInfo(room, att);
    armed = true;
  }
  // what the attacker asked the hit to bring (checked now, paid when it hits)
  const strike: Strike = { att, tgt, hero, opt, melee, ft, ownTurn: ownTurn || !b.combat.active, flurry: fist, secret: att.hidden || tgt.hidden };
  const extras = hitOptions(room, strike, msg.onHit);
  // Protection: a companion of the target next to it may raise its shield (its reaction) before the roll: the attack waits for the answer
  const pre = preRollAsk(room, att, tgt, guard, { mode, dis: dis.length > 0 }, opt.name);
  if (pre) {
    ask(room, pre.t, pre.kind, pre.text, (use) => {
      const next: Guard = { ...guard, asked: [...guard.asked, pre.key], dis: [...guard.dis] };
      if (use && canReact(pre.t)) pre.use(next);
      try {
        doAttack(room, actor, msg, next);
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        addLog(room, `⚠ ${publicName(att)} támadása elmaradt: ${e.message}`, att.hidden);
      }
    });
    return;
  }
  if (shieldUp) {
    shieldUp.reactionUsed = true;
    if (protectionLasts(room, shieldUp)) tgt.protectedBy = shieldUp.id;
    addLog(room, guardLine(shieldUp, `Protection (reakció) – a pajzsával védi ${publicName(tgt)} lényt, a támadás hátránnyal megy.`), att.hidden || tgt.hidden);
  }
  // the turn's economy is spent now that the attack is certain to happen
  if (att.veil !== 'Psychic Veil') unveil(room, att);
  if (edged) delete att.edge;
  spendEdges(att, tgt);
  dice = { ...dice, d20: fatedD20(att, mode, dice.d20) };
  if (opt.id === 'psyblade' && turnKey && ownTurn && !free) att.bladeOn = turnKey;
  if (att.helpedBy) delete att.helpedBy; // the Help is used up by this attack
  if (att.vexes === tgt.id) delete att.vexes;
  delete att.sapped;
  if (tgt.distracted && tgt.distracted !== att.id) delete tgt.distracted; // used by this attack
  if (maneuver?.when === 'bonus') {
    spendUses(att, supRule!, 1);
    if (b.combat.active) att.bonusUsed = true;
  }
  if (legend) addLog(room, `👑 ${publicName(att)}: ${spendLegendary(room, att, legend)}.`, att.hidden);
  else if (msg.cleave) {
    delete att.cleave;
    if (turnKey) att.cleaveOn = turnKey;
  } else if (msg.horde) {
    delete att.horde;
    if (turnKey) att.hordeOn = turnKey;
  } else if (extraAttack) {
    if (b.combat.active) att.bonusUsed = true;
    extraAttack.spend();
    addLog(room, `➕ ${publicName(att)}: ${extraAttack.name}, bónusz támadás.`, att.hidden);
  } else if (msg.frenzy || msg.crossbow) {
    if (b.combat.active) att.bonusUsed = true;
  } else if (opt.bonusAction) {
    if (b.combat.active) att.bonusUsed = true;
  } else if (msg.offhand) {
    if (turnKey) att.offhandOn = turnKey;
    if (b.combat.active && !nick) att.bonusUsed = true;
  } else if (ownTurn) {
    if (opt.source === 'weapon' && opt.light && opt.equipmentId && turnKey) att.lightOn = { turn: turnKey, equipmentId: opt.equipmentId };
    if (fist) {
      att.flurry! -= 1;
      if (att.flurry! <= 0) delete att.flurry;
    } else if (att.attacksLeft) {
      att.attacksLeft -= 1;
      if (att.attacksLeft <= 0) delete att.attacksLeft;
    } else {
      att.actionUsed = true;
      delete att.loaded; // a new Attack action: a loading weapon may shoot again
      const more = attacksPerAction(room, att) - 1;
      if (more > 0) att.attacksLeft = more;
    }
    if (opt.loading && inAction) att.loaded = true;
  } else if (asReaction) att.reactionUsed = true;
  beast?.pay();
  if (master) {
    // one attack of the master's Attack action goes (its first one starts the action)
    forgoAttack(room, master);
    addLog(room, `🜏 ${publicName(master)} egy támadása helyett ${publicName(att)} támad (reakció).`, master.hidden || att.hidden);
  }
  if (limited) addLog(room, `🔋 ${att.name}: ${spendUse(att, limited)}.`, true);
  if (msg.reckless && !att.reckless && b.combat.active) {
    att.reckless = true;
    addLog(room, `😤 ${publicName(att)} vakmerően támad: ebben a körben előnnyel, de a következő köréig ellene is előnnyel támadnak.`, att.hidden);
  }
  if (turnKey && ownTurn) {
    att.attackedOn = turnKey;
    att.attackedIds = { turn: turnKey, ids: [...(att.attackedIds?.turn === turnKey ? att.attackedIds.ids : []), tgt.id] };
    if (melee) noteStruck(room, att, tgt);
  }
  if (offer) att.opportunity = att.opportunity!.filter((o) => o !== offer); // taken
  if (att.opportunity && !att.opportunity.length) delete att.opportunity;

  // Rage adds melee damage, Sneak Attack and Divine Smite add dice (they only join the roll of a hit)
  let damage = opt.damage;
  const kind0 = opt.damage[0]?.type ?? '';
  if (hero && att.raging && melee && (opt.source === 'weapon' || opt.source === 'unarmed'))
    damage = [...damage, { dice: '', flat: rageDamage(hero.ctx.level), type: kind0 }];
  const sneakKey = b.combat.active ? `${b.combat.round}:${b.combat.turnTokenId}` : null;
  if (power) damage = [...damage, { dice: '', flat: 10, type: kind0 }];
  // Colossus Slayer: once a turn, a weapon hit on a creature already hurt adds 1d8
  const colossus = heroHas('colossus-slayer') && opt.source === 'weapon' && tgt.hp < tgt.maxHp && !(turnKey && att.preyOn === turnKey);
  if (colossus) damage = [...damage, { dice: '1d8', flat: 0, type: kind0 }];
  // Frenzy (2024): raging and reckless, the turn's first Strength hit adds as many d6 as the rage damage
  const frenzyDice =
    heroHas('frenzy') && att.raging && recklessNow && strAttack && (ownTurn || !b.combat.active) && !(turnKey && att.frenzyOn === turnKey)
      ? `${rageDamage(hero!.ctx.level)}d6`
      : '';
  if (frenzyDice) damage = [...damage, { dice: frenzyDice, flat: 0, type: kind0 }];
  // the subclasses' once-a-turn extra damage of a weapon hit (added to the roll; spent only if it hits)
  const strikes = hero ? subclassStrikes(room, att, tgt, hero, opt, kind0, turnKey, ownTurn || !b.combat.active) : [];
  if (isCompanion(att)) strikes.push(...beastMark(room, att, tgt));
  for (const s of strikes) damage = [...damage, s.part];
  for (const x of extras) if (x.part) damage = [...damage, x.part];
  // a slayer weapon (Dragon Slayer, Sun Blade, Holy Avenger, Mace of Disruption): its dice against the creature types it names
  const slayKind = opt.slayer ? creatureTypeOf(room, tgt) : null;
  const slaying = opt.slayer && slayKind && opt.slayer.vs.some((v) => isCreatureType(slayKind, v)) ? opt.slayer : null;
  if (slaying) damage = [...damage, { dice: slaying.dice, flat: 0, type: slaying.type || kind0 }];
  // a maneuver's superiority die on the damage of a hit
  if (maneuver && maneuver.when !== 'miss') damage = [...damage, { dice: `1d${supDie}`, flat: 0, type: kind0 }];
  // Great Weapon Master (2024): a heavy weapon's hit with the Attack action in the hero's own turn adds the proficiency bonus
  const heavyHit =
    hero && heroHas('gwm-heavy') && opt.source === 'weapon' && opt.heavy && !legend && !asReaction && (ownTurn || !b.combat.active) ? hero.d.proficiency : 0;
  if (heavyHit) damage = [...damage, { dice: '', flat: heavyHit, type: kind0 }];
  const ally = (o: Token): boolean =>
    o.id !== att.id &&
    o.id !== tgt.id &&
    o.kind === att.kind &&
    !o.dead &&
    o.hp > 0 &&
    !o.conditions.some((c) => CANNOT_ACT.includes(c)) &&
    distance({ q: o.q, r: o.r }, tgtAt) <= 1;
  const sneak =
    !!hero &&
    hero.rules.some((r) => r.key === 'sneak-attack') &&
    opt.source === 'weapon' &&
    (!melee || !!opt.finesse) &&
    mode !== 'dis' &&
    !(sneakKey && att.sneakOn === sneakKey) &&
    (mode === 'adv' || b.tokens.some(ally));
  if (sneak) damage = [...damage, { dice: sneakDice(hero!.ctx.level), flat: 0, type: kind0 }];
  // Assassinate (2024): a Sneak Attack in the first round of a fight adds the rogue's level
  const surprising = sneak && assassin24 && b.combat.active && b.combat.round === 1 ? hero!.ctx.level : 0;
  if (surprising) damage = [...damage, { dice: '', flat: surprising, type: kind0 }];
  const smiteDice = smite ? `${Math.min(5, smite + 1)}d8` : '';
  if (smite) damage = [...damage, { dice: smiteDice, flat: 0, type: 'radiant' }];
  // the smite spell's first damage (a higher slot adds its dice); a later burn (Searing Smite) is the DM's
  const smitePart = smiteSpell ? spellDamage(smiteSpell, smiteSlot, smiteInfo!.level)[0] : null;
  if (smitePart) damage = [...damage, { ...smitePart, type: smitePart.type || kind0 }];
  // Hunter's Mark, Hex: the marked creature takes the extra dice from every hit (the 2014 Hunter's Mark: weapon hits only)
  const marked = att.mark?.targetId === tgt.id && (!att.mark.weaponOnly || opt.source === 'weapon') ? att.mark : null;
  if (marked) damage = [...damage, { dice: marked.dice, flat: 0, type: marked.type || kind0 }];
  // Divine Favor, Elemental Weapon, Spirit Shroud, Ebon Might ...: the buffs on the attacker's hits (a weapon / melee one, near enough)
  const riders = ridersFor(att, opt.source, melee, ft, opt);
  const riderHit = riders.reduce((n, r) => n + (r.attackBonus ?? 0), 0);
  damage = [...damage, ...riderParts(riders, kind0)];

  // a Champion's critical range, with a weapon or the fists
  const critFrom = hero && (opt.source === 'weapon' || opt.source === 'unarmed') ? hero.d.critFrom : 20;
  const attackWith = (bonus: number, d20?: number[]) =>
    resolveAttack({ bonus, ac: acOf(tgt) + acPlus, mode, damage, ...dice, ...(d20 ? { d20 } : {}), autoCrit: mods.autoCrit, critFrom, rng: attackRng });
  // Bless: a d4 on the attack roll
  const blessed = blessDie(att);
  const powerHit = power ? -5 : 0;
  // 2024 exhaustion: -2 a level on the d20 test
  const tired = exhaustionD20(att.exhaustion);
  let res = attackWith(opt.bonus + blessed.add + riderHit + powerHit + tired);
  // the parts of the bonus, by name in the log (#20): the weapon's attack bonus, Bless's d4, a buff's own bonus
  const terms: ToHitTerm[] = [
    { name: 'AB', value: opt.bonus },
    ...(power ? [{ name: power, value: powerHit }] : []),
    ...(tired ? [{ name: 'Kimerültség', value: tired }] : []),
    ...(blessed.add ? [{ name: 'Bless', die: '1d4', value: blessed.add }] : []),
    ...riders.filter((r) => r.attackBonus).map((r) => ({ name: r.spell, value: r.attackBonus! })),
  ];
  // Precision Attack: a missed roll gets the superiority die (spent, hit or not)
  let precise = 0;
  if (maneuver?.when === 'miss' && !res.hit && !res.fumble) {
    precise = 1 + Math.floor(attackRng() * supDie);
    spendUses(att, supRule!, 1);
    res = attackWith(opt.bonus + blessed.add + riderHit + powerHit + tired + precise, res.d20);
    terms.push({ name: 'Precision Attack', die: `1d${supDie}`, value: precise });
  }
  // a die of Bardic Inspiration turns a miss into a hit when it is enough (it is kept when it is not)
  let inspired = 0;
  if (!res.hit && !res.fumble && att.inspiration) {
    const roll = 1 + Math.floor(attackRng() * att.inspiration);
    if (res.toHit + roll >= acOf(tgt) + acPlus) {
      res = attackWith(opt.bonus + blessed.add + riderHit + powerHit + tired + precise + roll, res.d20);
      terms.push({ name: 'Inspiráció', die: `1d${att.inspiration}`, value: roll });
      inspired = roll;
      delete att.inspiration;
    }
  }
  // the roll may still be changed (Glorious Defense ...): what the attack does comes once nobody has anything to add
  const finish = (): void => {
    if (res.hit) res = destructive(room, att, res);
    // Savage Attacker: once a turn, the weapon's dice of a hit are rolled again and the better roll counts (2014: a melee weapon)
    let savageNote = '';
    const savager =
      res.hit &&
      opt.source === 'weapon' &&
      heroHas('savage-attacker') &&
      (melee || !savageMeleeOnly(hero!)) &&
      !(sneakKey && att.savageOn === sneakKey) &&
      res.damage[0]?.part.dice
        ? res.damage[0]
        : undefined;
    if (savager) {
      if (sneakKey) att.savageOn = sneakKey;
      const sides = parseDice(savager.part.dice)?.sides ?? 0;
      const again = (a: number[]) => a.map(() => 1 + Math.floor(attackRng() * sides));
      const values = again(savager.values);
      const extra = again(savager.extra);
      const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
      const total = Math.max(0, sum(values) + sum(extra) + savager.part.flat);
      const first = [...savager.values, ...savager.extra];
      if (total > savager.total) {
        res = { ...res, damage: [{ ...savager, values, extra, total }, ...res.damage.slice(1)], total: res.total - savager.total + total };
        savageNote = `   🪓 Savage Attacker: újradobva [${[...values, ...extra].join(', ')}], ez a jobb (az első: [${first.join(', ')}]).`;
      } else savageNote = `   🪓 Savage Attacker: újradobva [${[...values, ...extra].join(', ')}], az első dobás marad.`;
    }
    // Great Weapon Fighting: the weapon's 1s and 2s count as 3 (2014 wording: rerolled once, the new roll stands)
    let greatNote = '';
    const weaponRoll = res.hit && opt.gwf ? res.damage[0] : undefined;
    if (weaponRoll?.part.dice) {
      const sides = parseDice(weaponRoll.part.dice)?.sides ?? 0;
      const fix = (v: number) => (v > 2 ? v : opt.gwf === 'min3' ? 3 : 1 + Math.floor(attackRng() * sides));
      const values = weaponRoll.values.map(fix);
      const extra = weaponRoll.extra.map(fix);
      const changed = [...weaponRoll.values, ...weaponRoll.extra].filter((v) => v <= 2).length;
      if (changed) {
        const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
        const total = Math.max(0, sum(values) + sum(extra) + weaponRoll.part.flat);
        const damage = [{ ...weaponRoll, values, extra, total }, ...res.damage.slice(1)];
        res = { ...res, damage, total: res.total - weaponRoll.total + total };
        greatNote = `   🗡 Great Weapon Fighting: ${changed} kocka ${opt.gwf === 'min3' ? '1-es / 2-es → 3' : 'újradobva'}.`;
      }
    }
    // Reduce: the dice come off a hit, not below 1
    let shrunk = 0;
    const shrink = res.hit ? riders.find((r) => r.minus) : undefined;
    if (shrink) {
      shrunk = rollDamage([{ dice: shrink.minus!, flat: 0, type: '' }], undefined, attackRng).total;
      res = { ...res, total: Math.max(1, res.total - shrunk) };
    }
    if (att.raging && tgt.id !== att.id) att.rageFed = true; // an attack at a creature keeps the rage going
    if (res.hit && sneak && sneakKey) att.sneakOn = sneakKey;
    if (res.hit && smite) {
      att.slotsUsed ??= Array(9).fill(0);
      att.slotsUsed[smite - 1] += 1;
    }
    if (res.hit && (smite || /^divine smite$/i.test(smiteSpell?.name ?? ''))) att.smitedOn = turnKey ?? '';
    if (res.hit && armed) delete att.smiteReady;
    if (res.hit && smiteSpell && !armed && smiteInfo!.kind === 'pc') {
      att.slotsUsed ??= Array(9).fill(0);
      att.slotsUsed[smiteSlot - 1] += 1;
    }
    if (res.hit && smiteSpell && !armed && b.combat.active) att.bonusUsed = true;

    // the damage: resistances (a raging target: the weapon kinds; a monster's statblock), a half-orc's critical hit adds a die, a rogue may
    // dodge the half of a hit
    const taken = res.hit ? damageTaken(room, tgt, partsOf(res.damage), res.total, { magical: magicalBlow(room, att, opt, riders) }) : { total: 0, note: '' };
    let dealt = taken.total;
    let savage = 0;
    const weaponDie = opt.damage[0]?.dice ? parseDice(opt.damage[0].dice) : null;
    if (res.hit && res.crit && melee && opt.source === 'weapon' && weaponDie && hero?.rules.some((r) => r.key === 'savage-attacks')) {
      for (let i = 0; i < weaponDie.count; i++) savage += 1 + Math.floor(attackRng() * weaponDie.sides);
      dealt += savage;
    }
    // Uncanny Dodge: the player is asked first (the reaction halves the damage); the damage waits for the answer
    // the 2024 Superior Hunter's Defense asks the same way: its reaction gives resistance to this damage (and its type, until the turn ends)
    const canDefend =
      res.hit &&
      dealt > 0 &&
      b.combat.active &&
      !att.hidden &&
      !tgt.reactionUsed &&
      !tgt.asks?.some((a) => a.kind === 'dodge' || a.kind === 'hdefense') &&
      !tgt.conditions.some((c) => CANNOT_ACT.includes(c));
    const tgtRules = canDefend ? (heroOf(room, tgt)?.rules ?? []) : [];
    const beguiler = tgtRules.find((r) => r.key === 'beguiling-defenses');
    const defendKind = tgtRules.some((r) => r.key === 'uncanny-dodge')
      ? ('dodge' as const)
      : beguiler && (usesLeft(tgt, beguiler, tgtHero!.ctx) ?? 0) > 0
        ? ('beguiling' as const)
        : tgtRules.some((r) => r.key === 'superior-hunters-defense') && !(tgt.huntDefense && tgt.huntDefense.on === turnKey && tgt.huntDefense.type === kind0)
          ? ('hdefense' as const)
          : null;
    const dodging = !!defendKind;
    // Interception, Protective Field: a companion may take some of the damage off with its reaction (asked first)
    const shields = res.hit && dealt > 0 ? shieldsOf(room, att, tgt) : [];
    const waits = dodging || shields.length > 0;
    // a blow from close by is a jump at the target; a hand-typed attack may "reach" across the room, that one flies
    const lunges = melee && ft <= Math.max(15, feetPerHex(room));
    fxStrike(att, tgt, lunges ? 'melee' : 'arrow', res.hit ? (res.crit ? 'crit' : 'hit') : 'miss', opt.damage[0]?.type);
    const h = res.hit && !waits ? hurt(tgt, dealt) : { before: tgt.hp, dropped: false, downHit: false };
    const before = h.before;

    // the log: the table sees what happened (the target's AC only when it is a hero's), the DM also the numbers behind it
    const A = publicName(att);
    const T = publicName(tgt);
    const secret = att.hidden || tgt.hidden;
    const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
    const shown = `⚔ ${A} → ${T} (${opt.name}): ${describeToHit(res, terms)}${tgt.kind === 'pc' ? ` vs AC ${acOf(tgt) + acPlus}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`;
    addLog(room, shown, secret);
    if (cover.bonus) addLog(room, `   🧱 ${T}: ${cover.label} az AC-re.`, secret);
    else if (sharpCover && coverOf(room, att, tgt, [att.id], false, tgtAt).bonus) addLog(room, '   🏹 Sharpshooter: a fedezék nem védi a célpontot.', secret);
    if (blessed.add) addLog(room, `   🙏 ${blessed.note.trim().replace(/^\(|\)$/g, '')} a támadásra.`, secret);
    if (inspired) addLog(room, `   🎶 ${A} inspirációs kockája: +${inspired} – a támadás célba talált.`, secret);
    if (res.hit && sneak)
      addLog(room, `   🗡 Settenkedő támadás: +${sneakDice(hero!.ctx.level)} sebzés${surprising ? ` (+${surprising}: Assassinate, első kör)` : ''}.`, secret);
    if (res.hit && assassinCrit) addLog(room, `   🗡 Assassinate: a meglepett célpont elleni találat kritikus.`, secret);
    if (res.hit && smite) addLog(room, `   ✨ Isteni sújtás (${smite}. szintű hely): +${smiteDice} sugárzó sebzés.`, secret);
    if (smiteSpell && !res.hit && !armed) addLog(room, `   ↳ A(z) ${smiteSpell.name} nem sült el: a hely és a bónusz cselekvés megmaradt.`, secret);
    if (smiteSpell && !res.hit && armed) addLog(room, `   ↳ A(z) ${smiteSpell.name} tovább vár a következő találatra.`, secret);
    if (res.hit && smiteSpell) smiteLands(room, att, tgt, smiteSpell, smiteSlot, smiteInfo!, smitePart, secret, armed);
    if (res.hit && marked) addLog(room, `   🎯 ${marked.spell}: +${marked.dice}${marked.type ? ` ${marked.type}` : ''} sebzés a megjelölt célpontnak.`, secret);
    // 2024 Superior Hunter's Prey: once a turn the mark's dice hurt a second creature within 30 feet of the marked one
    if (res.hit && marked && msg.preyTarget && heroHas('superior-hunters-prey') && /hunter's mark/i.test(marked.spell))
      superiorPrey(room, att, tgt, String(msg.preyTarget), marked, kind0, turnKey, secret);
    for (const r of riders) if (((res.hit && (r.dice || r.flat)) || r.attackBonus) && !r.minus) addLog(room, riderLine(r), secret);
    if (savageNote) addLog(room, savageNote, secret);
    if (greatNote) addLog(room, greatNote, secret);
    if (res.hit && power) addLog(room, `   💪 ${power}: −5 a találatra, +10 sebzés.`, secret);
    if (res.hit && heavyHit) addLog(room, `   💪 Great Weapon Master: +${heavyHit} sebzés a nehéz fegyverrel.`, secret);
    if (sharpshooter) addLog(room, '   🏹 Sharpshooter: a nagy távolság nem ad hátrányt.', secret);
    // Great Weapon Master: a critical hit or a creature dropped by a melee weapon gives a bonus-action attack (the player makes it)
    if (res.hit && melee && opt.source === 'weapon' && (heroHas('gwm-power') || heroHas('gwm-heavy')) && (res.crit || h.dropped))
      addLog(room, `   🪓 Great Weapon Master: ${A} bónusz cselekvésként még egyszer támadhat közelharcban.`, secret);
    if (shrink) addLog(room, `   🔽 ${shrink.spell} (kicsinyítve): −${shrunk} sebzés (legalább 1).`, secret);
    if (savage) addLog(room, `   🪓 Vad támadás: egy újabb fegyverkocka (+${savage}).`, secret);
    if (res.hit && taken.note) resistLine(room, tgt, res.total, taken, secret);

    const notes = [
      ...(mode === 'adv' || adv.length ? [`előny: ${adv.join(', ') || 'kézi'}`] : []),
      ...(mode === 'dis' || dis.length ? [`hátrány: ${dis.join(', ') || 'kézi'}`] : []),
    ];
    if (mode === 'normal' && (adv.length || dis.length)) notes.push('előny és hátrány kiolvassa egymást');
    addLog(
      room,
      `   ↳ AC ${acOf(tgt)}${acPlus ? ` +${acPlus}` : ''}${notes.length ? `; ${notes.join('; ')}` : ''}${res.hit && !waits ? `; ${T}: ${before} → ${tgt.hp}/${tgt.maxHp} HP` : ''}`,
      true,
    );
    if (res.hit && !waits) afterHurt(room, tgt, h, dealt, res.crit, att);
    // the damage waits: Interception (a companion's reaction takes 1d10 + proficiency off), then the target's own defence (Uncanny Dodge ...)
    const crit = res.crit;
    const defend = (full: number) => {
      if (full <= 0) return;
      if (!dodging) {
        const hh = hurt(tgt, full);
        addLog(room, `   ↳ ${T}: ${hh.before} → ${tgt.hp}/${tgt.maxHp} HP`, true);
        afterHurt(room, tgt, hh, full, crit, att);
        return;
      }
      ask(room, tgt, defendKind!, `${A} találata: ${full} sebzés${defendKind === 'hdefense' && kind0 ? ` (${kind0})` : ''}`, (use) => {
        const can = use && !tgt.reactionUsed && !tgt.conditions.some((c) => CANNOT_ACT.includes(c));
        if (can) tgt.reactionUsed = true;
        if (can && defendKind === 'hdefense' && kind0) tgt.huntDefense = { type: kind0, on: turnKey ?? '' };
        const taken = can ? Math.floor(full / 2) : full;
        const hh = hurt(tgt, taken);
        const what =
          defendKind === 'hdefense'
            ? `Superior Hunter's Defense (reakció): ellenállás${kind0 ? ` a(z) ${kind0} sebzésre a kör végéig` : ''}`
            : defendKind === 'beguiling'
              ? 'Beguiling Defenses (reakció)'
              : 'Rendkívüli kitérése (reakció)';
        const why = can
          ? `${what}: a sebzés fele (${full} → ${taken})`
          : use
            ? `nem tud védekezni (nincs reakciója): ${taken} sebzés`
            : `nem védekezik: ${taken} sebzés`;
        addLog(room, `   ${defendKind === 'hdefense' ? '🏹' : defendKind === 'beguiling' ? '🧚' : '🤸'} ${T} ${why}.`, secret);
        addLog(room, `   ↳ ${T}: ${hh.before} → ${tgt.hp}/${tgt.maxHp} HP`, true);
        afterHurt(room, tgt, hh, taken, crit, att);
        // Beguiling Defenses: what the warlock took comes back on the attacker (Wisdom save)
        if (can && defendKind === 'beguiling') {
          spendUses(tgt, beguiler!, 1);
          if (taken > 0 && !att.dead)
            burst(room, tgt, att, {
              name: 'Beguiling Defenses',
              ability: 'wis',
              dc: tgtHero!.d.spellSaveDc ?? 8 + tgtHero!.d.proficiency + tgtHero!.d.mods.cha,
              parts: [{ dice: '', flat: taken, type: 'psychic' }],
            });
        }
      });
    };
    const shieldNext = (i: number, full: number): void => {
      const g = shields[i];
      if (!g || full <= 0) return defend(full);
      if (!canReact(g.t)) return shieldNext(i + 1, full); // spent on something else meanwhile
      ask(room, g.t, g.kind, `${A} eltalálta ${T} lényt: ${full} sebzés`, (use) => {
        if (!use || !canReact(g.t)) return shieldNext(i + 1, full);
        g.t.reactionUsed = true;
        const { cut, line } = g.use(full);
        addLog(room, guardLine(g.t, `${line}: ${cut}-tel kevesebb sebzés (${full} → ${full - cut}).`), secret);
        shieldNext(i + 1, full - cut);
      });
    };
    if (shields.length) shieldNext(0, dealt);
    else if (dodging) defend(dealt);
    if (opt.mastery) applyMastery(room, att, tgt, opt, res.hit, dealt, secret, { noPush: !!msg.noPush, turnKey, cleaving: !!msg.cleave });
    // a monster's hit that grapples, knocks prone, poisons ... (its statblock text after "Hit:"); the Swallow's bite swallows
    if (res.hit && opt.source === 'monster' && !msg.custom && !opt.swallow) monsterHitFollows(room, att, tgt, opt, secret);
    if (res.hit && opt.swallow && !tgt.dead) swallow(room, att, tgt, secret);
    // a body that burns whoever hits it in melee (a balor's Fire Aura, an azer's Heated Body)
    if (res.hit && melee && tgt.monsterId) touchAuras(room, att, tgt, secret);
    // a maneuver on a hit: its die is spent, its effect follows (the feint's die went with the bonus action)
    if (maneuver && maneuver.when === 'hit' && res.hit) spendUses(att, supRule!, 1);
    if (maneuver && maneuver.when !== 'miss' && res.hit) addLog(room, `   ⚔ ${maneuver.name}: +1d${supDie} sebzés (fölénykocka).`, secret);
    if (precise) addLog(room, `   ⚔ Precision Attack: +${precise} a találatra (fölénykocka)${res.hit ? ', célba talált' : ', így sem talált'}.`, secret);
    if (maneuver && maneuver.when === 'hit' && res.hit) applyManeuver(room, att, tgt, maneuver, hero!, secret);
    if (res.hit && colossus) {
      if (turnKey) att.preyOn = turnKey;
      addLog(room, `   🏹 Colossus Slayer: +1d8 sebzés a sebesült célpontnak.`, secret);
    }
    if (res.hit && slaying) addLog(room, `   🗡 ${slaying.name}: +${slaying.dice}${slaying.type ? ` ${slaying.type}` : ''} sebzés (${slayKind}).`, secret);
    if (res.hit)
      for (const s of strikes) {
        s.spend();
        addLog(room, `   ${s.line}`, secret);
      }
    if (!res.hit && guard.entropic) tgt.wardEdge = att.id;
    strike.sneak = sneak;
    if (res.hit) for (const x of extras) x.land(dealt);
    if (res.hit) hitFollows(room, strike);
    if (res.hit && dealt > 0 && att.veil) unveil(room, att); // Psychic Veil: until it deals damage
    if (res.hit && b.combat.active) hitDraws(room, att, tgt);
    if (res.hit && frenzyDice) {
      if (turnKey) att.frenzyOn = turnKey;
      addLog(room, `   😡 Frenzy: +${frenzyDice} sebzés (vakmerő támadás dühöngés közben).`, secret);
    }
    if (msg.frenzy) addLog(room, `   😡 Frenzy: a támadás bónusz cselekvés volt.`, secret);
    if (msg.crossbow) addLog(room, `   🏹 Crossbow Expert: bónusz lövés a kézi számszeríjjal.`, secret);
    // Multiattack Defense: the creature that hit the hunter finds its other attacks at it this turn harder
    if (res.hit && turnKey && tgtHas('multiattack-defense')) tgt.mdef = { by: att.id, turn: turnKey };
    // Horde Breaker: after the turn's first weapon attack, one more at a creature next to the target (if there is one)
    if (!msg.horde && ownTurn && turnKey && opt.source === 'weapon' && heroHas('horde-breaker') && att.hordeOn !== turnKey) {
      att.horde = { from: tgt.id, turn: turnKey, attackId: opt.id };
      const near = b.tokens.some((o) => o.id !== tgt.id && o.id !== att.id && o.kind !== att.kind && !o.dead && distance(o, tgt) <= 1);
      if (near) addLog(room, `   🏹 Horde Breaker: ${A} még egyszer támadhat ugyanezzel a fegyverrel egy lényre ${T} mellett.`, secret);
    }
    // Giant Killer: a Large or larger creature next to the hunter attacked it: the hunter may strike back with its reaction
    if (b.combat.active && tgtHas('giant-killer') && canReact(tgt) && att.kind !== tgt.kind && distance(att, tgt) <= 1 && 'LHG'.includes(sizeOf(room, att)))
      offerOpportunity(room, tgt, att, `${A} megtámadta ${T}-t: Giant Killer`, true);
    // Sentinel: an opportunity attack that hits stops the creature where it was struck, for the rest of the turn
    if (offer && !offer.react && res.hit && !tgt.dead && (heroHas('sentinel') || heroHas('sentinel-2014'))) halt(room, att, tgt, offer, secret);
    // Sentinel: a creature next to a sentinel that attacks someone else (2024: hits) draws its attack
    if (b.combat.active) sentinelWatch(room, att, tgt, res.hit);
    // Soul of Vengeance: the sworn enemy's attack, whoever it was at, draws the paladin's within its reach
    if (b.combat.active)
      for (const p of b.tokens)
        if (
          p.vow?.targetId === att.id &&
          !att.dead &&
          canReact(p) &&
          distance(p, att) <= 1 &&
          heroOf(room, p)?.rules.some((r) => r.key === 'soul-of-vengeance')
        )
          offerOpportunity(room, p, att, `${A} támadott: Soul of Vengeance (${publicName(p)})`, true);
    // Riposte: a melee miss at a Battle Master with a superiority die left offers it a reaction attack carrying the maneuver
    if (!res.hit && melee && b.combat.active && att.kind !== tgt.kind && canReact(tgt) && distance(att, tgt) <= 1) {
      const sup = tgtHero?.rules.find((r) => r.key === 'superiority');
      if (sup && (usesLeft(tgt, sup, tgtHero!.ctx) ?? 0) > 0) {
        offerOpportunity(room, tgt, att, `${A} mellé ütött ${T} ellen: Riposte`, true);
        tgt.opportunity = tgt.opportunity!.map((o) => (o.id === att.id ? { ...o, riposte: true } : o));
      }
    }
    if (msg.offhand && nick) addLog(room, `   ⚒ Nick: a könnyű fegyver plusz támadása az Attack akció része (nem bónusz cselekvés).`, secret);

    // the DM is told (a notification), like any throw of the table's dice
    room.rollSeq += 1;
    room.rolls.push({
      id: room.rollSeq,
      t: Date.now(),
      playerId: actor.role === 'dm' ? null : actor.playerId,
      who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
      purpose: `Támadás: ${opt.name} → ${T}`,
      text: `${describeToHit(res, terms)} – ${verdict}${res.hit ? `, ${dealt} sebzés` : ''}`,
      total: dealt,
      secret,
    });
    if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
  };
  const asked = new Set<string>();
  const weigh = (): void => {
    const seen = { att, tgt, hit: res.hit, kept: res.kept, toHit: res.toHit, ac: acOf(tgt) + acPlus, attackId: opt.id, weapon: opt.source === 'weapon' };
    const change = res.hit ? spoilerOf(room, seen, asked) : rescuerOf(room, seen, asked);
    if (!change) return finish();
    asked.add(change.key);
    ask(room, change.t, change.kind, change.text, (use) => {
      if (use) {
        const { name, delta, die, miss, sure } = change.use();
        const toHit = res.toHit + delta;
        const hits = !!sure || (!miss && (res.kept === 20 || (!res.fumble && toHit >= acOf(tgt) + acPlus)));
        if (delta) terms.push({ name, value: delta, ...(die ? { die } : {}) });
        if (sure === 'd20')
          res = attackWith(
            res.bonus,
            res.d20.map(() => 20),
          );
        else if (sure) {
          // a hit whatever the dice say: not a critical one, the roll stays as it was
          const { d20, kept, toHit: rolled, bonus } = res;
          const plain = attackWith(
            1000,
            d20.map(() => 10),
          );
          res = { ...plain, d20, kept, toHit: rolled, bonus };
        } else if (hits && !res.hit) res = attackWith(res.bonus + delta, res.d20);
        else res = { ...res, toHit, bonus: res.bonus + delta, hit: hits, ...(hits ? {} : { crit: false, damage: [], total: 0 }) };
        addLog(room, `   ↪ ${publicName(change.t)}: ${name}${delta ? ` ${signed(delta)}` : ''} – ${hits ? 'talál' : 'mellé'}.`, att.hidden || tgt.hidden);
        change.after?.(hits);
      }
      weigh();
    });
  };
  weigh();
}

/** The mastery of a weapon (2024). Vex, Sap, Topple and Graze are applied; the others move tokens or add attacks, so the table is told. */
export function applyMastery(
  room: Room,
  att: Token,
  tgt: Token,
  opt: AttackOption,
  hit: boolean,
  dealt: number,
  secret: boolean,
  how: { noPush: boolean; turnKey: string | null; cleaving: boolean },
): void {
  const A = publicName(att);
  const T = publicName(tgt);
  const kind = (opt.mastery ?? '').toLowerCase();
  const mod = opt.abilityMod ?? 0;
  const say = (text: string) => addLog(room, `   ⚒ ${opt.mastery}: ${text}`, secret);
  if (kind === 'graze') {
    if (hit || mod <= 0 || tgt.dead) return;
    const h = hurt(tgt, mod);
    say(`${T} mellé is kap ${mod} sebzést.`);
    afterHurt(room, tgt, h, mod, false, att);
    return;
  }
  if (!hit || tgt.dead) return;
  if (kind === 'vex') {
    if (dealt <= 0) return;
    att.vexes = tgt.id;
    say(`${A} következő támadása ${T} ellen előnnyel megy.`);
  } else if (kind === 'sap') {
    tgt.sapped = true;
    say(`${T} következő támadása hátránnyal megy.`);
  } else if (kind === 'topple') {
    if (tgt.hp <= 0 || tgt.conditions.includes('prone')) return;
    const dc = 8 + mod + (heroOf(room, att)?.d.proficiency ?? 2);
    const roll = 1 + Math.floor(attackRng() * 20);
    const blessed = blessDie(tgt);
    saveThen(room, tgt, 'con', dc, roll + saveBonusOf(room, tgt, 'con') + blessed.add, (total) => {
      if (total < dc) addCondition(room, tgt, 'prone');
      say(`${T} Állóképesség-mentője ${total}${blessed.note} (DC ${dc}): ${total < dc ? 'a földre kerül' : 'talpon marad'}.`);
    });
  } else if (kind === 'slow') {
    // the Speed is 10 ft less until the attacker's next turn starts; two Slows do not add up
    if (dealt <= 0) return;
    dropRiders(tgt, (r) => r.spell === 'Slow' && r.untilTurnStart === true);
    tgt.riders = [...(tgt.riders ?? []), { spell: 'Slow', by: att.id, dice: '', type: '', speed: -10, untilTurnStart: true }];
    say(`${T} sebessége 10 lábbal kisebb ${A} következő körének elejéig.`);
  } else if (kind === 'push') {
    if (how.noPush) return;
    repel(room, att, tgt, { pushFt: 10, pushMaxSize: 'L' }, `⚒ ${opt.mastery}`);
  } else if (kind === 'cleave') {
    // once a turn: the next attack may go at a creature next to this one (the player picks it)
    if (how.cleaving || (how.turnKey && att.cleaveOn === how.turnKey) || opt.reach === null) return;
    att.cleave = { from: tgt.id, turn: how.turnKey, attackId: opt.id };
    say(`${A} még egyszer támadhat (akció nélkül) egy ${T} melletti lényre a hatókörében; a sebzéshez nem jár a képességmódosító.`);
  }
}

/** The weapon's damage without its ability modifier (a negative one stays): Cleave's second attack, the Light property's extra attack. */
function withoutAbilityMod(opt: AttackOption): AttackOption {
  const mod = Math.max(0, opt.abilityMod ?? 0);
  if (!mod || !opt.damage.length) return opt;
  return { ...opt, damage: [{ ...opt.damage[0], flat: opt.damage[0].flat - mod }, ...opt.damage.slice(1)] };
}

// ---------- conditions held by a spell: Hold Person, Hold Monster, Blindness/Deafness ... ----------

/** Tie conditions to the spell that put them on (a cast again on the same creature replaces the old tie). */
export function addHold(t: Token, h: SpellHold): void {
  const holds = (t.spellHolds ?? []).filter((o) => !(o.by === h.by && o.spell === h.spell));
  t.spellHolds = [...holds, h];
}

/** End the holds `which` picks: their conditions go, unless another spell still holds the creature with one of them. */
export function releaseHolds(room: Room, t: Token, which: (h: SpellHold) => boolean, why = ''): void {
  const gone = (t.spellHolds ?? []).filter(which);
  if (!gone.length) return;
  const kept = (t.spellHolds ?? []).filter((h) => !which(h));
  if (kept.length) t.spellHolds = kept;
  else delete t.spellHolds;
  for (const h of gone) {
    const ended = h.conditions.filter((c) => t.conditions.includes(c) && !kept.some((k) => k.conditions.includes(c)));
    if (!ended.length) continue;
    t.conditions = t.conditions.filter((c) => !ended.includes(c));
    if (t.conditionTurns) {
      for (const c of ended) delete t.conditionTurns[c];
      if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
    }
    addLog(room, `   ↳ ${publicName(t)}: ${ended.map((c) => conditionName(room, c)).join(', ')} véget ért (${h.spell}${why}).`, t.hidden);
  }
}

/** The end of a held creature's turn: the saving throw again (Hold Person: Wisdom); a success ends the spell on it. */
function holdSavesAtTurnEnd(room: Room, t: Token): void {
  // a condition the DM took off, or that ran out, holds nothing any more
  for (const h of t.spellHolds ?? []) h.conditions = h.conditions.filter((c) => t.conditions.includes(c));
  releaseHolds(room, t, (h) => !h.conditions.length);
  if (t.dead) return;
  for (const h of [...(t.spellHolds ?? [])]) {
    if (!h.save) continue;
    if (h.wait) {
      delete h.wait;
      continue;
    }
    const { ability, dc } = h.save;
    const blessed = blessDie(t);
    const { d20, note } = saveD20(t, ability, false, saveEdge(room, t, ability, { conditions: h.conditions, magic: true }));
    const bonus = saveBonusOf(room, t, ability) + blessed.add;
    saveThen(room, t, ability, dc, d20 + bonus, (got) => {
      const ok = got >= dc;
      addLog(
        room,
        `🎲 ${publicName(t)} újra ment (${h.spell}): ${ability.toUpperCase()} d20 [${d20}]${note} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}.`,
        t.hidden,
      );
      if (ok) releaseHolds(room, t, (x) => x === h, ': sikeres mentő');
      else if (h.worsen) {
        // turning to stone: the restraint becomes the petrification, for good
        releaseHolds(room, t, (x) => x === h, ': sikertelen mentő');
        addCondition(room, t, h.worsen);
        addLog(room, `   🗿 ${publicName(t)}: ${conditionName(room, h.worsen)} (${h.spell}).`, t.hidden);
        incapacitatedEndsConcentration(room, t);
      }
    });
  }
}

// ---------- the engine ----------

/** The spell slots of a caster hero (null for everything else): the maximum by spell level. */
function maxSlotsOf(room: Room, t: Token): number[] | null {
  // a monster's Spellcasting block with slots ("3rd level (3 slots)")
  if (t.monsterId && !t.characterId) {
    const m = monsterOf(room, t);
    const slots = m ? monsterSpellcasting(m)?.slots : undefined;
    return slots?.some((n) => n > 0) ? slots : null;
  }
  if (t.kind !== 'pc' || !t.characterId) return null;
  const c = getCharacterBook().get(t.characterId);
  if (!c) return null;
  const slots = deriveStats(c, catalogOf(c.rulesetId, c.worldId)).spellSlots;
  return slots.some((n) => n > 0) ? slots : null;
}

/**
 * The extra damage a subclass gives a weapon hit, once a turn: the Zealot's Divine Fury (raging, its own turn, a weapon or a fist), a
 * cleric's Divine Strike (2014 domains, 2024 Blessed Strikes), the Fey Wanderer's Dreadful Strikes (a creature once a turn), the Gloom
 * Stalker's Dreadful Strike (Wisdom-modifier times a long rest). `spend` marks the turn (and the use) once the attack hits.
 */
function subclassStrikes(
  room: Room,
  att: Token,
  tgt: Token,
  hero: Hero,
  opt: AttackOption,
  kind0: string,
  turnKey: string | null,
  ownTurn: boolean,
): { part: DamagePart; line: string; spend: () => void }[] {
  const out: { part: DamagePart; line: string; spend: () => void }[] = [];
  const has = (key: string) => hero.rules.some((r) => r.key === key);
  const weapon = opt.source === 'weapon';
  const level = hero.ctx.level;
  const text = (re: RegExp) => hero.d.features.find((f) => re.test(f.name.trim()))?.text ?? '';
  const mark = (field: 'furyOn' | 'divineStrikeOn' | 'dreadOn' | 'epitomeOn' | 'lunarOn') => () => {
    if (turnKey) att[field] = turnKey;
  };
  const used = (field: 'furyOn' | 'divineStrikeOn' | 'dreadOn' | 'epitomeOn' | 'lunarOn') => !!turnKey && att[field] === turnKey;
  if (has('divine-fury') && att.raging && ownTurn && (weapon || opt.source === 'unarmed') && !used('furyOn')) {
    const part = { dice: '1d6', flat: Math.floor(level / 2), type: 'radiant' };
    out.push({ part, line: `✨ Divine Fury: +1d6+${part.flat} sugárzó sebzés.`, spend: mark('furyOn') });
  }
  if (has('divine-strike') && weapon && ownTurn && !used('divineStrikeOn')) {
    const t = text(/^divine strike$/i);
    // the type its text names (the War Domain: the weapon's own; "Necrotic or Radiant": radiant)
    const named = /same type (?:of damage )?(?:dealt by|as) the weapon/i.test(t)
      ? kind0
      : /\bradiant\b/i.test(t)
        ? 'radiant'
        : (DAMAGE_WORDS.exec(t)?.[1]?.toLowerCase() ?? 'radiant');
    const dice = level >= 14 ? '2d8' : '1d8';
    out.push({ part: { dice, flat: 0, type: named }, line: `🙏 Divine Strike: +${dice} ${named} sebzés.`, spend: mark('divineStrikeOn') });
  }
  if (has('dreadful-strikes') && weapon && !(turnKey && att.feyStruck?.turn === turnKey && att.feyStruck.ids.includes(tgt.id))) {
    const dice = level >= 11 ? '1d6' : '1d4';
    out.push({
      part: { dice, flat: 0, type: 'psychic' },
      line: `🧚 Dreadful Strikes: +${dice} pszichikai sebzés.`,
      spend: () => {
        if (turnKey) att.feyStruck = { turn: turnKey, ids: [...(att.feyStruck?.turn === turnKey ? att.feyStruck.ids : []), tgt.id] };
      },
    });
  }
  if (has('elemental-epitome') && opt.source === 'unarmed' && ownTurn && inState(att, 'Elemental Attunement') && !used('epitomeOn')) {
    const dice = `1d${martialDie(level, true)}`;
    out.push({ part: { dice, flat: 0, type: kind0 }, line: `🌊 Elemental Epitome: +${dice} sebzés.`, spend: mark('epitomeOn') });
  }
  if (has('lunar-form') && att.wild && opt.source === 'monster' && !used('lunarOn'))
    out.push({ part: { dice: '2d10', flat: 0, type: 'radiant' }, line: '🌙 Improved Lunar Radiance: +2d10 sugárzó sebzés.', spend: mark('lunarOn') });
  const dread = hero.rules.find((r) => r.key === 'dreadful-strike');
  if (dread && weapon && !used('dreadOn') && (usesLeft(att, dread, hero.ctx) ?? 0) > 0) {
    const dice = hero.d.features.some((f) => /^stalker['’]s flurry$/i.test(f.name.trim())) ? '2d8' : '2d6';
    out.push({
      part: { dice, flat: 0, type: 'psychic' },
      line: `🌑 Dreadful Strike: +${dice} pszichikai sebzés (${(usesLeft(att, dread, hero.ctx) ?? 1) - 1} maradt a hosszú pihenőig).`,
      spend: () => {
        spendUses(att, dread, 1);
        mark('dreadOn')();
      },
    });
  }
  return out;
}
const DAMAGE_WORDS = /\bextra \dd8 (acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder)\b/i;

/** Superior Hunter's Prey (2024 Hunter): the Hunter's Mark's extra dice on another creature within 30 feet of the marked one, once a turn. */
function superiorPrey(
  room: Room,
  att: Token,
  first: Token,
  id: string,
  mark: NonNullable<Token['mark']>,
  kind: string,
  turnKey: string | null,
  secret: boolean,
): void {
  const say = (text: string) => addLog(room, `   🏹 Superior Hunter's Prey: ${text}`, secret);
  if (turnKey && att.superiorPreyOn === turnKey) return say('ebben a körben már volt.');
  const o = room.battle.tokens.find((x) => x.id === id);
  if (!o || o.dead || o.id === first.id || o.id === att.id) return say('nincs ilyen második célpont.');
  if (distance(first, o) * feetPerHex(room) > 30) return say(`${publicName(o)} túl messze van a megjelölt lénytől (30 láb).`);
  if (turnKey) att.superiorPreyOn = turnKey;
  const type = mark.type || kind;
  const rolled = rollDamage([{ dice: mark.dice, flat: 0, type }], undefined, attackRng);
  const taken = damageTaken(room, o, partsOf(rolled.damage), rolled.total, { magical: true });
  const h = hurt(o, taken.total);
  say(`${publicName(o)} is kap ${taken.total} sebzést (${mark.dice}${type ? ` ${type}` : ''}).`);
  addLog(room, `   ↳ ${publicName(o)}: ${h.before} → ${o.hp}/${o.maxHp} HP`, true);
  if (taken.total > 0) afterHurt(room, o, h, taken.total, false, att);
}

/**
 * Initiative count 20 (losing ties): the first turn of a round below 20 tells the DM which monsters in their lair may take a lair action
 * now. The action itself is taken on the monster panel (a saving-throw one aimed in the spell panel).
 */
function lairAtTurnStart(room: Room, t: Token): void {
  const c = room.battle.combat;
  if (!c.active || c.lairNoted === c.round || (t.initiative ?? 0) >= 20) return;
  c.lairNoted = c.round;
  for (const o of room.battle.tokens) {
    const m = o.inLair && !o.dead ? monsterOf(room, o) : undefined;
    if (m && lairActionsOf(m)) addLog(room, `🏰 Kezdeményezés 20: ${o.name} odú-akciót tehet (szörnypanel).`, true);
  }
}

/** The DM takes a lair action that the game does not resolve (no saving throw in it): it is booked for the round. */
export function takeLair(room: Room, t: Token, index: number): string {
  const m = monsterOf(room, t);
  const option = m ? lairActionsOf(m)?.find((o) => o.index === index) : undefined;
  if (!option) throw new UserError(`${t.name}: nincs ilyen odú-akciója.`);
  const why = lairWindow(room.battle.combat, t, index);
  if (why) throw new UserError(why);
  t.lairLast = { index, round: room.battle.combat.round };
  return option.name;
}

/** Survivor (Champion, Heroic Rally): bloodied but up, the hero regains 5 + Constitution at the start of the turn. */
function survivorAtTurnStart(room: Room, t: Token): void {
  if (t.dead || t.hp <= 0 || t.hp > t.maxHp / 2) return;
  const hero = heroOf(room, t);
  if (!hero?.rules.some((r) => r.key === 'survivor')) return;
  const before = t.hp;
  t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + Math.max(0, 5 + hero.d.mods.con)));
  if (t.hp > before) addLog(room, `💪 ${publicName(t)}: Survivor, +${t.hp - before} HP (${t.hp}/${t.maxHp}).`, t.hidden);
}

/**
 * Initiative with advantage (2024 Champion's Remarkable Athlete, 2024 Assassin) or disadvantage (surprised, 2024): two d20s, the higher
 * (the lower) + the bonus; both cancel out. Others: the core's roll.
 */
function rollInitiative5e(room: Room, t: Token): { value: number; text: string } | undefined {
  const hero = heroOf(room, t);
  const why = !hero
    ? ''
    : hero.rules.some((r) => r.key === 'remarkable-athlete')
      ? 'Remarkable Athlete'
      : hero.rules.some((r) => r.key === 'assassinate') && /\binitiative\b/i.test(featureTextOf(hero, 'assassinate'))
        ? 'Assassinate'
        : '';
  const surprised = !!t.surprised && surpriseRule(room) === '2024';
  if (!why === !surprised) return undefined;
  const a = 1 + Math.floor(Math.random() * 20);
  const b = 1 + Math.floor(Math.random() * 20);
  const value = (why ? Math.max(a, b) : Math.min(a, b)) + t.initBonus;
  return { value, text: `${why ? `előny – ${why}` : 'hátrány – meglepett'}: d20 ${a}, ${b} ${t.initBonus >= 0 ? '+' : ''}${t.initBonus}` };
}

/** The sheet's text of a feature a rule is about (by the feature's name). */
/**
 * Thief's Reflexes: in the first round the thief has a second turn at its initiative − 10. It comes before the first creature whose
 * initiative is lower (or at the end of the round).
 */
function thiefsReflexes(room: Room, _leaving: Token | undefined, next: Token, round: number, wrapped: boolean): Token | undefined {
  if (round !== 1) return undefined;
  const thief = room.battle.tokens.find(
    (t) =>
      !t.dead &&
      !t.reflexTurn &&
      t.initiative !== null &&
      t.initiative !== undefined &&
      (wrapped || (next.initiative ?? 0) < t.initiative - 10) &&
      !!heroOf(room, t)?.rules.some((r) => r.key === 'thiefs-reflexes'),
  );
  if (!thief) return undefined;
  thief.reflexTurn = true;
  addLog(room, `🗡 Thief's Reflexes: ${publicName(thief)} második köre (kezdeményezés ${thief.initiative! - 10}).`, thief.hidden);
  return thief;
}

export function featureTextOf(hero: { d: { features: { name: string; text?: string }[] } }, key: string): string {
  const name = key.replace(/-/g, ' ');
  return hero.d.features.find((f) => normalizeFeatureName(f.name).replace(/['’]/g, ' ').replace(/\s+/g, ' ') === name)?.text ?? '';
}

export const dnd5e: RulesEngine = {
  rollInitiative: rollInitiative5e,
  id: '5e',
  messages: { attack: doAttack, deathSave: doDeathSave, turnAction: doTurnAction, cast: doCast, longRest: doLongRest },
  actions: {
    feature: doFeature,
    monsterUses: doMonsterUses,
    shortRest: doShortRest,
    heroic: doHeroic,
    concentrationSave: doConcentrationSave,
    answerAsk: doAnswerAsk,
    dropConcentration: doDropConcentration,
    moveMark: doMoveMark,
    passOpportunity: doPassOpportunity,
    switchWeapons: doSwitchWeapons,
    exhaustion: doExhaustion,
    cover: doCover,
    surprise: doSurprise,
    swallow: doSwallow,
    avert: doAvert,
    shape: doShape,
    escape: doEscape,
  },
  slowCells: slowCellsFor,
  settle(room) {
    shedWhereForced(room);
    swallowSettle(room); // a dead swallower lets its meal out
    shapeSettle(room); // a dead shapechanger is in its true form
    for (const t of room.battle.tokens) if (t.duplicate && (t.dead || t.conditions.some((c) => CANNOT_ACT.includes(c)))) endDuplicate(room, t);
    grappleSettle(room); // a grapple whose grappler fell or is out of reach ends
  },
  syncSheet(room, t, sync) {
    syncUnderForm(room, t, sync);
    exhaustionAfterSync(t); // the 2014 table's halved maximum stays on top of the sheet's
  },
  moveBlock(room, t) {
    if (t.dead) return `${t.name} halott.`;
    if (isAway(t)) return `${t.name} most nincs itt (${WILD.astral}).`;
    const stuck = t.conditions.find((c) => IMMOBILE.includes(c));
    return stuck ? `${t.name} most nem mozoghat (${conditionName(room, stuck)}).` : null;
  },
  // in combat the turn's remaining movement is the budget; each Dash adds the base speed again
  moveBudget: (room, t) =>
    room.battle.combat.active && t.halted
      ? 0
      : room.battle.combat.active
        ? Math.floor((speedOf(t) * (1 + (t.dashes ?? 0))) / feetPerHex(room)) - t.movementUsed
        : Infinity,
  stepPenalty: reachPenalty,
  afterMove(room, t, from, path) {
    if (room.battle.combat.active) alacrity(room, t, room.battle.combat.turnTokenId === t.id ? 2 : 1); // walked into a paladin's aura
    warnOpportunity(room, t, from, path ?? [{ q: t.q, r: t.r }]);
    zonesOnEntering(room, t, from);
    angelMenace(room, t, false);
    swallowFollows(room, t);
  },
  combatStarted(room) {
    clearOpportunities(room);
    for (const t of room.battle.tokens) resetEconomy(t);
    surpriseAtCombatStart(room);
    initiativeRegains(room);
  },
  combatEnded(room) {
    declineAsks(room);
    clearOpportunities(room);
    delete room.battle.zones;
    for (const t of room.battle.tokens) {
      resetEconomy(t);
      restoreUses(room, t, false); // a fight's breath weapons and legendary actions are back by the next one
      // the effects of a fight end with it: a rage, a die of inspiration, the turn of the last Sneak Attack
      rageEnds(room, t);
      delete t.inspiration;
      delete t.sneakOn;
      delete t.savageOn;
      delete t.savageOn;
      delete t.vexes;
      delete t.sapped;
      plantAtTurnStart(room, t);
      dropRiders(t, (r) => !!r.rounds || !!r.untilTurnStart); // a minute (Divine Favor), a turn (Ebon Might), a Slow is over with the fight
      delete t.cleave;
      delete t.vow;
      delete t.distracted;
      delete t.hadTurn;
      delete t.burning;
      delete t.reckless;
      delete t.attackedOn;
      delete t.attackedIds;
      delete t.struckAt;
      delete t.frenzyOn;
      delete t.preyOn;
      delete t.horde;
      delete t.hordeOn;
      delete t.mdef;
      delete t.reflexTurn;
      delete t.lairLast;
      delete t.huntDefense;
      delete t.superiorPreyOn;
      delete t.surprised;
      delete t.protectedBy;
      delete t.innerHurt;
      delete t.averting;
      delete t.smitedOn;
      delete t.castOn;
      delete t.edge;
      delete t.tides;
      delete t.surgedOn;
      delete t.tameOn;
      delete t.bombOn;
      delete t.menaced;
      delete t.unerringOn;
      delete t.apotheosisOn;
      delete t.bond;
      delete t.wardEdge;
      delete t.bewitch;
      delete t.portentOn;
      delete t.foretold;
      delete t.charge;
      delete t.bladeOn;
      delete t.command;
      delete t.lunarOn;
      delete t.beastMarkOn;
      delete t.psiOn;
      delete t.epitomeOn;
      delete t.duplicate;
      unveil(room, t);
    }
    delete room.battle.combat.resumeAfter;
  },
  extraTurn: thiefsReflexes,
  turnEnded(room, t) {
    clearOpportunities(room); // the offers of this turn (its own moves, its summons') are over
    // a Vow of Enmity counts the paladin's turns (1 minute)
    if (t.vow && --t.vow.rounds <= 0) {
      addLog(room, `⚔ ${publicName(t)}: a Vow of Enmity véget ért.`, t.hidden);
      delete t.vow;
    }
    // a buff with a duration (the 2024 Divine Favor: 1 minute, Ebon Might: the caster's next turn) counts down its caster's turns
    for (const o of room.battle.tokens)
      for (const r of o.riders ?? [])
        if (r.by === t.id && r.rounds) {
          r.rounds -= 1;
          if (r.rounds <= 0) addLog(room, `✨ ${publicName(o)}: a(z) ${r.spell} véget ért.`, o.hidden);
        }
    for (const o of room.battle.tokens) dropRiders(o, (r) => r.by === t.id && r.rounds !== undefined && r.rounds <= 0);
    for (const o of room.battle.tokens)
      if (o.burning?.by === t.id && o.burning.rounds && --o.burning.rounds <= 0) {
        addLog(room, `🔥 ${publicName(o)}: a(z) ${o.burning.spell} véget ért.`, o.hidden);
        delete o.burning;
      }
    // a rage ends early if the barbarian neither attacked nor took damage since its last turn (2014 and 2024)
    if (t.raging && !t.rageFed && !heroOf(room, t)?.rules.some((r) => r.key.startsWith('persistent-rage'))) {
      addLog(room, `😮‍💨 ${publicName(t)} dühe véget ér: ebben a körben nem támadott és nem sebződött.`, t.hidden);
      rageEnds(room, t);
    }
    delete t.rageFed;
    delete t.edge;
    delete t.charge;
    delete t.bewitch;
    delete t.travel;
    if (t.wardEdge) delete t.wardEdge;
    duplicateAtTurnEnd(room, t);
    zonesAtTurnEnd(room, t);
    aurasAtTurnEnd(room, t);
    tickConditionTimers(room, t);
    glowAtTurnEnd(room, t);
    holdSavesAtTurnEnd(room, t);
    surpriseAtTurnEnd(t);
    swallowAtTurnEnd(room, t);
  },
  turnStarted(room, t) {
    lairAtTurnStart(room, t);
    resetEconomy(t);
    // what it summoned acts in this turn: a new one for them too
    for (const o of room.battle.tokens) if (o.summon?.by === t.id && o.initiative === null) resetEconomy(o);
    t.hadTurn = true;
    surpriseAtTurnStart(room, t);
    protectionEnds(room, t); // 2024 Protection: until the protector's next turn
    if (t.veil === 'Disappearing Step') unveil(room, t); // until its next turn
    delete t.reckless; // Reckless Attack: until the barbarian's next turn
    delete t.horde;
    alacrity(room, t, 1);
    survivorAtTurnStart(room, t);
    regenAtTurnStart(room, t);
    plantAtTurnStart(room, t);
    for (const o of room.battle.tokens) dropRiders(o, (r) => r.by === t.id && !!r.untilTurnStart); // the Slow mastery: until the attacker's next turn
    for (const o of room.battle.tokens) if (o.distracted === t.id) delete o.distracted; // a Distracting Strike: until the striker's next turn
    delete t.cleave;
    rechargeAtTurnStart(room, t);
    for (const o of room.battle.tokens) if (o.helpedBy === t.id) delete o.helpedBy; // the Help lasts until the helper's next turn
    announceDying(room, t);
    surgeAtTurnStart(room, t);
    capstonesAtTurnStart(room, t);
    heroismAtTurnStart(room, t); // before the fire and the zones: the temporary hit points take their damage
    zonesAtTurnStart(room, t);
    aurasAtTurnStart(room, t);
    burnAtTurnStart(room, t);
    swallowAtTurnStart(room, t);
    branchesAtTurnStart(room, t);
  },
  conditionsChanged(room, t, before) {
    // the DM took 'concentrating' off by hand: it counts as losing the concentration
    if (before.includes('concentrating') && !t.conditions.includes('concentrating')) {
      // the same as any lost concentration: its zones, mark, rider, blessings and summons end too
      if (t.concentration) breakConcentration(room, t, 'a DM levette');
      else dropZones(room, t.id, true);
    } else if (t.conditions.some((c) => CANNOT_ACT.includes(c) && !before.includes(c))) incapacitatedEndsConcentration(room, t);
  },
  hpChanged(room, t, before) {
    // a 2014 form set to 0 by hand: the hero is back with the hit points they had
    if (t.hp === 0 && t.wild?.own.maxHp !== undefined) {
      const was = shedForm(t);
      addLog(room, `🐾 ${publicName(t)}: a(z) ${was} alak elfogyott, visszaalakul (${t.hp}/${t.maxHp} HP).`, t.hidden);
      return;
    }
    if (before > 0 && t.hp === 0) fallToZero(room, t, 0, false);
    else if (before === 0 && t.hp > 0) wakeUp(room, t);
  },
  sanitizeCharacter: (input, base) => sanitizeCharacter(input, catalogOf(base.rulesetId, base.worldId), base, () => randomBytes(3).toString('hex')),
  characterStats(c) {
    const s = deriveStats(c, catalogOf(c.rulesetId, c.worldId));
    return { maxHp: s.maxHp, ac: s.ac, speed: s.speed, initBonus: s.initiative };
  },
  viewToken(room, t) {
    const out: Partial<TokenView> = {};
    const slots = maxSlotsOf(room, t);
    if (slots) out.slotsMax = slots;
    const hero = heroOf(room, t);
    if (hero) {
      if (hero.rules.length) out.features = featureViews(t, hero);
      const abilities = heroAbilities(hero.d, hero.ctx.level, t);
      if (abilities.length) out.abilities = abilities;
      const bonus = bonusAttacksOf(room, t, hero);
      if (bonus.length) out.bonusAttacks = bonus;
      out.hitDice = hitDiceOf(t, hero);
      const upTo = warMagicUpTo(hero.d.features);
      if (upTo !== null) out.warMagic = upTo;
      if (hasWarCaster(room, t)) out.warCaster = true;
      if (concentrationEdge(room, t)) out.concentrationAdvantage = true;
      const hands = handItems(hero.c.equipment, catalogOf(hero.c.rulesetId, hero.c.worldId).items);
      if (hands.length) out.handItems = hands;
      // Hunter's Lore: what the creature under the hero's Hunter's Mark is immune, resistant and vulnerable to
      const marked =
        t.mark && /hunter's mark/i.test(t.mark.spell) && hero.rules.some((r) => r.key === 'hunters-lore')
          ? room.battle.tokens.find((o) => o.id === t.mark!.targetId)
          : undefined;
      const m = marked ? monsterOf(room, marked) : undefined;
      if (m) out.markLore = { resist: m.resist, immune: [...m.immune, ...m.conditionImmune], vulnerable: m.vulnerable };
    }
    const auras = auraNotes(room, t);
    if (auras.length) out.auras = auras;
    const hits = hitOptionsOf(room, t);
    if (hits.length) out.hitOptions = hits;
    // the beast's picture instead of the hero's portrait
    const form = formOf(room, t);
    if (form?.image) {
      out.portrait = undefined;
      out.monsterImage = form.image;
    }
    return out;
  },
  attackOptions: attackOptionsFor,
};

registerEngine(dnd5e);
