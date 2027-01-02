import type { AskKind } from './asks';
import type { HeroAbility } from './heroAbility';
import type { HandItem } from './hands';
import type { Coins } from './money';
import type { Furniture, FurnitureImage } from './furniture';
import type { Passage, PassageView } from './passages';
import type { Chest, ChestView, LootChoice, LootRollView } from './chests';
import type { ShopSettings, ShopView } from './shop';
import { axialToOffset, cellCenterFraction, fractionToCell, hexKey, inBounds, offsetToAxial, type PictureFrame } from './hex';
import type { BuiltPart } from './mapgen/built';
import type { MapStyle } from './mapgen/render';
import type { Ability, Character } from './character';
import type { Adventure, Scene, JournalEntry } from './adventure';
import type { PinPatch, WorldView } from './world';
import type { AtlasRoomView } from './atlas';
import type { DamagePart } from './attack';
import type { SpellArea } from './spell';
import type { FeatureView, HitDiceView } from './features';
import { exhaustedSpeed, type Exhaustion } from './exhaustion';
import type { VisionArc } from './vision';
import type { CoverMark } from './cover';
import type { ThinKind, ThinWall } from './walls';
import type { Ambient, Carried } from './light';

export type Terrain = 'floor' | 'wall' | 'difficult' | 'water' | 'door' | 'opendoor' | 'lockeddoor';

export const TERRAINS: Record<Terrain, { label: string; cost: number | null; color: string }> = {
  floor: { label: 'Padló', cost: 1, color: '#2b2f3a' },
  difficult: { label: 'Nehéz terep', cost: 2, color: '#5a4a2e' },
  water: { label: 'Víz', cost: 2, color: '#254a6b' },
  wall: { label: 'Fal', cost: null, color: '#0e0f14' },
  // a closed door can be walked through (it is opened as you pass) but blocks the view; an open one does not
  door: { label: 'Ajtó (zárt)', cost: 1, color: '#7a5524' },
  opendoor: { label: 'Ajtó (nyitott)', cost: 1, color: '#3d3524' },
  // a locked door cannot be walked through or opened by a player; only the DM unlocks it
  lockeddoor: { label: 'Ajtó (zárt, reteszelt)', cost: null, color: '#5b2a1a' },
};

/** Does this terrain block the line of sight (and with it the fog of war)? Walls and closed doors (locked ones too) do. */
export const blocksSight = (t: Terrain): boolean => t === 'wall' || t === 'door' || t === 'lockeddoor';

/** The other state of a door (a closed door opens, an open one closes); null for any other terrain, and for a locked door (see lockedDoorToggle). */
export const toggledDoor = (t: Terrain): Terrain | null => (t === 'door' ? 'opendoor' : t === 'opendoor' ? 'door' : null);

export const isDoor = (t: Terrain): boolean => t === 'door' || t === 'opendoor' || t === 'lockeddoor';

/** The DM's lock switch: a door (open or closed) becomes locked, a locked one becomes an ordinary closed door; null for any other terrain. */
export const lockToggled = (t: Terrain): Terrain | null => (t === 'lockeddoor' ? 'door' : t === 'door' || t === 'opendoor' ? 'lockeddoor' : null);

export type TokenKind = 'pc' | 'npc';

/** A buff on a creature's hits (see Token.riders). */
/** Conditions put on a creature by a spell that end with the spell (see Token.spellHolds). */
export interface SpellHold {
  /** The caster's token. */
  by: string;
  spell: string;
  conditions: string[];
  /** They end when the caster's concentration does. */
  concentration?: boolean;
  /** The saving throw made again at the end of each of the creature's turns; a success ends them. */
  save?: { ability: Ability; dc: number };
  /** A failed repeat save turns the held conditions into this one for good (a gaze turning to stone: restrained, then petrified); either way the hold ends then. */
  worsen?: string;
  /** Any damage ends them (Dark Delirium). */
  fragile?: boolean;
  /** Put on in the creature's own turn: the save waits for the end of its next turn (a gaze met at the start of a turn). */
  wait?: boolean;
}

export interface TokenRider {
  spell: string;
  /** The caster. */
  by: string;
  dice: string;
  type: string;
  attackBonus?: number;
  flat?: number;
  weaponOnly?: boolean;
  meleeOnly?: boolean;
  /** Only against a creature this near (feet). */
  within?: number;
  concentration?: boolean;
  rounds?: number;
  /** A weapon or an Unarmed Strike counts (Enlarge/Reduce). */
  strike?: boolean;
  /** Dice taken off a hit, not below 1 (Reduce). */
  minus?: string;
  /** Strength saving throws with advantage / disadvantage (Enlarge / Reduce). */
  strSave?: 'adv' | 'dis';
  /**
   * A touched weapon (Magic Weapon, Elemental Weapon, Holy Weapon): the holder's equipment entry and catalog item it is on, and its name.
   * Only attacks with that weapon get it. Absent: every weapon of the holder (a creature with no sheet).
   */
  weaponId?: string;
  weaponItemId?: string;
  weaponName?: string;
  /** Shillelagh: a club's or quarterstaff's die, and the spellcasting modifier it may use. */
  weaponDie?: string;
  castMod?: number;
  /** Shillelagh 2024: a Force damage choice beside the weapon's own type. */
  force?: boolean;
  /** A spell the game counts nothing for (Shield of Faith, Haste, Mage Armor ...): what its text says, shown on the creature. */
  note?: string;
  /** Ends when its maker's next turn starts (the Slow mastery). */
  untilTurnStart?: boolean;
  /** Longstrider: the feet its Speed grows by while the spell lasts (the Slow mastery: less). */
  speed?: number;
  /** Haste: the Speed is multiplied by this. */
  speedTimes?: number;
  /** Shield of Faith, Shield, Haste: a bonus to the AC. */
  acBonus?: number;
  /** Barkskin: the AC can't be less than this. */
  acFloor?: number;
  /** It takes no reactions, or only no opportunity attacks (Open Hand Technique). */
  noReact?: 'all' | 'opportunity';
  /** Mage Armor: the AC the holder has with the spell's base (13 + Dex) in place of its own unarmored base. */
  acBase?: number;
  /** Knowledge of the Ages: the skill (SKILLS id) the holder is proficient with meanwhile. */
  skill?: string;
}

/** The feet a lasting spell adds to its target's Speed ("The target's Speed increases by 10 feet": Longstrider), 0 for any other text. */
export function speedBoostOf(text: string): number {
  const m = /\bspeed increases by (\d+) (?:feet|foot|ft)/i.exec(text.replace(/\s+/g, ' '));
  return m ? Math.min(60, Number(m[1])) : 0;
}

/** What a lasting spell's text does to the numbers of its target: Speed doubled (Haste), a bonus to AC (Shield of Faith, Shield, Haste), an AC it can't go below (Barkskin), a new base AC (Mage Armor: 13 + Dex). */
export function statBuffOf(text: string): { speedTimes: number; acBonus: number; acFloor: number; acBase: number } {
  const flat = text.replace(/\s+/g, ' ').replace(/[’‘]/g, "'");
  const bonus = /\+(\d+) bonus to (?:its |your |the target's )?(?:AC|Armor Class)\b/i.exec(flat);
  const floor = /\b(?:AC|Armor Class) can(?:not|'t) be (?:less|lower) than (\d+)|\b(?:AC|Armor Class) of (\d+) if\b/i.exec(flat);
  const base = /\bbase (?:AC|Armor Class) (?:becomes|is|equals) (\d+) (?:\+|plus) (?:its|your) Dexterity modifier/i.exec(flat);
  return {
    speedTimes: /\bspeed is doubled\b/i.test(flat) ? 2 : 1,
    acBonus: bonus ? Math.min(10, Number(bonus[1])) : 0,
    acFloor: floor ? Math.min(30, Number(floor[1] ?? floor[2])) : 0,
    acBase: base ? Math.min(30, Number(base[1])) : 0,
  };
}

/**
 * A token's Speed in feet as it moves now: its own plus what the spells on it add (Longstrider), doubled by Haste. A buff cast before the
 * bonus was counted has only its note: the bonus is read from that.
 */
export const speedOf = (t: { speed: number; riders?: TokenRider[]; exhaustion?: Exhaustion }): number => {
  const riders = t.riders ?? [];
  const plus = riders.reduce((n, r) => n + (r.speed ?? speedBoostOf(r.note ?? '')), 0);
  const times = Math.max(1, ...riders.map((r) => r.speedTimes ?? (r.note ? statBuffOf(r.note).speedTimes : 1)));
  // exhaustion last: 2014 halves (level 5: 0), 2024 takes 5 feet a level
  return exhaustedSpeed(Math.max(0, (t.speed + plus) * times), t.exhaustion);
};

/**
 * A token's AC as attacks see it: its own, or Mage Armor's base when that is better, not below Barkskin's floor, plus the bonuses of the
 * spells on it (Shield of Faith, Shield, Haste). The same spell from two casters counts once. undefined when the token's AC is hidden.
 */
export function acOf(t: { ac: number; riders?: TokenRider[] }): number;
export function acOf(t: { ac?: number; riders?: TokenRider[] }): number | undefined;
export function acOf(t: { ac?: number; riders?: TokenRider[] }): number | undefined {
  if (t.ac === undefined) return undefined;
  const riders = t.riders ?? [];
  const read = (r: TokenRider) => (r.note && r.acBonus === undefined && r.acFloor === undefined ? statBuffOf(r.note) : null);
  const base = Math.max(t.ac, ...riders.map((r) => r.acBase ?? 0));
  const floor = Math.max(0, ...riders.map((r) => r.acFloor ?? read(r)?.acFloor ?? 0));
  const bySpell = new Map<string, number>();
  for (const r of riders) {
    const b = r.acBonus ?? read(r)?.acBonus ?? 0;
    if (b) bySpell.set(r.spell, Math.max(bySpell.get(r.spell) ?? 0, b));
  }
  return Math.max(base, floor) + [...bySpell.values()].reduce((n, b) => n + b, 0);
}

/**
 * Searing Smite: at the start of each of its turns the creature burns. 2024: it takes the dice, then saves (a success ends it); 2014
 * (saveFirst): it saves, and takes the dice on a failure. It ends with the caster's concentration or when its rounds run out.
 */
export interface TokenBurn {
  spell: string;
  by: string;
  dice: string;
  type: string;
  ability: Ability;
  dc: number;
  saveFirst?: boolean;
  concentration?: boolean;
  rounds?: number;
}

/**
 * Wild Shape: the beast a druid is in. While it lasts the beast's AC, speed and initiative bonus are on the token; `own` keeps the
 * hero's. 2024: the hero's hit points stay (the form gives temporary ones). 2014: the token has the beast's, the hero's wait in `own`.
 */
export interface TokenWild {
  monsterId: string;
  name: string;
  edition: '2014' | '2024';
  /** Circle of the Moon. */
  moon?: boolean;
  own: { ac: number; speed: number; initBonus: number; hp?: number; maxHp?: number };
}

/** Server-side token (full information). */
export interface Token {
  id: string;
  /** The token this one is pinned to: it walks after it when that one moves. */
  follows?: string;
  name: string;
  kind: TokenKind;
  ownerId: string | null; // playerId
  characterId?: string | null; // linked character sheet (stats are synced from it)
  /** The rule system's own data about this token (wounds, edge, ...): the engine writes it, the clients get it in the view. Never taken from a client message. */
  ext?: Record<string, unknown>;
  /** The character's picture (a stored file name): the token's face. */
  portrait?: string;
  monsterId?: string | null; // bestiary entry this token was spawned from (DM-only information)
  /** A placeholder left by a summoning spell (Mage Hand, Find Steed ...): the caster token and the spell. Moved in the caster's turn, dismissed by its owner, gone at 0 HP. */
  summon?: {
    by: string;
    spell: string;
    concentration?: boolean;
    /** The slot level and the caster's spell attack bonus: what a Summon spirit's numbers are scaled with. */
    level?: number;
    attackBonus?: number;
    /** The variant a Summon spirit was cast as (Air, Devil, Skeletal ...). */
    variant?: string;
    /** A Beast Master's Primal Companion: the ranger's Wisdom modifier (`level` is the ranger's own then). */
    wis?: number;
  };
  q: number;
  r: number;
  /** The light it carries: it goes with the token. */
  carries?: Carried;
  /** How far it sees in the dark, in feet, when the DM says otherwise than its sheet or stat block. */
  darkvision?: number;
  color: string;
  hp: number;
  maxHp: number;
  ac: number;
  speed: number; // feet
  initBonus: number;
  initiative: number | null;
  conditions: string[];
  /** Remaining turns of the token per timed condition (counts down at the end of its own turns; conditions without an entry last until removed). */
  conditionTurns?: Record<string, number>;
  /** A hero at 0 HP: the death saves so far (successes / failures; 3 failures = dead). */
  deathSaves?: { successes: number; failures: number };
  /** Three successes: unconscious at 0 HP, but no more saves. */
  stable?: boolean;
  /** Dead: a hero with three failed death saves (or killed outright), a monster at 0 HP. */
  dead?: boolean;
  /** The combat round of the last death save (one per turn). */
  deathSaveRound?: number;
  // The economy of the token's turn (see TurnActionKind): all of it starts over when its turn starts. Absent = not used.
  actionUsed?: boolean;
  bonusUsed?: boolean;
  reactionUsed?: boolean;
  /** Opportunity attacks on offer: creatures that left this token's reach this round, and the cell they left (the attack is made as if they still stood there). */
  opportunity?: {
    id: string;
    q: number;
    r: number;
    /** a reaction attack that is no opportunity attack (Retaliation, Giant Killer) */
    react?: boolean;
    /** The reaction is spent already: the attack is a part of it (Glorious Defense) */
    paid?: boolean;
    /** Riposte (Battle Master): the creature missed this one in melee; the attack carries the maneuver */
    riposte?: boolean;
  }[];
  /** Dash actions this turn: each one adds the base speed to the movement. */
  dashes?: number;
  /** Attacks left of the Attack action that was started (Multiattack / Extra Attack). */
  attacksLeft?: number;
  /** War Magic: a spell has already taken the place of attacks in this action. */
  warMagicUsed?: boolean;
  /** Took the Dodge action: attacks against it have disadvantage until its next turn. */
  dodging?: boolean;
  /** Weapon mastery: Vex gives advantage on the next attack against this token id; Sap gives disadvantage on the next attack made. */
  vexes?: string;
  sapped?: boolean;
  /** Took the Disengage action: moving away this turn gives no opportunity attacks. */
  disengaged?: boolean;
  /** The token that used Help for this one: its next attack has advantage (until the helper's next turn). */
  helpedBy?: string;
  /** Spell slots used by spell level (index 0 = 1st level), until a long rest. */
  slotsUsed?: number[];
  /** The spell this token is concentrating on (the Concentrating condition is on as well). */
  concentration?: string;
  /** A player's hero was hurt while concentrating: the DCs of the Constitution saves its player still has to roll (one per damage, in order). */
  concentrationSaves?: number[];
  /** Hunter's Mark, Hex: the creature this caster marked; its hits on it deal the extra dice (weaponOnly: only weapon attacks, 2014 Hunter's Mark). */
  mark?: { targetId: string; spell: string; dice: string; type: string; weaponOnly?: boolean };
  /**
   * Buffs on this creature's hits (Divine Favor, Elemental Weapon, Magic Weapon, Spirit Shroud, Ebon Might ...), each from its caster `by`.
   * A concentration spell's end with the caster's concentration; one with `rounds` counts down the caster's turns and ends with the fight.
   */
  riders?: TokenRider[];
  /**
   * Conditions a spell put on this creature that end with the spell (Hold Person's paralysis): with the caster's concentration, or by a
   * saving throw the creature makes again at the end of each of its turns.
   */
  spellHolds?: SpellHold[];
  /** Searing Smite's flames on this creature. */
  burning?: TokenBurn;
  /** A 2014 smite cast and waiting for the caster's next weapon hit (it ends with the concentration). */
  smiteReady?: { spellId: string; spell: string; slot: number };
  /** Bless: a d4 is added to this creature's attack rolls and saving throws while its caster (`by`) concentrates. */
  blessed?: { by: string; spell: string };
  /**
   * Heroism: immune to being frightened, and `hp` temporary hit points at the start of each of its turns while its caster (`by`)
   * concentrates. `gave`: the temporary hit points on it came from here; `drop` (2014): what is left of them ends with the spell.
   */
  heroism?: { by: string; spell: string; hp: number; gave?: boolean; drop?: boolean };
  /** Uses of the class features spent since the last rest, by feature key (see FEATURE_RULES); for Lay on Hands the points spent. */
  featureUsed?: Record<string, number>;
  /** A monster's limited abilities used (Recharge, after a rest, X/Day), by abilityKey ("actions:3"): how many times. DM-only. */
  abilityUsed?: Record<string, number>;
  /** Legendary actions taken since the monster's last turn began. */
  legendaryUsed?: number;
  /** The turn end (`round:turnTokenId` of the turn after it) where the monster took its one legendary action. */
  legendaryAt?: string;
  /**
   * Decisions waiting on the creature's player (the DM for a creature with no player): Uncanny Dodge before a hit's damage, Indomitable or
   * Legendary Resistance after a failed save. The game goes on; what hangs on the answer happens when it comes (the end of the combat: no).
   */
  asks?: PendingAsk[];
  /** Legendary Resistance (a monster): armed by the DM, the next failed saving throw succeeds instead. DM-only, like the two below. */
  resistArmed?: boolean;
  /** Legendary Resistances used today (a long rest gives them back). */
  resistUsed?: number;
  /** The monster fights in its lair: the Legendary Resistance trait may give one more a day there, it takes lair actions (see lairActionsOf). */
  inLair?: boolean;
  /** The lair action the monster took last: its index in the lair list and the round (one a round, not the same one two rounds in a row). */
  lairLast?: { index: number; round: number };
  /** 2024 Superior Hunter's Defense: resistance to this damage type until the end of the turn `on` ("round:token"). */
  huntDefense?: { type: string; on: string };
  /** The turn ("round:token") the 2024 Superior Hunter's Prey was last used in: once a turn. */
  superiorPreyOn?: string;
  /** Exhaustion: its level (1-6) and the edition whose table it follows. */
  exhaustion?: Exhaustion;
  /** The DM turned the monster's auras off (it suppresses them, or the DM applies them by hand). */
  aurasOff?: boolean;
  /** Auras this creature saved against and is immune to for a day: `<aura owner token id>:<trait index>`. A long rest ends the list. */
  auraSafe?: string[];
  /** Hit dice spent since the last long rest (a hero has as many as its level). */
  hitDiceUsed?: number;
  /** Temporary hit points: damage takes them first; they do not add up (the bigger stays) and a long rest ends them. */
  tempHp?: number;
  /** An Abjurer's Arcane Ward: it takes damage before the hit points (and the temporary ones); a long rest ends it. */
  ward?: { hp: number; max: number };
  /** The turn ("round:token") of a subclass's once-a-turn extra damage: Divine Fury, Divine Strike, Dreadful Strike(s). */
  furyOn?: string;
  divineStrikeOn?: string;
  dreadOn?: string;
  /** Fey Wanderer's Dreadful Strikes: the turn and the creatures it hurt in it (each only once a turn). */
  feyStruck?: { turn: string; ids: string[] };
  /** Radiant Soul: the turn its Charisma was added to a spell's damage (once a turn). */
  radiantSoulOn?: string;
  /** The turn ("round:token", '' out of combat) of the last Divine Smite that hit: Inspiring Smite follows it. */
  smitedOn?: string;
  /** The Trickery cleric's illusion (Invoke Duplicity): where it is, and the turns it still lasts; `conc`: with the concentration (2014). */
  duplicate?: { q: number; r: number; rounds: number; conc?: boolean };
  /** Invisible by a feature that ends when it attacks or casts (Cloak of Shadows ...): its name. */
  veil?: string;
  /** Advantage on the next attack of this turn ("round:token"), by a teleport (Shadow Step): `melee`, only a melee one. */
  edge?: { turn: string; name: string; melee?: boolean };
  /** Tides of Chaos is on: advantage on the next d20. */
  tides?: boolean;
  /** The turn of the last Wild Magic roll. */
  surgedOn?: string;
  /** Tamed Surge may be used: the turn of the last spell cast with a slot ('free' out of combat). */
  tameOn?: string;
  /** The turn of the last Spell Bombardment. */
  bombOn?: string;
  /** The Avenging Angels (2014) whose aura it has met in this fight. */
  menaced?: string[];
  /** The turn a Living Legend's miss was made a hit, and the one an Arcane Apotheosis paid for a Metamagic. */
  unerringOn?: string;
  apotheosisOn?: string;
  /** Bastion of Law: the d8s left, and whose they are. */
  bastion?: { dice: number; by: string };
  /** Clairvoyant Combatant: the creature the warlock's mind is tied to. */
  bond?: string;
  /** Entropic Ward: the creature whose miss gives advantage against it. */
  wardEdge?: string;
  /** Life-Giving Force (Vitality of the Tree): whose gift the temporary hit points are, how many; the turn the barbarian gave one in. */
  treeGift?: { by: string; hp: number };
  lifeOn?: string;
  /** Travel Along the Tree: the free teleport of a rage just started is open; the 150 feet one of this rage is used. */
  travel?: 'free';
  travelFar?: boolean;
  /** A Beast Master's command in this turn: the strikes of the beast left; a bonus-action command brings one more order (Exceptional Training). */
  command?: { turn: string; strikes: number; order?: boolean };
  /** The turn an Improved Lunar Radiance, a Bestial Fury's mark went off in. */
  lunarOn?: string;
  beastMarkOn?: string;
  /** Bewitching Magic: a free Steps of the Fey is open (until the turn ends). */
  bewitch?: boolean;
  /** Portent: the d20s rolled at the long rest that are left, and the turn one was used in. */
  portent?: number[];
  portentOn?: string;
  /** A Portent is on this creature: its next attack roll or save is this. */
  foretold?: number;
  /** An Action Surge brought the Eldritch Knight's Arcane Charge: the teleport is still open (until the turn ends). */
  charge?: boolean;
  /** Quivering Palm: the creature with the vibrations. */
  quiver?: string;
  /** The turn a Psychic Blade was used in with the action (the second one is a bonus action). */
  bladeOn?: string;
  /** Once a turn: Psionic Strike, Elemental Epitome ... used in this turn. */
  psiOn?: string;
  epitomeOn?: string;
  /** Destructive Wrath is armed: the next lightning or thunder damage is the highest. */
  destructive?: boolean;
  /** The held die of Bardic Inspiration is a Valor bard's: it may go to damage or to the AC too. */
  inspirationFight?: boolean;
  /** The turn ("round:token") of the last spell cast with an action, and its level (War Magic, Battle Magic). */
  castOn?: { turn: string; level: number };
  /** A druid in a beast's shape. */
  wild?: TokenWild;
  /** Raging (a Barbarian): more melee damage, resistance to weapon damage. Ends with the combat, at 0 HP, on a rest or when the hero ends it. */
  raging?: boolean;
  /** The rage was fed in this turn (an attack made, damage taken): at the end of the turn it goes on; without it the rage ends. */
  rageFed?: boolean;
  /** The turn ("round:token") the rage began in (the 2014 Frenzy is chosen then). */
  rageOn?: string;
  /** The 2014 Berserker's Frenzy: a melee weapon attack as a bonus action in each later turn of the rage; a level of exhaustion when it ends. */
  frenzy?: boolean;
  /** The 2014/2024 Berserker's Mindless Rage in this rage: no charmed or frightened while it lasts. */
  mindless?: boolean;
  /** Thief's Reflexes: the second turn of the first round was taken. */
  reflexTurn?: boolean;
  /** Reckless Attack: advantage on Strength attacks in this turn, attacks against the hero have advantage until its next turn. */
  reckless?: boolean;
  /** The turn ("round:token") the token last attacked in, in its own turn (Reckless Attack goes with the first attack only). */
  attackedOn?: string;
  /** The turn ("round:token") of a once-a-turn extra damage: the 2024 Frenzy, Colossus Slayer. */
  frenzyOn?: string;
  preyOn?: string;
  /** Horde Breaker: after a weapon attack at `from`, one more with the same weapon at another creature next to it, in the same turn. */
  horde?: { from: string; turn: string; attackId: string };
  /** The turn Horde Breaker was used in (once a turn), and the creatures attacked in this turn (the second target is a new one). */
  hordeOn?: string;
  attackedIds?: { turn: string; ids: string[] };
  /** The creatures it made a melee attack at in this turn, a spell's too (Mobile, Fancy Footwork: no opportunity attack from them). */
  struckAt?: { turn: string; ids: string[] };
  /** Multiattack Defense: `by` hit the hero in this turn (`turn`): its other attacks at the hero in the turn are harder. */
  mdef?: { by: string; turn: string };
  /** Indomitable is armed (a fighter): the next failed saving throw is rolled again, which spends a use. */
  indomitable?: boolean;
  /** A die of Bardic Inspiration the hero holds (its sides): it may turn a missed attack into a hit. Gone when the combat ends. */
  inspiration?: number;
  /** Heroic Inspiration: the DM gives it, its holder spends it on a reroll or hands it to a companion. */
  heroicInspiration?: boolean;
  /** The point of a 2024 Human's Resourceful (every long rest): held apart from the DM's Heroic Inspiration, used and handed on the same way. */
  resourceful?: boolean;
  /** The turn ("round:token") the Sneak Attack was last used in: once per turn. */
  sneakOn?: string;
  /** Cleave (weapon mastery): a hit on `from` lets one more melee attack go at a creature next to it, in the same turn (`turn`). */
  cleave?: { from: string; turn: string | null; attackId: string };
  /** The turn ("round:token") Cleave was last used in: once per turn. */
  cleaveOn?: string;
  /** The Light weapon the hero attacked with in this turn's Attack action ("round:token" and the equipment entry): the extra attack may follow. */
  lightOn?: { turn: string; equipmentId: string };
  /** The turn the extra attack of the Light property was made in: once per turn. */
  offhandOn?: string;
  /** Vow of Enmity: the creature this token attacks with advantage, for as many more of its turns. */
  vow?: { targetId: string; rounds: number };
  /** Distracting Strike: the next attack at this token by another creature than this one has advantage (until its next turn). */
  distracted?: string;
  /** Regeneration is off at the start of the creature's next turn (it took acid or fire damage, as its trait says). */
  regenOff?: boolean;
  /** The creature has had a turn in this fight (Assassinate: before it, it is attacked with advantage). */
  hadTurn?: boolean;
  /** Sentinel: hit by its opportunity attack, the creature's Speed is 0 for the rest of the turn. */
  halted?: boolean;
  /** The turn ("round:token") Savage Attacker was last used in: once per turn. */
  savageOn?: string;
  /** Unarmed strikes left of a Flurry of Blows (they cost no action). */
  flurry?: number;
  /** The grapple holding this creature (a monster's hit): the grappler, the escape DC, whether it restrains too. */
  grappledBy?: { by: string; escape: number; restrained: boolean };
  /** Swallowed by a monster: blinded, restrained, total cover from outside; the monster's acid every turn (see MonsterSwallow). */
  swallowedBy?: { by: string; damage: DamagePart[]; threshold: number; dc: number };
  /** Damage a swallowing monster took in the turn going on from a creature inside it (enough makes it regurgitate). */
  innerHurt?: number;
  /** 2024 Protection: attacks at this creature have disadvantage until the protector's next turn, while it stays within 5 feet (its id). */
  protectedBy?: string;
  /** Mage Slayer: the concentration saves waiting that go with disadvantage (by index, beside concentrationSaves). */
  concentrationDis?: boolean[];
  /** A shot with a loading weapon was made in the Attack action going on: its other attacks cannot be loading shots (Crossbow Expert aside). */
  loaded?: boolean;
  /** Cover the DM marked by hand (a low wall, furniture, an arrow slit): it counts on top of what the map gives (see coverBetween). */
  cover?: CoverMark;
  /** Surprised at the start of the fight (the DM marks it). 2014: no move, action or reaction in its first turn; 2024: initiative with disadvantage. */
  surprised?: boolean;
  /** Averting its eyes from the gazes (a medusa's, a basilisk's): their save does not come, but it cannot see the gazers (their player sets it). */
  averting?: boolean;
  /** A shapechanger's present form (a werewolf's "wolf", a vampire's "bat"); absent: its true form. */
  form?: string;
  hidden: boolean;
  movementUsed: number; // in movement cost units (hexes), this turn
  /** Which way the token looks: a hex direction (see FACINGS, an index into DIRECTIONS). It matters only when the map's field of view is narrower than 360. Absent = 0. */
  facing?: number;
}

/** What a client may see. NPC stats are hidden from players. */
/** A decision waiting on a creature's player (see Token.asks). */
export interface PendingAsk {
  id: string;
  kind: AskKind;
  /** What it is about, in words: "Ogre hit: 12 damage", "failed DEX save (9 vs DC 15)". */
  text: string;
}

/** A choice of an attack: its key in the message, and how the panel shows it. */
export interface AttackChoice {
  key: string;
  name: string;
  /** Only one of the choices of a group goes with a hit (Open Hand's three). */
  group?: string;
  /** The damage dice it goes with instead of the weapon's (the second Psychic Blade). */
  dice?: string;
}

export interface TokenView extends Omit<Token, 'hp' | 'maxHp' | 'ac'> {
  /** A hero: how far it sees in the dark now, in feet (0 = it does not). */
  darkvisionFt?: number;
  hp?: number;
  maxHp?: number;
  ac?: number;
  bloodied?: boolean;
  down?: boolean;
  /** A caster hero: the spell slots by spell level (the part used is `slotsUsed`). */
  slotsMax?: number[];
  /** War Magic: the highest spell level that may take the place of attacks (see warMagicUpTo). */
  warMagic?: number;
  /** The War Caster feat: a spell may answer an opportunity attack. */
  warCaster?: boolean;
  /** War Caster or Eldritch Mind: the concentration saves are rolled with advantage (two d20s, the higher counts). */
  concentrationAdvantage?: boolean;
  /** The auras of allied paladins the creature stands in (Aura of Protection ...): `by` is the paladin's token. */
  auras?: { key: string; name: string; by: string; what: string }[];
  /** Hunter's Lore: the damage the creature marked by the hero's Hunter's Mark is immune / resistant / vulnerable to. */
  markLore?: { resist: string[]; immune: string[]; vulnerable: string[] };
  /** The weapons and shields of the character's sheet and which of them are in hand; for the owner and the DM. */
  handItems?: HandItem[];
  /** A hero with a character sheet: its class features that do something (uses left, cost ...). */
  features?: FeatureView[];
  /** The hero's abilities aimed on the map now (a breath, a teleport ...): listed and aimed like spells. */
  abilities?: HeroAbility[];
  /** The bonus attacks its subclass gives now (War Priest ...), and what a hit may bring (attack message: bonusAttack, onHit). */
  bonusAttacks?: AttackChoice[];
  hitOptions?: AttackChoice[];
  /** A hero with a character sheet: the hit dice (the short rest spends them). */
  hitDice?: HitDiceView;
  /**
   * A monster token without a portrait of its own: the picture of its bestiary entry (a catalog picture, see catalogImageUrl). Looked up
   * when the view is made, so the tokens already on the map get a picture added or changed later too. Players see it as well: it is how
   * the creature looks, not which entry it is (the entry's id stays the DM's).
   */
  monsterImage?: string;
}

export interface Combat {
  active: boolean;
  round: number;
  turnTokenId: string | null;
  /** The creature whose turn ended last (the turn before turnTokenId's): legendary actions go right after it (see legendaryWindow). */
  afterTurnOf?: string | null;
  /** A turn taken out of the order (Thief's Reflexes): when it ends, the order goes on after this token. */
  resumeAfter?: string | null;
  /** The round whose initiative count 20 was already announced for the lair actions. */
  lairNoted?: number;
}

export interface BattleState {
  cols: number;
  rows: number;
  /** Feet one hex stands for on THIS map; absent = the ruleset's hex size. Maps with a printed scale set it (e.g. 10). */
  feetPerHex?: number;
  /** A map image drawn under the grid, so the party can walk the real map. */
  background?: {
    mapId: string;
    opacity: number;
    /** true = the map is an atlas map, not one of the adventure's own */ atlas?: boolean;
    /** where the picture lies; absent = stretched over the grid */ frame?: PictureFrame;
    /** the landscape a generated picture shows (a biome's id); that of an atlas map is in its brief */ land?: string;
    /** there is a settlement on that landscape */ town?: boolean;
    /** how a generated picture is painted */ style?: MapStyle;
    /** the buildings on it (that of an atlas map comes from its recipe) */ built?: BuiltPart[];
  } | null;
  terrain: Record<string, Terrain>; // "q,r" -> terrain (absent = floor)
  tokens: Token[];
  combat: Combat;
  /** Fog of war: players only see what their tokens can see now (and remember what they saw). */
  fog?: FogState;
  /** Areas of spells that stay on the map (Spirit Guardians, Moonbeam ...). */
  zones?: Zone[];
  /** The entry point of the battle map: where the party arrives (a marked cell). The DM sets it; heroes are put next to it. */
  entrance?: { q: number; r: number };
  /** The locks of the locked doors ("q,r" -> lock); a locked door with no entry is bolted (only the DM opens it). */
  locks?: Record<string, DoorLock>;
  /** Treasure on the map. */
  chests?: Chest[];
  /** Thin walls and doors between the cells. Never changed in place: an edit makes a new list. */
  walls?: ThinWall[];
  /** Beds, tables, anvils ... standing on the map. */
  furniture?: Furniture[];
  /** The light there is without lamps; absent = day (see light.ts). */
  ambient?: Ambient;
  /** The scene whose map this is, and which version of that map (see passages.ts of the server). */
  scene?: { id: string; made: string };
}

/** A lock on a door: how hard it is to pick, and the name of the key that opens it (an item of the hero's character), if there is one. */
export interface DoorLock {
  dc: number;
  key?: string;
}

/**
 * The locks of a saved map (a scene's battle, an atlas battle map) cleaned: only cells that are locked doors inside the grid keep a lock,
 * the difficulty is 5..30, the key name is trimmed. Undefined when nothing is left. `terrain` is the parsed terrain of the same map.
 */
export function sanitizeLocks(input: unknown, terrain: Record<string, Terrain>, cols: number, rows: number): Record<string, DoorLock> | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const out: Record<string, DoorLock> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>).slice(0, 200)) {
    const m = /^(-?\d{1,4}),(-?\d{1,4})$/.exec(k);
    if (!m || !v || typeof v !== 'object') continue;
    const q = Number(m[1]);
    const r = Number(m[2]);
    if (!inBounds(cols, rows, q, r) || terrainAt(terrain, q, r) !== 'lockeddoor') continue;
    const o = v as { dc?: unknown; key?: unknown };
    const dc = Math.min(30, Math.max(5, Math.round(Number(o.dc))));
    const key = typeof o.key === 'string' ? o.key.trim().slice(0, 40) : '';
    out[k] = { dc: Number.isFinite(dc) ? dc : 15, ...(key ? { key } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

/** A spell area that stays: it hurts whoever starts a turn in it (or enters it) until it runs out, or its caster loses concentration. */
export interface Zone {
  id: string;
  spellId: string;
  name: string;
  casterId: string;
  area: SpellArea;
  /** The chosen cell of a point-origin / aimed area; the area of a "self" origin follows the caster. */
  aim: { q: number; r: number } | null;
  /** Rounds left (counted down when the caster's turn ends). */
  rounds: number;
  /** The damage rolled anew each time (the slot level is already in it). */
  parts: DamagePart[];
  save: { ability: Ability; half: boolean; dc: number } | null;
  /** Creatures the caster spared. */
  exclude: string[];
  /** Whether it ends when the caster loses concentration. */
  concentration: boolean;
  /** Token id -> the round it was last hurt by this area (once a round each). */
  hit: Record<string, number>;
  /** The combat round the zone was last counted down in, for a caster who has no turn of its own (no initiative). */
  lastRound?: number;
  /** Conditions a creature the area strikes gets (on a failed save, or always when the area has none): Dirge's Prone, Lightning Ring's Deafened ... */
  conditions?: string[];
  /** Rounds those conditions last (absent: until removed). */
  conditionRounds?: number;
  /** The area is difficult terrain (or halves the speed) for the creatures it affects: a step in it costs double. */
  difficult?: boolean;
}

/** What a client needs to draw a zone. */
export interface ZoneView {
  id: string;
  name: string;
  cells: { q: number; r: number }[];
  /** The kind of its damage: the colour it is drawn in. */
  damageType?: string;
  /** The area moves with this token (an aura around its caster). */
  follows?: string;
  /** Difficult terrain for everybody but `spares`: the movement preview counts a step in it double. */
  difficult?: boolean;
  /** Tokens the area does not slow (the caster of a self aura, the creatures it spared). */
  spares?: string[];
}

/** The movement cost of a cell: the terrain's, at least 2 (not more) in an area that is difficult terrain for the token. */
export const zoneStepCost = (terrainCost: number, inDifficultZone: boolean): number => (inDifficultZone ? Math.max(terrainCost, 2) : terrainCost);

/** A spell text that makes its area difficult terrain, or halves the speed in it (Spirit Guardians, Insect Plague, Hunger of Hadar ...). */
export const slowsInArea = (text: string): boolean => /difficult terrain|speed is halved|half(?:\s+its)?\s+speed/i.test(text);

/** Server-side fog of war: sight range and the cells the party has already discovered. */
export interface FogState {
  /** Absent = on whenever the battle map has a picture (see fogEnabled). */
  enabled?: boolean;
  /** How far the heroes see, in feet (walls block the view). */
  visionFt: number;
  /** The heroes' field of view in degrees (360 / 180 / 120): narrower than 360 and each hero sees only the cone it faces. Absent = 360. */
  arc?: VisionArc;
  /** Discovered cells: rows of '1' (seen) and '0', like the terrain rows. */
  explored: string[];
}

/** What a client gets of the fog: per cell '2' in sight now, '1' seen before, '0' never seen (trailing '0's are left out: a missing cell was never seen). */
export interface FogView {
  enabled: boolean;
  visionFt: number;
  /** The field of view in degrees; under 360 the heroes' tokens show an arrow with the way they look. */
  arc: VisionArc;
  rows: string[];
}

/** Fog of war is on by default for a battle map that has a picture or lies in the dark; the DM can switch it either way. */
export const fogEnabled = (b: Pick<BattleState, 'fog' | 'background' | 'ambient'>): boolean => b.fog?.enabled ?? (!!b.background || b.ambient === 'dark');

export interface BattleView extends Omit<BattleState, 'tokens' | 'fog' | 'terrain' | 'zones' | 'locks' | 'chests' | 'furniture' | 'scene'> {
  /** The passages to other scenes (a player: the ones that are not secret, where the heroes have been). */
  passages: PassageView[];
  /** The furniture (a player: only where the heroes have been). */
  furniture: Furniture[];
  /** The DM: every chest; a player: the ones found, without their contents. */
  chests: ChestView[];
  /** The locked doors that have a lock (the DM also sees the difficulty and the key; a player only that there is a lock). */
  locks: Record<string, { dc?: number; key?: string }>;
  /** The spell areas on the map, as the cells they cover now. */
  zones: ZoneView[];
  /** The terrain as text rows (see TERRAIN_CHARS): 22 KB for a 150 x 150 grid instead of a 170 KB object. Parse with parseTerrainRows. */
  terrainRows: string[];
  tokens: TokenView[];
  /** File name of the background image (also the cache-buster of its URL); null without a background. */
  backgroundImage: string | null;
  /** Null when the fog is off. The DM sees every cell anyway; the rows tell what the players see. */
  fog: FogView | null;
  /** The light of the cells, a digit each (0 dark .. 4 bright, a missing one is 0); null by day. A player: only where the heroes have been. */
  light: string[] | null;
}

/** One character per terrain type for the compact text form of a terrain map (one string per grid row). */
export const TERRAIN_CHARS: Record<Terrain, string> = { floor: '.', wall: '#', water: '~', difficult: ',', door: '+', opendoor: "'", lockeddoor: 'L' };

/** Text rows -> terrain map. Row i, character j is grid cell (col j, row i); unknown characters and missing cells are floor. */
export function parseTerrainRows(rows: string[], cols: number, rowCount: number): Record<string, Terrain> {
  const byChar = Object.fromEntries(Object.entries(TERRAIN_CHARS).map(([k, v]) => [v, k as Terrain]));
  const out: Record<string, Terrain> = {};
  for (let row = 0; row < Math.min(rows.length, rowCount); row++) {
    const line = rows[row];
    for (let col = 0; col < Math.min(line.length, cols); col++) {
      const terrain = byChar[line[col]];
      if (terrain && terrain !== 'floor') {
        const { q, r } = offsetToAxial(col, row);
        out[hexKey(q, r)] = terrain;
      }
    }
  }
  return out;
}

/** Terrain rows of one grid size -> another (nearest cell), so a layout keeps its place on the picture when the grid is refitted. */
export function resampleTerrainRows(rows: string[], cols: number, rowCount: number, newCols: number, newRowCount: number): string[] {
  const out: string[] = [];
  for (let r = 0; r < newRowCount; r++) {
    const src = rows[Math.min(rowCount - 1, Math.floor(((r + 0.5) * rowCount) / newRowCount))] ?? '';
    let line = '';
    for (let c = 0; c < newCols; c++) line += src[Math.min(cols - 1, Math.floor(((c + 0.5) * cols) / newCols))] ?? TERRAIN_CHARS.floor;
    out.push(line);
  }
  return out;
}

/** The grid moves over the same picture: every new cell takes the terrain of the old cell that was at its place on the picture. */
export function moveTerrainRows(
  rows: string[],
  from: { cols: number; rows: number; frame?: PictureFrame | null },
  to: { cols: number; rows: number; frame?: PictureFrame | null },
): string[] {
  return Array.from({ length: to.rows }, (_, row) => {
    let line = '';
    for (let col = 0; col < to.cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      const p = cellCenterFraction(to.cols, to.rows, q, r, to.frame);
      const was = fractionToCell(from.cols, from.rows, p.x, p.y, from.frame);
      const at = axialToOffset(was.q, was.r);
      line += rows[at.row]?.[at.col] ?? TERRAIN_CHARS.floor;
    }
    return line;
  });
}

/** Terrain map -> text rows (the inverse of parseTerrainRows). */
export function terrainToRows(terrain: Record<string, Terrain>, cols: number, rowCount: number): string[] {
  const rows: string[] = [];
  for (let row = 0; row < rowCount; row++) {
    let line = '';
    for (let col = 0; col < cols; col++) {
      const { q, r } = offsetToAxial(col, row);
      line += TERRAIN_CHARS[terrain[hexKey(q, r)] ?? 'floor'];
    }
    rows.push(line);
  }
  return rows;
}

export interface LogEntry {
  t: number;
  text: string;
  dmOnly?: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  online: boolean;
}

/** One throw of the table's dice: shown in the log and announced to the DM. */
export interface DiceRollEntry {
  /** Counts up in a room: a client that has seen id N is told about N + 1 onwards. */
  id: number;
  t: number;
  playerId: string | null; // null = the DM
  who: string;
  purpose: string;
  /** "d20 [17] +5 -> 22" */
  text: string;
  total: number;
  /** Only the DM (and the roller) sees it. */
  secret: boolean;
}

/** What every adventurer may see of another: the public card of a hero in the party. */
export interface PartyMember {
  characterId: string;
  /** The player's name. */
  playerName: string;
  /** A character of the DM's account: a support / story NPC of the party, played by the DM. */
  npc?: boolean;
  name: string;
  portrait?: string;
  race: string;
  className: string;
  level: number;
  tokenId?: string;
}

export interface RoomView {
  code: string;
  name: string;
  rulesetId: string;
  /** The world (setting) of the table: its books are part of the catalog. */
  worldId?: string;
  you: { role: 'dm' | 'player'; playerId: string | null; name: string };
  /** The table of the world editor: an atlas map is being prepared, there is no adventure. `trial`: a fight is tried out, nothing is saved. */
  workshop?: { mapId: string; trial: boolean };
  /** The table on which the DM builds a scene, apart from the adventure's own table (`adventure` is the real one). `trial`: as above;
   * `inUse`: the adventure's maps whose picture may not be replaced from here (another scene or the adventure's own table shows them). */
  scene?: { id: string; trial: boolean; inUse: string[] };
  players: PlayerInfo[];
  /** DM only (empty for players): the accounts the DM removed from this adventure. */
  banned: { id: string; name: string }[];
  battle: BattleView;
  log: LogEntry[];
  /** The latest throws of the 3D dice (the DM sees all, players the public ones and their own secret ones). */
  rolls: DiceRollEntry[];
  /** The heroes of the party (everybody sees these cards: picture, name, race, class, level). */
  party: PartyMember[];
  /** The characters brought into this adventure. DM: all of them; player: only their own. */
  characters: Character[];
  /** DM only (null for players). */
  adventure: Adventure | null;
  /** DM only: the scene whose map is on the table, as far as it is known. */
  sceneOnTable?: string;
  /** What the DM shared with the table; visible to everyone. */
  journal: JournalEntry[];
  /** Maps: the DM sees everything, players only shared maps with revealed pins. */
  world: WorldView;
  /** The global atlas as this adventure sees it: where the party is, and the maps it may look at. */
  atlas: AtlasRoomView;
  /** The items of opened chests still waiting for need / greed. */
  lootRolls: LootRollView[];
  /** DM only (empty for players): the DM's own pictures for the furniture. */
  furnitureImages: FurnitureImage[];
  /** The DM's shop; players get it only while it is open. */
  shop: ShopView | null;
}

export type TurnActionKind = 'dash' | 'disengage' | 'dodge' | 'help' | 'hide' | 'ready' | 'action' | 'bonus' | 'reaction' | 'refund';

export type TokenPatch = Partial<
  Pick<Token, 'name' | 'kind' | 'ownerId' | 'color' | 'hp' | 'maxHp' | 'ac' | 'speed' | 'initBonus' | 'initiative' | 'conditions' | 'conditionTurns' | 'hidden'>
> & { follows?: string | null; carries?: Carried | null; darkvision?: number | null };

export type ClientMsg =
  | { type: 'moveToken'; id: string; q: number; r: number }
  | { type: 'addToken'; token: Partial<Token> & { name: string } }
  | { type: 'updateToken'; id: string; patch: TokenPatch }
  | { type: 'removeToken'; id: string }
  | { type: 'paint'; cells: { q: number; r: number; terrain: Terrain }[] }
  | { type: 'clearTerrain' }
  /** Open or close the door on a cell: the DM anywhere, a player when one of their tokens stands on or next to it. */
  /** Open / close a door. `lock` (DM only): lock it, or unlock a locked one, instead. */
  | { type: 'toggleDoor'; q: number; r: number; lock?: boolean }
  /** DM: put a lock (difficulty, optional key name) on a door, or take it off (null: the door stays bolted). */
  /** DM: mark the cell where the party enters the battle map (null removes the mark). */
  | { type: 'setEntrance'; cell: { q: number; r: number } | null }
  /** DM: put every hero next to the entry point. */
  | { type: 'gatherAtEntrance' }
  | { type: 'setDoorLock'; q: number; r: number; lock: { dc: number; key?: string } | null }
  /** Open a lock: with the key, by picking it (Sleight of Hand) or by breaking it (Athletics). A player's hero must stand next to the door; the DM names the token. */
  | { type: 'openLock'; q: number; r: number; method: 'key' | 'pick' | 'force'; tokenId?: string }
  | { type: 'resizeGrid'; cols: number; rows: number }
  /** DM: draw a map image under the grid (null removes it); optionally resize the grid to fit and set the map's scale. */
  | {
      type: 'setBattleBackground';
      mapId: string | null;
      cols?: number;
      rows?: number;
      feetPerHex?: number;
      opacity?: number;
      frame?: PictureFrame | null;
      /** The landscape of a generated picture (a biome's id); left out, the same picture keeps its own. */
      land?: string;
      /** There is a settlement on it (kept the same way). */
      town?: boolean;
      /** How a generated picture is painted (kept the same way). */
      style?: MapStyle;
      /** The buildings on a generated picture (kept the same way). */
      built?: BuiltPart[];
      walls?: ThinWall[];
      /** The unseen lights that belong to the picture: they take the place of the ones there. */
      lights?: Partial<Furniture>[];
    }
  /** DM: put up thin walls (between the cells), and take some away. */
  | { type: 'editWalls'; add?: (Omit<ThinWall, 'id'> & { kind: ThinKind })[]; remove?: string[] }
  /** Open or close a thin door: the DM any, a player one their hero stands at. `lock` (DM only): lock or unlock it. */
  | { type: 'toggleThinDoor'; id: string; lock?: boolean }
  /** DM: replace all terrain from text rows (see TERRAIN_CHARS) - the compact form for whole-map terrain. */
  | { type: 'setTerrainRows'; rows: string[] }
  /** DM: move every player token next to a point of the background picture (fractions of its width / height). */
  | { type: 'gatherParty'; x: number; y: number }
  /** DM: move the party to an atlas map (null = no location). A battle map is set up as the hex battle (fresh = from scratch). */
  | { type: 'travel'; mapId: string | null; fresh?: boolean }
  /** DM: hide / show a pin of an atlas map for the players of this adventure (the pin itself is not editable here). */
  | { type: 'setPinHidden'; mapId: string; pinId: string; hidden: boolean }
  /** Move the party marker on the free map the party is on (everybody at the table may). */
  | { type: 'moveMarker'; mapId: string; x: number; y: number }
  /** DM: fog of war - switch it, set the sight range, or reveal / forget the whole map. */
  | { type: 'setFog'; enabled?: boolean; visionFt?: number; arc?: number; reveal?: 'all' | 'none' }
  /** DM: the light there is on the map without lamps (null = day). In the dark the players see only what is lit. */
  | { type: 'setAmbient'; ambient: Ambient | null }
  /** Turn a token to look another way (its owner or the DM): a hex direction, see FACINGS. */
  | { type: 'faceToken'; id: string; facing: number }
  | { type: 'startCombat' }
  /** Pass the turn on: the DM any time; a player only when it is the turn of their own token. */
  | { type: 'nextTurn' }
  | { type: 'endCombat' }
  | { type: 'rollInitiative'; ids?: string[] }
  | { type: 'roll'; expr: string }
  /** A death save of a hero at 0 HP (the DM for anybody, a player for their own, on their turn in combat). `d20` = what the 3D die showed. */
  | { type: 'deathSave'; id: string; d20?: number }
  /**
   * Spend part of the turn's economy (combat): Dash, Disengage, Dodge, Help (`targetId` = the ally), Hide, Ready and other actions,
   * a bonus action, a reaction; `refund` gives one back (`which`). The DM may do it for anybody, a player for their own token.
   */
  /**
   * Cast a spell of the catalog. `slot` = the level of the slot (above the spell's own = upcast; cantrips need none), `targetIds` the targets.
   * `d20` and `dmg` are what the 3D dice showed (the server rolls whatever is missing: the saves of the targets always). The DM may cast for any token
   * (`free`: without a slot; `attackBonus` / `saveDc` for a token that has no sheet).
   */
  | {
      type: 'cast';
      casterId: string;
      /** A catalog spell, or a monster's saving-throw ability ("monster:actions:4", see monsterSpellId; a legendary one spends the legendary pool). */
      spellId: string;
      slot?: number;
      targetIds?: string[];
      /** Magic Missile: the darts sent to each target (in the order of targetIds); absent = split evenly. */
      darts?: number[];
      /** Eldritch Blast: the beams sent to each target (in the order of targetIds); absent = split evenly. */
      beams?: number[];
      aim?: { q: number; r: number };
      exclude?: string[];
      mode?: 'adv' | 'dis';
      d20?: number[];
      dmg?: number[][];
      free?: boolean;
      /** Cast a feat's spell without a slot (once per long rest, or at will, as the feat says). */
      featFree?: boolean;
      /** Psionic Sorcery: a psionic spell paid with sorcery points (its level) in place of a slot. */
      points?: boolean;
      /** Cast a ritual spell as a ritual: no slot, 10 minutes longer, so only out of combat. */
      ritual?: boolean;
      /** Cast from a charged item of the hero (its equipment entry): no slot, the item's charges (a Wand of Fireballs). */
      itemId?: string;
      /** The damage type chosen for a buff that offers some (Elemental Weapon: acid, cold, fire ...; Spirit Shroud). */
      riderType?: string;
      /** The weapon a spell touches (Magic Weapon, Elemental Weapon, Holy Weapon): an equipment entry of the target's sheet. */
      weaponId?: string;
      attackBonus?: number;
      saveDc?: number;
      /** Do not use Repelling Blast: the creature the spell hits stays where it is. */
      noPush?: boolean;
      /** A Metamagic option the caster puts on the spell (MetamagicKey), paid with sorcery points; `metamagicType`: Transmuted Spell's new damage type. */
      metamagic?: string;
      metamagicType?: string;
      /** A summoning spell with stat blocks (Find Familiar, Find Steed, Conjure Animals ...): the bestiary entry the summon is. Without it a plain placeholder appears. */
      summonId?: string;
      /** How many of the picked creature (a pack spell like Conjure Animals); the spell's limit applies. */
      summonCount?: number;
      /** The variant of a Summon spirit (Air / Land / Water, Demon / Devil / Yugoloth ...). */
      summonVariant?: string;
    }
  /** A long rest: the spell slots, the hit points, the dying state and the concentration are back (the DM for anybody, a player for their own hero). */
  | { type: 'longRest'; id: string }
  /** The open channel of a rule system: its own actions without a new message type in the core. */
  | { type: 'rule'; action: string; payload?: unknown }
  | { type: 'turnAction'; id: string; kind: TurnActionKind; targetId?: string; which?: 'action' | 'bonus' | 'reaction'; note?: string; bonus?: boolean }
  /**
   * One attack: the attacker (DM: any token; player: their own, on their turn in combat) hits the target with one of its attacks
   * (`attackId`, see the token's attack list) or a hand-typed one. `d20` and `dmg` are what the 3D dice showed (the server rolls
   * whatever is missing); `mode` is an advantage / disadvantage the roller adds on top of the conditions.
   */
  | {
      type: 'attack';
      attackerId: string;
      targetId: string;
      reaction?: boolean;
      attackId?: string;
      custom?: { name?: string; bonus: number; damage: string; type?: string; rangeFt?: number };
      mode?: 'adv' | 'dis';
      d20?: number[];
      dmg?: number[][];
      /** Divine Smite: the level (1-9) of the spell slot spent on a melee hit for extra radiant damage. */
      smite?: number;
      /** A smite spell (Searing Smite, Shining Smite ...) cast with this attack: spent only on a hit, with the slot `smiteSlot`. */
      smiteSpell?: string;
      smiteSlot?: number;
      /** Cleave: the second attack after a hit (no action; the creature must stand next to the first one). */
      cleave?: boolean;
      /** Reckless Attack, with the first attack of the turn. */
      reckless?: boolean;
      /** The 2014 Frenzy's melee weapon attack (a bonus action while raging). */
      frenzy?: boolean;
      /** Horde Breaker's extra attack, at a creature next to the first target. */
      horde?: boolean;
      /** The extra attack of the Light property with the other Light weapon (a bonus action; Nick: part of the Attack action). */
      offhand?: boolean;
      /** A subclass's bonus-action attack (see TokenView.bonusAttacks): War Priest, the 2014 War Magic, Battle Magic ... */
      bonusAttack?: string;
      /** What the hit brings besides its damage, of the choices the attacker has (see TokenView.hitOptions). */
      onHit?: string[];
      /** Crossbow Expert (2014): the bonus-action shot with a hand crossbow after the Attack action. */
      crossbow?: boolean;
      /** Push (weapon mastery): the hit does not push the creature. */
      /** 2024 Superior Hunter's Prey: the second creature the Hunter's Mark's extra damage goes to (within 30 feet of the marked one). */
      preyTarget?: string;
      noPush?: boolean;
      /** A Battle Master's maneuver (MANEUVERS key): a superiority die on this attack. */
      maneuver?: string;
      /** Great Weapon Master / Sharpshooter (2014): -5 to hit, +10 damage. */
      power?: boolean;
      /** Pact of the Chain / the Legion: the familiar attacks with its reaction, in place of one attack of its master's Attack action. */
      forgo?: boolean;
      /** A Beast Master's beast strikes on its ranger's bonus action (`forgo`: in place of one of the ranger's attacks). */
      command?: boolean;
      /** A legendary action (the place of the option in the monster's legendary list): the attack it makes, paid from the legendary pool. */
      legendary?: number;
    }
  /** A throw of the 3D dice: what each die showed, what it was for ("Észlelés"), and whether only the DM may see it. */
  | { type: 'diceRoll'; purpose: string; dice: { sides: number; values: number[] }[]; mod: number; keep?: 'kh' | 'kl'; secret?: boolean }
  /** Edit a character that is part of this adventure (the owner, or the DM). New characters are made in the account. */
  /** `base` is the copy the edits started from: what happened to the sheet since then is kept. */
  | { type: 'saveCharacter'; character: Partial<Character> & { id: string }; base?: Partial<Character> }
  /** Bring one of the player's account characters into this adventure / take it out again (DM may remove any). */
  | { type: 'attachCharacter'; characterId: string }
  | { type: 'detachCharacter'; characterId: string }
  /** DM: rename / share a map (images are uploaded over HTTP). */
  | { type: 'updateMap'; id: string; patch: { name?: string; shared?: boolean } }
  | { type: 'deleteMap'; id: string }
  | { type: 'addPin'; mapId: string; x: number; y: number; kind?: string }
  | { type: 'updatePin'; mapId: string; pinId: string; patch: PinPatch }
  | { type: 'deletePin'; mapId: string; pinId: string }
  /** DM: show a map to the whole table (shares it and flags it for the players). */
  | { type: 'focusMap'; mapId: string | null }
  /** DM: bring maps of the global atlas into this adventure's map window (live links; their pins can only be hidden). */
  | { type: 'importAtlasMaps'; atlasIds: string[] }
  /** DM: replace the whole adventure (the editor saves as one document). */
  | { type: 'saveAdventure'; adventure: Adventure }
  /** DM: change the texts of one scene. */
  | { type: 'updateScene'; sceneId: string; patch: Partial<Pick<Scene, 'title' | 'story' | 'readAloud'>> }
  /** DM: throw away the battle saved in a scene (saving the adventure never does that). */
  | { type: 'dropSceneBattle'; sceneId: string }
  /** DM: add a journal entry for the players; hintId marks that hint as revealed. */
  | { type: 'shareJournal'; title: string; text: string; hintId?: string }
  | { type: 'deleteJournal'; id: string }
  /** DM: spawn every monster of a scene's encounter list. */
  | { type: 'spawnEncounter'; sceneId: string }
  /** DM: save the battle on the table (map, grid, terrain, enemies, party start) into a scene: a new one, or the given one. */
  | { type: 'saveSceneBattle'; sceneId?: string }
  /** DM: put the table back into the battle saved in a scene. */
  | { type: 'startSceneBattle'; sceneId: string }
  /** DM: join two scenes, or change what joins them (`id`). */
  | { type: 'savePassage'; passage: Omit<Passage, 'id'> & { id?: string } }
  | { type: 'removePassage'; id: string }
  /** DM: the whole party goes through a passage of the map on the table, to the scene at its other end. */
  | { type: 'usePassage'; id: string }
  /** DM: give a scene's loot item to a character (added to their equipment). */
  | { type: 'awardLoot'; sceneId: string; lootId: string; characterId: string } // money loot: 'party' shares it equally
  /** Money moves: DM gives (to) or takes (from); a player pays out of their own purse (from), to another hero (to) or away. */
  | { type: 'money'; from?: string; to?: string; coins: Coins }
  /** The DM's reward: XP and money for each hero, all at once. */
  /** The token goes over the stairs it stands on, to their other end (another floor of the building). */
  | { type: 'useStairs'; id: string }
  /** DM: put a piece of furniture on the map, or change one (`id`: what is left out stays). */
  | { type: 'saveFurniture'; item: Partial<Furniture> }
  | { type: 'removeFurniture'; id: string }
  | { type: 'clearFurniture' }
  /** DM: take these pieces (ids) away and put these down, in one go: the furniture of generated buildings (see furnishAreas). */
  | { type: 'swapFurniture'; drop: string[]; add: Partial<Furniture>[] }
  /** DM: throw away an uploaded picture, with everything drawn with it. */
  | { type: 'removeFurnitureImage'; file: string }
  /** DM: put a chest on the map or change one; show it to the players; open it (money shared, items rolled for). */
  | { type: 'saveChest'; chest: Partial<Chest> & { q: number; r: number } }
  | { type: 'removeChest'; id: string }
  | { type: 'revealChest'; id: string; revealed: boolean }
  | { type: 'openChest'; id: string }
  /** A player answers for one of their heroes; the DM may close a roll nobody finishes. */
  | { type: 'lootChoice'; rollId: string; characterId: string; choice: LootChoice }
  | { type: 'closeLootRoll'; rollId: string }
  /** The shop: the DM sets it up; a player buys, offers things for sale; the DM answers the sale (the seller may take it back). */
  | { type: 'saveShop'; shop: ShopSettings }
  | { type: 'buy'; characterId: string; itemId: string; qty: number }
  | { type: 'sell'; characterId: string; equipmentId: string; qty: number }
  | { type: 'sellDecision'; saleId: string; accept: boolean }
  | { type: 'reward'; rewards: { characterId: string; xp?: number; coins?: Coins }[] }
  /** DM: put 1..20 bestiary monsters on the map as NPC tokens. */
  | { type: 'spawnMonster'; monsterId: string; count?: number; hidden?: boolean; rollHp?: boolean; at?: { q: number; r: number } }
  /** Create (or re-sync) the battle token of a character. */
  | { type: 'spawnCharacter'; id: string };

/** What just happened on the battle map, for the client to animate. It comes with the state it led to; it is never stored. */
export type BattleFx =
  /** `path`: where the token stood first, where it stands now last (a walk: every cell in between). */
  | { type: 'move'; id: string; kind: 'walk' | 'push' | 'teleport'; path: { q: number; r: number }[] }
  | { type: 'damage' | 'heal'; id: string; amount: number }
  /**
   * `id` attacks (or casts at) `targetId`: a lunge in melee, else an arrow or a spell flies there. They come in the order they happen
   * (three rays, the darts of a Magic Missile); `saved`: a saving throw took all of it.
   */
  | {
      type: 'strike';
      id: string;
      targetId: string;
      style: 'melee' | 'arrow' | 'magic';
      result: 'hit' | 'crit' | 'miss' | 'saved';
      /** The kind of the damage (fire, cold ...) or "healing": the colour of what flies. */
      damageType?: string;
    }
  /**
   * An area spell goes off over `cells`, spreading out from `origin`; `from`: where the caster stands, when something flies from
   * there to the origin first. `id` is the caster's (empty for a player who does not see them).
   */
  | {
      type: 'area';
      id: string;
      cells: { q: number; r: number }[];
      origin?: { q: number; r: number };
      from?: { q: number; r: number };
      damageType?: string;
    }
  /** A creature an area reached with no attack of its own: a zone struck it (`hit`), or it saved against everything (`saved`). */
  | { type: 'pulse'; id: string; result: 'hit' | 'saved'; damageType?: string };

export type ServerMsg = { type: 'state'; view: RoomView; fx?: BattleFx[] } | { type: 'error'; message: string };

/** Initiative order: highest first; ties broken by bonus, then name. Only tokens with an initiative value take part. */
export function initiativeOrder<T extends { id: string; name: string; initiative: number | null; initBonus: number }>(tokens: T[]): T[] {
  return tokens
    .filter((t) => t.initiative !== null)
    .sort(
      (a, b) => (b.initiative as number) - (a.initiative as number) || b.initBonus - a.initBonus || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
}

export function terrainAt(terrain: Record<string, Terrain>, q: number, r: number): Terrain {
  return terrain[hexKey(q, r)] ?? 'floor';
}
