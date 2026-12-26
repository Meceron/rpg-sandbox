import {
  type SpellDef,
  type CastBoost,
  type FeatSpell,
  type Ability,
  type Token,
  deriveStats,
  castableSpells,
  invocationBoost,
  heroFeats,
  featSpellsOf,
  abilityMod,
  crProficiency,
  metamagicOf,
  metamagicFits,
  metamagicCost,
  TRANSMUTABLE,
  type MetamagicOption,
  METAMAGIC_NOTE,
  type ClientMsg,
  monsterSpellRef,
  monsterAbilitySpell,
  monsterSpellcasting,
  monsterSpellEntry,
  exhaustionD20,
  exhaustionStates,
  monsterSpellKey,
  lairWindow,
  asCast,
  getRuleset,
  heroAbilities,
  isHeroAbility,
  featureRecharge,
  TURN_STATES,
  featSpellKey,
  featFreeLeft,
  chargedItem,
  chargeCost,
  chargeKey,
  spellOnClassList,
  isSmiteSpell,
  smiteWaits,
  warMagicCost,
  spellReachFeet,
  spellRider,
  inBounds,
  distance,
  describeArea,
  areaCells,
  areaBounds,
  hexKey,
  spellTargetType,
  fogEnabled,
  isCreatureType,
  spellBeams,
  splitDarts,
  spellDarts,
  spellTargetCount,
  spellMark,
  spellHealDice,
  type DamagePart,
  spellDamage,
  parseDice,
  type RollMode,
  combineMode,
  attackModifiers,
  checkAttackDice,
  smiteAllowsRanged,
  repeatSaveOf,
  stoneGaze,
  formAllows,
  monsterShapes,
  type SpellHold,
  type Zone,
  slowsInArea,
  riderParts,
  acOf,
  type ToHitTerm,
  resolveAttack,
  describeToHit,
  empowerDamage,
  describeDamage,
  rollDamage,
  isBlessSpell,
  spellHeroism,
  dieAtLevel,
  durationRounds,
  type TokenRider,
  type DamageRoll,
  swiftCast,
  CAPSTONE,
  metamagicGift,
  pointSpells,
  WILD,
  summonOf,
  statBuffOf,
  effectNote,
  speedBoostOf,
} from '@rpg/shared';
import { randomBytes } from 'crypto';
import { fxArea, fxStrike, fxPulse } from '../fx';
import {
  type Room,
  catalogOf,
  getCharacterBook,
  UserError,
  type Actor,
  findToken,
  clampInt,
  feetPerHex,
  openCells,
  sightFrom,
  heroCells,
  publicName,
  addLog,
} from '../room-core';
import { sparedByEyes, turnToStone } from './gaze5e';
import { hostileNextTo, monsterOf, limitedUse, checkUsable, legendaryChoice, CANNOT_ACT, spendLegendary, spendUse, addHold, attackRng } from './dnd5e';
import {
  breakConcentration,
  hurt,
  afterHurt,
  incapacitatedEndsConcentration,
  damageTaken,
  partsOf,
  resistLine,
  saveEdge,
  evades,
  mageSlayerWatch,
} from './damage5e';
import { summon } from './summons5e';
import { saveThen } from './decisions5e';
import {
  untrainedArmorOf,
  creatureTypeOf,
  TYPE_NAMES,
  immuneTo,
  blessDie,
  ridersFor,
  riderLine,
  repel,
  saveBonusOf,
  saveD20,
  signed,
  rescueNote,
  heroismAtTurnStart,
  failedSave,
  dropRiders,
  touchedWeapon,
} from './zones5e';
import { wakeUp } from './dying5e';
import { hasWarCaster, warMagicOf, attacksPerAction, noteStruck } from './economy5e';
import { type Hero, heroOf, usesLeft, spendUses } from './features5e';
import { castsInForm } from './wildshape5e';
import { sideOf } from './auras5e';
import {
  afterSlotSpell,
  fatedD20,
  featureEdges,
  inState,
  seenConditions,
  spendEdges,
  destructive,
  poolRule,
  heroSpecial,
  spellSaveDis,
  thunderbolt,
  turnOf,
  unveil,
} from './subclass5e';
import { isAway, wildDamage } from './surge5e';
import { NO_COVER, coverOf } from './cover5e';
import { swallowOnFailedSave } from './swallow5e';

// ---------- spells ----------
export interface CasterInfo {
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
export function casterInfo(room: Room, t: Token): CasterInfo {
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
      // the Spellcasting block's numbers where it gives them (its ability, DC, attack bonus, caster level, slots); else the best mental score
      const sc = monsterSpellcasting(m);
      const mod = sc?.ability ? abilityMod(m, sc.ability) : Math.max(abilityMod(m, 'int'), abilityMod(m, 'wis'), abilityMod(m, 'cha'));
      const prof = crProficiency(m.crNum);
      return {
        kind: 'monster',
        attackBonus: sc?.attackBonus ?? (sc?.saveDc !== undefined ? sc.saveDc - 8 : prof + mod),
        saveDc: sc?.saveDc ?? 8 + prof + mod,
        mod,
        level: sc?.casterLevel ?? Math.max(1, Math.round(m.crNum)),
        slots: sc?.slots ?? Array(9).fill(0),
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
  // Arcane Apotheosis: one on each of its turns is free while the Innate Sorcery lasts
  const known = hero.rules.some((r) => r.key === 'arcane-apotheosis');
  const gift = metamagicGift(caster, known, room.battle.combat);
  if (!gift && left < cost) throw new UserError(`A(z) ${o.name} ${cost} varázslópontba kerül (${left} van).`);
  const to = String(type ?? '').toLowerCase();
  if (o.key === 'transmuted' && !TRANSMUTABLE.includes(to)) throw new UserError(`Válaszd ki az új sebzéstípust: ${TRANSMUTABLE.join(', ')}.`);
  return { o, cost: gift ? 0 : cost, gift, rule, hero, to, n: Math.max(1, hero.d.mods.cha) };
}
/** A spell cast from a hero's charged item: the item, the level and the charges it costs (checked: held, attuned when it must be, enough charges). */
function chargedCast(room: Room, caster: Token, spell: SpellDef, entryId: string, level: number) {
  const hero = heroOf(room, caster);
  const e = hero?.c.equipment.find((x) => x.id === entryId);
  const item = e ? chargedItem(e.name) : undefined;
  if (!hero || !e || !item) throw new UserError('Nincs ilyen töltetes tárgyad.');
  if (item.attune && !e.attuned) throw new UserError(`A(z) ${e.name} használatához hangolódnod kell rá (a lapon).`);
  const cost = chargeCost(item, spell, level);
  if (cost === null) throw new UserError(`A(z) ${e.name} ezt nem így varázsolja: ${spell.name} (${level}. szint).`);
  const left = Math.max(0, item.max - (caster.featureUsed?.[chargeKey(e.id)] ?? 0));
  if (left < cost) throw new UserError(`A(z) ${e.name} ehhez ${cost} töltetet kér, ${left} van benne.`);
  return { entryId: e.id, name: e.name, cost, left, max: item.max, level, dc: item.dc };
}
/** Arcane Ward: the first Abjuration spell makes the ward (2 × the wizard's level + Intelligence), a later one gives it 2 × the slot's level back. */
function arcaneWard(room: Room, t: Token, hero: Hero, slot: number): void {
  const max = Math.max(1, 2 * hero.ctx.level + hero.d.mods.int);
  if (!t.ward) {
    t.ward = { hp: max, max };
    addLog(room, `   🔷 Arcane Ward: ${publicName(t)} köré ${max} HP-s védőburok szövődik (hosszú pihenőig).`, t.hidden);
    return;
  }
  const before = t.ward.hp;
  t.ward = { hp: Math.min(max, before + 2 * slot), max };
  if (t.ward.hp > before) addLog(room, `   🔷 Arcane Ward: a védőburok +${t.ward.hp - before} HP-t kapott (${t.ward.hp}/${max}).`, t.hidden);
}
/** A Metamagic option is put on a cast: the line of the log. */
const metaLine = (o: MetamagicOption, cost: number, left: number): string =>
  `   🔮 Metamágia: ${o.name} (${cost} varázslópont, ${left} maradt) – ${METAMAGIC_NOTE[o.key]}.`;
/** The sorcery points a hero has left. */
const sorceryLeft = (t: Token, hero: Hero): number => {
  const pool = poolRule(hero, 'sorcery');
  return pool ? (usesLeft(t, pool, hero.ctx) ?? 0) : 0;
};
/** A spell a feature casts by itself (a surge of wild magic): nothing of the turn, no slot, no concentration, whatever its reach. */
export interface OwnCast {
  /** The save against it fails by itself (a willing target). */
  sureFail?: boolean;
  /** It needs its concentration all the same. */
  concentration?: boolean;
}

export function doCast(room: Room, actor: Actor, msg: Extract<ClientMsg, { type: 'cast' }>, wild?: OwnCast): void {
  const b = room.battle;
  const cat = catalogOf(room.rulesetId, room.worldId);
  const caster = findToken(room, msg.casterId);
  const isDm = actor.role === 'dm';
  if (caster.dead) throw new UserError(`${caster.name} halott, nem varázsolhat.`);
  // a monster's saving-throw ability (a breath, a Wing Attack) is cast as a spell made from its text; the DM's alone
  const ability = monsterSpellRef(String(msg.spellId ?? ''));
  const monster = ability ? monsterOf(room, caster) : undefined;
  if (ability && !isDm) throw new UserError('Szörnyképességet csak a DM használhat.');
  if (ability && !monster) throw new UserError('Ennek a tokennek nincs bestiary-bejegyzése.');
  const abilitySpell = ability && monster ? monsterAbilitySpell(monster, ability.section, ability.index) : null;
  if (ability && !abilitySpell) throw new UserError('Ebből a képességből nem olvasható ki mentő és hatás: dobd kézzel.');
  const entryName = ability && monster ? (monster[ability.section]?.[ability.index]?.name ?? '') : '';
  if (ability && monster && !formAllows(entryName, monsterShapes(monster), caster.form))
    throw new UserError(`${caster.name} ebben az alakban nem használhatja: ${entryName}.`);
  // a hero's own ability aimed on the map (a Dragonborn's breath ...): made as a spell too, its uses are its feature's
  const ownHero = isHeroAbility(String(msg.spellId ?? '')) ? heroOf(room, caster) : null;
  const own = ownHero ? heroAbilities(ownHero.d, ownHero.ctx.level, caster).find((a) => a.id === msg.spellId) : undefined;
  const ownRule = own ? ownHero!.rules.find((r) => r.key === own.feature) : undefined;
  const known = cat.spells.find((s) => s.id === msg.spellId);
  const found = own ?? abilitySpell ?? (known ? asCast(known) : undefined);
  if (!found) throw new UserError('Nincs ilyen varázslat a katalógusban.');
  const spell: SpellDef = wild && !wild.concentration ? { ...found, concentration: false } : found;
  if (isAway(caster)) throw new UserError(`${caster.name} most nincs itt (${WILD.astral}).`);
  const limited = ability ? limitedUse(room, caster, ability.section, ability.index) : null;
  checkUsable(caster, limited);
  const legend = ability?.section === 'legendary' ? legendaryChoice(room, caster, ability.index) : null;
  // a lair action: in the lair, one a round, not the same one two rounds in a row; it takes none of the monster's turn
  const lairCast = ability?.section === 'lair';
  if (lairCast) {
    const why = lairWindow(b.combat, caster, ability.index);
    if (why) throw new UserError(why);
  }
  // a monster's own Spellcasting: the spell's entry says how often (at will, so many a day, with a slot) and at what level
  const block =
    !ability && caster.monsterId ? monsterSpellcasting(monsterOf(room, caster) ?? { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }) : null;
  const entry = block ? monsterSpellEntry(block, spell.name) : undefined;
  const dailyKey = entry?.use.kind === 'day' ? monsterSpellKey(entry) : '';
  if (entry?.use.kind === 'day' && !(isDm && msg.free) && (caster.abilityUsed?.[dailyKey] ?? 0) >= entry.use.per)
    throw new UserError(`${spell.name}: a mai használatai elfogytak (${entry.use.per}/nap).`);
  const ruleset = getRuleset(room.rulesetId);
  const condName = (id: string) => ruleset.conditions.find((c) => c.id === id)?.name ?? TURN_STATES[id] ?? id;
  if (!isDm) {
    if (caster.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
    const stuck = caster.conditions.find((c) => CANNOT_ACT.includes(c));
    if (stuck) throw new UserError(`${caster.name} most nem tud varázsolni (${condName(stuck)}).`);
  }
  const isSpell = !ability && !own;
  let info = casterInfo(room, caster);
  // Innate Sorcery: the sorcerer's spells are harder to resist, and hit more easily
  const innate = isSpell && inState(caster, CAPSTONE.innate);
  if (innate) info = { ...info, saveDc: info.saveDc + 1 };
  if (abilitySpell) info = { ...info, saveDc: abilitySpell.saveDc };
  if (own) {
    info = { ...info, saveDc: own.saveDc };
    if (ownRule && (usesLeft(caster, ownRule, ownHero!.ctx) ?? own.uses) < own.uses)
      throw new UserError(`${own.name}: nincs több használat (${featureRecharge(ownRule, ownHero!.ctx) === 'short' ? 'rövid' : 'hosszú'} pihenőig).`);
  }
  // a feat's or the race's spell is cast with its own ability (with a slot too), and may be cast without a slot as the text says
  const featSpell = info.featSpells?.get(spell.id);
  if (featSpell && info.withAbility) info = { ...info, ...info.withAbility(featSpell.ability) };
  const featFree = !!msg.featFree && spell.level > 0;
  // a charged item of the hero (a wand, a staff): the spell it casts, at a level its charges pay for
  const charged = msg.itemId ? chargedCast(room, caster, spell, String(msg.itemId), clampInt(msg.slot ?? spell.level, spell.level, 9, spell.level)) : null;
  if (charged?.dc !== undefined) info = { ...info, saveDc: charged.dc };
  if (featFree) {
    if (!featSpell?.free) throw new UserError('Ezt a varázslatot nem adja feat vagy a fajod hely nélküli kasztolásra.');
    if (featSpell.free === 'long' && !featFreeLeft(featSpell, caster.featureUsed))
      throw new UserError(`A(z) ${featSpell.feat} ingyenes ${spell.name}-ját már elhasználtad: a következő hosszú pihenővel jön vissza.`);
  }
  if (!isDm && info.kind !== 'pc') throw new UserError('Karakterlap nélkül csak a DM varázsolhat a nevedben.');
  if (own?.special) return heroSpecial(room, actor, caster, ownHero!, own, ownRule, msg);
  // armor the hero is not trained with: no spell can be cast in it (the DM too: take it off on the sheet)
  const badArmor = ability || own || wild ? undefined : untrainedArmorOf(caster);
  if (badArmor) throw new UserError(`${caster.name} nem tud varázsolni: nem jártas ebben a páncélban (${badArmor}).`);
  if (!isDm && caster.wild && !own) {
    const hero = heroOf(room, caster);
    if (hero && !castsInForm(caster, hero, spell.name)) throw new UserError(`Állatalakban nem tudod elmondani: ${spell.name}. Előbb alakulj vissza.`);
  }
  if (!isDm && !charged && !own && !info.known?.has(spell.id))
    throw new UserError(
      info.sheet?.has(spell.id)
        ? 'Ez a varázslat nincs előkészítve (a előkészítés a következő hosszú pihenőnél vált, vagy ha a DM jóváhagyja).'
        : 'Ezt a varázslatot nem ismered (a karakterlapodon felvehetsz újat).',
    );

  // Psionic Sorcery: a psionic spell for its level in sorcery points
  const pointHero = msg.points && isSpell && spell.level > 0 ? heroOf(room, caster) : null;
  if (msg.points) {
    if (!pointHero || !pointSpells(pointHero.d.features).includes(spell.name.toLowerCase()))
      throw new UserError('Varázslópontból csak a Psionic Spells varázslatai mondhatók (Psionic Sorcery).');
    if (sorceryLeft(caster, pointHero) < spell.level) throw new UserError(`Ehhez ${spell.level} varázslópont kell.`);
  }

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
      : entry && entry.use.kind !== 'slot'
        ? Math.max(spell.level, entry.upcast ?? spell.level)
        : entry?.upcast
          ? Math.max(spell.level, entry.upcast)
          : featFree
            ? (featSpell?.level ?? spell.level)
            : charged
              ? charged.level
              : ritual || pointHero
                ? spell.level
                : clampInt(msg.slot ?? spell.level, spell.level, 9, spell.level);
  // a monster pays a slot only for a spell its block lists by slot level (its at-will and daily spells are counted apart)
  const free =
    (info.kind !== 'pc' && entry?.use.kind !== 'slot') || spell.level === 0 || featFree || ritual || !!pointHero || !!charged || (isDm && !!msg.free);
  if (!free && (info.slots[slot - 1] ?? 0) - (caster.slotsUsed?.[slot - 1] ?? 0) <= 0) throw new UserError(`Nincs szabad ${slot}. szintű varázshelyed.`);

  // the turn: the action, bonus action or reaction the spell takes (a feat's free cast may take its own: Pact of the Chain's Find Familiar)
  const meta = msg.metamagic && !own ? metamagicFor(room, caster, spell, slot, String(msg.metamagic), msg.metamagicType) : null;
  if (pointHero && meta && sorceryLeft(caster, pointHero) < spell.level + meta.cost)
    throw new UserError(`Ehhez ${spell.level + meta.cost} varázslópont kell (a metamágiával együtt).`);
  const mm = meta?.o.key;
  const combat = b.combat.active && !wild;
  const ownTurn = combat && b.combat.turnTokenId === caster.id;
  const usual = mm === 'quickened' ? 'bonus' : featFree && featSpell?.castAs ? featSpell.castAs : spell.castingTime;
  // a surge of wild magic: a spell of an action goes as the bonus action, while that is free
  const castingTime = isSpell && ownTurn && !caster.bonusUsed && usual === 'action' && swiftCast(caster, spell) ? 'bonus' : usual;
  // War Caster: a spell of one action at the one creature that left the reach, instead of the opportunity attack (the reaction)
  const oneTarget = msg.targetIds?.length === 1 && !spell.area ? String(msg.targetIds[0]) : '';
  const offer = combat && !ownTurn && castingTime === 'action' ? caster.opportunity?.find((o) => o.id === oneTarget && !o.react) : undefined;
  const warCast = !!offer && hasWarCaster(room, caster);
  // War Magic: the spell takes the place of attacks of the Attack action (a started one, or this very one), once an action
  // (the 2024 Breath Weapon too, as often as it can be used)
  const swap =
    !ownTurn || castingTime !== 'action' ? 0 : own ? (own.asAttack ? 1 : 0) : caster.warMagicUsed ? 0 : warMagicCost(warMagicOf(room, caster), spell.level);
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
  } else if (combat && !legend && !lairCast) {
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
  const reachFt = wild ? null : mm === 'distant' && baseReach ? (baseReach === 5 ? 30 : baseReach * 2) : baseReach;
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
  // cover: a spell attack against the target's AC, a Dexterity save from the area's point of origin (the caster, the aimed point); Spell
  // Sniper ignores the half and the three-quarters one of a spell attack, Sacred Flame's kind ("no benefit from cover") all but total cover
  const sniper = !!heroOf(room, caster)?.rules.some((r) => r.key === 'spell-sniper');
  const bareTarget = /\bno benefit from cover\b/i.test(spell.text ?? '');
  const coverFrom = area && aim && area.origin === 'point' ? aim : from;
  const coverFor = (t: Token, attack: boolean) =>
    t.id === caster.id ? NO_COVER : coverOf(room, attack ? from : coverFrom, t, [caster.id], attack ? sniper : bareTarget);
  if (area && aim) {
    if (!inBounds(b.cols, b.rows, aim.q, aim.r)) throw new UserError('A célpont a pályán kívül van.');
    if (area.origin === 'point') {
      const d = distance(from, aim) * feet;
      if (reachFt !== null && d > reachFt) throw new UserError(`A célpont túl messze van (${d} láb, a hatótáv ${reachFt}).`);
    } else if (!['sphere', 'emanation', 'cylinder'].includes(area.shape) && aim.q === from.q && aim.r === from.r)
      throw new UserError('Jelöld ki, merre irányítod (' + describeArea(area) + ').');
    areaHexes = areaCells(area, from, aim, feet, areaBounds(b.terrain, b.cols, b.rows, b.walls));
    const covered = new Set(areaHexes.map((h) => hexKey(h.q, h.r)));
    const spared = new Set((msg.exclude ?? []).map(String));
    // everyone in the area is hit, hidden or not, seen or not; the dead are not
    targets = b.tokens
      .filter((t) => !t.dead && !isAway(t) && covered.has(hexKey(t.q, t.r)) && !spared.has(t.id) && (t.id !== caster.id || area.origin === 'point'))
      .filter((t) => !t.swallowedBy || t.swallowedBy.by === caster.swallowedBy?.by) // nothing outside reaches a swallowed creature
      .filter((t) => !own?.foes || sideOf(room, t) !== sideOf(room, caster))
      .slice(0, 40);
  } else {
    const ids = [...new Set((msg.targetIds ?? []).map(String))].slice(0, 12);
    const wanted = spellTargetType(spell.text ?? '');
    targets = ids.map((id) => findToken(room, id));
    if (needsTarget && !targets.length) throw new UserError(area ? `Jelöld ki a területet a térképen (${describeArea(area)}).` : 'Válassz célpontot.');
    const visible = !isDm && fogEnabled(b) ? openCells(room, sightFrom(room, heroCells(room))) : null;
    for (const t of targets) {
      if (t.dead) throw new UserError(`${t.name} már halott.`);
      if (isAway(t)) throw new UserError(`${t.name} most nincs itt (${WILD.astral}).`);
      if (caster.swallowedBy && t.id !== caster.id && t.id !== caster.swallowedBy.by && t.swallowedBy?.by !== caster.swallowedBy.by)
        throw new UserError('Elnyelve csak az elnyelőre (és a vele bent lévőkre) varázsolhatsz.');
      if (!isDm && t.id !== caster.id && (t.hidden || (visible && !visible.has(hexKey(t.q, t.r))))) throw new UserError('Nem látod a célpontot.');
      // (War Caster: the target is struck where it stood when it left the reach)
      const d = distance(from, warCast && t.id === offer!.id ? offer! : { q: t.q, r: t.r }) * feet;
      if (reachFt === 0 && t.id !== caster.id) throw new UserError('Ez a varázslat csak magadra hat.');
      if (reachFt !== null && d > reachFt) throw new UserError(`${t.name} túl messze van (${d} láb, a hatótáv ${reachFt}).`);
      if ((spell.attack || spell.save) && t.id !== caster.id && coverFor(t, !!spell.attack).mark === 'total')
        throw new UserError(`${publicName(t)} teljes fedezékben van: a varázslat nem éri el.`);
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
  const casterHero = info.kind === 'pc' && !ability && !own ? heroOf(room, caster) : null;
  const casterHas = (key: string) => !!casterHero?.rules.some((r) => r.key === key);
  const disciple = healDice && slot >= 1 && casterHas('disciple-of-life') ? 2 + slot : 0;
  if (disciple) parts[0] = { ...parts[0], flat: parts[0].flat + disciple };
  const evoke = !healDice && parts.length && spell.school === 'V' && casterHas('empowered-evocation') ? Math.max(0, casterHero!.d.mods.int) : 0;
  if (evoke) parts[0] = { ...parts[0], flat: parts[0].flat + evoke };
  // Potent Spellcasting (a cleric): the Wisdom modifier on the damage of a Cleric cantrip
  const potentWis =
    !healDice && parts.length && spell.level === 0 && casterHas('potent-spellcasting') && (!spell.classes?.length || spellOnClassList(spell, 'Cleric'))
      ? Math.max(0, casterHero!.d.mods.wis)
      : 0;
  if (potentWis) parts[0] = { ...parts[0], flat: parts[0].flat + potentWis };
  // Elemental Affinity (Draconic Sorcerer): the Charisma modifier on one damage roll of the chosen type
  const affinity = casterHero?.d.features
    .map((f) => /^(acid|cold|fire|lightning|poison) affinity$/i.exec(f.name.trim())?.[1])
    .find(Boolean)
    ?.toLowerCase();
  const affinityAt = !healDice && affinity ? parts.findIndex((p) => p.type.toLowerCase() === affinity) : -1;
  const affinityCha = affinityAt >= 0 ? Math.max(0, casterHero!.d.mods.cha) : 0;
  if (affinityCha) parts[affinityAt] = { ...parts[affinityAt], flat: parts[affinityAt].flat + affinityCha };
  // Radiant Soul (2024 Celestial Patron): once a turn the Charisma modifier on a radiant or fire spell's damage, against one target
  const soulTurn = b.combat.active ? `${b.combat.round}:${b.combat.turnTokenId}` : null;
  const soulAt =
    !healDice && casterHas('radiant-soul') && (msg.targetIds?.length ?? 0) <= 1 && !(soulTurn && caster.radiantSoulOn === soulTurn)
      ? parts.findIndex((p) => /^(?:radiant|fire)$/i.test(p.type))
      : -1;
  const soulCha = soulAt >= 0 ? Math.max(0, casterHero!.d.mods.cha) : 0;
  if (soulCha) {
    parts[soulAt] = { ...parts[soulAt], flat: parts[soulAt].flat + soulCha };
    if (soulTurn) caster.radiantSoulOn = soulTurn;
  }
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
      const mods0 = attackModifiers(
        [...seenConditions(room, t0, caster), ...(caster.helpedBy ? ['helped'] : []), ...exhaustionStates(caster.exhaustion)],
        [...seenConditions(room, caster, t0, true), ...(t0.dodging ? ['dodging'] : [])],
        ft0,
        spell.attack === 'melee',
      );
      if (innate) mods0.adv.push(CAPSTONE.innate);
      const mode0 = combineMode(mods0, manual);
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
  if (combat && !legend && !lairCast) {
    if (warCast) {
      caster.reactionUsed = true;
      caster.opportunity = caster.opportunity!.filter((o) => o !== offer); // taken
      if (!caster.opportunity.length) delete caster.opportunity;
    } else if (castingTime === 'reaction') caster.reactionUsed = true;
    else if (castingTime === 'bonus') caster.bonusUsed = true;
    else if (castingTime === 'action') {
      const left = swaps ? (caster.actionUsed ? (caster.attacksLeft ?? 0) : attacksPerAction(room, caster)) - swap : 0;
      caster.actionUsed = true;
      if (swaps && !own) caster.warMagicUsed = true;
      if (left > 0) caster.attacksLeft = left;
      else delete caster.attacksLeft;
      if (isSpell) caster.castOn = { turn: turnOf(room), level: spell.level };
    }
  }
  // (what the caster was as it cast: unseen, for its attack roll and for Magical Ambush)
  const castWith = [...caster.conditions];
  const ambush = !!heroOf(room, caster)?.rules.some((r) => r.key === 'magical-ambush') && (caster.hidden || castWith.includes('invisible'));
  if (isSpell && !wild) unveil(room, caster); // Cloak of Shadows ends with a spell
  if (!free) {
    caster.slotsUsed ??= Array(9).fill(0);
    caster.slotsUsed[slot - 1] += 1;
  }
  if (featFree && featSpell?.free === 'long')
    caster.featureUsed = { ...caster.featureUsed, [featSpellKey(spell.id)]: (caster.featureUsed?.[featSpellKey(spell.id)] ?? 0) + 1 };
  if (meta?.gift) caster.apotheosisOn = turnOf(room);
  else if (meta) spendUses(caster, meta.rule, meta.cost);
  if (pointHero) spendUses(caster, poolRule(pointHero, 'sorcery')!, spell.level);
  if (own && ownRule?.uses && own.uses) spendUses(caster, ownRule, own.uses);
  // the surges that wait for a spell: the most of its damage, weaker saves against it
  const maxed = isSpell && !wild && !healDice && parts.length > 0 && inState(caster, WILD.max);
  if (maxed) dropRiders(caster, (r) => r.spell === WILD.max && r.by === caster.id);
  const weakSaves = isSpell && !wild && !!spell.save && inState(caster, WILD.weakSaves);
  if (weakSaves) dropRiders(caster, (r) => r.spell === WILD.weakSaves && r.by === caster.id);
  const strong = <T extends { damage: DamageRoll[]; total: number }>(rolled: T): T =>
    wildDamage(room, caster, isSpell ? casterHero : null, maxed, destructive(room, caster, rolled));
  const A = publicName(caster);
  const secretOf = (t?: Token) => caster.hidden || !!t?.hidden;
  if (charged) {
    caster.featureUsed = { ...caster.featureUsed, [chargeKey(charged.entryId)]: (caster.featureUsed?.[chargeKey(charged.entryId)] ?? 0) + charged.cost };
  }
  const upcast = charged
    ? ` (${charged.name}: ${charged.cost} töltet, ${charged.left - charged.cost}/${charged.max} maradt${charged.level > spell.level ? `, ${charged.level}. szinten` : ''})`
    : featFree
      ? ` (hely nélkül: ${featSpell!.feat})`
      : ritual
        ? ' (rituáléként, hely nélkül, +10 perc)'
        : pointHero
          ? ` (hely helyett ${spell.level} varázslópont: Psionic Sorcery)`
          : slot > spell.level
            ? entry && entry.use.kind !== 'slot'
              ? ` (${slot}. szintű változat)` // a monster's daily or at-will spell: no slot is spent
              : ` (${slot}. szintű hellyel)`
            : '';
  addLog(
    room,
    `${lairCast ? `🏰 ${A} odú-akciója` : abilitySpell || own ? `${own ? '💥' : '🐉'} ${A} használja` : `✨ ${A} varázsol`}: ${spell.name}${upcast}${areaHexes ? ` (${describeArea(area!)})` : ''}${targets.length ? ` → ${targets.map(publicName).join(', ')}` : areaHexes ? ' – senkit nem ér el' : ''}`,
    caster.hidden,
  );
  if (meta) addLog(room, metaLine(meta.o, meta.cost, usesLeft(caster, meta.rule, meta.hero.ctx) ?? 0), caster.hidden);
  if (charged && charged.left === charged.cost)
    addLog(room, `   🔋 ${charged.name}: elfogyott az utolsó töltete – a könyv szerint egy d20 1-esénél a tárgy elporlad (a DM dönt).`, caster.hidden);
  if (potentWis) addLog(room, `   🙏 Potent Spellcasting: +${potentWis} sebzés.`, caster.hidden);
  if (affinityCha) addLog(room, `   🐉 Elemental Affinity: +${affinityCha} ${affinity} sebzés.`, caster.hidden);
  if (soulCha) addLog(room, `   ☀️ Radiant Soul: +${soulCha} sebzés.`, caster.hidden);
  // Arcane Ward (an Abjurer): an Abjuration spell of 1st level or higher, cast with a slot, weaves the ward or mends it
  if (casterHas('arcane-ward') && spell.school === 'A' && slot >= 1 && !featFree && !ritual && !(isDm && msg.free)) arcaneWard(room, caster, casterHero!, slot);
  if (legend) addLog(room, `   ↳ ${spendLegendary(room, caster, legend)}`, caster.hidden);
  if (limited) addLog(room, `   ↳ ${spendUse(caster, limited)}`, true);
  if (lairCast) caster.lairLast = { index: ability!.index, round: b.combat.round };
  if (dailyKey && !(isDm && msg.free) && entry?.use.kind === 'day') {
    const n = (caster.abilityUsed?.[dailyKey] ?? 0) + 1;
    caster.abilityUsed = { ...caster.abilityUsed, [dailyKey]: n };
    addLog(room, `   ↳ ${spell.name}: ${Math.max(0, entry.use.per - n)}/${entry.use.per} maradt mára.`, true);
  } else if (block && !entry && !ability) addLog(room, `   ↳ ${spell.name}: nincs a ${caster.name} varázslatlistáján (a DM döntése).`, true);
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
    if (!msg.noPush && casterHas('thunderbolt-strike'))
      thunderbolt(
        room,
        caster,
        t,
        parts.map((p) => p.type),
        total,
      );
    return { before: h.before };
  };
  // the conditions a spell holds a creature with (Hold Person) end with the caster's concentration or a save made again at the end of the
  // creature's turns; they are tied to the spell once its concentration has started (a new concentration first ends the old one's)
  const repeat = repeatSaveOf(spell);
  let holdsSettled = !spell.concentration;
  const pendingHolds: [Token, SpellHold][] = [];
  const hold = (t: Token, h: SpellHold) => (holdsSettled ? addHold(t, h) : pendingHolds.push([t, h]));
  // a gaze turning to stone: the restraint is held, the repeat save at the end of the next turn petrifies (see turnToStone)
  const stone = ability ? stoneGaze(spell.text) : null;
  const applyConditions = (t: Token, dc = info.saveDc, got?: number): void => {
    const held: string[] = [];
    for (const c of spell.conditions ?? []) {
      if (!ruleset.conditions.some((x) => x.id === c) || immuneTo(room, t, c)) continue;
      // a condition the creature had from something else is not this spell's to end
      if (!t.conditions.includes(c)) t.conditions.push(c);
      else if (!(t.spellHolds ?? []).some((h) => h.conditions.includes(c))) continue;
      held.push(c);
      if (spell.conditionRounds) (t.conditionTurns ??= {})[c] = spell.conditionRounds;
      addLog(room, `   ↳ ${publicName(t)}: ${condName(c)}${spell.conditionRounds ? ` (${spell.conditionRounds} kör)` : ''}`, secretOf(t));
    }
    incapacitatedEndsConcentration(room, t);
    if (stone && spell.save && got !== undefined) return turnToStone(room, caster, spell.name, t, { ability: spell.save.ability, dc }, got, stone);
    if (held.length && (spell.concentration || repeat || own?.fragile))
      hold(t, {
        by: caster.id,
        spell: spell.name,
        conditions: held,
        ...(spell.concentration ? { concentration: true } : {}),
        ...(repeat ? { save: { ability: repeat, dc } } : {}),
        ...(own?.fragile ? { fragile: true } : {}),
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
        [
          ...castWith.filter((c) => c !== 'invisible' || seenConditions(room, t, { ...caster, conditions: castWith }).includes(c)),
          ...(caster.helpedBy ? ['helped'] : []),
          ...exhaustionStates(caster.exhaustion),
        ],
        [...seenConditions(room, caster, t, true), ...(t.dodging ? ['dodging'] : [])],
        ft,
        spell.attack === 'melee',
      );
      // a ranged spell attack with a hostile creature next to the caster goes with disadvantage
      if (spell.attack !== 'melee' && hostileNextTo(room, caster)) mods.dis.push('közeli ellenség');
      if (innate) mods.adv.push(CAPSTONE.innate);
      if (spell.attack === 'melee') noteStruck(room, caster, t);
      featureEdges(caster, t, mods);
      spendEdges(caster, t);
      const mode = combineMode(mods, manual);
      const fated = fatedD20(caster, mode, i === 0 && firstDice.d20?.length === (mode === 'normal' ? 1 : 2) ? firstDice.d20 : undefined);
      const dice = { ...(i === 0 ? firstDice : {}), d20: fated };
      const blessed = blessDie(caster);
      const sab = isDm && Number.isFinite(msg.attackBonus) ? Math.round(Number(msg.attackBonus)) : info.attackBonus;
      const bonus = sab + blessed.add + exhaustionD20(caster.exhaustion); // 2024 exhaustion: -2 a level
      // a creature this caster marked (Hex, 2024 Hunter's Mark) takes the extra dice from a spell attack too
      const marked = caster.mark?.targetId === t.id && !caster.mark.weaponOnly && !mark ? caster.mark : null;
      const riders = ridersFor(caster, 'spell', spell.attack === 'melee', distance({ q: caster.q, r: caster.r }, { q: t.q, r: t.r }) * feet);
      const damage = [
        ...parts,
        ...(marked ? [{ dice: marked.dice, flat: 0, type: marked.type || (parts[0]?.type ?? '') }] : []),
        ...riderParts(riders, parts[0]?.type ?? ''),
      ];
      const cover = coverFor(t, true);
      const roll = {
        bonus: bonus + riders.reduce((n, r) => n + (r.attackBonus ?? 0), 0),
        ac: acOf(t) + cover.bonus,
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
      if (res.hit) res = strong(res);
      const empowered = res.hit && mm === 'empowered' && i === 0 ? empowerDamage(res, meta!.n, attackRng) : '';
      if (caster.helpedBy && i === 0) delete caster.helpedBy;
      const verdict = res.hit ? (res.crit ? 'KRITIKUS TALÁLAT' : 'találat') : res.fumble ? 'mellé (1-es)' : 'mellé';
      fxStrike(caster, t, spell.attack === 'melee' ? 'melee' : 'magic', res.hit ? (res.crit ? 'crit' : 'hit') : 'miss', parts[0]?.type);
      const taken = res.hit ? damageTaken(room, t, partsOf(res.damage), res.total, { magical: true, spell: isSpell }) : { total: 0, note: '' };
      const h = res.hit ? hurt(t, taken.total) : { before: t.hp, dropped: false, downHit: false };
      addLog(
        room,
        `⚔ ${A} → ${publicName(t)} (${spell.name}${beamTargets && beamTargets.length > 1 ? `, ${i + 1}. sugár` : ''}): ${describeToHit(res, terms)}${t.kind === 'pc' ? ` vs AC ${acOf(t) + cover.bonus}` : ''} – ${verdict}${res.hit ? `, ${describeDamage(res)}` : ''}`,
        secretOf(t),
      );
      if (cover.bonus) addLog(room, `   🧱 ${publicName(t)}: ${cover.label} az AC-re.`, secretOf(t));
      if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered} (a fenti sebzés már az új kockákkal).`, secretOf(t));
      if (res.hit && marked)
        addLog(room, `   🎯 ${marked.spell}: +${marked.dice}${marked.type ? ` ${marked.type}` : ''} sebzés a megjelölt célpontnak.`, secretOf(t));
      for (const r of riders) if ((res.hit && (r.dice || r.flat)) || r.attackBonus) addLog(room, riderLine(r), secretOf(t));
      if (taken.note) resistLine(room, t, res.total, taken, secretOf(t));
      addLog(
        room,
        `   ↳ AC ${acOf(t)}${cover.bonus ? ` +${cover.bonus}` : ''}${res.hit ? `; ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP` : ''}`,
        true,
      );
      if (res.hit) {
        afterHurt(room, t, h, taken.total, res.crit, caster);
        applyConditions(t);
        dealt += taken.total;
        if (boost?.pushFt && !msg.noPush) repel(room, caster, t, boost);
        if (!msg.noPush && casterHas('thunderbolt-strike'))
          thunderbolt(
            room,
            caster,
            t,
            parts.map((p) => p.type),
            taken.total,
          );
      } else if (potentMiss && parts.length) {
        // Potent Cantrip (2024): a missed cantrip still does half its damage, with no other effect
        const rolledMiss = rollDamage(parts, undefined, attackRng);
        const half = damageTaken(room, t, partsOf(rolledMiss.damage), rolledMiss.total, { magical: true, half: true, spell: isSpell });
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
    const rolled = parts.length ? strong(rollDamage(parts, firstDice.dmg, attackRng)) : { damage: [] as ReturnType<typeof rollDamage>['damage'], total: 0 };
    const empowered = mm === 'empowered' ? empowerDamage(rolled, meta!.n, attackRng) : '';
    if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered}.`, caster.hidden);
    const dc = isDm && Number.isFinite(msg.saveDc) ? Math.round(Number(msg.saveDc)) : info.saveDc;
    if (rolled.total) addLog(room, `   ↳ ${describeParts(rolled.damage)} (a mentő: ${spell.save.ability.toUpperCase()}, DC ${dc})`, caster.hidden);
    for (const t of targets) {
      // a gaze that needs the eyes to meet: a blinded creature, or one averting its eyes, is spared
      if (ability && sparedByEyes(room, spell.name, spell.text ?? '', t, secretOf(t))) {
        summary.push(`${publicName(t)}: nem néz oda`);
        continue;
      }
      if (careful.has(t.id)) {
        // Careful Spell: an automatic success; the 2024 one takes no damage either (the 2014 one the half)
        const total =
          spell.save.half && meta!.o.old ? damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half: true, spell: isSpell }).total : 0;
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
      if (wild?.sureFail) {
        applyConditions(t);
        summary.push(`${publicName(t)}: nem ment ellene`);
        continue;
      }
      const blessed = blessDie(t);
      // cover from the point of origin helps a Dexterity save
      const cover = spell.save.ability === 'dex' ? coverFor(t, false) : null;
      const bonus = saveBonusOf(room, t, spell.save.ability) + blessed.add + (cover?.bonus ?? 0);
      // Heightened Spell: the first target that is not spared saves with disadvantage
      const heightened = mm === 'heightened' && t === targets.find((x) => !careful.has(x.id));
      const advWhy = saveEdge(room, t, spell.save.ability, {
        conditions: spell.conditions ?? [],
        magic: !ability && !own?.mundane,
        from: ability || own ? undefined : caster,
        by: caster,
      });
      const disWhy =
        isSpell || own?.foes
          ? spellSaveDis(
              room,
              caster,
              t,
              parts.map((p) => p.type),
              isSpell,
              ambush,
            ) || (weakSaves ? 'Vad mágia' : '')
          : '';
      if (disWhy) addLog(room, `   ↳ ${publicName(t)}: ${disWhy} – hátrány a mentőre.`, secretOf(t));
      const { d20, note: twice } = saveD20(t, spell.save.ability, heightened || !!disWhy, advWhy);
      const save = spell.save;
      // (a failed save that Legendary Resistance or Indomitable may save waits for that answer; the summary goes on without it)
      saveThen(room, t, save.ability, dc, d20 + bonus, (got) => {
        const ok = got >= dc;
        const halves = save.half || !!potentText; // Potent Cantrip: half on a saved throw
        const evade = evades(room, t, save.ability, save.half); // Evasion: none on a success, half on a failure
        const taken =
          ok && (!halves || evade)
            ? { total: 0, note: '' }
            : damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, half: ok || evade, spell: isSpell });
        if (evade) addLog(room, `   🤸 ${publicName(t)}: Evasion – ${ok ? 'semmi sebzés' : 'csak a fele'}.`, secretOf(t));
        const total = taken.total;
        if (!areaHexes) fxStrike(caster, t, 'magic', ok && !total ? 'saved' : 'hit', parts[0]?.type);
        else if (ok && !total) fxPulse(t, 'saved', parts[0]?.type);
        const line = `✨ ${publicName(t)}: ${save.ability.toUpperCase()} mentő d20 [${d20}]${twice} ${signed(bonus)}${blessed.note}${cover?.bonus ? ` (${cover.label})` : ''} = ${d20 + bonus}${rescueNote(t, d20 + bonus, got)} vs DC ${dc} – ${ok ? 'sikeres' : 'sikertelen'}`;
        if (total > 0) {
          const h = inflictOn(t, total, false);
          addLog(room, `${line}, ${total} sebzés${ok ? (save.half ? ' (a fele)' : ' (a fele: Potent Cantrip)') : ''}`, secretOf(t));
          if (taken.note) addLog(room, `   🛡 ${publicName(t)}${taken.note}.`, true);
          addLog(room, `   ↳ ${publicName(t)}: ${h.before} → ${t.hp}/${t.maxHp} HP`, true);
          dealt += total;
        } else addLog(room, line, secretOf(t));
        if (!ok) applyConditions(t, dc, got);
        if (!ok && ability) swallowOnFailedSave(room, caster, ability.section, ability.index, t, secretOf(t));
        summary.push(`${publicName(t)}: ${ok ? 'sikeres mentő' : 'sikertelen mentő'}${total ? ` (${total})` : ''}`);
      });
      if (t.asks?.length && !summary.some((x) => x.startsWith(`${publicName(t)}:`))) summary.push(`${publicName(t)}: sikertelen mentő, döntésre vár`);
    }
  } else if (spell.heal) {
    const healing = rollDamage(parts, firstDice.dmg, attackRng);
    const rolled = isSpell && casterHas('supreme-healing') ? wildDamage(room, caster, null, true, healing) : healing; // Supreme Healing: the dice at their highest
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
        return strong(rollDamage(parts, v !== undefined ? [[v]] : undefined, attackRng)).total;
      });
      // the Shield spell, a surge of wild magic: the darts do nothing to it
      const shield = /^magic missile$/i.test(spell.name) ? t.riders?.find((r) => r.spell === WILD.shielded || r.spell === 'Shield') : undefined;
      if (shield) {
        addLog(room, `   🛡 ${publicName(t)}: ${shield.spell} – a Magic Missile nem fog rajta.`, secretOf(t));
        summary.push(`${publicName(t)}: 0`);
        return;
      }
      const lands = rolls.map((r) => damageTaken(room, t, [{ type: parts[0]?.type ?? '', total: r }], r, { magical: true, spell: isSpell }));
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
      const rolled = strong(rollDamage(parts, t === targets[0] ? firstDice.dmg : undefined, attackRng));
      const empowered = mm === 'empowered' && t === targets[0] ? empowerDamage(rolled, meta!.n, attackRng) : '';
      if (empowered) addLog(room, `   🔮 Empowered Spell: újradobott kockák ${empowered}.`, secretOf(t));
      if (!areaHexes) fxStrike(caster, t, 'magic', 'hit', parts[0]?.type);
      const taken = damageTaken(room, t, partsOf(rolled.damage), rolled.total, { magical: true, spell: isSpell });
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
    // Foe Slayer (2024): the Hunter's Mark is a d10
    const markDice = /^hunter's mark$/i.test(spell.name) && casterHas('foe-slayer') ? mark.dice.replace(/d6$/, 'd10') : mark.dice;
    caster.mark = { targetId: markOn.id, spell: spell.name, dice: markDice, type: mark.type, ...(mark.weaponOnly ? { weaponOnly: true } : {}) };
    addLog(
      room,
      `   🎯 ${publicName(markOn)} megjelölve: ${A} ${mark.weaponOnly ? 'fegyveres ' : ''}találatai +${markDice}${mark.type ? ` ${mark.type}` : ''} sebzést okoznak neki, amíg a varázslat tart.`,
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
        const { d20, note } = saveD20(h, save.ability, false, saveEdge(room, h, save.ability, { conditions: spell.conditions ?? [], magic: true }));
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
  if (!ability && !own && !wild) mageSlayerWatch(room, caster);
  if (isSpell && casterHero && !free) afterSlotSpell(room, caster, casterHero, { school: spell.school, castingTime }, slot);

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
export function describeParts(parts: { part: DamagePart; values: number[]; extra: number[] }[]): string {
  return parts
    .map((d) =>
      `${d.part.dice ? `${d.part.dice}${d.values.length ? ` [${d.values.join(', ')}]` : ''}` : ''}${d.part.flat ? ` ${signed(d.part.flat)}` : ''}${d.part.type ? ` ${d.part.type}` : ''}`.trim(),
    )
    .join(' + ');
}
