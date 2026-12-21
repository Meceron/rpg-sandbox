// The D&D 5e engine: attacks, damage and dying, death saves, spells and slots, the economy of a turn (action, bonus action,
// reaction), timed conditions. The room core calls it through the RulesEngine interface (see engine.ts).
import { randomBytes } from 'node:crypto';
import {
  pushAway,
  MANEUVERS,
  superiorityDie,
  type Maneuver,
  pushCells,
  pushableSize,
  sanitizeCharacter,
  type Zone,
  deriveStats,
  type ClientMsg,
  type PendingAsk,
  type Token,
  type TokenRider,
  getRuleset,
  hexKey,
  TERRAINS,
  slowsInArea,
  terrainAt,
  distance,
  inBounds,
  fogEnabled,
  ATTACK_LIMITS,
  abilityMod,
  crProficiency,
  rollDamage,
  spellDamage,
  spellDarts,
  spellMark,
  isBlessSpell,
  spellHeroism,
  isSmiteSpell,
  smiteAllowsRanged,
  smitePush,
  smiteWaits,
  spellRider,
  durationRounds,
  asCast,
  effectNote,
  speedBoostOf,
  speedOf,
  acOf,
  statBuffOf,
  dieAtLevel,
  spellTargetCount,
  spellTargetType,
  riderFits,
  riderParts,
  isCreatureType,
  creatureTypeText,
  splitDarts,
  spellBeams,
  spellHealDice,
  areaCells,
  areaBounds,
  describeArea,
  type Ability,
  TURN_STATES,
  heroAttacksPerAction,
  handItems,
  fitHands,
  featKey,
  warMagicCost,
  warMagicUpTo,
  multiattackCount,
  multiattackPlan,
  damageAtZero,
  massiveDamage,
  noDeathSaves,
  rollDeathSave,
  tickConditions,
  attackModifiers,
  characterAttacks,
  checkAttackDice,
  combineMode,
  describeDamage,
  describeToHit,
  type ToHitTerm,
  monsterAttacks,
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
  legendaryResistanceOf,
  resistancePerDay,
  type LegendaryResistance,
  monsterAbilitySpell,
  monsterHitEffect,
  monsterSpellRef,
  type AbilityLimit,
  type AbilitySection,
  type LegendaryInfo,
  type LegendaryOption,
  type AttackOption,
  type DamagePart,
  type RollMode,
  type TokenView,
  RAGE_RESISTED,
  arcaneRecovery,
  featureMax,
  normalizeFeatureName,
  slotPointCost,
  casterKind,
  spellReachFeet,
  summonOf,
  summonChoices,
  pactFamiliarForms,
  pactFixesFamiliar,
  summonMaxCount,
  scaleSpirit,
  spiritVariants,
  isSpirit,
  type SummonInfo,
  type MonsterDef,
  invocationBoost,
  heroFeats,
  empowerDamage,
  metamagicCost,
  metamagicFits,
  metamagicOf,
  METAMAGIC_NOTE,
  TRANSMUTABLE,
  type MetamagicOption,
  type CastBoost,
  type SpellDef,
  type FeatSpell,
  applyPendingPrepared,
  featSpellKey,
  featSpellsOf,
  castableSpells,
  featureRecharge,
  inspirationDie,
  rageDamage,
  sneakDice,
  usageKey,
  type FeatureRule,
  repeatSaveOf,
  type SpellHold,
} from '@rpg/shared';
import { registerEngine, type RulesEngine } from './engine';
import { featureViews, heroOf, hitDiceOf, spendUses, usesLeft, type Hero } from './features5e';
import { castsInForm, formOf, formSave, isMoon, isWildRule, shedForm, syncUnderForm, takeForm, wildChoices } from './wildshape5e';
import { fxArea, fxDamage, fxMove, fxPulse, fxStrike } from '../fx';
import {
  UserError,
  addLog,
  catalogOf,
  clampInt,
  cleanStr,
  feetPerHex,
  findToken,
  getCharacterBook,
  sheetChanged,
  heroCells,
  openCells,
  publicName,
  sightFrom,
  type Actor,
  type Room,
} from '../room-core';

// ---------- attacks ----------

/** Dice for attacks come from the roller's 3D dice; tests (and nothing else) swap the random source. */
let attackRng: () => number = Math.random;
export const setAttackRng = (f: () => number) => (attackRng = f);

/** The bestiary entry behind a token; a Summon spirit as it was scaled when the spell was cast. */
export function monsterOf(room: Room, t: Token): MonsterDef | undefined {
  const m = catalogOf(room.rulesetId, room.worldId).monsters.find((x) => x.id === t.monsterId);
  return m && t.summon?.level !== undefined ? (scaleSpirit(m, t.summon.level, t.summon.attackBonus ?? 0, t.summon.variant) ?? m) : m;
}

// ---------- a monster's limited abilities and legendary actions ----------

interface LimitedUse {
  key: string;
  limit: AbilityLimit;
  name: string;
}

/** The limit on a monster token's entry (Recharge 5–6, X/Day, after a rest) and the key its uses are counted under; null when it has none. */
function limitedUse(room: Room, t: Token, section: AbilitySection, index: number): LimitedUse | null {
  if (!t.monsterId) return null;
  const entry = monsterOf(room, t)?.[section]?.[index];
  const limit = entry ? abilityLimit(entry.name) : null;
  return entry && limit ? { key: abilityKey(section, index), limit, name: abilityBaseName(entry.name) } : null;
}

function checkUsable(t: Token, u: LimitedUse | null): void {
  if (!u || !abilitySpent(u.limit, t.abilityUsed?.[u.key])) return;
  const why = u.limit.kind === 'recharge' ? 'még nem töltődött újra' : u.limit.kind === 'rest' ? 'csak pihenő után jön vissza' : 'a mai használatai elfogytak';
  throw new UserError(`${u.name}: ${why}.`);
}

/** Counts a use of a limited ability; says what is left of it (for the DM's log line). */
function spendUse(t: Token, u: LimitedUse): string {
  const used = (t.abilityUsed?.[u.key] ?? 0) + 1;
  t.abilityUsed = { ...t.abilityUsed, [u.key]: used };
  if (u.limit.kind === 'recharge') return `${u.name} elhasználva (újratöltés ${u.limit.min}–6 a köre elején)`;
  if (u.limit.kind === 'rest') return `${u.name} elhasználva (pihenő után jön vissza)`;
  return `${u.name}: ${Math.max(0, u.limit.per - used)}/${u.limit.per} maradt mára`;
}

/** The legendary option a monster takes now: there is one, it is not the monster's own turn, the pool has enough left. */
function legendaryChoice(room: Room, t: Token, index: unknown): { info: LegendaryInfo; option: LegendaryOption } {
  const m = monsterOf(room, t);
  const info = m ? legendaryOf(m) : null;
  const option = info?.options.find((o) => o.index === Number(index));
  if (!info || !option) throw new UserError(`${t.name}: nincs ilyen legendás akciója.`);
  const late = legendaryWindow(room.battle.combat, room.battle.tokens, t);
  if (late) throw new UserError(late);
  const left = info.uses - (t.legendaryUsed ?? 0);
  if (option.cost > left) throw new UserError(`${t.name}: ${left} legendás akciója maradt ebben a körben, a(z) ${option.name} ${option.cost}-be kerül.`);
  return { info, option };
}

function spendLegendary(room: Room, t: Token, l: { info: LegendaryInfo; option: LegendaryOption }): string {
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
function restoreUses(room: Room, t: Token, long: boolean): void {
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
      const singles = radiantToo(room, t, monsterAttacks(m.actions));
      const plan = multiattackPlan(m.actions, singles);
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
      const singles = shillelagh(t, d.mods.str, characterAttacks(c, d, cat.items, { heldOnly: room.battle.combat.active }));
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

/** The 2024 Circle of the Moon from level 6 (Lunar Radiance): every attack of the form also as Radiant damage. */
function radiantToo(room: Room, t: Token, options: AttackOption[]): AttackOption[] {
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

const CANNOT_ACT = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

function doAttack(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'attack' }>): void {
  const b = room.battle;
  const att = findToken(room, msg.attackerId);
  const tgt = findToken(room, msg.targetId);
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  if (tgt.dead) throw new UserError(`${tgt.name} már halott.`);
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  // in combat an attack is the Attack action (the first one; Multiattack / Extra Attack give more), or a reaction out of turn
  const ownTurn = b.combat.active && b.combat.turnTokenId === att.id;
  // Pact of the Chain / the Legion: the familiar's reaction attack, one of its master's attacks given up for it
  const master = msg.forgo ? forgoMaster(room, att) : null;
  const asReaction = b.combat.active && !ownTurn && (!!msg.reaction || !!master) && (msg.legendary === undefined || msg.legendary === null);
  if (actor.role !== 'dm') {
    if (att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    if (b.combat.active && b.combat.turnTokenId !== att.id && !msg.reaction && !master)
      throw new UserError('Nem a te köröd. (Lehetőségi támadásnál jelöld a reakciót.)');
    const stuck = att.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${att.name} most nem tud támadni (${condName(stuck)}).`);
    // what a player cannot see, they cannot target: hidden tokens, and (with fog of war) what is out of sight
    if (tgt.hidden || (fogEnabled(b) && !openCells(room, sightFrom(room, heroCells(room))).has(hexKey(tgt.q, tgt.r))))
      throw new UserError('Nem látod a célpontot.');
  }

  // the economy binds the DM too (issue #36): a reaction once a round, and in the token's own turn one action (the DM gives one back with ↺)
  if (asReaction && att.reactionUsed) throw new UserError('A reakciód már elhasználtad.');
  // a Cleave or the Light property's extra attack costs no attack of the action (checked below)
  const free = !!msg.cleave || !!msg.offhand || !!msg.horde || !!msg.frenzy || msg.attackId === 'pole';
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
  // the turn an once-a-turn thing is counted by (none out of combat)
  const turnKey = b.combat.active ? `${b.combat.round}:${b.combat.turnTokenId}` : null;
  // Polearm Master: the strike with the butt end is the bonus action after the Attack action
  if (opt.bonusAction && b.combat.active && !legend) {
    if (asReaction) throw new UserError('A nyél végével bónusz cselekvésként ütsz, nem reakcióval.');
    if (!ownTurn) throw new UserError('A nyél végével a saját körödben üthetsz.');
    if (!att.actionUsed) throw new UserError('Előbb támadj az Attack akcióval a rúdfegyverrel.');
    if (att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
  }
  if ([msg.cleave, msg.offhand, msg.horde, msg.frenzy].filter(Boolean).length > 1)
    throw new UserError('Egy támadás csak egyféle plusz támadás lehet (Cleave, könnyű fegyver, Horde Breaker, Frenzy).');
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
    if (!hero.d.features.some((f) => /^two-weapon fighting$/i.test(f.name.trim()))) opt = withoutAbilityMod(opt);
  }
  // a Battle Master's maneuver: a superiority die on this attack (checked now, spent when it is used)
  const maneuver = msg.maneuver ? MANEUVERS.find((m) => m.key === msg.maneuver) : undefined;
  if (msg.maneuver && !maneuver) throw new UserError('Ismeretlen manőver.');
  const supRule = maneuver ? hero?.rules.find((r) => r.key === 'superiority') : undefined;
  const supDie = supRule ? superiorityDie(hero!.ctx.level) : 0;
  if (maneuver) {
    if (!supRule) throw new UserError('Ehhez nincsenek fölénykockáid (Battle Master).');
    if (opt.source !== 'weapon' && opt.source !== 'unarmed') throw new UserError('A manőver fegyveres (vagy pusztakezes) támadásra jár.');
    if ((usesLeft(att, supRule, hero!.ctx) ?? 1) <= 0) throw new UserError('Elfogytak a fölénykockáid (rövid pihenőig).');
    if (maneuver.when === 'bonus' && b.combat.active && att.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad (a csel az).');
  }

  const mods = attackModifiers(
    att.helpedBy ? [...att.conditions, 'helped'] : att.conditions,
    tgt.dodging ? [...tgt.conditions, 'dodging'] : tgt.conditions,
    ft <= feetPerHex(room) ? Math.min(ft, 5) : ft,
    melee,
  ); // next door counts as 5 ft whatever the hex size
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
  // Assassinate: a creature that has not had a turn in this fight yet is attacked with advantage (2024: in the first round)
  const assassin = !!hero && heroHas('assassinate');
  const assassin24 = assassin && /\binitiative\b/i.test(featureTextOf(hero!, 'assassinate'));
  if (assassin && b.combat.active && !tgt.hadTurn && (!assassin24 || b.combat.round === 1)) mods.adv.push('Assassinate');
  if (att.sapped) mods.dis.push('sap');
  // Reckless Attack: the barbarian's Strength attacks, and every attack at a reckless barbarian, go with advantage
  if (recklessAdv) mods.adv.push('Reckless Attack');
  if (tgt.reckless) mods.adv.push('Reckless Attack (célpont)');
  // the Hunter's Defensive Tactics: Escape the Horde (an opportunity attack at the hunter), Multiattack Defense (a creature that hit it)
  const tgtHero = tgt.kind === 'pc' ? heroOf(room, tgt) : null;
  const tgtHas = (key: string) => !!tgtHero?.rules.some((r) => r.key === key);
  if (offer && !offer.react && tgtHas('escape-the-horde')) mods.dis.push('Escape the Horde');
  const mdef = tgt.mdef && tgt.mdef.by === att.id && tgt.mdef.turn === turnKey && tgtHas('multiattack-defense');
  const mdef24 = mdef && tgtHero!.d.features.some((f) => /^defensive tactics$/i.test(f.name.trim()) && /\bMultiattack Defense\b/i.test(f.text ?? ''));
  if (mdef24) mods.dis.push('Multiattack Defense');
  const acPlus = mdef && !mdef24 ? 4 : 0; // the 2014 one: +4 AC against the creature for the rest of the turn
  // armor the hero is not trained with: disadvantage on every attack roll with Strength or Dexterity (a weapon, a fist)
  if (hero?.d.untrainedArmor && !att.wild && (opt.source === 'weapon' || opt.source === 'unarmed')) mods.dis.push('páncél jártasság nélkül');
  const why = (ids: string[]) => ids.map(condName);
  const dis = [...why(mods.dis), ...(farShot ? ['nagy távolság'] : [])];
  const adv = why(mods.adv);
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';
  const mode = combineMode({ ...mods, dis: farShot ? [...mods.dis, 'far'] : mods.dis }, manual);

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
      const slots = maxSlotsOf(att) ?? [];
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
  // the turn's economy is spent now that the attack is certain to happen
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
  } else if (msg.frenzy) {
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
      const more = attacksPerAction(room, att) - 1;
      if (more > 0) att.attacksLeft = more;
    }
  } else if (asReaction) att.reactionUsed = true;
  if (master) {
    // one attack of the master's Attack action goes (its first one starts the action)
    if (master.attacksLeft) {
      master.attacksLeft -= 1;
      if (master.attacksLeft <= 0) delete master.attacksLeft;
    } else {
      master.actionUsed = true;
      const more = attacksPerAction(room, master) - 1;
      if (more > 0) master.attacksLeft = more;
    }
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
  let res = attackWith(opt.bonus + blessed.add + riderHit + powerHit);
  // the parts of the bonus, by name in the log (#20): the weapon's attack bonus, Bless's d4, a buff's own bonus
  const terms: ToHitTerm[] = [
    { name: 'AB', value: opt.bonus },
    ...(power ? [{ name: power, value: powerHit }] : []),
    ...(blessed.add ? [{ name: 'Bless', die: '1d4', value: blessed.add }] : []),
    ...riders.filter((r) => r.attackBonus).map((r) => ({ name: r.spell, value: r.attackBonus! })),
  ];
  // Precision Attack: a missed roll gets the superiority die (spent, hit or not)
  let precise = 0;
  if (maneuver?.when === 'miss' && !res.hit && !res.fumble) {
    precise = 1 + Math.floor(attackRng() * supDie);
    spendUses(att, supRule!, 1);
    res = attackWith(opt.bonus + blessed.add + riderHit + powerHit + precise, res.d20);
    terms.push({ name: 'Precision Attack', die: `1d${supDie}`, value: precise });
  }
  // a die of Bardic Inspiration turns a miss into a hit when it is enough (it is kept when it is not)
  let inspired = 0;
  if (!res.hit && !res.fumble && att.inspiration) {
    const roll = 1 + Math.floor(attackRng() * att.inspiration);
    if (res.toHit + roll >= acOf(tgt) + acPlus) {
      res = attackWith(opt.bonus + blessed.add + riderHit + powerHit + precise + roll, res.d20);
      terms.push({ name: 'Inspiráció', die: `1d${att.inspiration}`, value: roll });
      inspired = roll;
      delete att.inspiration;
    }
  }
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
  const dodging =
    res.hit &&
    dealt > 0 &&
    b.combat.active &&
    !att.hidden &&
    !tgt.reactionUsed &&
    !tgt.asks?.some((a) => a.kind === 'dodge') &&
    !tgt.conditions.some((c) => CANNOT_ACT.includes(c)) &&
    !!heroOf(room, tgt)?.rules.some((r) => r.key === 'uncanny-dodge');
  // a blow from close by is a jump at the target; a hand-typed attack may "reach" across the room, that one flies
  const lunges = melee && ft <= Math.max(15, feetPerHex(room));
  fxStrike(att, tgt, lunges ? 'melee' : 'arrow', res.hit ? (res.crit ? 'crit' : 'hit') : 'miss', opt.damage[0]?.type);
  const h = res.hit && !dodging ? hurt(tgt, dealt) : { before: tgt.hp, dropped: false, downHit: false };
  const before = h.before;

  // the log: the table sees what happened (the target's AC only when it is a hero's), the DM also the numbers behind it
  const A = publicName(att);
  const T = publicName(tgt);
  const secret = att.hidden || tgt.hidden;
  const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
  const shown = `⚔ ${A} → ${T} (${opt.name}): ${describeToHit(res, terms)}${tgt.kind === 'pc' ? ` vs AC ${acOf(tgt)}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`;
  addLog(room, shown, secret);
  if (blessed.add) addLog(room, `   🙏 ${blessed.note.trim().replace(/^\(|\)$/g, '')} a támadásra.`, secret);
  if (inspired) addLog(room, `   🎶 ${A} inspirációs kockája: +${inspired} – a támadás célba talált.`, secret);
  if (res.hit && sneak)
    addLog(room, `   🗡 Settenkedő támadás: +${sneakDice(hero!.ctx.level)} sebzés${surprising ? ` (+${surprising}: Assassinate, első kör)` : ''}.`, secret);
  if (res.hit && smite) addLog(room, `   ✨ Isteni sújtás (${smite}. szintű hely): +${smiteDice} sugárzó sebzés.`, secret);
  if (smiteSpell && !res.hit && !armed) addLog(room, `   ↳ A(z) ${smiteSpell.name} nem sült el: a hely és a bónusz cselekvés megmaradt.`, secret);
  if (smiteSpell && !res.hit && armed) addLog(room, `   ↳ A(z) ${smiteSpell.name} tovább vár a következő találatra.`, secret);
  if (res.hit && smiteSpell) smiteLands(room, att, tgt, smiteSpell, smiteSlot, smiteInfo!, smitePart, secret, armed);
  if (res.hit && marked) addLog(room, `   🎯 ${marked.spell}: +${marked.dice}${marked.type ? ` ${marked.type}` : ''} sebzés a megjelölt célpontnak.`, secret);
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
    `   ↳ AC ${acOf(tgt)}${notes.length ? `; ${notes.join('; ')}` : ''}${res.hit && !dodging ? `; ${T}: ${before} → ${tgt.hp}/${tgt.maxHp} HP` : ''}`,
    true,
  );
  if (res.hit && !dodging) afterHurt(room, tgt, h, dealt, res.crit, att);
  if (dodging) {
    const full = dealt;
    const crit = res.crit;
    ask(room, tgt, 'dodge', `${A} találata: ${full} sebzés`, (use) => {
      const can = use && !tgt.reactionUsed && !tgt.conditions.some((c) => CANNOT_ACT.includes(c));
      if (can) tgt.reactionUsed = true;
      const taken = can ? Math.floor(full / 2) : full;
      const hh = hurt(tgt, taken);
      const why = can
        ? `Rendkívüli kitérése (reakció): a sebzés fele (${full} → ${taken})`
        : use
          ? `nem tud kitérni (nincs reakciója): ${taken} sebzés`
          : `nem tér ki: ${taken} sebzés`;
      addLog(room, `   🤸 ${T} ${why}.`, secret);
      addLog(room, `   ↳ ${T}: ${hh.before} → ${tgt.hp}/${tgt.maxHp} HP`, true);
      afterHurt(room, tgt, hh, taken, crit, att);
    });
  }
  if (opt.mastery) applyMastery(room, att, tgt, opt, res.hit, dealt, secret, { noPush: !!msg.noPush, turnKey, cleaving: !!msg.cleave });
  // a monster's hit that grapples, knocks prone, poisons ... (its statblock text after "Hit:")
  if (res.hit && opt.source === 'monster' && !msg.custom) monsterHitFollows(room, att, tgt, opt, secret);
  // a maneuver on a hit: its die is spent, its effect follows (the feint's die went with the bonus action)
  if (maneuver && maneuver.when === 'hit' && res.hit) spendUses(att, supRule!, 1);
  if (maneuver && maneuver.when !== 'miss' && res.hit) addLog(room, `   ⚔ ${maneuver.name}: +1d${supDie} sebzés (fölénykocka).`, secret);
  if (precise) addLog(room, `   ⚔ Precision Attack: +${precise} a találatra (fölénykocka)${res.hit ? ', célba talált' : ', így sem talált'}.`, secret);
  if (maneuver && maneuver.when === 'hit' && res.hit) applyManeuver(room, att, tgt, maneuver, hero!, secret);
  if (res.hit && colossus) {
    if (turnKey) att.preyOn = turnKey;
    addLog(room, `   🏹 Colossus Slayer: +1d8 sebzés a sebesült célpontnak.`, secret);
  }
  if (res.hit && frenzyDice) {
    if (turnKey) att.frenzyOn = turnKey;
    addLog(room, `   😡 Frenzy: +${frenzyDice} sebzés (vakmerő támadás dühöngés közben).`, secret);
  }
  if (msg.frenzy) addLog(room, `   😡 Frenzy: a támadás bónusz cselekvés volt.`, secret);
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
}

/** The mastery of a weapon (2024). Vex, Sap, Topple and Graze are applied; the others move tokens or add attacks, so the table is told. */
function applyMastery(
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
      if (total < dc) addCondition(tgt, 'prone');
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

// ---------- damage in general: HP, the dying state, concentration ----------

/** The effect of a Battle Master's maneuver on a hit: a save against the maneuver DC (8 + proficiency + Strength or Dexterity). */
function applyManeuver(room: Room, att: Token, tgt: Token, m: Maneuver, hero: Hero, secret: boolean): void {
  const A = publicName(att);
  const T = publicName(tgt);
  const say = (text: string) => addLog(room, `   ⚔ ${m.name}: ${text}`, secret);
  if (tgt.dead) return;
  if (m.key === 'distracting') {
    tgt.distracted = att.id;
    return say(`a következő támadás ${T} ellen (nem ${A} részéről, ${A} következő köréig) előnnyel megy.`);
  }
  if (!m.save) return;
  if (m.maxSize && !pushableSize(sizeOf(room, tgt), m.maxSize)) return say(`${T} túl nagy ehhez.`);
  const ability = m.save;
  const dc = 8 + hero.d.proficiency + Math.max(hero.d.mods.str, hero.d.mods.dex);
  const blessed = blessDie(tgt);
  const { d20, note } = saveD20(tgt, ability);
  saveThen(room, tgt, ability, dc, d20 + saveBonusOf(room, tgt, ability) + blessed.add, (total) => {
    const fail = total < dc;
    let what = 'ellenáll';
    if (fail && m.key === 'trip') {
      if (!tgt.conditions.includes('prone')) addCondition(tgt, 'prone');
      what = 'a földre kerül';
    } else if (fail && m.key === 'pushing') what = '15 lábbal hátrébb lökik';
    else if (fail && m.key === 'menacing') {
      if (immuneTo(tgt, 'frightened')) what = 'nem rémíthető meg';
      else {
        addCondition(tgt, 'frightened');
        (tgt.conditionTurns ??= {}).frightened = 1;
        what = `megrémül (${A} elől) a következő köre végéig`;
      }
    } else if (fail && m.key === 'disarming') what = 'elejti, amit a kezében tart (a DM teszi le a lába elé)';
    else if (fail && m.key === 'goading') what = `hátránnyal támad mindenkit, aki nem ${A}, ${A} következő körének végéig (a DM tartja számon)`;
    say(`${T} ${ability.toUpperCase()}-mentője ${d20}${note} → ${total}${blessed.note} (DC ${dc}): ${what}.`);
    if (fail && m.key === 'pushing') repel(room, att, tgt, { pushFt: 15, pushMaxSize: 'L' }, m.name);
  });
}

/** Sentinel's Halt: the creature's Speed is 0 for the rest of the turn; it stands where the opportunity attack struck it (if that cell is free). */
function halt(room: Room, att: Token, t: Token, at: { q: number; r: number }, secret: boolean): void {
  t.halted = true;
  if ((t.q !== at.q || t.r !== at.r) && !room.battle.tokens.some((o) => o.id !== t.id && o.q === at.q && o.r === at.r)) {
    fxMove(t, 'push', [{ q: t.q, r: t.r }, at]);
    t.q = at.q;
    t.r = at.r;
  }
  addLog(room, `   🛑 Sentinel: ${publicName(t)} megáll ${publicName(att)} mellett, ebben a körben már nem mozoghat.`, secret);
}

/** Whether a token can take a reaction now (alive, able to act, its reaction free). */
const canReact = (t: Token): boolean => !t.dead && t.hp > 0 && !t.reactionUsed && !t.conditions.some((c) => CANNOT_ACT.includes(c));

/**
 * Sentinel: after a creature within 5 ft of a sentinel attacks a target other than it (2014; not a target with Sentinel) or hits one
 * (2024), the sentinel is offered an attack at it with its reaction.
 */
function sentinelWatch(room: Room, att: Token, tgt: Token, hit: boolean): void {
  if (att.hidden) return;
  const guarded = heroOf(room, tgt)?.rules.some((r) => r.key === 'sentinel' || r.key === 'sentinel-2014');
  for (const e of room.battle.tokens) {
    if (e.id === att.id || e.id === tgt.id || e.kind === att.kind || !canReact(e) || distance(e, att) > 1) continue;
    const rules = heroOf(room, e)?.rules ?? [];
    const old = rules.some((r) => r.key === 'sentinel-2014') && !guarded;
    if (!old && !(hit && rules.some((r) => r.key === 'sentinel'))) continue;
    offerOpportunity(room, e, att, `${publicName(att)} ${hit ? 'eltalálta' : 'megtámadta'} ${publicName(tgt)} lényt ${publicName(e)} mellett: Sentinel`);
  }
}

/** Sentinel (2024): a creature next to the sentinel takes the Disengage action: the sentinel is offered an opportunity attack at it. */
function sentinelDisengage(room: Room, t: Token): void {
  if (t.hidden || !room.battle.combat.active) return;
  for (const e of room.battle.tokens)
    if (e.kind !== t.kind && canReact(e) && distance(e, t) <= 1 && heroOf(room, e)?.rules.some((r) => r.key === 'sentinel'))
      offerOpportunity(room, e, t, `${publicName(t)} kitér ${publicName(e)} mellett: Sentinel`);
}

/** An offer of a reaction attack, struck where the creature stands now (it lasts until the turn ends). */
function offerOpportunity(room: Room, e: Token, t: Token, why: string, react = false): void {
  e.opportunity = [...(e.opportunity ?? []).filter((o) => o.id !== t.id), { id: t.id, q: t.q, r: t.r, ...(react ? { react } : {}) }];
  addLog(room, `⚠ ${why}, támadás reakcióval!`, t.hidden);
}

/** Savage Attacker of the 2014 book: "a melee weapon attack" (the 2024 one: any weapon hit). */
function savageMeleeOnly(hero: Hero): boolean {
  const feat = heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).find((f) => featKey(f.name) === 'savageattacker');
  return /melee weapon attack/i.test(feat?.text ?? '');
}

/** Take HP off a token; says what happened (it dropped to 0, or was hit while already down). */
function hurt(t: Token, total: number): { before: number; dropped: boolean; downHit: boolean; shed?: string } {
  fxDamage(t, total);
  if (t.raging && total > 0) t.rageFed = true; // damage taken keeps the rage going
  let before = t.hp;
  // temporary hit points take the damage first
  const soak = Math.min(t.tempHp ?? 0, Math.max(0, total));
  if (soak) {
    t.tempHp! -= soak;
    if (!t.tempHp) delete t.tempHp;
  }
  const through = total - soak;
  // a 2014 Wild Shape: the beast's hit points run out, the hero is back and takes what is left over
  if (t.wild?.own.maxHp !== undefined && through >= before && before > 0) {
    const shed = shedForm(t)!;
    before += t.hp;
    t.hp = Math.max(0, before - through);
    return { before, dropped: t.hp === 0, downHit: false, shed };
  }
  t.hp = Math.max(0, before - through);
  return { before, dropped: before > 0 && t.hp === 0, downHit: before === 0 };
}

// ---------- damage resistance, immunity, vulnerability ----------

const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];
/** What may follow the types of a statblock entry that only holds against mundane blows ("from nonmagical attacks that aren't silvered"). */
const MUNDANE_ONLY =
  /^(?:from )?non-?magical attacks?(?: that aren't (?:silvered|adamantine)| not made with silvered weapons)?$|^that (?:is|are) non-?magical$/;

/** The damage types of one statblock entry, and whether it only holds against nonmagical blows; null: a condition the game does not judge. */
export function readDamageEntry(entry: string): { types: string[]; mundane: boolean } | null {
  const text = entry.toLowerCase().replace(/[;,]/g, ' ').replace(/\s+/g, ' ').trim();
  const types = DAMAGE_TYPES.filter((d) => new RegExp(`\\b${d}\\b`).test(text));
  if (!types.length) return null;
  const rest = text
    .replace(new RegExp(`\\b(?:${DAMAGE_TYPES.join('|')}|and|damage)\\b`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rest) return { types, mundane: false };
  return MUNDANE_ONLY.test(rest) ? { types, mundane: true } : null; // silvered / adamantine weapons count as nonmagical ones here
}

interface DamageMods {
  resist: string[];
  immune: string[];
  vulnerable: string[];
  /** The types resisted / ignored only when the blow is not magical. */
  resistMundane: string[];
  immuneMundane: string[];
}

/** A creature's damage resistances, immunities and vulnerabilities: a monster's statblock, and a raging hero's resistance to the weapon kinds. */
function damageModsOf(room: Room, t: Token): DamageMods {
  const out: DamageMods = { resist: [], immune: [], vulnerable: [], resistMundane: [], immuneMundane: [] };
  const m = t.monsterId && !t.wild ? monsterOf(room, t) : undefined;
  const take = (entries: string[] | undefined, all: string[], mundane: string[] | null) => {
    for (const e of entries ?? []) {
      const r = readDamageEntry(e);
      if (!r) continue;
      if (r.mundane && mundane) mundane.push(...r.types);
      else if (!r.mundane) all.push(...r.types);
    }
  };
  if (m) {
    take(m.resist, out.resist, out.resistMundane);
    take(m.immune, out.immune, out.immuneMundane);
    take(m.vulnerable, out.vulnerable, null);
  }
  if (t.raging) out.resist.push(...RAGE_RESISTED);
  return out;
}

/**
 * The damage as the creature takes it, part by part: an immune type does nothing, a resisted one half (rounded down), a vulnerable one
 * double. `half`: a successful save's half comes first. Unchanged parts keep the total as it was given (the Reduce spell's shrink ...).
 */
/** The kinds of the damage a creature took last (Undead Fortitude asks whether it was radiant). */
let lastTaken: { id: string; types: string[] } = { id: '', types: [] };

function damageTaken(
  room: Room,
  t: Token,
  parts: { type: string; total: number }[],
  total: number,
  { magical = false, half = false }: { magical?: boolean; half?: boolean } = {},
): { total: number; note: string } {
  const mods = damageModsOf(room, t);
  lastTaken = { id: t.id, types: parts.filter((p) => p.total > 0).map((p) => p.type.toLowerCase()) };
  // Regeneration stops for the creature's next turn when it takes the damage its trait names ("acid or fire")
  if (t.monsterId && total > 0) {
    const regen = traitText(room, t, /^regeneration\b/i);
    const stop = regen ? /takes ([a-z ,]+?) damage,? this trait doesn['’]t function/i.exec(regen) : null;
    if (stop && lastTaken.types.some((ty) => new RegExp(`\\b${ty}\\b`, 'i').test(stop[1]))) t.regenOff = true;
  }
  const notes: string[] = [];
  let changed = false;
  const sum = parts.reduce((acc, p) => {
    const type = p.type.toLowerCase();
    const base = half ? Math.floor(p.total / 2) : p.total;
    if (mods.immune.includes(type) || (!magical && mods.immuneMundane.includes(type))) {
      changed = true;
      notes.push(`${type}: immunis`);
      return acc;
    }
    const resisted = mods.resist.includes(type) || (!magical && mods.resistMundane.includes(type));
    const vulnerable = mods.vulnerable.includes(type);
    if (resisted === vulnerable) return acc + base; // both: they cancel out
    changed = true;
    notes.push(`${type}: ${resisted ? 'ellenálló (fele)' : 'sérülékeny (dupla)'}`);
    return acc + (resisted ? Math.floor(base / 2) : base * 2);
  }, 0);
  if (!changed) return { total: half ? Math.floor(total / 2) : total, note: '' };
  return { total: sum, note: ` (${[...new Set(notes)].join(', ')})` };
}

/** The log of a resisted / ignored / doubled damage: a raging hero's for everybody, a monster's statblock only for the DM. */
function resistLine(room: Room, t: Token, rolled: number, taken: { total: number; note: string }, secret: boolean): void {
  const T = publicName(t);
  if (t.raging && !t.monsterId) addLog(room, `   🛡 ${T} dühöng: a fizikai sebzés fele (${rolled} → ${taken.total}).`, secret);
  else addLog(room, `   🛡 ${T}: ${rolled} → ${taken.total} sebzés${taken.note}.`, true);
}

/** The parts of a roll, as damageTaken takes them. */
const partsOf = (damage: { part: DamagePart; total: number }[]) => damage.map((d) => ({ type: d.part.type, total: d.total }));

/** A weapon blow that counts as magical: a magic item, a spell on the weapon (Magic Weapon, Elemental Weapon, Shillelagh), or a monster whose weapon attacks are magical. */
function magicalBlow(room: Room, att: Token, opt: AttackOption, riders: TokenRider[]): boolean {
  if (riders.some((r) => r.weaponId || r.weaponDie || (r.weaponOnly && r.attackBonus))) return true;
  if (opt.itemId) {
    const hero = heroOf(room, att);
    const item = hero ? catalogOf(hero.c.rulesetId, hero.c.worldId).items.find((i) => i.id === opt.itemId) : undefined;
    if (item?.rarity) return true;
  }
  const m = att.monsterId ? monsterOf(room, att) : undefined;
  return !!m?.traits.some((tr) => /weapon attacks are magical/i.test(tr.text ?? ''));
}

/**
 * Undead Fortitude: damage that drops the creature to 0 asks a Constitution save, DC 5 + the damage; a success leaves it at 1 hit point.
 * Not against radiant damage or a critical hit. True: it stays up.
 */
function undeadFortitude(room: Room, t: Token, total: number, crit: boolean): boolean {
  if (!t.monsterId || crit || !hasTrait(room, t, /^undead fortitude\b/i)) return false;
  if (lastTaken.id === t.id && lastTaken.types.includes('radiant')) return false;
  const dc = 5 + total;
  const { d20, note } = saveD20(t, 'con');
  const got = d20 + saveBonusOf(room, t, 'con');
  const ok = got >= dc;
  addLog(room, `   🧟 ${publicName(t)} Undead Fortitude: CON-mentő ${d20}${note} → ${got} (DC ${dc}) – ${ok ? 'talpon marad 1 HP-val' : 'elesik'}.`, t.hidden);
  if (ok) t.hp = 1;
  return ok;
}

/** Regeneration: the monster regains its hit points at the start of its turn, unless the damage its trait names stopped it. */
function regenAtTurnStart(room: Room, t: Token): void {
  if (!t.monsterId) return;
  const off = t.regenOff;
  delete t.regenOff;
  const text = traitText(room, t, /^regeneration\b/i);
  const n = text ? /regains (\d+) hit points/i.exec(text) : null;
  if (!n || t.dead || t.hp <= 0) return;
  if (off) return addLog(room, `🔥 ${publicName(t)}: a Regeneration most nem működik.`, t.hidden);
  const before = t.hp;
  t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + Number(n[1])));
  if (t.hp > before) addLog(room, `💚 ${publicName(t)}: Regeneration, +${t.hp - before} HP.`, t.hidden);
}

/** Magic Resistance: a monster with it saves against spells with advantage (the reason for the log, or ''). */
function magicResistance(room: Room, t: Token): string {
  return hasTrait(room, t, /^magic resistance\b/i) ? 'Magic Resistance' : '';
}

/** Steel Will (2014 Hunter): advantage on a save against being frightened. */
function steelWill(room: Room, t: Token, conditions: string[]): string {
  return conditions.includes('frightened') && !!heroOf(room, t)?.rules.some((r) => r.key === 'steel-will') ? 'Steel Will' : '';
}

/** Evasion (a rogue, a monk, the 2014 Hunter): a Dexterity save for half damage gives none on a success, half on a failure. */
function evades(room: Room, t: Token, ability: Ability, half: boolean): boolean {
  if (!half || ability !== 'dex' || t.kind !== 'pc' || t.conditions.some((c) => CANNOT_ACT.includes(c))) return false;
  return !!heroOf(room, t)?.rules.some((r) => r.key === 'evasion');
}

/** Whether a monster's statblock has a trait by this name (Pack Tactics, Magic Resistance ...). */
function hasTrait(room: Room, t: Token, name: RegExp): boolean {
  return !!monsterOf(room, t)?.traits.some((tr) => name.test(tr.name.trim()));
}

/** The text of a monster's trait (Regeneration ...), or undefined. */
function traitText(room: Room, t: Token, name: RegExp): string | undefined {
  return monsterOf(room, t)?.traits.find((tr) => name.test(tr.name.trim()))?.text ?? undefined;
}

/** What a monster's hit does besides its damage: a grapple (escape DC), a condition with no save, a saving throw with damage and conditions. */
function monsterHitFollows(room: Room, att: Token, tgt: Token, opt: AttackOption, secret: boolean): void {
  const m = monsterOf(room, att);
  const index = /^m(\d+)$/.exec(opt.id);
  const action = m && index ? m.actions[Number(index[1])] : undefined;
  const fx = monsterHitEffect(action?.text);
  if (!fx || tgt.dead) return;
  const T = publicName(tgt);
  const say = (text: string) => addLog(room, `   ↳ ${opt.name}: ${text}`, secret);
  if (fx.maxSize && !pushableSize(sizeOf(room, tgt), fx.maxSize)) return say(`${T} túl nagy a hatáshoz.`);
  const give = (c: string, rounds?: number) => {
    if (immuneTo(tgt, c) || (c === 'grappled' && tgt.hp <= 0)) return false;
    addCondition(tgt, c);
    if (rounds) (tgt.conditionTurns ??= {})[c] = rounds;
    return true;
  };
  if (fx.grapple && give('grappled')) {
    if (fx.grapple.restrained) give('restrained');
    say(`${T} megragadva (szabadulás DC ${fx.grapple.escape})${fx.grapple.restrained ? ', és Megkötözött, amíg a fogás tart' : ''}.`);
  }
  const free = fx.conditions.filter((c) => give(c));
  if (free.length) say(`${T}: ${free.map((c) => conditionName(room, c)).join(', ')}.`);
  incapacitatedEndsConcentration(room, tgt);
  const sv = fx.save;
  if (!sv || tgt.dead) return;
  const blessed = blessDie(tgt);
  const { d20, note } = saveD20(tgt, sv.ability, false, steelWill(room, tgt, sv.conditions));
  saveThen(room, tgt, sv.ability, sv.dc, d20 + saveBonusOf(room, tgt, sv.ability) + blessed.add, (total) => {
    const ok = total >= sv.dc;
    const rolled = sv.damage.length ? rollDamage(sv.damage, undefined, attackRng) : { damage: [], total: 0 };
    const evade = sv.damage.length > 0 && evades(room, tgt, sv.ability, sv.half);
    const taken = ok && (!sv.half || evade) ? { total: 0, note: '' } : damageTaken(room, tgt, partsOf(rolled.damage), rolled.total, { half: ok || evade });
    if (evade) say(`${T}: Evasion – ${ok ? 'semmi sebzés' : 'csak a fele'}.`);
    const got = ok ? [] : sv.conditions.filter((c) => give(c, sv.conditionRounds));
    say(
      `${T} ${sv.ability.toUpperCase()}-mentője: ${d20}${note} → ${total} (DC ${sv.dc}) – ${ok ? 'sikeres' : 'sikertelen'}${taken.total ? `, ${taken.total} sebzés${ok ? ' (a fele)' : ''} (${describeParts(rolled.damage)})` : ''}${got.length ? `; ${got.map((c) => conditionName(room, c)).join(', ')}${sv.conditionRounds ? ` (${sv.conditionRounds} kör)` : ''}` : ''}.`,
    );
    if (taken.total > 0) {
      const h = hurt(tgt, taken.total);
      addLog(room, `   ↳ ${T}: ${h.before} → ${tgt.hp}/${tgt.maxHp} HP`, true);
      afterHurt(room, tgt, h, taken.total, false, att);
    }
    if (got.length) incapacitatedEndsConcentration(room, tgt);
    // "The target can repeat the saving throw at the end of each of its turns": the server rolls it, a success ends the conditions
    if (got.length && /repeat the saving throw at the end of each of its turns/i.test(action?.text ?? ''))
      addHold(tgt, { by: att.id, spell: opt.name, conditions: got, save: { ability: sv.ability, dc: sv.dc } });
  });
}

/** What follows damage: falling (or the death saves of a downed hero), and the Constitution save that keeps a spell going. */
function afterHurt(room: Room, t: Token, h: ReturnType<typeof hurt>, total: number, crit: boolean, by?: Token): void {
  if (h.shed) addLog(room, `🐾 ${publicName(t)}: a(z) ${h.shed} alak elfogyott, visszaalakul (${t.hp}/${t.maxHp} HP).`, t.hidden);
  if (h.dropped && undeadFortitude(room, t, total, crit)) return;
  if (h.dropped) {
    fallToZero(room, t, total - h.before);
    breakConcentration(room, t, 'elesett');
    if (by) darkOnesBlessing(room, by, t);
  } else if (h.downHit) damageWhileDown(room, t, total, crit);
  else if (total > 0) concentrationCheck(room, t, total);
  if (by && total > 0) retaliation(room, t, by);
}

/** Retaliation (Berserker): a creature within 5 ft that hurt the barbarian draws a melee attack with its reaction. */
function retaliation(room: Room, t: Token, by: Token): void {
  if (!room.battle.combat.active || by.id === t.id || by.kind === t.kind || by.dead || !canReact(t) || distance(t, by) > 1) return;
  if (!heroOf(room, t)?.rules.some((r) => r.key === 'retaliation')) return;
  offerOpportunity(room, t, by, `${publicName(by)} megsebezte ${publicName(t)}-t: Retaliation`, true);
}

/** Dark One's Blessing (Fiend warlock): a hostile creature dropped to 0 gives Charisma + the warlock's level temporary hit points (at least 1). */
function darkOnesBlessing(room: Room, by: Token, t: Token): void {
  if (by.id === t.id || by.kind === t.kind || by.dead) return;
  const hero = heroOf(room, by);
  if (!hero?.rules.some((r) => r.key === 'dark-ones-blessing')) return;
  const gain = Math.max(1, hero.d.mods.cha + hero.ctx.level);
  if ((by.tempHp ?? 0) >= gain) return; // temporary hit points do not add up: the bigger stays
  by.tempHp = gain;
  addLog(room, `😈 ${publicName(by)}: Dark One's Blessing, ${gain} ideiglenes HP.`, by.hidden);
}

/** An incapacitated creature (paralyzed, stunned ...) cannot keep a spell going. */
function incapacitatedEndsConcentration(room: Room, t: Token): void {
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (stuck && (t.conditions.includes('concentrating') || t.concentration)) breakConcentration(room, t, conditionName(room, stuck));
}

function breakConcentration(room: Room, t: Token, why: string): void {
  if (!t.conditions.includes('concentrating') && !t.concentration) return;
  const spell = t.concentration;
  t.conditions = t.conditions.filter((c) => c !== 'concentrating');
  if (t.conditionTurns) {
    delete t.conditionTurns.concentrating;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  delete t.concentration;
  delete t.concentrationSaves;
  delete t.mark; // Hunter's Mark, Hex
  for (const o of room.battle.tokens) dropRiders(o, (r) => r.by === t.id && !!r.concentration); // Fount of Moonlight, Elemental Weapon ...
  for (const o of room.battle.tokens) if (o.burning?.by === t.id && o.burning.concentration) delete o.burning; // the 2014 Searing Smite
  delete t.smiteReady; // a 2014 smite that never landed
  for (const o of room.battle.tokens) if (o.blessed?.by === t.id) delete o.blessed; // Bless
  for (const o of room.battle.tokens) if (o.heroism?.by === t.id) endHeroism(o);
  addLog(room, `🧠 ${publicName(t)} elvesztette a koncentrációját${spell ? ` (${spell})` : ''}: ${why}.`, t.hidden);
  for (const o of room.battle.tokens) releaseHolds(room, o, (h) => h.by === t.id && !!h.concentration); // Hold Person's paralysis
  dropZones(room, t.id, true);
  dismissSummons(room, t.id, (s) => !!s.concentration);
}

// ---------- conditions held by a spell: Hold Person, Hold Monster, Blindness/Deafness ... ----------

/** Tie conditions to the spell that put them on (a cast again on the same creature replaces the old tie). */
function addHold(t: Token, h: SpellHold): void {
  const holds = (t.spellHolds ?? []).filter((o) => !(o.by === h.by && o.spell === h.spell));
  t.spellHolds = [...holds, h];
}

/** End the holds `which` picks: their conditions go, unless another spell still holds the creature with one of them. */
function releaseHolds(room: Room, t: Token, which: (h: SpellHold) => boolean, why = ''): void {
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
    const { ability, dc } = h.save;
    const blessed = blessDie(t);
    const { d20, note } = saveD20(t, ability, false, [magicResistance(room, t), steelWill(room, t, h.conditions)].filter(Boolean).join(', '));
    const bonus = saveBonusOf(room, t, ability) + blessed.add;
    saveThen(room, t, ability, dc, d20 + bonus, (got) => {
      const ok = got >= dc;
      addLog(
        room,
        `🎲 ${publicName(t)} újra ment (${h.spell}): ${ability.toUpperCase()} d20 [${d20}]${note} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}.`,
        t.hidden,
      );
      if (ok) releaseHolds(room, t, (x) => x === h, ': sikeres mentő');
    });
  }
}

// ---------- summons: Mage Hand, Find Steed, Summon Beast, Spiritual Weapon ... ----------

/** Take a caster's summons off the map (the ones `which` picks). */
function dismissSummons(room: Room, casterId: string, which: (s: NonNullable<Token['summon']>) => boolean): void {
  const b = room.battle;
  const gone = b.tokens.filter((t) => t.summon?.by === casterId && which(t.summon));
  if (!gone.length) return;
  b.tokens = b.tokens.filter((t) => !gone.includes(t));
  for (const t of gone) addLog(room, `✨ ${publicName(t)} eltűnt.`, t.hidden);
}

/** The free cell nearest to a token (walls and other tokens excluded), within 6 cells. */
function freeNear(room: Room, at: { q: number; r: number }): { q: number; r: number } | null {
  const b = room.battle;
  const taken = new Set(b.tokens.map((t) => hexKey(t.q, t.r)));
  for (let d = 1; d <= 6; d++)
    for (let q = at.q - d; q <= at.q + d; q++)
      for (let r = at.r - d; r <= at.r + d; r++) {
        if (distance(at, { q, r }) !== d || !inBounds(b.cols, b.rows, q, r) || taken.has(hexKey(q, r))) continue;
        if (TERRAINS[terrainAt(b.terrain, q, r)].cost === null) continue;
        return { q, r };
      }
  return null;
}

/**
 * The familiar forms a hero's pact adds to Find Familiar (Pact of the Chain's special forms, the Legion's Fel Imp). `only`: the pact's form is
 * the only one (the Legion), unless the hero picked Find Familiar some other way too (Magic Initiate): then the normal forms stay beside it.
 */
export function familiarFormsOf(room: Room, caster: Token): { forms: string[]; only: boolean } {
  const c = caster.characterId ? getCharacterBook().get(caster.characterId) : undefined;
  if (!c) return { forms: [], only: false };
  const cat = catalogOf(c.rulesetId, c.worldId);
  const feats = heroFeats(c, cat);
  const forms = pactFamiliarForms(feats);
  if (!forms.length || !pactFixesFamiliar(feats)) return { forms, only: false };
  const familiar = cat.spells.filter((s) => /^find familiar\b/i.test(s.name));
  const picked = Object.values(c.spellPicks ?? {}).flat();
  return { forms, only: !familiar.some((s) => picked.includes(s.id)) };
}

/** A summoning spell was cast: its token (a pack spell: its tokens) appears next to the caster (a new cast of the same spell replaces the old ones). */
function summon(
  room: Room,
  caster: Token,
  spell: SpellDef,
  info: SummonInfo,
  summonId: string | undefined,
  count: number | undefined,
  summonVariant: string | undefined,
  slot: number,
  attackBonus: number,
): void {
  dismissSummons(room, caster.id, (s) => s.spell === spell.name);
  // a stat block from the bestiary when the caster picked one the spell allows (the spell's own choices only); otherwise the plain placeholder
  const monsters = catalogOf(room.rulesetId, room.worldId).monsters;
  const familiar = familiarFormsOf(room, caster);
  const picked = summonId ? summonChoices(spell, monsters, familiar.forms, familiar.only).find((x) => x.id === summonId) : undefined;
  // a Summon spirit grows with the slot and the caster's spell attack bonus
  const variant = picked && summonVariant && spiritVariants(picked).includes(summonVariant) ? summonVariant : undefined;
  const m = picked ? (scaleSpirit(picked, slot, attackBonus, variant) ?? picked) : undefined;
  const scaled = !!picked && isSpirit(picked);
  if (summonId && !m) addLog(room, `✨ ${spell.name}: ez a szörny nem idézhető vele, helyőrző token jelent meg.`, caster.hidden);
  const n = picked ? clampInt(count, 1, summonMaxCount(spell, picked), 1) : 1;
  if (room.battle.tokens.length + n > 200) throw new UserError('Túl sok token.');
  const hp = m ? m.hp : info.creature ? 10 : 1;
  const name = m ? m.name : info.name;
  let placed = 0;
  for (let i = 1; i <= n; i++) {
    const spot = freeNear(room, caster);
    if (!spot) break;
    room.battle.tokens.push({
      id: randomBytes(4).toString('hex'),
      name: cleanStr(`${name}${n > 1 ? ` ${i}` : ''} (${caster.name})`, 40, name),
      kind: caster.kind,
      ownerId: caster.ownerId,
      characterId: null,
      monsterId: m?.id ?? null,
      summon: {
        by: caster.id,
        spell: spell.name,
        ...(spell.concentration ? { concentration: true } : {}),
        ...(scaled ? { level: slot, attackBonus, ...(variant ? { variant } : {}) } : {}),
      },
      q: spot.q,
      r: spot.r,
      color: caster.color,
      hp,
      maxHp: hp,
      ac: m ? m.ac : 10,
      speed: m ? m.speed : 30,
      initBonus: m ? m.initBonus : 0,
      initiative: null,
      conditions: [],
      hidden: caster.hidden,
      movementUsed: 0,
    });
    placed += 1;
  }
  if (!placed) {
    addLog(room, `✨ ${spell.name}: nincs szabad hely ${publicName(caster)} mellett, a DM teheti le.`, caster.hidden);
    return;
  }
  addLog(
    room,
    m
      ? `✨ ${publicName(caster)} megidézte: ${placed > 1 ? `${placed}× ` : ''}${m.name} (${m.hp} HP, VÉ ${m.ac}${placed > 1 ? ' egyenként' : ''}). A gazdája a saját körében mozgatja és támad vele.${placed < n ? ` Csak ${placed} fért el mellette.` : ''}`
      : `✨ ${publicName(caster)} megidézte: ${info.name}. (Helyőrző token: az értékeit a DM állítja be; a gazdája a saját körében mozgatja.)`,
    caster.hidden,
  );
}

// ---------- areas that stay: Spirit Guardians, Moonbeam, Hunger of Hadar ... ----------

/** Take a caster's areas off the map (all of them, or only the ones that depend on concentration). */
function dropZones(room: Room, casterId: string, onlyConcentration = false): void {
  const zones = room.battle.zones;
  if (!zones?.length) return;
  const rest = zones.filter((z) => z.casterId !== casterId || (onlyConcentration && !z.concentration));
  if (rest.length === zones.length) return;
  for (const z of zones) if (!rest.includes(z)) addLog(room, `🌀 ${z.name}: a terület eltűnt.`, room.battle.tokens.find((x) => x.id === casterId)?.hidden);
  if (rest.length) room.battle.zones = rest;
  else delete room.battle.zones;
}

/** The cells a zone covers now (a "self" origin follows its caster). */
function zoneCells(room: Room, z: Zone): Set<string> | null {
  const caster = room.battle.tokens.find((x) => x.id === z.casterId);
  if (!caster) return null;
  const at = { q: caster.q, r: caster.r };
  const b = room.battle;
  return new Set(areaCells(z.area, at, z.aim ?? at, feetPerHex(room), areaBounds(b.terrain, b.cols, b.rows)).map((h) => hexKey(h.q, h.r)));
}

const zoneAffects = (z: Zone, t: Token): boolean => !t.dead && !z.exclude.includes(t.id) && (t.id !== z.casterId || z.area.origin === 'point');

/** A creature starts its turn in a zone, or enters it: the saving throw and the damage (once a round for each creature). */
function zoneStrike(room: Room, z: Zone, t: Token): void {
  const round = room.battle.combat.round;
  if (z.hit[t.id] === round) return;
  z.hit[t.id] = round;
  const caster = room.battle.tokens.find((x) => x.id === z.casterId);
  const secret = !!(caster?.hidden || t.hidden);
  const rolled = rollDamage(z.parts, undefined, attackRng);
  const line0 = `🌀 ${publicName(t)} a(z) ${z.name} területén: ${describeParts(rolled.damage)}`;
  const land = (half: boolean) => damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half });
  if (!z.save) return zoneLands(room, z, t, line0, land(false), false, secret);
  const save = z.save;
  const blessed = blessDie(t);
  const bonus = saveBonusOf(room, t, save.ability) + blessed.add;
  const { d20, note: twice } = saveD20(t, save.ability);
  saveThen(room, t, save.ability, save.dc, d20 + bonus, (got) => {
    const saved = got >= save.dc;
    const evade = evades(room, t, save.ability, save.half);
    const line = `${line0} – ${save.ability.toUpperCase()} mentő d20 [${d20}]${twice} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${save.dc}: ${saved ? 'sikeres' : 'sikertelen'}${evade ? ' (Evasion)' : ''}`;
    zoneLands(room, z, t, line, saved && (!save.half || evade) ? { total: 0, note: '' } : land(saved || evade), saved, secret);
  });
}

/** What a zone does to a creature once its save (if any) is decided: the damage, and the conditions on a failed save. */
function zoneLands(room: Room, z: Zone, t: Token, line: string, taken: { total: number; note: string }, saved: boolean, secret: boolean): void {
  const total = taken.total;
  if (total > 0) {
    const h = hurt(t, total);
    addLog(room, `${line}, ${total} sebzés`, secret);
    if (taken.note) addLog(room, `   🛡 ${publicName(t)}${taken.note}.`, true);
    addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
    afterHurt(room, t, h, total, false);
  } else addLog(room, line, secret);
  fxPulse(t, total > 0 ? 'hit' : 'saved', z.parts[0]?.type);
  // the area's conditions land on a failed save (an area with no save: always); one already on stays, its rounds start over
  if (!saved && !t.dead) zoneConditionsOn(room, z, t, secret);
}

/** Put a zone's conditions on a creature it struck (the ones the rule system knows). */
function zoneConditionsOn(room: Room, z: Zone, t: Token, secret: boolean): void {
  const known = getRuleset(room.rulesetId).conditions;
  for (const c of z.conditions ?? []) {
    const def = known.find((x) => x.id === c);
    if (!def || immuneTo(t, c)) continue;
    const fresh = !t.conditions.includes(c);
    if (fresh) t.conditions.push(c);
    if (z.conditionRounds) (t.conditionTurns ??= {})[c] = z.conditionRounds;
    if (fresh) addLog(room, `   ↳ ${publicName(t)}: ${def.name}${z.conditionRounds ? ` (${z.conditionRounds} kör)` : ''} (${z.name})`, secret);
  }
  incapacitatedEndsConcentration(room, t);
}

/** The cells of the zones that are difficult terrain for this token (it is not spared, and not the caster of an aura). */
function slowCellsFor(room: Room, t: Token): Set<string> {
  const out = new Set<string>();
  for (const z of room.battle.zones ?? []) {
    if (!z.difficult || !zoneAffects(z, t)) continue;
    for (const k of zoneCells(room, z) ?? []) out.add(k);
  }
  return out;
}

/**
 * Zones whose caster is gone are dropped; the zones of a caster with no initiative (it never gets a turn to end) are counted
 * down once a round, when a new round's first turn starts.
 */
function tidyZones(room: Room): void {
  const b = room.battle;
  if (!b.zones?.length) return;
  for (const z of [...b.zones]) {
    if (!b.zones) break; // an expired zone dropped the last one
    const caster = b.tokens.find((x) => x.id === z.casterId);
    if (!caster) {
      b.zones = b.zones.filter((x) => x !== z);
      continue;
    }
    if (caster.initiative === null && b.combat.active && z.lastRound !== undefined && b.combat.round > z.lastRound) {
      z.rounds -= b.combat.round - z.lastRound;
      z.lastRound = b.combat.round;
      if (z.rounds <= 0) {
        addLog(room, `🌀 ${z.name}: a varázslat lejárt.`, caster.hidden);
        if (z.concentration) breakConcentration(room, caster, 'a varázslat lejárt');
        dropZones(room, caster.id);
      }
    }
  }
  if (b.zones && !b.zones.length) delete b.zones;
}

/** Every zone the token stands in strikes it (when it starts its turn there). */
function zonesAtTurnStart(room: Room, t: Token): void {
  tidyZones(room);
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells?.has(hexKey(t.q, t.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}

/** A token moved: a zone it was not in before, and is in now, strikes it. */
function zonesOnEntering(room: Room, t: Token, from: { q: number; r: number }): void {
  // only on the creature's own turn: the DM dragging a token around the map is not a creature walking in
  if (!room.battle.combat.active || room.battle.combat.turnTokenId !== t.id) return;
  for (const z of [...(room.battle.zones ?? [])]) {
    const cells = zoneCells(room, z);
    if (cells && cells.has(hexKey(t.q, t.r)) && !cells.has(hexKey(from.q, from.r)) && zoneAffects(z, t)) zoneStrike(room, z, t);
  }
}

/** The size of a token (T S M L H G): its bestiary entry's, a hero's people's, else Medium. */
function sizeOf(room: Room, t: Token): string {
  const cat = catalogOf(room.rulesetId, room.worldId);
  if (t.monsterId) return cat.monsters.find((m) => m.id === t.monsterId)?.size ?? 'M';
  if (t.wild) return formOf(room, t)?.size ?? 'M';
  const c = t.characterId ? getCharacterBook().get(t.characterId) : undefined;
  return cat.races.find((r) => r.id === c?.raceId)?.size ?? 'M';
}

/**
 * Repelling Blast: the creature a cantrip hit is pushed straight away from the caster, as far as the invocation says, and stops at a wall
 * (a closed door too: a push does not open it), at another creature or at the edge of the map.
 */
function repel(room: Room, caster: Token, t: Token, boost: { pushFt: number; pushMaxSize?: string }, label = 'Repelling Blast'): void {
  const b = room.battle;
  const T = publicName(t);
  const say = (text: string) => addLog(room, `   ↳ ${label}: ${text}`, caster.hidden || t.hidden);
  if (t.dead || t.id === caster.id) return;
  if (!pushableSize(sizeOf(room, t), boost.pushMaxSize)) return say(`${T} túl nagy ahhoz, hogy ellökjék.`);
  const ft = feetPerHex(room);
  const n = pushCells(boost.pushFt, ft);
  if (n < 1) return say(`${T} nem mozdul (egy mező ${ft} láb).`);
  const res = pushAway({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }, n, (q, r) => {
    if (!inBounds(b.cols, b.rows, q, r)) return 'edge';
    const terrain = terrainAt(b.terrain, q, r);
    if (TERRAINS[terrain].cost === null || terrain === 'door') return 'wall';
    return b.tokens.some((o) => o.id !== t.id && o.q === q && o.r === r) ? 'creature' : undefined;
  });
  const why = res.stop === 'wall' ? 'falnak ütközik' : res.stop === 'creature' ? 'valaki útban van' : res.stop === 'edge' ? 'a pálya széléig' : '';
  if (!res.steps) return say(`${T} nem mozdul (${why}).`);
  fxMove(t, 'push', [{ q: t.q, r: t.r }, res.to]);
  t.q = res.to.q;
  t.r = res.to.r;
  say(`${T} ${res.steps * ft} lábbal hátrébb kerül${why ? ` (${why})` : ''}.`);
}

/** The caster's turn ends: the zones count one round down (a vanished caster takes them along). */
function zonesAtTurnEnd(room: Room, t: Token): void {
  const zones = room.battle.zones;
  if (!zones?.length) return;
  for (const z of [...zones]) {
    if (z.casterId !== t.id) continue;
    z.rounds -= 1;
    if (z.rounds <= 0) {
      addLog(room, `🌀 ${z.name}: a varázslat lejárt.`, t.hidden);
      if (z.concentration) breakConcentration(room, t, 'a varázslat lejárt');
      dropZones(room, t.id);
    }
  }
}

/** The creature type a token is of: its bestiary entry's (a shaped druid: the beast's), a hero is a humanoid; null: unknown (a plain token). */
function creatureTypeOf(room: Room, t: Token): string | null {
  const m = formOf(room, t) ?? monsterOf(room, t);
  if (m) return creatureTypeText(m.type);
  return heroOf(room, t) ? 'humanoid' : null;
}

/** The creature types a spell's target is limited to, in Hungarian. */
const TYPE_NAMES: Record<string, string> = { humanoid: 'humanoid', beast: 'állat (beast)', undead: 'élőhalott (undead)', plant: 'növény (plant)' };

/** The saving throw bonus of a token: the sheet's for a hero, the statblock's for a monster, 0 for a plain token. */
/** The buffs on a creature's hits that count for this attack: a weapon / melee one, against a creature near enough. */
function ridersFor(t: Token, source: string, melee: boolean, ft: number, opt?: Pick<AttackOption, 'equipmentId' | 'itemId'>): TokenRider[] {
  return (t.riders ?? []).filter((r) => riderFits(r, source, melee, opt) && (r.within === undefined || ft <= r.within));
}

/**
 * The weapon a spell touches (Magic Weapon, Elemental Weapon, Holy Weapon) of a hero with a sheet: the one asked for, if it is one of the
 * hero's weapons; else the first in hand; else the first carried. Null: no sheet or no weapon (the spell then holds for every weapon).
 */
function touchedWeapon(room: Room, t: Token, asked: unknown): Pick<TokenRider, 'weaponId' | 'weaponItemId' | 'weaponName'> | null {
  const hero = heroOf(room, t);
  if (!hero) return null;
  const items = catalogOf(hero.c.rulesetId, hero.c.worldId).items;
  const weapons = handItems(hero.c.equipment, items).filter((h) => !h.shield);
  const w = weapons.find((h) => h.id === asked) ?? weapons.find((h) => h.held) ?? weapons[0];
  if (!w) return null;
  const e = hero.c.equipment.find((x) => x.id === w.id);
  return { weaponId: w.id, ...(e?.itemId ? { weaponItemId: e.itemId } : {}), weaponName: w.name };
}

/** The worn armor (or shield) a hero is not trained with: disadvantage on Str/Dex saves and attacks, no spells. Not in a wild shape. */
function untrainedArmorOf(t: Token): string | undefined {
  if (t.kind !== 'pc' || !t.characterId || t.wild) return undefined;
  const c = getCharacterBook().get(t.characterId);
  return c ? deriveStats(c, catalogOf(c.rulesetId, c.worldId)).untrainedArmor : undefined;
}

/** The d20 of a saving throw: two for a Strength save of an enlarged (advantage) or reduced (disadvantage) creature. */
function saveD20(t: Token, ability: Ability, heightened = false, advWhy = ''): { d20: number; note: string } {
  const one = () => 1 + Math.floor(attackRng() * 20);
  const armor = ability === 'str' || ability === 'dex' ? untrainedArmorOf(t) : undefined;
  if (ability !== 'str' && !heightened && !armor && !advWhy) return { d20: one(), note: '' };
  const adv = !!advWhy || (ability === 'str' && !!t.riders?.some((r) => r.strSave === 'adv'));
  const dis = heightened || !!armor || (ability === 'str' && !!t.riders?.some((r) => r.strSave === 'dis'));
  if (adv === dis) return { d20: one(), note: '' };
  const a = one();
  const b = one();
  return { d20: adv ? Math.max(a, b) : Math.min(a, b), note: ` (${adv ? `előny${advWhy ? ` – ${advWhy}` : ''}` : 'hátrány'}: ${a}, ${b})` };
}

const riderLine = (r: TokenRider): string =>
  `   ✨ ${r.spell}: ${[
    r.attackBonus ? `+${r.attackBonus} a támadásra` : '',
    r.dice ? `+${r.dice}${r.type ? ` ${r.type}` : ''}` : '',
    r.flat ? `+${r.flat}` : '',
  ]
    .filter(Boolean)
    .join(', ')}${r.dice || r.flat ? ' sebzés' : ''}.`;

/** Take some buffs off a creature. */
function dropRiders(t: Token, which: (r: TokenRider) => boolean): void {
  if (!t.riders) return;
  t.riders = t.riders.filter((r) => !which(r));
  if (!t.riders.length) delete t.riders;
}

/** A condition a spell keeps off the creature (Heroism: frightened). The DM can still set it by hand. */
function immuneTo(t: Token, condition: string): boolean {
  // Heroism: no fear; Mindless Rage: no charm or fear while raging
  return (condition === 'frightened' && !!t.heroism) || ((condition === 'frightened' || condition === 'charmed') && !!t.raging && !!t.mindless);
}

/** Heroism at the start of the creature's turn: its temporary hit points (they do not add up, the bigger stays). */
function heroismAtTurnStart(room: Room, t: Token): void {
  const h = t.heroism;
  if (!h || t.dead || (t.tempHp ?? 0) >= h.hp) return;
  t.tempHp = h.hp;
  h.gave = true;
  addLog(room, `🦁 ${publicName(t)}: +${h.hp} ideiglenes HP (${h.spell}).`, t.hidden);
}

/** The spell is over: the 2014 one takes back what is left of its temporary hit points (not a bigger pile from elsewhere). */
function endHeroism(t: Token): void {
  const h = t.heroism;
  if (h?.gave && h.drop && (t.tempHp ?? 0) <= h.hp) delete t.tempHp;
  delete t.heroism;
}

/** Bless: the d4 a blessed creature adds to an attack roll or a saving throw (0: not blessed), and the note for the log. */
function blessDie(t: Token): { add: number; note: string } {
  if (!t.blessed) return { add: 0, note: '' };
  const add = 1 + Math.floor(attackRng() * 4);
  return { add, note: ` (${t.blessed.spell} +${add})` };
}

function saveBonusOf(room: Room, t: Token, ability: Ability): number {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const form = formOf(room, t);
  if (form) {
    const hero = heroOf(room, t);
    if (hero) return formSave(t, form, hero, ability);
  }
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) return deriveStats(c, cat).saves[ability].total;
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const named = m.saves.map((s) => /^(\w+)\s*([+-]\d+)/.exec(s)).find((x) => x && x[1].toLowerCase().startsWith(ability));
      return named ? Number(named[2]) : abilityMod(m, ability);
    }
  }
  return 0;
}

const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);

/**
 * A saving throw that has just failed may still be saved: a monster's armed Legendary Resistance, or a hero's armed Indomitable.
 * Every save of the engine goes through here; it gives back the total the save counts with.
 */
function failedSave(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  if (total >= dc) return total;
  return t.resistArmed ? legendaryResist(room, t, ability, dc, total) : indomitable(room, t, ability, dc, total);
}

/** Legendary Resistance: the failed save is a success (it counts as the DC). One of the day's uses is spent and the arming ends. */
function legendaryResist(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  const info = resistanceOf(room, t);
  delete t.resistArmed;
  const per = info ? resistancePerDay(info, t.inLair) : 0;
  const used = t.resistUsed ?? 0;
  if (used >= per) return total;
  t.resistUsed = used + 1;
  addLog(room, `🐲 ${publicName(t)} Legendary Resistance: a sikertelen ${ability.toUpperCase()}-mentő (${total} vs DC ${dc}) sikeres lesz.`, t.hidden);
  addLog(room, `   ↳ ${t.name}: ${per - used - 1}/${per} Legendary Resistance maradt mára.`, true);
  return dc;
}

function resistanceOf(room: Room, t: Token): LegendaryResistance | null {
  const m = t.monsterId ? monsterOf(room, t) : undefined;
  return m ? legendaryResistanceOf(m) : null;
}

/** What a save's log line adds when it was saved after all ('' when the roll stood). */
const rescueNote = (t: Token, rolled: number, got: number): string =>
  got === rolled ? '' : t.monsterId ? ' → Legendary Resistance' : ` → Indomitable: ${got}`;

// ---------- decisions after the dice: Uncanny Dodge, Indomitable, Legendary Resistance ----------

/** What waits on an answer, by the ask's id. In memory only: a restart forgets them (the token's ask then says so when it is answered). */
const pendingAsks = new Map<string, (use: boolean) => void>();
let askSeq = 0;

/** Ask the creature's player (the DM for a creature with no player) whether to use a feature; `then` runs with the answer. */
function ask(room: Room, t: Token, kind: PendingAsk['kind'], text: string, then: (use: boolean) => void): void {
  const id = `${Date.now().toString(36)}${(++askSeq).toString(36)}`;
  (t.asks ??= []).push({ id, kind, text });
  pendingAsks.set(id, then);
  const what = kind === 'dodge' ? 'Rendkívüli kitérés' : kind === 'indomitable' ? 'Indomitable' : 'Legendary Resistance';
  addLog(room, `⏳ ${publicName(t)}: ${text} – ${what}? (${t.ownerId ? 'a játékosa' : 'a DM'} dönt)`, t.hidden || kind === 'legendary');
}

/** The answer to an ask: what hangs on it happens now. */
function answerAsk(room: Room, t: Token, id: string, use: boolean): void {
  const item = t.asks?.find((a) => a.id === id);
  if (!item) throw new UserError('Erre már nem kell válaszolni.');
  t.asks = t.asks!.filter((a) => a.id !== id);
  if (!t.asks.length) delete t.asks;
  const then = pendingAsks.get(id);
  pendingAsks.delete(id);
  if (!then) {
    addLog(room, `⚠ ${publicName(t)}: a döntés elveszett (a szerver újraindult közben): ${item.text}. A DM alkalmazza kézzel.`, t.hidden);
    return;
  }
  then(use);
}

function doAnswerAsk(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  answerAsk(room, t, String(p.ask ?? ''), p.use === true);
}

/** The combat is over: what still waits is answered no. */
function declineAsks(room: Room): void {
  for (const t of room.battle.tokens) for (const a of [...(t.asks ?? [])]) answerAsk(room, t, a.id, false);
}

/** What may still save a failed save, with a use left: a monster's Legendary Resistance, a hero's Indomitable (null: nothing). */
function rescueOf(room: Room, t: Token): 'legendary' | 'indomitable' | null {
  const info = resistanceOf(room, t);
  if (info && (t.resistUsed ?? 0) < resistancePerDay(info, t.inLair)) return 'legendary';
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'indomitable' || r.key === 'indomitable-2014');
  return hero && rule && (usesLeft(t, rule, hero.ctx) ?? 0) > 0 ? 'indomitable' : null;
}

/**
 * A saving throw and what follows it: `then` gets the total the save counts with. A failed save that Legendary Resistance or Indomitable
 * could still save (and that is not armed for it in advance) is first asked about: `then` runs once the answer is in.
 */
function saveThen(room: Room, t: Token, ability: Ability, dc: number, total: number, then: (got: number) => void): void {
  const kind = total < dc && !t.resistArmed && !t.indomitable ? rescueOf(room, t) : null;
  if (!kind) return then(failedSave(room, t, ability, dc, total));
  ask(room, t, kind, `sikertelen ${ability.toUpperCase()}-mentő (${total} vs DC ${dc})`, (use) => {
    if (use && kind === 'legendary') t.resistArmed = true;
    if (use && kind === 'indomitable') t.indomitable = true;
    then(failedSave(room, t, ability, dc, total));
  });
}

/**
 * Indomitable (a fighter): a failed saving throw of a hero who armed it is rolled again, and the new roll stands (2024: plus the fighter's
 * level). One use is spent and the arming ends. The roll is logged here; the caller goes on with the total it gets back.
 */
function indomitable(room: Room, t: Token, ability: Ability, dc: number, total: number): number {
  if (total >= dc || !t.indomitable) return total;
  const hero = heroOf(room, t);
  const rule = hero?.rules.find((r) => r.key === 'indomitable' || r.key === 'indomitable-2014');
  if (!hero || !rule || (usesLeft(t, rule, hero.ctx) ?? 0) <= 0) {
    delete t.indomitable;
    return total;
  }
  spendUses(t, rule, 1);
  delete t.indomitable;
  const blessed = blessDie(t);
  const { d20, note } = saveD20(t, ability);
  const level = rule.key === 'indomitable' ? hero.ctx.level : 0;
  const bonus = saveBonusOf(room, t, ability) + blessed.add;
  const again = d20 + bonus + level;
  addLog(
    room,
    `🛡 ${publicName(t)} Indomitable: a sikertelen ${ability.toUpperCase()}-mentőt (${total}) újradobja: d20 [${d20}]${note} ${signed(bonus)}${blessed.note}${level ? ` +${level} (szint)` : ''} = ${again} vs DC ${dc} – ${again >= dc ? 'sikeres' : 'sikertelen'}.`,
    t.hidden,
  );
  return again;
}

/** A hero of a player rolls its own concentration saves; a monster's, a summon's and a plain token's are rolled at once. */
const asksConcentrationSave = (t: Token): boolean => t.kind === 'pc' && !!t.ownerId && !!t.characterId && !t.summon;

/**
 * A concentrating token is hurt: a Constitution save (DC 10 or half the damage) keeps the spell going. A player's hero gets the save
 * to roll (it waits on the token, the spell goes on until then); anybody else rolls at once.
 */
function concentrationCheck(room: Room, t: Token, damage: number): void {
  if (!t.conditions.includes('concentrating')) return;
  const dc = Math.max(10, Math.floor(damage / 2));
  if (asksConcentrationSave(t)) {
    (t.concentrationSaves ??= []).push(dc);
    addLog(room, `🧠 ${publicName(t)} koncentrációs mentőt dob: Constitution, DC ${dc}${t.concentration ? ` (${t.concentration})` : ''}.`, t.hidden);
    return;
  }
  resolveConcentrationSave(room, t, dc, 1 + Math.floor(attackRng() * 20));
}

/** What gives the hero advantage on its concentration saves: the War Caster feat or the Eldritch Mind invocation (null: nothing). */
function concentrationEdge(room: Room, t: Token): string | null {
  const hero = heroOf(room, t);
  if (!hero) return null;
  const keys = heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).map((f) => featKey(f.name));
  return keys.includes('warcaster') ? 'War Caster' : keys.includes('eldritchmind') ? 'Eldritch Mind' : null;
}

/** One concentration save is rolled: kept, or the spell ends. With advantage the higher of two d20s counts (the second rolled here if not given). */
function resolveConcentrationSave(room: Room, t: Token, dc: number, first: number, second?: number): { ok: boolean | null; d20: number; dice: string } {
  const edge = concentrationEdge(room, t);
  const other = edge ? (second ?? 1 + Math.floor(attackRng() * 20)) : undefined;
  const d20 = other === undefined ? first : Math.max(first, other);
  const dice = other === undefined ? `d20 [${first}]` : `2d20 előnnyel (${edge}) [${first}, ${other}] → ${d20}`;
  const blessed = blessDie(t);
  const bonus = saveBonusOf(room, t, 'con') + blessed.add;
  let ok: boolean | null = null; // null: Indomitable is asked about first
  saveThen(room, t, 'con', dc, d20 + bonus, (got) => {
    const text = `Constitution mentő: ${dice} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc}`;
    ok = got >= dc;
    if (ok) addLog(room, `🧠 ${publicName(t)} megtartja a koncentrációját (${text}).`, t.hidden);
    else breakConcentration(room, t, text);
  });
  return { ok, d20, dice };
}

/** The player (or the DM) rolls the hero's waiting concentration save: the first one, with the roller's d20 if it came along. */
/**
 * Hunter's Mark, Hex: when the marked creature drops to 0 HP (or is gone), the caster moves the mark to another creature as a bonus action,
 * while the spell lasts.
 */
function doMoveMark(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  const strict = actor.role !== 'dm';
  if (strict && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!t.mark) throw new UserError(`${t.name} nem jelölt meg senkit.`);
  const old = room.battle.tokens.find((x) => x.id === t.mark!.targetId);
  if (old && old.hp > 0 && !old.dead) throw new UserError('A jelet csak akkor teheted át, ha a megjelölt lény 0 HP-ra esett.');
  const to = findToken(room, String(p.targetId ?? ''));
  if (to.id === t.id || to.dead || to.hp <= 0) throw new UserError('Élő lényt jelölj meg.');
  if (strict && to.hidden) throw new UserError('Nem látod a célpontot.');
  const b = room.battle;
  if (b.combat.active && strict) {
    if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    t.bonusUsed = true;
  }
  t.mark = { ...t.mark, targetId: to.id };
  addLog(room, `🎯 ${publicName(t)} áthelyezi a jelet (${t.mark.spell}): ${publicName(to)}.`, t.hidden || to.hidden);
}

/** The caster lets the concentration go on purpose (free, any time, even out of its turn): the same as losing it. */
function doDropConcentration(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!t.conditions.includes('concentrating') && !t.concentration) throw new UserError(`${t.name} most nem koncentrál.`);
  breakConcentration(room, t, 'elengedte');
}

function doConcentrationSave(room: Room, actor: Actor, payload: unknown): void {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const dc = t.concentrationSaves?.[0];
  if (dc === undefined) throw new UserError(`${t.name} most nem dob koncentrációs mentőt.`);
  t.concentrationSaves = t.concentrationSaves!.slice(1);
  if (!t.concentrationSaves.length) delete t.concentrationSaves;
  const die = (v: unknown): number | undefined => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 20 ? Number(v) : undefined);
  const { ok, d20, dice } = resolveConcentrationSave(room, t, dc, die(p.d20) ?? 1 + Math.floor(attackRng() * 20), die(p.d20b));
  const bonus = saveBonusOf(room, t, 'con');
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: actor.role === 'dm' ? null : actor.playerId,
    who: actor.role === 'dm' ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Koncentrációs mentő: ${publicName(t)}`,
    text: `${dice} ${signed(bonus)} = ${d20 + bonus} vs DC ${dc} – ${ok === null ? 'sikertelen, Indomitable?' : ok ? 'megtartja' : 'elveszti'}`,
    total: d20 + bonus,
    secret: t.hidden,
  });
}

// ---------- spells ----------

interface CasterInfo {
  kind: 'pc' | 'monster' | 'plain';
  attackBonus: number;
  saveDc: number;
  /** The spellcasting ability modifier (healing adds it). */
  mod: number;
  /** The caster's level (cantrips grow with it). */
  level: number;
  /** Spell slots by spell level; known spells (null = any). */
  slots: number[];
  known: Set<string> | null;
  /** A hero's sheet: every spell on it, ready or not. */
  sheet?: Set<string>;
  /** A hero: what its invocations add to a cantrip (Agonizing Blast, Eldritch Spear). */
  boost?: (spell: SpellDef) => CastBoost;
  /** A hero: the spells its feats give (free casts, the feat's own ability). */
  featSpells?: Map<string, FeatSpell>;
  /** The attack bonus, DC and modifier with another spellcasting ability (a feat's spells). */
  withAbility?: (a: Ability) => Pick<CasterInfo, 'attackBonus' | 'saveDc' | 'mod'>;
}

function casterInfo(room: Room, t: Token): CasterInfo {
  const cat = catalogOf(room.rulesetId, room.worldId);
  if (t.characterId) {
    const c = getCharacterBook().get(t.characterId);
    if (c) {
      const d = deriveStats(c, cat);
      const best = Math.max(d.mods.int, d.mods.wis, d.mods.cha);
      const mod = d.cls?.spellcasting ? d.mods[d.cls.spellcasting] : best;
      return {
        kind: 'pc',
        attackBonus: d.spellAttack ?? d.proficiency + mod,
        saveDc: d.spellSaveDc ?? 8 + d.proficiency + mod,
        mod,
        level: c.level,
        slots: d.spellSlots,
        known: castableSpells(c, cat) ?? new Set(c.spells ?? []),
        sheet: new Set(c.spells ?? []),
        boost: (spell) => invocationBoost(c, heroFeats(c, cat), spell, d.mods.cha),
        featSpells: featSpellsOf(c, cat),
        withAbility: (a) => ({ attackBonus: d.proficiency + d.mods[a], saveDc: 8 + d.proficiency + d.mods[a], mod: d.mods[a] }),
      };
    }
  }
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) {
      const mod = Math.max(abilityMod(m, 'int'), abilityMod(m, 'wis'), abilityMod(m, 'cha'));
      const prof = crProficiency(m.crNum);
      return {
        kind: 'monster',
        attackBonus: prof + mod,
        saveDc: 8 + prof + mod,
        mod,
        level: Math.max(1, Math.round(m.crNum)),
        slots: Array(9).fill(0),
        known: null,
      };
    }
  }
  return { kind: 'plain', attackBonus: 5, saveDc: 13, mod: 3, level: 5, slots: Array(9).fill(0), known: null };
}

/** The Metamagic option a cast asks for: known by the hero, fitting the spell, paid for (checked here; the points go once the cast is certain). */
function metamagicFor(room: Room, caster: Token, spell: SpellDef, slot: number, key: string, type?: string) {
  const hero = heroOf(room, caster);
  if (!hero) throw new UserError('Metamágiát csak karakterlapos hős használhat.');
  const o = metamagicOf(heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId))).find((x) => x.key === key);
  if (!o) throw new UserError('Ezt a Metamágia-opciót nem ismered (a lapon veheted fel).');
  if (!metamagicFits(o, spell)) throw new UserError(`A(z) ${o.name} erre a varázslatra nem használható (${spell.name}).`);
  const rule = hero.rules.find((r) => r.key === 'font-of-magic');
  if (!rule) throw new UserError('Nincsenek varázslópontjaid (Font of Magic).');
  const cost = metamagicCost(o, spell, slot);
  const left = usesLeft(caster, rule, hero.ctx) ?? 0;
  if (left < cost) throw new UserError(`A(z) ${o.name} ${cost} varázslópontba kerül (${left} van).`);
  const to = String(type ?? '').toLowerCase();
  if (o.key === 'transmuted' && !TRANSMUTABLE.includes(to)) throw new UserError(`Válaszd ki az új sebzéstípust: ${TRANSMUTABLE.join(', ')}.`);
  return { o, cost, rule, hero, to, n: Math.max(1, hero.d.mods.cha) };
}

/** A Metamagic option is put on a cast: the line of the log. */
const metaLine = (o: MetamagicOption, cost: number, left: number): string =>
  `   🔮 Metamágia: ${o.name} (${cost} varázslópont, ${left} maradt) – ${METAMAGIC_NOTE[o.key]}.`;

function doCast(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'cast' }>): void {
  const b = room.battle;
  const cat = catalogOf(room.rulesetId, room.worldId);
  const caster = findToken(room, msg.casterId);
  const isDm = actor.role === 'dm';
  // a monster's saving-throw ability (a breath, a Wing Attack) is cast as a spell made from its text; the DM's alone
  const ability = monsterSpellRef(String(msg.spellId ?? ''));
  const monster = ability ? monsterOf(room, caster) : undefined;
  if (ability && !isDm) throw new UserError('Szörnyképességet csak a DM használhat.');
  if (ability && !monster) throw new UserError('Ennek a tokennek nincs bestiary-bejegyzése.');
  const abilitySpell = ability && monster ? monsterAbilitySpell(monster, ability.section, ability.index) : null;
  if (ability && !abilitySpell) throw new UserError('Ebből a képességből nem olvasható ki mentő és hatás: dobd kézzel.');
  const known = cat.spells.find((s) => s.id === msg.spellId);
  const spell = abilitySpell ?? (known ? asCast(known) : undefined);
  if (!spell) throw new UserError('Nincs ilyen varázslat a katalógusban.');
  const limited = ability ? limitedUse(room, caster, ability.section, ability.index) : null;
  checkUsable(caster, limited);
  const legend = ability?.section === 'legendary' ? legendaryChoice(room, caster, ability.index) : null;
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  if (!isDm) {
    if (caster.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    const stuck = caster.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${caster.name} most nem tud varázsolni (${condName(stuck)}).`);
  }
  let info = casterInfo(room, caster);
  if (abilitySpell) info = { ...info, saveDc: abilitySpell.saveDc };
  // a feat's or the race's spell is cast with its own ability (with a slot too), and may be cast without a slot as the text says
  const featSpell = info.featSpells?.get(spell.id);
  if (featSpell && info.withAbility) info = { ...info, ...info.withAbility(featSpell.ability) };
  const featFree = !!msg.featFree && spell.level > 0;
  if (featFree) {
    if (!featSpell?.free) throw new UserError('Ezt a varázslatot nem adja feat vagy a fajod hely nélküli kasztolásra.');
    if (featSpell.free === 'long' && caster.featureUsed?.[featSpellKey(spell.id)])
      throw new UserError(`A(z) ${featSpell.feat} ingyenes ${spell.name}-ját már elhasználtad: a következő hosszú pihenővel jön vissza.`);
  }
  if (!isDm && info.kind !== 'pc') throw new UserError('Karakterlap nélkül csak a DM varázsolhat a nevedben.');
  // armor the hero is not trained with: no spell can be cast in it (the DM too: take it off on the sheet)
  const badArmor = ability ? undefined : untrainedArmorOf(caster);
  if (badArmor) throw new UserError(`${caster.name} nem tud varázsolni: nem jártas ebben a páncélban (${badArmor}).`);
  if (!isDm && caster.wild) {
    const hero = heroOf(room, caster);
    if (hero && !castsInForm(caster, hero, spell.name)) throw new UserError(`Állatalakban nem tudod elmondani: ${spell.name}. Előbb alakulj vissza.`);
  }
  if (!isDm && !info.known?.has(spell.id))
    throw new UserError(
      info.sheet?.has(spell.id)
        ? 'Ez a varázslat nincs előkészítve (a előkészítés a következő hosszú pihenőnél vált, vagy ha a DM jóváhagyja).'
        : 'Ezt a varázslatot nem ismered (a karakterlapodon felvehetsz újat).',
    );

  // a ritual: the spell's own level, no slot, 10 minutes longer (so never in combat, not even for the DM's hero)
  const ritual = !!msg.ritual && spell.level > 0 && !featFree;
  if (ritual && !spell.ritual) throw new UserError('Ez a varázslat nem rituálé.');
  // a 2024 smite goes with a hit (the Attack panel); a 2014 one is cast first and lands with the next weapon hit
  const arming = isSmiteSpell(spell) && smiteWaits(spell);
  if (!isDm && isSmiteSpell(spell) && !arming) throw new UserError(`A(z) ${spell.name} egy találattal együtt megy: a Támadás panelen válaszd ki.`);
  if (ritual && b.combat.active) throw new UserError('Rituálét csak harcon kívül lehet elmondani (+10 perc).');
  // the slot: a cantrip needs none, a spell its own level or higher; monsters and plain tokens cast for free
  const slot =
    spell.level === 0
      ? 0
      : featFree
        ? (featSpell?.level ?? spell.level)
        : ritual
          ? spell.level
          : clampInt(msg.slot ?? spell.level, spell.level, 9, spell.level);
  const free = info.kind !== 'pc' || spell.level === 0 || featFree || ritual || (isDm && !!msg.free);
  if (!free && (info.slots[slot - 1] ?? 0) - (caster.slotsUsed?.[slot - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${slot}. szintű varázshelyed.`);

  // the turn: the action, bonus action or reaction the spell takes (a feat's free cast may take its own: Pact of the Chain's Find Familiar)
  const meta = msg.metamagic ? metamagicFor(room, caster, spell, slot, String(msg.metamagic), msg.metamagicType) : null;
  const mm = meta?.o.key;
  const castingTime = mm === 'quickened' ? 'bonus' : featFree && featSpell?.castAs ? featSpell.castAs : spell.castingTime;
  const combat = b.combat.active;
  const ownTurn = combat && b.combat.turnTokenId === caster.id;
  // War Caster: a spell of one action at the one creature that left the reach, instead of the opportunity attack (the reaction)
  const oneTarget = msg.targetIds?.length === 1 && !spell.area ? String(msg.targetIds[0]) : '';
  const offer = combat && !ownTurn && castingTime === 'action' ? caster.opportunity?.find((o) => o.id === oneTarget && !o.react) : undefined;
  const warCast = !!offer && hasWarCaster(room, caster);
  // War Magic: the spell takes the place of attacks of the Attack action (a started one, or this very one), once an action
  const swap = ownTurn && castingTime === 'action' && !caster.warMagicUsed ? warMagicCost(warMagicOf(room, caster), spell.level) : 0;
  const swaps = swap > 0 && (!caster.actionUsed || (caster.attacksLeft ?? 0) >= swap);
  if (combat && !isDm) {
    if (castingTime === 'longer') throw new UserError('Ezt a varázslatot csak harcon kívül lehet elmondani.');
    if (castingTime === 'reaction' || warCast) {
      if (caster.reactionUsed) throw new UserError('A reakciót már elhasználtad.');
    } else {
      if (!ownTurn) throw new UserError('Nem a te köröd.');
      if (castingTime === 'bonus' ? caster.bonusUsed : caster.actionUsed && !swaps)
        throw new UserError(castingTime === 'bonus' ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
    }
  } else if (combat && !legend) {
    // the DM too (issue #36): a used reaction, and in the caster's own turn a used action / bonus action, take no more spells
    if (castingTime === 'reaction' || warCast) {
      if (caster.reactionUsed) throw new UserError('A reakciót már elhasználtad.');
    } else if (ownTurn && (castingTime === 'bonus' ? caster.bonusUsed : castingTime === 'action' && caster.actionUsed && !swaps))
      throw new UserError(castingTime === 'bonus' ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
  }

  // the targets: one by one (seen, alive, in range) or, for an area spell, whoever stands in the template
  const feet = feetPerHex(room);
  const boost = info.boost?.(spell);
  const baseReach = boost ? boost.reachFt : spellReachFeet(spell.range);
  // Distant Spell: twice the range, a touch 30 feet
  const reachFt = mm === 'distant' && baseReach ? (baseReach === 5 ? 30 : baseReach * 2) : baseReach;
  // Divine Favor, Fount of Moonlight hurt nobody when cast: no target is needed
  const needsTarget = !arming && !!(spell.attack || spell.save || spell.heal || (spell.damage && !spellRider(spell)));
  const from = { q: caster.q, r: caster.r };
  let areaHexes: { q: number; r: number }[] | null = null;
  let targets: Token[];
  const area = spell.area;
  // a sphere / aura from yourself needs no aim; every other area wants a cell (otherwise the old way: the targets are picked by hand)
  const aim =
    area && msg.aim && Number.isFinite(msg.aim.q) && Number.isFinite(msg.aim.r)
      ? { q: Math.round(msg.aim.q), r: Math.round(msg.aim.r) }
      : area && area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape)
        ? from
        : null;
  if (area && aim) {
    if (!inBounds(b.cols, b.rows, aim.q, aim.r)) throw new UserError('A célpont a pályán kívül van.');
    if (area.origin === 'point') {
      const d = distance(from, aim) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`A célpont túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    } else if (!['sphere', 'emanation', 'cylinder'].includes(area.shape) && aim.q === from.q && aim.r === from.r)
      throw new UserError('Jelöld ki, merre irányítod (' + describeArea(area) + ').');
    areaHexes = areaCells(area, from, aim, feet, areaBounds(b.terrain, b.cols, b.rows));
    const covered = new Set(areaHexes.map((h) => hexKey(h.q, h.r)));
    const spared = new Set((msg.exclude ?? []).map(String));
    // everyone in the area is hit, hidden or not, seen or not; the dead are not
    targets = b.tokens
      .filter((t) => !t.dead && covered.has(hexKey(t.q, t.r)) && !spared.has(t.id) && (t.id !== caster.id || area.origin === 'point'))
      .slice(0, 40);
  } else {
    const ids = [...new Set((msg.targetIds ?? []).map(String))].slice(0, 12);
    const wanted = spellTargetType(spell.text ?? '');
    targets = ids.map((id) => findToken(room, id));
    if (needsTarget && !targets.length) throw new UserError(area ? `Jelöld ki a területet a térképen (${describeArea(area)}).` : 'Válassz célpontot.');
    const visible = !isDm && fogEnabled(b) ? openCells(room, sightFrom(room, heroCells(room))) : null;
    for (const t of targets) {
      if (t.dead) throw new UserError(`${t.name} már halott.`);
      if (!isDm && t.id !== caster.id && (t.hidden || (visible && !visible.has(hexKey(t.q, t.r))))) throw new UserError('Nem látod a célpontot.');
      // (War Caster: the target is struck where it stood when it left the reach)
      const d = distance(from, warCast && t.id === offer!.id ? offer! : { q: t.q, r: t.r }) * feet;
      if (reachFt === 0 && t.id !== caster.id) throw new UserError('Ez a varázslat csak magadra hat.');
      if (reachFt !== null && d > reachFt) throw new UserError(`${t.name} túl messze van (${d} láb, a hatótáv ${reachFt}).`);
      // Hold Person, Charm Person: only a humanoid; Animal Friendship: only a beast
      const kind = wanted ? creatureTypeOf(room, t) : null;
      if (wanted && kind !== null && !isCreatureType(kind, wanted))
        throw new UserError(`${spell.name} csak ${TYPE_NAMES[wanted] ?? wanted} lényre hat, ${publicName(t)} nem az.`);
    }
  }

  // Eldritch Blast: as many beams as the caster's level gives; each one is an attack, at one target or several
  const beamsN = spell.attack && !area ? spellBeams(spell, info.level, slot) : null;
  let beamTargets: Token[] | null = null;
  if (beamsN) {
    if (targets.length > beamsN) throw new UserError(`Legfeljebb ${beamsN} célpontot választhatsz (${beamsN} sugár).`);
    const asked = Array.isArray(msg.beams) && msg.beams.length === targets.length ? msg.beams.map(Number) : null;
    if (asked && (asked.some((n) => !Number.isInteger(n) || n < 1) || asked.reduce((a, n) => a + n, 0) !== beamsN))
      throw new UserError(`A ${beamsN} sugarat kell szétosztani a célpontok között (mindegyikre legalább egyet).`);
    const split = asked ?? splitDarts(beamsN, targets.length);
    beamTargets = targets.flatMap((t, i) => Array.from({ length: split[i] ?? 0 }, () => t));
  }
  // as many creatures as the text says (Bless: up to three, one more a slot level above); Magic Missile's darts are counted by themselves
  const counted = area || beamsN || spellDarts(spell, slot) ? null : spellTargetCount(spell, slot);
  const targetMax = counted !== null && mm === 'twinned' ? counted + 1 : counted; // Twinned Spell: one more
  if (!isDm && targetMax !== null && targets.length > targetMax) throw new UserError(`Legfeljebb ${targetMax} célpontot választhatsz (${spell.name}).`);
  // Hunter's Mark, Hex: one creature is marked, nobody is hurt now
  const mark = spellMark(spell);
  // Divine Favor, Fount of Moonlight: the caster's hits get stronger, nobody is hurt now
  const rider = mark ? null : spellRider(spell, slot);
  if (rider?.types && msg.riderType !== undefined && !rider.types.includes(String(msg.riderType).toLowerCase()))
    throw new UserError(`Válassz sebzéstípust: ${rider.types.join(', ')}.`);
  if (rider?.modes && msg.riderType !== undefined && !rider.modes.includes(String(msg.riderType).toLowerCase()))
    throw new UserError(`Válassz: ${rider.modes.join(' / ')}.`);
  if (mark && targets.length !== 1) throw new UserError('Egy lényt jelölj meg.');
  // Magic Missile: the darts of the cast, sent to the targets as the caster split them (evenly when not said)
  const dartsN = spellDarts(spell, slot);
  let darts: number[] | null = null;
  if (dartsN && !area) {
    if (targets.length > dartsN) throw new UserError(`Legfeljebb ${dartsN} célpontot választhatsz (${dartsN} dart).`);
    const asked = Array.isArray(msg.darts) && msg.darts.length === targets.length ? msg.darts.map(Number) : null;
    if (asked && (asked.some((n) => !Number.isInteger(n) || n < 1) || asked.reduce((a, n) => a + n, 0) !== dartsN))
      throw new UserError(`A ${dartsN} dartot kell szétosztani a célpontok között (mindegyikre legalább egyet).`);
    darts = asked ?? splitDarts(dartsN, targets.length);
  }

  // the dice: damage (or healing) dice of this cast; the roller's own 3D dice are used when they fit
  const mod = info.mod;
  const healDice = spell.heal ? spellHealDice(spell, slot) : null;
  const parts: DamagePart[] = healDice ? [{ dice: healDice, flat: spell.heal!.addMod ? mod : 0, type: 'gyógyítás' }] : spellDamage(spell, slot, info.level);
  // the subclass features of a caster: Disciple of Life (2 + the slot's level more healing from a spell of 1st level or higher),
  // Empowered Evocation (+ Intelligence to the damage of an evocation spell)
  const casterHero = info.kind === 'pc' && !ability ? heroOf(room, caster) : null;
  const casterHas = (key: string) => !!casterHero?.rules.some((r) => r.key === key);
  const disciple = healDice && slot >= 1 && casterHas('disciple-of-life') ? 2 + slot : 0;
  if (disciple) parts[0] = { ...parts[0], flat: parts[0].flat + disciple };
  const evoke = !healDice && parts.length && spell.school === 'V' && casterHas('empowered-evocation') ? Math.max(0, casterHero!.d.mods.int) : 0;
  if (evoke) parts[0] = { ...parts[0], flat: parts[0].flat + evoke };
  // Potent Cantrip: a damage cantrip does half on a saved throw (2024: on a missed attack too)
  const potentText =
    spell.level === 0 && casterHas('potent-cantrip') ? (casterHero!.d.features.find((f) => /^potent cantrip$/i.test(f.name.trim()))?.text ?? ' ') : '';
  const potentMiss = !!potentText && /\bmiss/i.test(potentText);
  if (boost?.flat && !healDice && parts.length) parts[0] = { ...parts[0], flat: parts[0].flat + boost.flat };
  // Transmuted Spell: the damage of the six kinds becomes the chosen one
  if (mm === 'transmuted') parts.forEach((p, i) => TRANSMUTABLE.includes(p.type.toLowerCase()) && (parts[i] = { ...p, type: meta!.to }));
  // the darts' dice: one die of the first part per dart, in the order of the targets (checked here, before anything is spent)
  const dartDie = darts && parts[0]?.dice ? parseDice(parts[0].dice) : null;
  const dartDice = darts && dartDie && Array.isArray(msg.dmg) && Array.isArray(msg.dmg[0]) && msg.dmg[0].length === dartsN ? msg.dmg[0].map(Number) : undefined;
  if (dartDice?.some((v) => !Number.isInteger(v) || v < 1 || v > dartDie!.sides)) throw new UserError('Érvénytelen sebzés-kockák');
  const fits =
    !darts &&
    Array.isArray(msg.dmg) &&
    msg.dmg.length === parts.length &&
    parts.every((p, i) => Array.isArray(msg.dmg![i]) && msg.dmg![i].length === (p.dice ? (parseDice(p.dice)?.count ?? 0) : 0));
  const manual: RollMode = msg.mode === 'adv' || msg.mode === 'dis' ? msg.mode : 'normal';

  // the roller's dice are checked before anything is spent (a refused cast changes nothing)
  let firstDice: { d20?: number[]; dmg?: number[][] } = {};
  try {
    if (spell.attack && targets[0]) {
      const t0 = targets[0];
      const ft0 = distance({ q: caster.q, r: caster.r }, { q: t0.q, r: t0.r }) * feet;
      const mode0 = combineMode(
        attackModifiers(
          caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions,
          t0.dodging ? [...t0.conditions, 'dodging'] : t0.conditions,
          ft0,
          spell.attack === 'melee',
        ),
        manual,
      );
      firstDice = checkAttackDice({
        mode: mode0,
        damage: parts,
        d20: Array.isArray(msg.d20) && msg.d20.length === (mode0 === 'normal' ? 1 : 2) ? msg.d20 : undefined,
        dmg: fits ? msg.dmg : undefined,
      });
    } else if (parts.length) firstDice = checkAttackDice({ mode: 'normal', damage: parts, dmg: fits ? msg.dmg : undefined });
  } catch (e) {
    throw new UserError((e as Error).message);
  }

  // from here on nothing fails: the economy and the slot are spent (a legendary action takes none of the turn's)
  if (combat && !legend) {
    if (warCast) {
      caster.reactionUsed = true;
      caster.opportunity = caster.opportunity!.filter((o) => o !== offer); // taken
      if (!caster.opportunity.length) delete caster.opportunity;
    } else if (castingTime === 'reaction') caster.reactionUsed = true;
    else if (castingTime === 'bonus') caster.bonusUsed = true;
    else if (castingTime === 'action') {
      const left = swaps ? (caster.actionUsed ? (caster.attacksLeft ?? 0) : attacksPerAction(room, caster)) - swap : 0;
      caster.actionUsed = true;
      if (swaps) caster.warMagicUsed = true;
      if (left > 0) caster.attacksLeft = left;
      else delete caster.attacksLeft;
    }
  }
  if (!free) {
    caster.slotsUsed ??= Array(9).fill(0);
    caster.slotsUsed[slot - 1] += 1;
  }
  if (featFree && featSpell?.free === 'long') caster.featureUsed = { ...caster.featureUsed, [featSpellKey(spell.id)]: 1 };
  if (meta) spendUses(caster, meta.rule, meta.cost);
  const A = publicName(caster);
  const secretOf = (t?: Token) => caster.hidden || !!t?.hidden;
  const upcast = featFree
    ? ` (hely nélkül: ${featSpell!.feat})`
    : ritual
      ? ' (rituáléként, hely nélkül, +10 perc)'
      : slot > spell.level
        ? ` (${slot}. szintű hellyel)`
        : '';
  addLog(
    room,
    `${abilitySpell ? `🐉 ${A} használja` : `✨ ${A} varázsol`}: ${spell.name}${upcast}${areaHexes ? ` (${describeArea(area!)})` : ''}${targets.length ? ` → ${targets.map(publicName).join(', ')}` : areaHexes ? ' – senkit nem ér el' : ''}`,
    caster.hidden,
  );
  if (meta) addLog(room, metaLine(meta.o, meta.cost, usesLeft(caster, meta.rule, meta.hero.ctx) ?? 0), caster.hidden);
  if (legend) addLog(room, `   ↳ ${spendLegendary(room, caster, legend)}`, caster.hidden);
  if (limited) addLog(room, `   ↳ ${spendUse(caster, limited)}`, true);
  // Careful Spell: the caster's own side (as many as the Charisma modifier) is spared the save
  const careful = new Set(
    mm === 'careful'
      ? targets
          .filter((t) => t.kind === caster.kind || t.summon?.by === caster.id)
          .slice(0, meta!.n)
          .map((t) => t.id)
      : [],
  );
  let seeking = mm === 'seeking'; // Seeking Spell: one missed spell attack is rolled again
  if (arming) {
    // the 2014 smite: the slot and the bonus action are spent, the concentration starts; the dice wait for the next weapon hit
    if (spell.concentration) {
      if (caster.conditions.includes('concentrating')) breakConcentration(room, caster, `új varázslat: ${spell.name}`);
      if (!caster.conditions.includes('concentrating')) caster.conditions.push('concentrating');
      caster.concentration = spell.name;
      addLog(room, `🧠 ${A} koncentrál: ${spell.name}.`, caster.hidden);
    }
    caster.smiteReady = { spellId: spell.id, spell: spell.name, slot };
    addLog(room, `   ✨ ${A} következő ${smiteAllowsRanged(spell) ? '' : 'közelharci '}fegyveres találata viszi a(z) ${spell.name} erejét.`, caster.hidden);
    return;
  }
  const summary: string[] = [];
  let dealt = 0;
  if (areaHexes) {
    const self = area!.origin !== 'point';
    fxArea(caster, areaHexes, aim!, self, spell.heal ? 'healing' : parts[0]?.type);
  }

  const inflictOn = (t: Token, total: number, crit: boolean): { before: number } => {
    const h = hurt(t, total);
    afterHurt(room, t, h, total, crit, caster);
    return { before: h.before };
  };
  // the conditions a spell holds a creature with (Hold Person) end with the caster's concentration or a save made again at the end of the
  // creature's turns; they are tied to the spell once its concentration has started (a new concentration first ends the old one's)
  const repeat = repeatSaveOf(spell);
  let holdsSettled = !spell.concentration;
  const pendingHolds: [Token, SpellHold][] = [];
  const hold = (t: Token, h: SpellHold) => (holdsSettled ? addHold(t, h) : pendingHolds.push([t, h]));
  const applyConditions = (t: Token, dc = info.saveDc): void => {
    const held: string[] = [];
    for (const c of spell.conditions ?? []) {
      if (!ruleset.conditions.some((x) => x.id === c) || immuneTo(t, c)) continue;
      // a condition the creature had from something else is not this spell's to end
      if (!t.conditions.includes(c)) t.conditions.push(c);
      else if (!(t.spellHolds ?? []).some((h) => h.conditions.includes(c))) continue;
      held.push(c);
      if (spell.conditionRounds) (t.conditionTurns ??= {})[c] = spell.conditionRounds;
      addLog(room, `   ↳ ${publicName(t)}: ${condName(c)}${spell.conditionRounds ? ` (${spell.conditionRounds} kör)` : ''}`, secretOf(t));
    }
    incapacitatedEndsConcentration(room, t);
    if (held.length && (spell.concentration || repeat))
      hold(t, {
        by: caster.id,
        spell: spell.name,
        conditions: held,
        ...(spell.concentration ? { concentration: true } : {}),
        ...(repeat ? { save: { ability: repeat, dc } } : {}),
      });
  };

  let newZone: Zone | null = null;
  let markOn: Token | null = null;
  if (rider) {
    // set after the concentration block (a new concentration ends the old one's rider)
  } else if (mark) {
    // Hunter's Mark, Hex: no damage now; the mark is set after the concentration block (a new concentration ends the old mark)
    markOn = targets[0];
  } else if (spell.persistent && area && areaHexes && parts.length) {
    // an area that stays: nobody is hit now; it strikes whoever starts a turn in it, or enters it (see zoneStrike)
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    const zoneConditions = (spell.conditions ?? []).filter((c) => ruleset.conditions.some((x) => x.id === c));
    newZone = {
      id: randomBytes(3).toString('hex'),
      spellId: spell.id,
      name: spell.name,
      casterId: caster.id,
      area,
      aim: area.origin === 'self' && ['sphere', 'emanation', 'cylinder'].includes(area.shape) ? null : aim,
      rounds: spell.zoneRounds ?? 10,
      parts: parts.slice(0, 1), // "radiant or necrotic", "at the start of a turn and at its end": the first kind only (a zone strikes once a time)
      save: spell.save ? { ability: spell.save.ability, half: spell.save.half, dc } : null, // Cloud of Daggers has none: the damage is plain
      lastRound: room.battle.combat.active ? room.battle.combat.round : 0,
      exclude: [...new Set((msg.exclude ?? []).map(String))],
      concentration: spell.concentration,
      hit: {},
      ...(zoneConditions.length ? { conditions: zoneConditions, ...(spell.conditionRounds ? { conditionRounds: spell.conditionRounds } : {}) } : {}),
      ...(slowsInArea(spell.text) ? { difficult: true } : {}),
    };
    addLog(
      room,
      `   ↳ a terület ${newZone.rounds} körig marad (${describeParts(newZone.parts.map((p) => ({ part: p, values: [], extra: [] })))} a kör elején / belépéskor${spell.save ? `, a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc}` : ', mentő nélkül'}${zoneConditions.length ? `; ${spell.save ? 'sikertelen mentőnél ' : ''}${zoneConditions.map(condName).join(', ')}` : ''}${newZone.difficult ? '; nehéz terep az érintetteknek' : ''})`,
      caster.hidden,
    );
    summary.push('a terület a pályán marad');
  } else if (spell.attack) {
    // a spell attack roll against each target's AC (the first with the roller's dice); Eldritch Blast: one for each beam
    (beamTargets ?? targets).forEach((t, i) => {
      const ft = distance({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }) * feet;
      const mods = attackModifiers(
        caster.helpedBy ? [...caster.conditions, 'helped'] : caster.conditions,
        t.dodging ? [...t.conditions, 'dodging'] : t.conditions,
        ft,
        spell.attack === 'melee',
      );
      const mode = combineMode(mods, manual);
      const dice = i === 0 ? firstDice : {};
      const blessed = blessDie(caster);
      const sab = isDm && Number.isFinite(msg.attackBonus) ? Math.round(Number(msg.attackBonus)) : info.attackBonus;
      const bonus = sab + blessed.add;
      // a creature this caster marked (Hex, 2024 Hunter's Mark) takes the extra dice from a spell attack too
      const marked = caster.mark?.targetId === t.id && !caster.mark.weaponOnly && !mark ? caster.mark : null;
      const riders = ridersFor(caster, 'spell', spell.attack === 'melee', distance({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }) * feet);
      const damage = [
        ...parts,
        ...(marked ? [{ dice: marked.dice, flat: 0, type: marked.type || (parts[0]?.type ?? '') }] : []),
        ...riderParts(riders, parts[0]?.type ?? ''),
      ];
      const roll = {
        bonus: bonus + riders.reduce((n, r) => n + (r.attackBonus ?? 0), 0),
        ac: acOf(t),
        mode,
        damage,
        autoCrit: mods.autoCrit,
        rng: attackRng,
      };
      // the parts of the bonus, by name in the log (#20): the spell attack bonus, Bless's d4, a buff's own bonus
      const terms: ToHitTerm[] = [
        { name: 'SAB', value: sab },
        ...(blessed.add ? [{ name: 'Bless', die: '1d4', value: blessed.add }] : []),
        ...riders.filter((r) => r.attackBonus).map((r) => ({ name: r.spell, value: r.attackBonus! })),
      ];
      let res = resolveAttack({ ...roll, ...dice });
      if (!res.hit && seeking) {
        // Seeking Spell: the miss is rolled again, the new roll stands
        seeking = false;
        addLog(room, `   🔮 Seeking Spell: ${describeToHit(res, terms)} – mellé, újradob.`, secretOf(t));
        res = resolveAttack(roll);
      }
      const empowered = res.hit && mm === 'empowered' && i === 0 ? empowerDamage(res, meta!.n, attackRng) : '';
      if (caster.helpedBy && i === 0) delete caster.helpedBy;
      const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
      fxStrike(caster, t, spell.attack === 'melee' ? 'melee' : 'magic', res.hit ? (res.crit ? 'crit' : 'hit') : 'miss', parts[0]?.type);
      const taken = res.hit ? damageTaken(room, t, partsOf(res.damage), res.total, { magical: true }) : { total: 0, note: '' };
      const h = res.hit ? hurt(t, taken.total) : { before: t.hp, dropped: false, downHit: false };
      addLog(
        room,
        `⚔ ${A} → ${publicName(t)} (${spell.name}${beamTargets && beamTargets.length > 1 ? `, ${i + 1}. sugár` : ''}): ${describeToHit(res, terms)}${t.kind === 'pc' ? ` vs AC ${acOf(t)}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`,
        secretOf(t),
      );
      if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered} (a fenti sebzés már az új kockákkal).`, secretOf(t));
      if (res.hit && marked)
        addLog(room, `   🎯 ${marked.spell}: +${marked.dice}${marked.type ? ` ${marked.type}` : ''} sebzés a megjelölt célpontnak.`, secretOf(t));
      for (const r of riders) if ((res.hit && (r.dice || r.flat)) || r.attackBonus) addLog(room, riderLine(r), secretOf(t));
      if (taken.note) resistLine(room, t, res.total, taken, secretOf(t));
      addLog(room, `   ↳ AC ${acOf(t)}${res.hit ? `; ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP` : ''}`, true);
      if (res.hit) {
        afterHurt(room, t, h, taken.total, res.crit, caster);
        applyConditions(t);
        dealt += taken.total;
        if (boost?.pushFt && !msg.noPush) repel(room, caster, t, boost);
      } else if (potentMiss && parts.length) {
        // Potent Cantrip (2024): a missed cantrip still does half its damage, with no other effect
        const rolledMiss = rollDamage(parts, undefined, attackRng);
        const half = damageTaken(room, t, partsOf(rolledMiss.damage), rolledMiss.total, { magical: true, half: true });
        if (half.total > 0) {
          const hm = hurt(t, half.total);
          addLog(
            room,
            `   ✨ Potent Cantrip: ${describeParts(rolledMiss.damage)} → a fele, ${half.total} sebzés; ${publicName(t)}: ${hm.before} → ${t.hp}/${t.maxHp} HP`,
            secretOf(t),
          );
          afterHurt(room, t, hm, half.total, false, caster);
          dealt += half.total;
        }
      }
      summary.push(`${publicName(t)}: ${verdict}${res.hit ? ` (${taken.total})` : ''}`);
    });
  } else if (spell.save) {
    // one damage roll for everybody; every target makes its own saving throw
    const rolled = parts.length ? rollDamage(parts, firstDice.dmg, attackRng) : { damage: [] as ReturnType<typeof rollDamage>['damage'], total: 0 };
    const empowered = mm === 'empowered' ? empowerDamage(rolled, meta!.n, attackRng) : '';
    if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered}.`, caster.hidden);
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    if (rolled.total) addLog(room, `   ↳ ${describeParts(rolled.damage)} (a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc})`, caster.hidden);
    for (const t of targets) {
      if (careful.has(t.id)) {
        // Careful Spell: an automatic success; the 2024 one takes no damage either (the 2014 one the half)
        const total = spell.save.half && meta!.o.old ? damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half: true }).total : 0;
        if (!areaHexes) fxStrike(caster, t, 'magic', total > 0 ? 'hit' : 'saved', parts[0]?.type);
        else if (!total) fxPulse(t, 'saved', parts[0]?.type);
        if (total > 0) {
          const h = inflictOn(t, total, false);
          addLog(room, `✨ ${publicName(t)}: Careful Spell – sikeres mentő, ${total} sebzés (a fele)`, secretOf(t));
          addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
          dealt += total;
        } else addLog(room, `✨ ${publicName(t)}: Careful Spell – sikeres mentő, nem éri baj`, secretOf(t));
        summary.push(`${publicName(t)}: megkímélve`);
        continue;
      }
      const blessed = blessDie(t);
      const bonus = saveBonusOf(room, t, spell.save.ability) + blessed.add;
      // Heightened Spell: the first target that is not spared saves with disadvantage
      const heightened = mm === 'heightened' && t === targets.find((x) => !careful.has(x.id));
      const advWhy = [ability ? '' : magicResistance(room, t), steelWill(room, t, spell.conditions ?? [])].filter(Boolean).join(', ');
      const { d20, note: twice } = saveD20(t, spell.save.ability, heightened, advWhy);
      const save = spell.save;
      // (a failed save that Legendary Resistance or Indomitable may save waits for that answer; the summary goes on without it)
      saveThen(room, t, save.ability, dc, d20 + bonus, (got) => {
        const ok = got >= dc;
        const halves = save.half || !!potentText; // Potent Cantrip: half on a saved throw
        const evade = evades(room, t, save.ability, save.half); // Evasion: none on a success, half on a failure
        const taken =
          ok && (!halves || evade) ? { total: 0, note: '' } : damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half: ok || evade });
        if (evade) addLog(room, `   🤸 ${publicName(t)}: Evasion – ${ok ? 'semmi sebzés' : 'csak a fele'}.`, secretOf(t));
        const total = taken.total;
        if (!areaHexes) fxStrike(caster, t, 'magic', ok && !total ? 'saved' : 'hit', parts[0]?.type);
        else if (ok && !total) fxPulse(t, 'saved', parts[0]?.type);
        const line = `✨ ${publicName(t)}: ${save.ability.toUpperCase()} mentő d20 [${d20}]${twice} ${signed(bonus)}${blessed.note} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}`;
        if (total > 0) {
          const h = inflictOn(t, total, false);
          addLog(room, `${line}, ${total} sebzés${ok ? (save.half ? ' (a fele)' : ' (a fele: Potent Cantrip)') : ''}`, secretOf(t));
          if (taken.note) addLog(room, `   🛡 ${publicName(t)}${taken.note}.`, true);
          addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
          dealt += total;
        } else addLog(room, line, secretOf(t));
        if (!ok) applyConditions(t, dc);
        summary.push(`${publicName(t)}: ${ok ? 'sikeres mentő' : 'sikertelen mentő'}${total ? ` (${total})` : ''}`);
      });
      if (t.asks?.length && !summary.some((x) => x.startsWith(`${publicName(t)}:`))) summary.push(`${publicName(t)}: sikertelen mentő, döntésre vár`);
    }
  } else if (spell.heal) {
    const rolled = rollDamage(parts, firstDice.dmg, attackRng);
    if (disciple) addLog(room, `   🌿 Disciple of Life: +${disciple} HP minden célpontnak (benne a fenti összegben).`, caster.hidden);
    for (const t of targets) {
      const before = t.hp;
      t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + rolled.total));
      if (before === 0 && t.hp > 0) wakeUp(room, t);
      if (!areaHexes) fxStrike(caster, t, 'magic', 'hit', 'healing');
      addLog(room, `💚 ${publicName(t)}: +${t.hp - before} HP (${describeParts(rolled.damage)})`, secretOf(t));
      summary.push(`${publicName(t)}: +${t.hp - before} HP`);
      dealt += t.hp - before;
    }
    // Blessed Healer: healing another with a slot heals the caster too (2 + the slot's level)
    if (slot >= 1 && targets.some((t) => t.id !== caster.id) && casterHas('blessed-healer') && !caster.dead && caster.hp > 0) {
      const before = caster.hp;
      caster.hp = Math.max(caster.hp, Math.min(caster.maxHp, caster.hp + 2 + slot));
      addLog(room, `💚 ${publicName(caster)}: Blessed Healer, +${caster.hp - before} HP.`, caster.hidden);
    }
  } else if (spell.damage && darts) {
    // Magic Missile: every dart is damage of its own (a concentrating target saves for each), the darts strike at once
    let die = 0;
    targets.forEach((t, i) => {
      // the darts are rolled first and said, then they land one by one (a fall or a lost concentration follows the line)
      const rolls = Array.from({ length: darts![i] }, () => {
        const v = dartDice?.[die];
        die += 1;
        return rollDamage(parts, v !== undefined ? [[v]] : undefined, attackRng).total;
      });
      const lands = rolls.map((r) => damageTaken(room, t, [{ type: parts[0]?.type ?? '', total: r }], r, { magical: true }));
      const total = lands.reduce((a, n) => a + n.total, 0);
      const each = parts.map((p) => `${p.dice}${p.flat ? `+${p.flat}` : ''}${p.type ? ` ${p.type}` : ''}`).join(' + ');
      addLog(
        room,
        `✨ ${publicName(t)}: ${darts![i]} dart (${each} egyenként): ${rolls.join(' + ')} = ${rolls.reduce((a, n) => a + n, 0)} sebzés`,
        secretOf(t),
      );
      if (lands[0]?.note) addLog(room, `   🛡 ${publicName(t)}${lands[0].note}: ${total} sebzés.`, true);
      const before = t.hp;
      for (const r of lands) {
        fxStrike(caster, t, 'magic', 'hit', parts[0]?.type);
        inflictOn(t, r.total, false);
      }
      addLog(room, `   ↳ ${publicName(t)}: ${before} → ${t.hp}/${t.maxHp} HP`, true);
      applyConditions(t);
      dealt += total;
      summary.push(`${publicName(t)}: ${darts![i]} dart, ${total}`);
    });
  } else if (spell.damage) {
    // damage without a roll or a save: it just hits
    for (const t of targets) {
      const rolled = rollDamage(parts, t === targets[0] ? firstDice.dmg : undefined, attackRng);
      const empowered = mm === 'empowered' && t === targets[0] ? empowerDamage(rolled, meta!.n, attackRng) : '';
      if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered}.`, secretOf(t));
      if (!areaHexes) fxStrike(caster, t, 'magic', 'hit', parts[0]?.type);
      const taken = damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true });
      const h = inflictOn(t, taken.total, false);
      addLog(room, `✨ ${publicName(t)}: ${rolled.total} sebzés (${describeParts(rolled.damage)})`, secretOf(t));
      if (taken.note) resistLine(room, t, rolled.total, taken, secretOf(t));
      addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
      applyConditions(t);
      dealt += taken.total;
      summary.push(`${publicName(t)}: ${taken.total}`);
    }
  } else {
    // a spell with no numbers (a buff, a utility, a condition): the text is the rule; a listed condition lands on the targets
    for (const t of targets) applyConditions(t);
  }

  // concentration: a new spell ends the old one
  if (spell.concentration) {
    if (caster.conditions.includes('concentrating')) breakConcentration(room, caster, `új varázslat: ${spell.name}`);
    if (!caster.conditions.includes('concentrating')) caster.conditions.push('concentrating');
    caster.concentration = spell.name;
    addLog(room, `🧠 ${A} koncentrál: ${spell.name}.`, caster.hidden);
  }
  holdsSettled = true;
  for (const [t, h] of pendingHolds) addHold(t, h);
  // Bless: the targets add a d4 to their attack rolls and saves while the caster concentrates
  if (isBlessSpell(spell) && targets.length) {
    for (const t of targets) t.blessed = { by: caster.id, spell: spell.name };
    addLog(room, `   🙏 ${targets.map(publicName).join(', ')}: +1d4 a támadásokra és a mentőkre, amíg ${A} koncentrál.`, caster.hidden);
  }
  // Heroism: no fear, and temporary hit points at the start of each turn (outside combat there are no turns: at once)
  const heroism = spellHeroism(spell);
  if (heroism && targets.length) {
    const hp = Math.max(0, info.mod);
    for (const t of targets) {
      t.heroism = { by: caster.id, spell: spell.name, hp, ...(heroism.drop ? { drop: true } : {}) };
      t.conditions = t.conditions.filter((c) => c !== 'frightened');
      delete t.conditionTurns?.frightened;
    }
    addLog(
      room,
      `   🦁 ${targets.map(publicName).join(', ')}: nem lehet megfélemlíteni, és körük elején ${hp} ideiglenes HP, amíg ${A} koncentrál.`,
      caster.hidden,
    );
    if (!b.combat.active) for (const t of targets) heroismAtTurnStart(room, t);
  }
  if (markOn && mark) {
    caster.mark = { targetId: markOn.id, spell: spell.name, dice: mark.dice, type: mark.type, ...(mark.weaponOnly ? { weaponOnly: true } : {}) };
    addLog(
      room,
      `   🎯 ${publicName(markOn)} megjelölve: ${A} ${mark.weaponOnly ? 'fegyveres ' : ''}találatai +${mark.dice}${mark.type ? ` ${mark.type}` : ''} sebzést okoznak neki, amíg a varázslat tart.`,
      secretOf(markOn),
    );
    summary.push(`${publicName(markOn)}: megjelölve`);
  }
  if (rider) {
    // the caster's own hits, or the targets' (the wielder of the touched weapon; Ebon Might's allies; nobody picked: the caster)
    let holders = rider.holder === 'self' || !targets.length ? [caster] : targets;
    // an unwilling creature (the other side's) saves (Enlarge/Reduce: Constitution); a success: no effect on it
    if (rider.holder === 'target' && spell.save) {
      const save = spell.save;
      holders = holders.filter((h) => {
        if (h.kind === caster.kind) return true;
        const blessed = blessDie(h);
        const { d20, note } = saveD20(h, save.ability);
        const total = failedSave(room, h, save.ability, info.saveDc, d20 + saveBonusOf(room, h, save.ability) + blessed.add);
        const ok = total >= info.saveDc;
        addLog(
          room,
          `   ↳ ${publicName(h)} ${save.ability.toUpperCase()}-mentője: ${d20}${note} → ${total} (DC ${info.saveDc}) – ${ok ? 'nem hat rá' : 'hat rá'}.`,
          h.hidden,
        );
        return !ok;
      });
    }
    // Enlarge/Reduce: the form the caster chose
    const mode = rider.modes ? (msg.riderType ? String(msg.riderType).toLowerCase() : rider.modes[0]) : '';
    // Shillelagh: the die at the caster's level, and the spellcasting modifier
    const die = rider.weaponDie ? dieAtLevel(spell, rider.weaponDie, info.level) : '';
    // until the end of the caster's next turn: the end of this turn counts first when it is the caster's own
    const rounds = rider.untilNextTurn ? (ownTurn ? 2 : 1) : spell.concentration ? null : durationRounds(spell.duration);
    const type = rider.types ? (msg.riderType ? String(msg.riderType).toLowerCase() : rider.types[0]) : rider.type;
    // cast again, the old one ends ("The spell ends early if you cast it again")
    for (const o of b.tokens) dropRiders(o, (r) => r.by === caster.id && r.spell === spell.name);
    const made: TokenRider = {
      spell: spell.name,
      by: caster.id,
      dice: mode === 'reduce' ? '' : rider.dice,
      type,
      ...(mode === 'reduce' ? { minus: rider.dice, strSave: 'dis' as const } : mode === 'enlarge' ? { strSave: 'adv' as const } : {}),
      ...(rider.strike ? { strike: true } : {}),
      ...(die ? { weaponDie: die, castMod: info.attackBonus - (heroOf(room, caster)?.d.proficiency ?? 2), ...(rider.force ? { force: true } : {}) } : {}),
      ...(rider.attackBonus ? { attackBonus: rider.attackBonus } : {}),
      ...(rider.flat ? { flat: rider.flat } : {}),
      ...(rider.weaponOnly ? { weaponOnly: true } : {}),
      ...(rider.meleeOnly ? { meleeOnly: true } : {}),
      ...(rider.within ? { within: rider.within } : {}),
      ...(spell.concentration ? { concentration: true } : {}),
      ...(rounds ? { rounds } : {}),
    };
    // a touched weapon: the one the caster picked of the holder's weapons, else the one in hand (a creature with no sheet: all of them)
    const touched = rider.holder === 'target' && rider.weaponOnly && !die;
    const weaponNotes: string[] = [];
    for (const h of holders) {
      const w = touched ? touchedWeapon(room, h, msg.weaponId) : null;
      if (w) weaponNotes.push(`${publicName(h)} (${w.weaponName})`);
      (h.riders ??= []).push({ ...made, ...(w ?? {}) });
    }
    const which = rider.meleeOnly ? 'közelharci ' : rider.weaponOnly ? 'fegyveres ' : '';
    const what = [
      made.weaponDie ? `a bunkó / furkósbot kockája ${made.weaponDie}, a varázsló képességével` : '',
      mode === 'enlarge' ? 'megnagyobbodik (Erő-mentő előnnyel)' : mode === 'reduce' ? `összezsugorodik (−${rider.dice} sebzés, Erő-mentő hátránnyal)` : '',
      made.attackBonus ? `+${made.attackBonus} a támadásra` : '',
      made.dice ? `+${made.dice}${type ? ` ${type}` : ''} sebzés` : '',
      made.flat ? `+${made.flat} sebzés` : '',
    ]
      .filter(Boolean)
      .join(', ');
    const until = spell.concentration ? `, amíg ${A} koncentrál` : rider.untilNextTurn ? `, ${A} következő körének végéig` : rounds ? ` (${rounds} kör)` : '';
    if (!holders.length) addLog(room, `   ↳ A(z) ${spell.name} senkire nem hatott.`, caster.hidden);
    else
      addLog(
        room,
        `   ✨ ${weaponNotes.length ? weaponNotes.join(', ') : holders.map(publicName).join(', ')}: ${made.weaponDie || mode ? what : weaponNotes.length ? `ezzel a fegyverrel ${what}` : `${which}találat ${what}`}${made.within ? ` (${made.within} lábon belül)` : ''}${until}.`,
        caster.hidden,
      );
    summary.push('erősítés');
  }
  const summoned = summonOf(spell);
  // a lasting spell the game counts nothing for still shows on whoever it is on: the creatures picked, or the caster of a spell on itself
  const counts = spell.attack || spell.save || spell.heal || spell.damage || isBlessSpell(spell) || heroism || mark || rider || summoned || newZone;
  if (!counts && spell.duration !== 'Azonnali') {
    const onSelf = reachFt === 0 || spell.area?.origin === 'self';
    const holders = !areaHexes && targets.length ? targets : onSelf ? [caster] : [];
    if (holders.length) {
      // "1 kör" (Shield) ends with a turn of the caster; a spell of minutes counts them down; a longer one waits for the long rest
      const rounds = spell.concentration ? null : /^\s*1\s*(?:kör|round)/i.test(spell.duration) ? (ownTurn ? 2 : 1) : durationRounds(spell.duration);
      const stat = statBuffOf(spell.text);
      const told: string[] = [];
      for (const h of holders) {
        dropRiders(h, (r) => r.by === caster.id && r.spell === spell.name); // cast again on the same creature: it starts over
        // Mage Armor: the hero's AC with 13 in place of its unarmored base; on worn armor (or a creature with no sheet) it adds nothing
        const bare = stat.acBase ? heroOf(room, h)?.d : undefined;
        const acBase = bare && bare.bareBase !== undefined ? bare.ac - bare.bareBase + stat.acBase : 0;
        if (stat.acBase) told.push(acBase > h.ac ? `${publicName(h)}: AC ${acBase}` : `${publicName(h)}: az AC-ja nem nő`);
        (h.riders ??= []).push({
          spell: spell.name,
          by: caster.id,
          dice: '',
          type: '',
          note: effectNote(spell.text),
          ...(speedBoostOf(spell.text) ? { speed: speedBoostOf(spell.text) } : {}),
          ...(stat.speedTimes > 1 ? { speedTimes: stat.speedTimes } : {}),
          ...(stat.acBonus ? { acBonus: stat.acBonus } : {}),
          ...(stat.acFloor ? { acFloor: stat.acFloor } : {}),
          ...(acBase ? { acBase } : {}),
          ...(spell.concentration ? { concentration: true } : {}),
          ...(rounds ? { rounds } : {}),
        });
      }
      const until = spell.concentration ? `, amíg ${A} koncentrál` : ` (${spell.duration})`;
      const faster = speedBoostOf(spell.text);
      const what = [
        faster ? `+${faster} láb sebesség` : '',
        stat.speedTimes > 1 ? `${stat.speedTimes}× sebesség` : '',
        stat.acBonus ? `+${stat.acBonus} AC` : '',
        stat.acFloor ? `az AC legalább ${stat.acFloor}` : '',
        ...told,
      ].filter(Boolean);
      addLog(room, `   ✨ ${holders.map(publicName).join(', ')}: ${spell.name}${what.length ? ` (${what.join(', ')})` : ''}${until}.`, caster.hidden);
    }
  }
  if (summoned) summon(room, caster, spell, summoned, msg.summonId, msg.summonCount, msg.summonVariant, slot, info.attackBonus);
  if (newZone) (room.battle.zones ??= []).push(newZone); // after the concentration block: a new concentration spell ended the old areas, not this one

  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: isDm ? null : actor.playerId,
    who: isDm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `Varázslat: ${spell.name}${upcast}`,
    text: summary.length ? summary.join('; ') : 'elvarázsolva',
    total: dealt,
    secret: caster.hidden,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

/** "8d6 [3, 5, 2, 6, 1, 4, 4, 6] fire" for the log. */
function describeParts(parts: { part: DamagePart; values: number[]; extra: number[] }[]): string {
  return parts
    .map((d) =>
      `${d.part.dice ? `${d.part.dice} [${d.values.join(', ')}]` : ''}${d.part.flat ? ` ${signed(d.part.flat)}` : ''}${d.part.type ? ` ${d.part.type}` : ''}`.trim(),
    )
    .join(' + ');
}

// ---------- the economy of a turn: action, bonus action, reaction, movement ----------

/** A new turn (or a new combat): the token's action, bonus action, reaction and the turn's states start over. */
const warMagicOf = (room: Room, t: Token): number | null => {
  const hero = heroOf(room, t);
  return hero ? warMagicUpTo(hero.d.features) : null;
};

function resetEconomy(t: Token): void {
  delete t.flurry;
  delete t.actionUsed;
  delete t.bonusUsed;
  delete t.reactionUsed;
  delete t.dashes;
  delete t.attacksLeft;
  delete t.warMagicUsed;
  delete t.dodging;
  delete t.disengaged;
  delete t.opportunity;
  delete t.halted;
}

/** Attacks one Attack action gives: a monster's Multiattack, a martial hero's Extra Attack. */
function attacksPerAction(room: Room, t: Token): number {
  const cat = catalogOf(room.rulesetId, room.worldId);
  const form = formOf(room, t);
  if (form) return multiattackCount(form.actions);
  if (t.monsterId) {
    const m = cat.monsters.find((x) => x.id === t.monsterId);
    if (m) return multiattackCount(m.actions);
  }
  const hero = heroOf(room, t);
  return hero ? heroAttacksPerAction(hero.d.features, hero.c.classId, hero.c.level) : 1;
}

/** Whether a token's walk now can draw opportunity attacks: in a fight, in the turn it acts in, without Disengage. */
const provokes = (room: Room, t: Token): boolean => movesInTurn(room, t) && !t.disengaged;

/** A token walks in a fight, in the turn it acts in (a summon in its caster's, a follower with no turn of its own in its leader's). */
const movesInTurn = (room: Room, t: Token): boolean => {
  const { combat } = room.battle;
  const acting = combat.turnTokenId === t.id || combat.turnTokenId === t.summon?.by || (!!t.follows && t.initiative === null);
  return combat.active && acting;
};

/** The enemies that could strike a token leaving their reach, with that reach in hexes. */
function watchersOf(room: Room, t: Token): { e: Token; reach: number }[] {
  const ft = feetPerHex(room);
  // the reach of an enemy in hexes: its longest melee reach, at least the next hex (a hex may be 10 ft)
  const reachHexes = (e: Token): number => Math.max(1, Math.floor(Math.max(5, ...attackOptionsFor(room, e).map((o) => o.reach ?? 0)) / ft));
  return room.battle.tokens
    .filter((e) => e.kind !== t.kind && !e.dead && e.hp > 0 && !e.reactionUsed && !e.conditions.some((c) => CANNOT_ACT.includes(c)))
    .map((e) => ({ e, reach: reachHexes(e) }));
}

/**
 * A token leaves the reach of enemies without Disengage, anywhere along its way: they get the offer of an opportunity attack (a reaction),
 * struck where it stood when it left.
 */
function warnOpportunity(room: Room, t: Token, from: { q: number; r: number }, path: { q: number; r: number }[]): void {
  if (!movesInTurn(room, t)) return;
  const steps = [from, ...path];
  const who: Token[] = [];
  const monsters: Token[] = [];
  const entered: Token[] = [];
  for (const { e, reach } of watchersOf(room, t)) {
    const rules = heroOf(room, e)?.rules ?? [];
    // Disengage keeps the mover safe, but not from a 2014 Sentinel
    if (t.disengaged && !rules.some((r) => r.key === 'sentinel-2014')) continue;
    const i = steps.findIndex((s, n) => n + 1 < steps.length && distance(e, s) <= reach && distance(e, steps[n + 1]) > reach);
    let at = i >= 0 ? steps[i] : undefined;
    // Polearm Master: stepping into the reach of a held polearm draws the attack too, struck where it came in
    if (!at && rules.some((r) => r.key === 'polearm-master') && attackOptionsFor(room, e).some((o) => o.polearm)) {
      const j = steps.findIndex((s, n) => n + 1 < steps.length && distance(e, s) > reach && distance(e, steps[n + 1]) <= reach);
      if (j >= 0) at = steps[j + 1];
    }
    if (!at) continue;
    if (i < 0) entered.push(e);
    if (!t.hidden) e.opportunity = [...(e.opportunity ?? []).filter((o) => o.id !== t.id), { id: t.id, q: at.q, r: at.r }]; // the offer lasts until the turn ends
    // a monster does not wait to be told: it takes the attack at once; the others are offered it
    if (e.kind === 'npc' && e.opportunity?.some((o) => o.id === t.id)) monsters.push(e);
    else who.push(e);
  }
  for (const e of monsters) if (!takeOpportunity(room, e, t)) who.push(e);
  const left = who.filter((e) => !entered.includes(e));
  const came = who.filter((e) => entered.includes(e));
  if (left.length) addLog(room, `⚠ ${publicName(t)} elhagyta ${left.map(publicName).join(', ')} hatókörét: lehetőségi támadás (reakció)!`, t.hidden);
  if (came.length)
    addLog(
      room,
      `⚠ ${publicName(t)} belépett ${came.map(publicName).join(', ')} rúdfegyverének hatókörébe (Polearm Master): lehetőségi támadás (reakció)!`,
      t.hidden,
    );
}

/**
 * A monster's opportunity attack on a token that left its reach: made at once as a reaction, with the first of its melee attacks that is ready
 * (the roll is the server's). true when it was made; false when the monster has no melee attack to make (a plain token, an attack used up):
 * the offer stays on it, for the DM.
 */
function takeOpportunity(room: Room, foe: Token, mover: Token): boolean {
  for (const o of attackOptionsFor(room, foe)) {
    if (o.reach === null || !/^m\d+$/.test(o.id)) continue; // a melee attack of its own, one at a time (not the Multiattack)
    try {
      doAttack(room, { role: 'dm', playerId: null }, { type: 'attack', attackerId: foe.id, targetId: mover.id, attackId: o.id, reaction: true });
      return true;
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
    }
  }
  return false;
}

/** Of two equally long ways the one that does not leave an enemy's reach is walked: a step out of it costs a hair more. */
function reachPenalty(room: Room, t: Token): ((from: { q: number; r: number }, to: { q: number; r: number }) => number) | null {
  if (!provokes(room, t)) return null;
  const watchers = watchersOf(room, t);
  if (!watchers.length) return null;
  return (from, to) => (watchers.some(({ e, reach }) => distance(e, from) <= reach && distance(e, to) > reach) ? 0.001 : 0);
}

/** The offer is turned down: the owner of the creature it was made to (or the DM) lets the mover go. */
function doPassOpportunity(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as { id?: unknown; moverId?: unknown };
  const t = findToken(room, String(p.id));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  t.opportunity = t.opportunity?.filter((o) => o.id !== p.moverId);
  if (!t.opportunity?.length) delete t.opportunity;
}

const hasWarCaster = (room: Room, t: Token): boolean => {
  const hero = heroOf(room, t);
  return !!hero && heroFeats(hero.c, catalogOf(hero.c.rulesetId, hero.c.worldId)).some((f) => featKey(f.name) === 'warcaster');
};

/** The offers are over: at the end of the turn they were made in, and when the combat starts or ends. */
function clearOpportunities(room: Room): void {
  for (const e of room.battle.tokens) {
    delete e.opportunity;
    delete e.halted; // Sentinel's stop lasts for the turn
  }
}

const TURN_ACTION_TEXT: Record<string, string> = {
  hide: '🫥 elbújik (Hide)',
  ready: '⏳ vár egy eseményre (Ready)',
  action: '✋ akciót használ',
};

/**
 * The weapons and the shield in hand are changed to the given set (the entries of the sheet; what is left out is put away). In a fight it
 * is the action of the turn; a set needs a weapon, so nobody gets every carried one back by holding none.
 */
function doSwitchWeapons(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as { id?: unknown; held?: unknown };
  const t = findToken(room, String(p.id));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const c = t.characterId ? getCharacterBook().get(t.characterId) : undefined;
  if (!c) throw new UserError('Ehhez karakterlap kell.');
  if (t.wild) throw new UserError('Állat alakban nincs mit a kezedbe venni.');
  const all = handItems(c.equipment, catalogOf(c.rulesetId, c.worldId).items);
  const ids = new Set((Array.isArray(p.held) ? p.held : []).map(String));
  const held = all.filter((h) => ids.has(h.id));
  if (!held.some((h) => !h.shield)) throw new UserError('Válassz legalább egy fegyvert.');
  if (!fitHands(held) || held.filter((h) => h.shield).length > 1)
    throw new UserError('Ennyi nem fér a kezedbe: egy kétkezes fegyver, egy egykezes és pajzs, vagy két egykezes.');
  if (all.every((h) => h.held === ids.has(h.id))) throw new UserError('Pont ez van a kezedben.');
  if (room.battle.combat.active) {
    const strict = actor.role !== 'dm';
    if (strict && room.battle.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (strict && t.conditions.some((x) => CANNOT_ACT.includes(x))) throw new UserError(`${t.name} most nem cselekedhet.`);
    if ((strict || room.battle.combat.turnTokenId === t.id) && t.actionUsed) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    t.actionUsed = true;
    delete t.attacksLeft; // a started Attack action is over
  }
  const hand = new Set(all.map((h) => h.id));
  c.equipment = c.equipment.map((e) => (hand.has(e.id) ? { ...e, equipped: ids.has(e.id) } : e));
  getCharacterBook().put(c);
  sheetChanged(room, c); // the shield is part of the AC
  addLog(room, `🔁 ${publicName(t)} fegyvert vált: ${held.map((h) => h.name).join(' + ')}.`, t.hidden);
}

function doTurnAction(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'turnAction' }>): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (!b.combat.active) throw new UserError('A cselekvéseket csak harcban követjük.');
  const strict = actor.role !== 'dm'; // the DM may act out of turn; a player may not
  const name = publicName(t);
  const note = cleanStr(msg.note, 80);
  const tail = note ? `: ${note}` : '';
  const ownTurn = b.combat.turnTokenId === t.id;
  const bound = strict || ownTurn; // in the token's own turn its economy binds the DM too (issue #36); ↺ gives a use back

  if (msg.kind === 'refund') {
    const which = msg.which;
    if (which !== 'action' && which !== 'bonus' && which !== 'reaction') throw new UserError('Mit adjak vissza?');
    if (which === 'action') {
      delete t.actionUsed;
      delete t.attacksLeft;
      delete t.warMagicUsed;
    } else if (which === 'bonus') delete t.bonusUsed;
    else delete t.reactionUsed;
    addLog(room, `↺ ${name}: a(z) ${which === 'action' ? 'akció' : which === 'bonus' ? 'bónusz cselekvés' : 'reakció'} visszaadva.`, t.hidden);
    return;
  }
  if (msg.kind === 'reaction') {
    if (t.reactionUsed) throw new UserError('A reakciód már elhasználtad.');
    t.reactionUsed = true;
    addLog(room, `↩ ${name} reakciót használt${tail}`, t.hidden);
    return;
  }
  if (strict && !ownTurn) throw new UserError('Nem a te köröd.');
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck)
    throw new UserError(`${t.name} most nem cselekedhet (${getRuleset(room.rulesetId).conditions.find((c) => c.id === stuck)?.name ?? stuck}).`);
  if (msg.kind === 'bonus') {
    if (t.bonusUsed && bound) throw new UserError('A bónusz cselekvésed már elhasználtad.');
    t.bonusUsed = true;
    addLog(room, `➕ ${name} bónusz cselekvést használt${tail}`, t.hidden);
    return;
  }

  // everything else is the action of the turn
  let ally: Token | undefined;
  if (msg.kind === 'help') {
    ally = b.tokens.find((o) => o.id === msg.targetId && o.id !== t.id && o.kind === t.kind && !o.dead);
    if (!ally) throw new UserError('Válassz egy szövetségest, akit segítesz.');
  }
  // Cunning Action: Dash, Disengage or Hide as a bonus action
  const cunning = msg.bonus === true && (msg.kind === 'dash' || msg.kind === 'disengage' || msg.kind === 'hide');
  if (cunning) {
    if (!heroOf(room, t)?.rules.some((r) => r.key === 'cunning-action')) throw new UserError('Ehhez nincs Ravasz akciód.');
    if (t.bonusUsed && bound) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    t.bonusUsed = true;
    addLog(room, `🗡 ${name}: Ravasz akció (bónusz cselekvés).`, t.hidden);
  } else {
    if (t.actionUsed && bound) throw new UserError('Az akciód már elhasználtad ebben a körben.');
    t.actionUsed = true;
    delete t.attacksLeft; // a started Attack action is over
  }
  switch (msg.kind) {
    case 'dash':
      t.dashes = (t.dashes ?? 0) + 1;
      addLog(room, `🏃 ${name} rohan: még ${speedOf(t)} láb mozgás.`, t.hidden);
      break;
    case 'disengage':
      t.disengaged = true;
      addLog(room, `🛡 ${name} kitér (Disengage): mozgása nem von lehetőségi támadást.`, t.hidden);
      sentinelDisengage(room, t);
      break;
    case 'dodge':
      t.dodging = true;
      addLog(room, `🌀 ${name} védekezik (Dodge): a támadások ellene hátránnyal mennek a következő köréig.`, t.hidden);
      break;
    case 'help':
      ally!.helpedBy = t.id;
      addLog(room, `🤝 ${name} segít ${publicName(ally!)}-nak: a következő támadása előnnyel megy.`, t.hidden);
      break;
    case 'hide':
    case 'ready':
    case 'action':
      addLog(room, `${name} ${TURN_ACTION_TEXT[msg.kind]}${tail}`, t.hidden);
      break;
    default:
      throw new UserError('Ismeretlen cselekvés.');
  }
}

// ---------- dying, death saves, timed conditions ----------

const IMMOBILE = ['paralyzed', 'petrified', 'stunned', 'unconscious'];

const conditionName = (room: Room, id: string): string => getRuleset(room.rulesetId).conditions.find((c) => c.id === id)?.name ?? id;

/** Searing Smite's flames at the start of the burning creature's turn: the dice and the save (2024), or the save and the dice (2014). */
function burnAtTurnStart(room: Room, t: Token): void {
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
    const { d20, note } = saveD20(t, f.ability);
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
function forgoMaster(room: Room, fam: Token): Token {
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
function smiteLands(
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
    const { d20, note } = saveD20(tgt, spell.save.ability);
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
        if (push.prone && !tgt.dead) addCondition(tgt, 'prone');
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
  const { d20: roll } = saveD20(tgt, spell.save.ability);
  const blessed = blessDie(tgt);
  const ability = spell.save.ability;
  saveThen(room, tgt, ability, info.saveDc, roll + saveBonusOf(room, tgt, ability) + blessed.add, (total) => {
    const failed = total < info.saveDc;
    if (failed) {
      for (const c of conditions) {
        if (immuneTo(tgt, c)) continue;
        addCondition(tgt, c);
        if (spell.conditionRounds) (tgt.conditionTurns ??= {})[c] = spell.conditionRounds;
      }
      incapacitatedEndsConcentration(room, tgt);
    }
    const names = conditions.map((c) => ruleset.conditions.find((x) => x.id === c)?.name ?? c).join(', ');
    addLog(room, `   ↳ ${T} ${ability.toUpperCase()}-mentője: ${roll} → ${total} (DC ${info.saveDc}) – ${failed ? names : 'sikerült'}.`, secret);
  });
}

function addCondition(t: Token, id: string): void {
  if (immuneTo(t, id)) return;
  if (!t.conditions.includes(id)) t.conditions.push(id);
}

/** A rage is over (ended, run out, fallen, the fight or a rest over): the 2014 Frenzy leaves a level of exhaustion (the DM keeps it). */
function rageEnds(room: Room, t: Token): void {
  if (t.raging && t.frenzy) addLog(room, `🥵 ${publicName(t)}: a Frenzy után egy kimerültségi szint (Exhaustion – a DM vezeti).`, t.hidden);
  delete t.raging;
  delete t.rageFed;
  delete t.rageOn;
  delete t.frenzy;
  delete t.mindless;
}

/** The token's HP just ran out: a monster dies; a hero goes down (unconscious, death saves), or dies at once when the overflow is at least their maximum HP. */
function fallToZero(room: Room, t: Token, overflow: number, endurable = true): void {
  const name = publicName(t);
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
  addCondition(t, 'unconscious');
  t.deathSaves = noDeathSaves();
  t.stable = false;
  delete t.deathSaveRound;
  addLog(room, `🩸 ${name} elesett: haldoklik (0 HP). Halálmentők jönnek.`, t.hidden);
}

function killToken(room: Room, t: Token, why = ''): void {
  t.hp = 0;
  t.dead = true;
  t.stable = false;
  if (t.kind === 'pc') {
    addCondition(t, 'unconscious');
    t.deathSaves = { successes: t.deathSaves?.successes ?? 0, failures: 3 };
  }
  addLog(room, `${t.kind === 'pc' ? '☠' : '💀'} ${publicName(t)} ${t.kind === 'pc' ? 'meghalt' : 'elesett'}${why ? ` (${why})` : ''}.`, t.hidden);
  // the dead caster's summons go with it (a familiar, a spirit, Mage Hand ...)
  dismissSummons(room, t.id, () => true);
}

/** Back above 0 HP: the dying state is over (the saves reset, the token is awake). */
function wakeUp(room: Room, t: Token): void {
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
function damageWhileDown(room: Room, t: Token, damage: number, crit: boolean): void {
  if (t.kind !== 'pc' || t.dead) return;
  const r = damageAtZero(t.stable ? noDeathSaves() : (t.deathSaves ?? noDeathSaves()), damage, t.maxHp, crit);
  t.stable = false;
  t.deathSaves = r.saves;
  if (r.dead) killToken(room, t, damage >= t.maxHp ? 'a sebzés megölte egy csapásra' : 'három kudarc');
  else addLog(room, `🩸 ${publicName(t)}: a földön ért sebzés ${crit ? 'két kudarc' : 'kudarc'} (${r.saves.failures}/3).`, t.hidden);
}

/** The turn of a downed hero (not stable, not dead) comes: remind the table of the death save. */
function announceDying(room: Room, t: Token): void {
  if (t.kind === 'pc' && t.hp <= 0 && !t.dead && !t.stable)
    addLog(room, `🩸 ${publicName(t)} haldoklik: halálmentő! (${t.deathSaves?.successes ?? 0}/3 siker, ${t.deathSaves?.failures ?? 0}/3 kudarc)`, t.hidden);
}

/** One of the token's turns is over: its timed conditions count down and the finished ones end. */
function tickConditionTimers(room: Room, t: Token): void {
  if (!t.conditionTurns) return;
  const r = tickConditions(t.conditionTurns, t.conditions);
  t.conditions = r.conditions;
  if (Object.keys(r.turns).length) t.conditionTurns = r.turns;
  else delete t.conditionTurns;
  for (const id of r.expired) addLog(room, `⏳ ${publicName(t)}: ${conditionName(room, id)} véget ért.`, t.hidden);
}

function doDeathSave(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'deathSave' }>): void {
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

// ---------- long rest ----------

function doLongRest(room: Room, actor: Actor, msg: { id: string }): void {
  const b = room.battle;
  const t = findToken(room, msg.id);
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  if (b.combat.active && actor.role !== 'dm') throw new UserError('Harc közben nem lehet pihenni.');
  shedForm(t);
  delete t.slotsUsed;
  delete t.tempHp;
  delete t.heroism;
  delete t.riders;
  delete t.burning;
  delete t.smiteReady;
  restoreUses(room, t, true);
  breakConcentration(room, t, 'pihenő');
  if (t.kind === 'pc') {
    t.hp = t.maxHp;
    wakeUp(room, t);
    // the class features come back, a rage and a die of inspiration are over, and half of the hit dice (at least one) are back
    delete t.featureUsed;
    rageEnds(room, t);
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

// ---------- Heroic Inspiration ----------

/**
 * Heroic Inspiration: the DM gives or takes it ("grant"); its holder spends it ("use": a reroll, the table reads the new die) or hands it to
 * a companion who has none ("give"). kind "resourceful": the 2024 Human's Resourceful point, a second one held apart, the same way.
 */
function doHeroic(room: Room, actor: Actor, payload: unknown): void {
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
function heroForUse(room: Room, actor: Actor, payload: unknown) {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const t = findToken(room, String(p.id ?? ''));
  if (actor.role !== 'dm' && t.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const hero = heroOf(room, t);
  if (!hero) throw new UserError('Ehhez karakterlap kell.');
  return { t, hero, p };
}

/** Hit points back: a hero at 0 who gets above it wakes up. Says how many were really gained. */
function healToken(room: Room, t: Token, amount: number): number {
  const before = t.hp;
  t.hp = Math.max(t.hp, Math.min(t.maxHp, t.hp + Math.max(0, amount)));
  if (before === 0 && t.hp > 0) wakeUp(room, t);
  return t.hp - before;
}

/** A short rest: the hero spends hit dice to heal (a die + the Constitution modifier each), the features of a short rest and a warlock's pact slots come back. */
function doShortRest(room: Room, actor: Actor, payload: unknown): void {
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

// ---------- class features ----------

/** Use a class feature (Second Wind, Action Surge, Rage, Lay on Hands, Bardic Inspiration, Arcane Recovery). Everything is checked before anything is spent. */
function doFeature(room: Room, actor: Actor, payload: unknown): void {
  const { t, hero, p } = heroForUse(room, actor, payload);
  const b = room.battle;
  const strict = actor.role !== 'dm'; // the DM may bend the economy of the turn, never the uses of a feature (a rest gives them back)
  const rule = hero.rules.find((r) => r.key === p.key && !r.auto);
  if (!rule) throw new UserError('Ennek a karakternek nincs ilyen használható képessége.');
  if (t.dead) throw new UserError(`${t.name} halott.`);
  const stuck = t.conditions.find((c) => CANNOT_ACT.includes(c));
  if (strict && stuck && !rule.key.startsWith('indomitable')) throw new UserError(`${t.name} most nem cselekedhet.`);
  const name = publicName(t);
  const level = hero.ctx.level;
  const feet = feetPerHex(room);
  const inCombat = b.combat.active;
  // Wild Shape: leaving the form and the Moon's healing spend no use of it
  if (isWildRule(rule.key) && (p.mode === 'revert' || p.mode === 'heal')) return doInForm(room, actor, t, p);
  const ending = rule.key === 'rage' && !!t.raging; // ending a rage costs nothing
  if (rule.restOnly && inCombat) throw new UserError('Ez csak harcon kívül, pihenőben használható.');
  if (inCombat && (strict || b.combat.turnTokenId === t.id) && !ending && rule.cost !== 'none') {
    // in the hero's own turn the DM is bound too (issue #36)
    if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
    if (costOf(rule, hero) === 'bonus' && t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    if (costOf(rule, hero) === 'action' && t.actionUsed) throw new UserError('Az akciódat már elhasználtad ebben a körben.');
  }
  const left = usesLeft(t, rule, hero.ctx);
  // Font of Magic with no points left can still turn a slot into points
  if (!ending && left !== null && left <= 0 && !(rule.key === 'font-of-magic' && p.mode !== 'toSlot'))
    throw new UserError(`${rule.names[0]}: nincs több használat (${featureRecharge(rule, hero.ctx) === 'short' ? 'rövid' : 'hosszú'} pihenőig).`);
  // what the use costs in the turn (only once it is certain to happen)
  const settle = (spent: number): void => {
    if (inCombat && !ending) {
      if (costOf(rule, hero) === 'bonus') t.bonusUsed = true;
      else if (costOf(rule, hero) === 'action') {
        t.actionUsed = true;
        delete t.attacksLeft;
      }
    }
    if (!ending && left !== null) spendUses(t, rule, spent);
  };
  const target = (): Token => {
    const o = findToken(room, String(p.targetId ?? ''));
    if (o.dead) throw new UserError(`${o.name} halott.`);
    if (strict && o.id !== t.id && o.hidden) throw new UserError('Nem látod a célpontot.');
    return o;
  };

  switch (rule.key) {
    // Indomitable is armed (or put away): the next failed saving throw is rolled again (indomitable()), the use is spent then
    case 'indomitable':
    case 'indomitable-2014':
      if (t.indomitable) delete t.indomitable;
      else t.indomitable = true;
      addLog(
        room,
        `🛡 ${name} ${t.indomitable ? 'élesíti az Indomitable-t: a következő sikertelen mentőjét újradobja' : 'leveszi az Indomitable élesítését'}.`,
        t.hidden,
      );
      return;
    case 'lucky':
    case 'lucky-2014':
      settle(1);
      addLog(
        room,
        `🍀 ${name} szerencsepontot használ${rule.key === 'lucky' ? ' (előny, vagy hátrány az ellene dobott támadásra)' : ' (még egy d20, a jobbik számít)'}: ${(left ?? 1) - 1} maradt.`,
        t.hidden,
      );
      return;
    case 'turn-undead':
    case 'turn-undead-2014': {
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.wis;
      const undead = b.tokens.filter(
        (o) =>
          !o.dead &&
          o.hp > 0 &&
          o.kind !== t.kind &&
          !(strict && o.hidden) &&
          distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= 30 &&
          /\bundead\b/i.test(monsterOf(room, o)?.type ?? ''),
      );
      if (!undead.length) throw new UserError('Nincs ellenséges élőholt 30 lábon belül.');
      settle(1);
      addLog(room, `☀️ ${name} élőholtakat űz (Channel Divinity, Bölcsesség-mentő, DC ${dc}):`, t.hidden);
      for (const o of undead) {
        const blessed = blessDie(o);
        const { d20, note } = saveD20(o, 'wis');
        saveThen(room, o, 'wis', dc, d20 + saveBonusOf(room, o, 'wis') + blessed.add, (total) => {
          const failed = total < dc;
          if (failed)
            for (const c of ['frightened', 'incapacitated']) {
              if (immuneTo(o, c)) continue;
              addCondition(o, c);
              (o.conditionTurns ??= {})[c] = 10;
            }
          addLog(
            room,
            `   ↳ ${publicName(o)}: ${d20}${note} → ${total} – ${failed ? 'elűzve (Megrémült, Cselekvésképtelen, 10 kör)' : 'ellenáll'}.`,
            t.hidden || o.hidden,
          );
        });
      }
      return;
    }
    // Preserve Life (Life Domain): 5 × the cleric's level shared among the hurt creatures of the hero's side within 30 feet, the worst hurt
    // first, none healed above half its hit point maximum (not the undead or the constructs)
    case 'preserve-life':
    case 'preserve-life-2014': {
      const near = b.tokens
        .filter(
          (o) =>
            !o.dead &&
            o.kind === t.kind &&
            !(strict && o.hidden) &&
            o.hp < Math.floor(o.maxHp / 2) &&
            distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= 30 &&
            !/\b(undead|construct)\b/i.test(monsterOf(room, o)?.type ?? ''),
        )
        .sort((a, c) => a.hp / a.maxHp - c.hp / c.maxHp);
      if (!near.length) throw new UserError('Nincs 30 lábon belül olyan szövetséges, aki a HP-ja fele alatt van.');
      settle(1);
      let pool = 5 * level;
      const healed: string[] = [];
      for (const o of near) {
        if (pool <= 0) break;
        const give = Math.min(pool, Math.floor(o.maxHp / 2) - o.hp);
        if (give <= 0) continue;
        const before = o.hp;
        o.hp += give;
        pool -= give;
        if (before === 0) wakeUp(room, o);
        healed.push(`${publicName(o)} +${give} (${o.hp}/${o.maxHp})`);
      }
      addLog(room, `💚 ${name}: Channel Divinity – Preserve Life (${5 * level} HP): ${healed.join(', ')}.`, t.hidden);
      return;
    }
    // the paladin's oaths (Channel Divinity): Sacred Weapon, Vow of Enmity, Nature's Wrath
    case 'sacred-weapon':
    case 'sacred-weapon-2014': {
      const cha = Math.max(1, hero.d.mods.cha);
      settle(1);
      dropRiders(t, (r) => r.spell === 'Sacred Weapon' && r.by === t.id);
      t.riders = [...(t.riders ?? []), { spell: 'Sacred Weapon', by: t.id, dice: '', type: '', attackBonus: cha, weaponOnly: true, rounds: 10 }];
      addLog(room, `✨ ${name} megszenteli a fegyverét (Sacred Weapon): +${cha} a fegyveres támadásaira 1 percig (10 kör), és fényt áraszt.`, t.hidden);
      return;
    }
    case 'vow-of-enmity':
    case 'vow-of-enmity-2014': {
      const who = target();
      const reach = rule.key === 'vow-of-enmity' ? 30 : 10;
      if (who.id === t.id) throw new UserError('Egy másik lényre fogadsz bosszút.');
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > reach) throw new UserError(`A célpont túl messze van (${reach} láb).`);
      settle(1);
      t.vow = { targetId: who.id, rounds: 10 };
      addLog(room, `⚔ ${name} bosszút esküszik ${publicName(who)} ellen (Vow of Enmity): 1 percig előnnyel támadja.`, t.hidden || who.hidden);
      return;
    }
    case 'natures-wrath':
    case 'natures-wrath-2014': {
      const reach = rule.key === 'natures-wrath' ? 15 : 10;
      const foes =
        rule.key === 'natures-wrath'
          ? b.tokens.filter(
              (o) => !o.dead && o.hp > 0 && o.kind !== t.kind && !(strict && o.hidden) && distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet <= reach,
            )
          : [target()];
      if (!foes.length) throw new UserError(`Nincs ellenség ${reach} lábon belül.`);
      for (const o of foes)
        if (o.id === t.id || distance({ q: t.q, r: t.r }, { q: o.q, r: o.r }) * feet > reach) throw new UserError(`A célpont túl messze van (${reach} láb).`);
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.cha;
      settle(1);
      addLog(room, `🌿 ${name} a természet haragját hívja (Nature's Wrath, DC ${dc}):`, t.hidden);
      for (const o of foes) {
        // the 2014 wording lets the creature pick Strength or Dexterity: the better one
        const ability: Ability = rule.key === 'natures-wrath-2014' && saveBonusOf(room, o, 'dex') > saveBonusOf(room, o, 'str') ? 'dex' : 'str';
        const blessed = blessDie(o);
        const { d20, note } = saveD20(o, ability);
        saveThen(room, o, ability, dc, d20 + saveBonusOf(room, o, ability) + blessed.add, (total) => {
          const failed = total < dc && !immuneTo(o, 'restrained');
          if (failed) {
            addCondition(o, 'restrained');
            (o.conditionTurns ??= {}).restrained = 10;
            addHold(o, { by: t.id, spell: "Nature's Wrath", conditions: ['restrained'], save: { ability, dc } });
          }
          addLog(
            room,
            `   ↳ ${publicName(o)}: ${ability.toUpperCase()} ${d20}${note} → ${total} – ${failed ? 'Megkötözött (a köre végén újra ment)' : 'kiszabadul'}.`,
            t.hidden || o.hidden,
          );
        });
      }
      return;
    }
    case 'divine-spark': {
      const who = target();
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > 30) throw new UserError('A célpont túl messze van (30 láb).');
      const mode = p.mode === 'radiant' || p.mode === 'necrotic' ? p.mode : 'heal';
      if (mode === 'heal' && who.hp >= who.maxHp) throw new UserError(`${who.name} életereje már tele van.`);
      const n = level >= 18 ? 4 : level >= 13 ? 3 : level >= 7 ? 2 : 1;
      const wis = hero.d.mods.wis;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(attackRng() * 8));
      const sum = Math.max(0, rolls.reduce((a, r) => a + r, 0) + wis);
      settle(1);
      const W = publicName(who);
      const dice = `${n}d8 [${rolls.join(', ')}] ${wis >= 0 ? '+' : '−'} ${Math.abs(wis)}`;
      if (mode === 'heal') {
        const healed = healToken(room, who, sum);
        addLog(room, `✨ ${name} Divine Sparkja: ${W} ${dice} → +${healed} HP`, t.hidden || who.hidden);
        return;
      }
      const dc = hero.d.spellSaveDc ?? 8 + hero.d.proficiency + wis;
      const blessed = blessDie(who);
      const { d20, note } = saveD20(who, 'con');
      saveThen(room, who, 'con', dc, d20 + saveBonusOf(room, who, 'con') + blessed.add, (total) => {
        const ok = total >= dc;
        const dealt = ok ? Math.floor(sum / 2) : sum;
        const h = hurt(who, dealt);
        addLog(
          room,
          `✨ ${name} Divine Sparkja: ${W} ${dice} ${mode} – CON-mentő ${d20}${note} → ${total} (DC ${dc}) ${ok ? 'sikeres, a fele' : 'sikertelen'}: ${dealt} sebzés → ${who.hp}/${who.maxHp} HP`,
          t.hidden || who.hidden,
        );
        afterHurt(room, who, h, dealt, false);
      });
      return;
    }
    case 'wild-shape':
    case 'wild-shape-2014': {
      if (t.hp <= 0) throw new UserError(`${t.name} eszméletlen.`);
      const form = wildChoices(room, hero).find((f) => f.monster.id === p.formId);
      if (!form) throw new UserError('Ezt az alakot most nem veheted fel.');
      if (left !== null && left < form.cost) throw new UserError(`A(z) ${form.monster.name} ${form.cost} használatba kerül, neked ${left} maradt.`);
      settle(form.cost);
      const stats = takeForm(t, form.monster, hero);
      addLog(room, `🐾 ${name} ${form.monster.name} alakot vesz fel: ${stats}.`, t.hidden);
      return;
    }
    case 'second-wind': {
      if (t.hp >= t.maxHp) throw new UserError('Az életerőd már tele van.');
      const roll = 1 + Math.floor(attackRng() * 10);
      const healed = healToken(room, t, roll + level);
      settle(1);
      addLog(room, `💚 ${name} Második szele: 1d10 [${roll}] + ${level} → +${healed} HP`, t.hidden);
      return;
    }
    case 'action-surge':
      if (!inCombat) throw new UserError('Az Akciólöket csak harcban használható.');
      if (!t.actionUsed) throw new UserError('Előbb használd el az akciódat: az Akciólöket egy újabbat ad.');
      settle(1);
      delete t.actionUsed;
      delete t.attacksLeft;
      delete t.warMagicUsed;
      addLog(room, `⚡ ${name} Akciólöketet használ: még egy akciója van ebben a körben.`, t.hidden);
      return;
    case 'rage':
      if (t.raging) {
        addLog(room, `😮‍💨 ${name} megnyugszik: a düh véget ért.`, t.hidden);
        rageEnds(room, t);
        return;
      }
      // a rage cannot start in heavy armor (2014 and 2024 alike): an armor put on whose Dex bonus is capped at 0
      if (hero.c.equipment.some((e) => e.kind === 'armor' && e.equipped && e.dexCap === 0))
        throw new UserError(`${t.name} nehéz páncélban nem dühönghet: előbb vegye le a páncélt.`);
      settle(1);
      t.raging = true;
      if (inCombat) t.rageOn = `${b.combat.round}:${b.combat.turnTokenId}`;
      addLog(room, `😡 ${name} dühöngésbe esik: +${rageDamage(level)} közelharci sebzés, a fizikai sebzés fele.`, t.hidden);
      // Mindless Rage: no charmed or frightened while the rage lasts (those on the barbarian end)
      if (hero.rules.some((r) => r.key === 'mindless-rage')) {
        t.mindless = true;
        const gone: string[] = t.conditions.filter((c) => c === 'charmed' || c === 'frightened');
        if (gone.length) {
          t.conditions = t.conditions.filter((c) => !gone.includes(c));
          addLog(room, `   🧠 Mindless Rage: ${gone.map((c) => conditionName(room, c)).join(', ')} lekerült ${name}-ról.`, t.hidden);
        }
      }
      return;
    case 'frenzy-2014':
      // chosen as the rage begins (the turn it began in)
      if (!t.raging) throw new UserError('A Frenzy dühöngés közben választható.');
      if (t.frenzy) throw new UserError('Ez a düh már Frenzy.');
      if (inCombat && t.rageOn !== `${b.combat.round}:${b.combat.turnTokenId}`)
        throw new UserError('A Frenzy-t a dühöngés kezdetekor (ugyanabban a körben) választhatod.');
      t.frenzy = true;
      addLog(room, `😡 ${name} tombolni kezd (Frenzy): a düh további köreiben bónusz cselekvésként is támadhat; a düh végén egy kimerültségi szint.`, t.hidden);
      return;
    case 'fast-hands':
      settle(0);
      addLog(room, `🖐 ${name}: Fast Hands – Sleight of Hand, tolvajszerszám vagy tárgyhasználat bónusz cselekvésként.`, t.hidden);
      return;
    case 'lay-on-hands': {
      const who = p.targetId === undefined || p.targetId === '' ? t : target();
      if (who.dead) throw new UserError(`${who.name} halott.`);
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) > 1) throw new UserError('Érintésnyire kell lenned a célponttól.');
      if (who.hp >= who.maxHp) throw new UserError(`${who.name} életereje már tele van.`);
      const amount = Math.min(clampInt(p.amount, 1, 9999, 1), left ?? 0, who.maxHp - who.hp);
      const healed = healToken(room, who, amount);
      settle(healed);
      addLog(room, `💚 ${name} gyógyító érintése: ${publicName(who)} +${healed} HP (${Math.max(0, (left ?? 0) - healed)} pont maradt)`, t.hidden || who.hidden);
      return;
    }
    case 'health-funnel': {
      const who = target();
      if (who.summon?.by !== t.id) throw new UserError('A saját idézett lényedet (familiárisodat) válaszd.');
      const dice = hitDiceOf(t, hero);
      if (dice.left <= 0) throw new UserError('Nincs elkölthető életerő-kockád.');
      const n = clampInt(p.amount, 1, dice.left, 1);
      const cha = hero.ctx.mods.cha;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(attackRng() * dice.die));
      const total = rolls.reduce((s, r) => s + Math.max(0, r + cha), 0);
      settle(1);
      t.hitDiceUsed = (t.hitDiceUsed ?? 0) + n;
      // temporary hit points do not add up: the bigger stays
      const had = who.tempHp ?? 0;
      if (total > had) who.tempHp = total;
      addLog(
        room,
        `🩸 ${name} Health Funnel: ${n}× d${dice.die} [${rolls.join(', ')}] ${cha >= 0 ? '+' : '−'} ${Math.abs(cha)} kockánként = ${total} → ${publicName(who)} ${total > had ? `${total} ideiglenes HP-t kap` : `megtartja a nagyobb ideiglenes HP-ját (${had})`}.`,
        t.hidden || who.hidden,
      );
      return;
    }
    case 'bardic-inspiration': {
      const who = target();
      if (who.id === t.id) throw new UserError('Magadat nem inspirálhatod.');
      if (who.kind !== t.kind) throw new UserError('Szövetségest válassz.');
      if (distance({ q: t.q, r: t.r }, { q: who.q, r: who.r }) * feet > 60) throw new UserError('A célpont túl messze van (60 láb).');
      const die = inspirationDie(level);
      who.inspiration = die;
      settle(1);
      addLog(room, `🎶 ${name} inspirálja ${publicName(who)}-t: d${die} inspirációs kocka (egy mellé ment támadást hit-té fordíthat).`, t.hidden || who.hidden);
      return;
    }
    case 'flurry-of-blows':
    case 'patient-defense':
    case 'step-dash':
    case 'step-disengage': {
      if (!inCombat) throw new UserError('A ki lépései csak harcban használhatók.');
      settle(1);
      if (rule.key === 'flurry-of-blows') {
        t.flurry = 2;
        addLog(room, `👊 ${name} Ütéssorozatot indít: két fegyvertelen ütés az akciója nélkül.`, t.hidden);
      } else if (rule.key === 'patient-defense') {
        t.dodging = true;
        addLog(room, `🌀 ${name} türelmesen védekezik (ki): a támadások ellene hátránnyal mennek a következő köréig.`, t.hidden);
      } else if (rule.key === 'step-dash') {
        t.dashes = (t.dashes ?? 0) + 1;
        addLog(room, `🏃 ${name} a szél lépteivel rohan (ki): még ${speedOf(t)} láb mozgás.`, t.hidden);
      } else {
        t.disengaged = true;
        addLog(room, `🛡 ${name} a szél lépteivel kitér (ki): a mozgása nem von lehetőségi támadást.`, t.hidden);
        sentinelDisengage(room, t);
      }
      return;
    }
    // Font of Magic: a spell slot into sorcery points (its level, up to the pool's maximum), or points into a spent slot (bonus action)
    case 'font-of-magic': {
      const lv = clampInt(p.slot, 1, 9, 1);
      const toSlot = p.mode === 'toSlot';
      const used = t.featureUsed?.sorcery ?? 0;
      const slots = casterInfo(room, t).slots;
      const spent = t.slotsUsed?.[lv - 1] ?? 0;
      // the 2024 sorcerer turns a slot into points with no action; the 2014 one and making a slot take a bonus action
      const text = hero.d.features.find((f) => normalizeFeatureName(f.name) === 'font of magic')?.text ?? '';
      const bonus = toSlot || !/Sorcery Points column/i.test(text);
      if (toSlot) {
        const price = slotPointCost(lv);
        if (!price) throw new UserError('Varázslópontokból legfeljebb 5. szintű hely lehet.');
        if ((left ?? 0) < price) throw new UserError(`Egy ${lv}. szintű helyhez ${price} varázslópont kell (${left ?? 0} van).`);
        if (spent <= 0) throw new UserError(`Nincs elhasznált ${lv}. szintű varázshelyed, amit visszatölthetnél.`);
      } else {
        if ((slots[lv - 1] ?? 0) - spent <= 0) throw new UserError(`Nincs szabad ${lv}. szintű varázshelyed.`);
        if (used <= 0) throw new UserError('A varázslópontjaid tele vannak.');
      }
      if (inCombat && strict && bonus) {
        if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
        if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
      }
      if (inCombat && bonus) t.bonusUsed = true;
      t.slotsUsed ??= Array(9).fill(0);
      if (toSlot) {
        t.slotsUsed[lv - 1] -= 1;
        if (t.slotsUsed.every((n) => n <= 0)) delete t.slotsUsed;
        spendUses(t, rule, slotPointCost(lv));
      } else {
        t.slotsUsed[lv - 1] += 1;
        const back = Math.min(lv, used);
        t.featureUsed = { ...t.featureUsed, sorcery: used - back };
        if (!t.featureUsed.sorcery) delete t.featureUsed.sorcery;
      }
      const now = (featureMax(rule, hero.ctx) ?? 0) - (t.featureUsed?.sorcery ?? 0);
      addLog(
        room,
        toSlot
          ? `🔮 ${name} ${slotPointCost(lv)} varázslópontból visszatölt egy ${lv}. szintű varázshelyet (${now} pont maradt).`
          : `🔮 ${name} egy ${lv}. szintű varázshelyet varázslópontokká alakít: ${now} pont.`,
        t.hidden,
      );
      return;
    }
    case 'arcane-recovery': {
      const used = t.slotsUsed ?? [];
      const back = arcaneRecovery(used, level);
      const count = back.reduce((s, n) => s + n, 0);
      if (!count) throw new UserError('Nincs elhasznált varázshelyed, amit visszanyerhetnél.');
      t.slotsUsed = used.map((n, i) => n - back[i]);
      if (t.slotsUsed.every((n) => n <= 0)) delete t.slotsUsed;
      settle(1);
      addLog(
        room,
        `📖 ${name} Arkánus helyreállítása: ${back.flatMap((n, i) => (n ? [`${n}× ${i + 1}. szint`] : [])).join(', ')} varázshely visszatért.`,
        t.hidden,
      );
      return;
    }
    default:
      throw new UserError('Ez a képesség még nem használható gombbal.');
  }
}

/** What a use costs in the turn: the 2014 Circle of the Moon shapes with a bonus action (Combat Wild Shape). */
const costOf = (rule: FeatureRule, hero: Hero): FeatureRule['cost'] => (rule.key === 'wild-shape-2014' && isMoon(hero) ? 'bonus' : rule.cost);

/**
 * What a shaped druid does with a bonus action: turn back, or (2014 Circle of the Moon) spend a spell slot to heal the form by 1d8 a
 * slot level.
 */
function doInForm(room: Room, actor: Actor, t: Token, p: Record<string, unknown>): void {
  if (!t.wild) throw new UserError('Nem vagy állatalakban.');
  const b = room.battle;
  const bonus = (): void => {
    if (!b.combat.active) return;
    if (actor.role !== 'dm') {
      if (b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
      if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
    }
    t.bonusUsed = true;
  };
  if (p.mode === 'revert') {
    bonus();
    const was = shedForm(t)!;
    addLog(room, `🐾 ${publicName(t)} visszaalakul (${was}).`, t.hidden);
    return;
  }
  if (!t.wild.moon || t.wild.edition !== '2014') throw new UserError('Ez a Circle of the Moon (2014) képessége.');
  const lv = clampInt(p.slot, 1, 9, 1);
  if ((casterInfo(room, t).slots[lv - 1] ?? 0) - (t.slotsUsed?.[lv - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${lv}. szintű varázshelyed.`);
  if (t.hp >= t.maxHp) throw new UserError('Az alakod életereje tele van.');
  bonus();
  t.slotsUsed ??= Array(9).fill(0);
  t.slotsUsed[lv - 1] += 1;
  const rolls = Array.from({ length: lv }, () => 1 + Math.floor(attackRng() * 8));
  const healed = healToken(
    room,
    t,
    rolls.reduce((s, r) => s + r, 0),
  );
  addLog(room, `🐾 ${publicName(t)} (${t.wild.name}): ${lv}. szintű varázshely → ${lv}d8 [${rolls.join(', ')}] → +${healed} HP`, t.hidden);
}

/** A druid who cannot go on in the form leaves it: dead, or incapacitated (2024), or unconscious (2014). */
function shedWhereForced(room: Room): void {
  for (const t of room.battle.tokens) {
    if (!t.wild) continue;
    const enders = t.wild.edition === '2024' ? CANNOT_ACT : ['unconscious'];
    if (!t.dead && !t.conditions.some((c) => enders.includes(c))) continue;
    const was = shedForm(t)!;
    addLog(room, `🐾 ${publicName(t)} alakja megszűnik (${was}).`, t.hidden);
  }
}

// ---------- the engine ----------

/** The spell slots of a caster hero (null for everything else): the maximum by spell level. */
function maxSlotsOf(t: Token): number[] | null {
  if (t.kind !== 'pc' || !t.characterId) return null;
  const c = getCharacterBook().get(t.characterId);
  if (!c) return null;
  const slots = deriveStats(c, catalogOf(c.rulesetId, c.worldId)).spellSlots;
  return slots.some((n) => n > 0) ? slots : null;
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

/** Initiative with advantage (2024 Champion's Remarkable Athlete, 2024 Assassin): two d20s, the higher + the bonus. Others: the core's roll. */
function rollInitiative5e(room: Room, t: Token): { value: number; text: string } | undefined {
  const hero = heroOf(room, t);
  if (!hero) return undefined;
  const why = hero.rules.some((r) => r.key === 'remarkable-athlete')
    ? 'Remarkable Athlete'
    : hero.rules.some((r) => r.key === 'assassinate') && /\binitiative\b/i.test(featureTextOf(hero, 'assassinate'))
      ? 'Assassinate'
      : '';
  if (!why) return undefined;
  const a = 1 + Math.floor(Math.random() * 20);
  const b = 1 + Math.floor(Math.random() * 20);
  const value = Math.max(a, b) + t.initBonus;
  return { value, text: `előny – ${why}: d20 ${a}, ${b} ${t.initBonus >= 0 ? '+' : ''}${t.initBonus}` };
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

function featureTextOf(hero: { d: { features: { name: string; text?: string }[] } }, key: string): string {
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
  },
  slowCells: slowCellsFor,
  settle: shedWhereForced,
  syncSheet: syncUnderForm,
  moveBlock(room, t) {
    if (t.dead) return `${t.name} halott.`;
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
    warnOpportunity(room, t, from, path ?? [{ q: t.q, r: t.r }]);
    zonesOnEntering(room, t, from);
  },
  combatStarted(room) {
    clearOpportunities(room);
    for (const t of room.battle.tokens) resetEconomy(t);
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
      dropRiders(t, (r) => !!r.rounds || !!r.untilTurnStart); // a minute (Divine Favor), a turn (Ebon Might), a Slow is over with the fight
      delete t.cleave;
      delete t.vow;
      delete t.distracted;
      delete t.hadTurn;
      delete t.burning;
      delete t.reckless;
      delete t.attackedOn;
      delete t.attackedIds;
      delete t.frenzyOn;
      delete t.preyOn;
      delete t.horde;
      delete t.hordeOn;
      delete t.mdef;
      delete t.reflexTurn;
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
    if (t.raging && !t.rageFed) {
      addLog(room, `😮‍💨 ${publicName(t)} dühe véget ér: ebben a körben nem támadott és nem sebződött.`, t.hidden);
      rageEnds(room, t);
    }
    delete t.rageFed;
    zonesAtTurnEnd(room, t);
    tickConditionTimers(room, t);
    holdSavesAtTurnEnd(room, t);
  },
  turnStarted(room, t) {
    resetEconomy(t);
    t.hadTurn = true;
    delete t.reckless; // Reckless Attack: until the barbarian's next turn
    delete t.horde;
    survivorAtTurnStart(room, t);
    regenAtTurnStart(room, t);
    for (const o of room.battle.tokens) dropRiders(o, (r) => r.by === t.id && !!r.untilTurnStart); // the Slow mastery: until the attacker's next turn
    for (const o of room.battle.tokens) if (o.distracted === t.id) delete o.distracted; // a Distracting Strike: until the striker's next turn
    delete t.cleave;
    rechargeAtTurnStart(room, t);
    for (const o of room.battle.tokens) if (o.helpedBy === t.id) delete o.helpedBy; // the Help lasts until the helper's next turn
    announceDying(room, t);
    heroismAtTurnStart(room, t); // before the fire and the zones: the temporary hit points take their damage
    zonesAtTurnStart(room, t);
    burnAtTurnStart(room, t);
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
    const slots = maxSlotsOf(t);
    if (slots) out.slotsMax = slots;
    const hero = heroOf(room, t);
    if (hero) {
      if (hero.rules.length) out.features = featureViews(t, hero);
      out.hitDice = hitDiceOf(t, hero);
      const upTo = warMagicUpTo(hero.d.features);
      if (upTo !== null) out.warMagic = upTo;
      if (hasWarCaster(room, t)) out.warCaster = true;
      if (concentrationEdge(room, t)) out.concentrationAdvantage = true;
      const hands = handItems(hero.c.equipment, catalogOf(hero.c.rulesetId, hero.c.worldId).items);
      if (hands.length) out.handItems = hands;
    }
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
