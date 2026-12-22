// A hero's abilities that are aimed on the map (a Dragonborn's breath, a cleric's burst of light, a teleport): made as spells, like a
// monster's saving-throw abilities, so they are aimed and rolled the same way. Their uses are counted under their feature (subclassRules.ts).
import type { Ability, Derived } from './character';
import { featureRulesFor, martialDie } from './features';
import type { SpellArea, SpellDef } from './spell';
import { psiDie } from './subclassRules';
import type { Token } from './types';
import { stateOn } from './heroStates';
import { WILD } from './wildSurge';

export interface HeroAbility extends SpellDef {
  saveDc: number;
  /** The feature (FeatureRule key) whose uses it spends, and how many. */
  feature: string;
  uses: number;
  /** It may take the place of one attack of the Attack action. */
  asAttack?: boolean;
  /** Only the enemies in the area are touched. */
  foes?: boolean;
  /** Not magic: Magic Resistance and the like do not help against it. */
  mundane?: boolean;
  /** Not a save or damage: what the server does at the aimed cell. */
  special?: 'teleport' | 'duplicate';
  /** With the special: change places with the illusion. */
  swap?: boolean;
  /** A teleport as far as a die rolled at the cast lets: this many feet for each point of it. */
  perPoint?: { ft: number; sides: number };
  /** The next attack of the turn goes with advantage after it. */
  edge?: 'melee' | 'any';
  /** What the Steps of the Fey bring. */
  step?: 'refresh' | 'taunt' | 'vanish' | 'dread';
  /** Any damage ends its conditions. */
  fragile?: boolean;
  /** The longer way of Travel Along the Tree: once a rage. */
  far?: boolean;
  /** An Unarmed Strike comes with it. */
  strike?: boolean;
  /** It costs nothing of the turn. */
  noCost?: boolean;
  /** The state of the hero it uses up. */
  spends?: string;
  /** Whoever stood near the space left behind is crushed and pulled there. */
  implode?: boolean;
  /** Free once until a long rest, then this many sorcery points. */
  orPoints?: number;
}

const PREFIX = 'hero:';
export const isHeroAbility = (spellId: string): boolean => spellId.startsWith(PREFIX);

/** The damage type and the 2014 shape and save of each ancestry's breath. */
const BREATHS: Record<string, { type: string; line?: boolean; con?: boolean }> = {
  black: { type: 'acid', line: true },
  blue: { type: 'lightning', line: true },
  brass: { type: 'fire', line: true },
  bronze: { type: 'lightning', line: true },
  copper: { type: 'acid', line: true },
  gold: { type: 'fire' },
  green: { type: 'poison', con: true },
  red: { type: 'fire' },
  silver: { type: 'cold', con: true },
  white: { type: 'cold', con: true },
};
const LINE: SpellArea = { shape: 'line', size: 30, width: 5, origin: 'self' };
const CONE: SpellArea = { shape: 'cone', size: 15, origin: 'self' };

/** What of the hero's token decides which abilities it has now. */
export type HeroState = Partial<Pick<Token, 'id' | 'riders' | 'duplicate' | 'charge' | 'bewitch' | 'raging' | 'travel' | 'travelFar'>>;
/** One cell picked on the map. */
const CELL: SpellArea = { shape: 'sphere', size: 0, origin: 'point' };

/** The aimed abilities a hero has now, by its features and level. */
export function heroAbilities(d: Pick<Derived, 'features' | 'mods' | 'proficiency' | 'spellSaveDc'>, level: number, state: HeroState = {}): HeroAbility[] {
  const rules = featureRulesFor(d.features);
  const has = (key: string) => rules.some((r) => r.key === key);
  const out: HeroAbility[] = [];
  const dcOf = (a: Ability) => 8 + d.proficiency + d.mods[a];
  const add = (key: string, name: string, feature: string, dice: string, extra: Partial<HeroAbility>) =>
    out.push({
      id: `${PREFIX}${key}`,
      name,
      source: '',
      level: 0,
      school: '',
      castingTime: 'action',
      castingText: '',
      range: 'Önmaga',
      components: '',
      duration: 'Azonnali',
      concentration: false,
      ritual: false,
      text: rules.find((r) => r.key === feature)?.summary ?? '',
      ...(dice ? { cantripDice: { 1: dice } } : {}),
      saveDc: d.spellSaveDc ?? 10,
      feature,
      uses: 1,
      ...extra,
    });

  // the Dragonborn's breath needs the ancestry chosen on the sheet
  const colour = d.features.map((f) => /^(\w+) dragon ancestry$/i.exec(f.name.trim())?.[1].toLowerCase()).find(Boolean);
  const breath = colour ? BREATHS[colour] : undefined;
  if (breath && has('breath-weapon-2014')) {
    const dice = `${level >= 16 ? 5 : level >= 11 ? 4 : level >= 6 ? 3 : 2}d6`;
    add('breath-2014', 'Breath Weapon', 'breath-weapon-2014', dice, {
      save: { ability: breath.con ? 'con' : 'dex', half: true },
      damage: [{ dice, flat: 0, type: breath.type }],
      area: breath.line ? LINE : CONE,
      saveDc: dcOf('con'),
      mundane: true,
    });
  }
  if (breath && has('breath-weapon')) {
    const dice = `${level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1}d10`;
    for (const [key, name, area] of [
      ['cone', 'kúp', CONE],
      ['line', 'vonal', LINE],
    ] as const)
      add(`breath:${key}`, `Breath Weapon (${name})`, 'breath-weapon', dice, {
        save: { ability: 'dex', half: true },
        damage: [{ dice, flat: 0, type: breath.type }],
        area,
        saveDc: dcOf('con'),
        mundane: true,
        asAttack: true,
      });
  }

  // Light Domain: the burst of light, on the enemies only
  for (const key of ['radiance-of-the-dawn', 'radiance-of-the-dawn-2014'])
    if (has(key))
      add('radiance', 'Radiance of the Dawn', key, '2d10', {
        save: { ability: 'con', half: true },
        damage: [{ dice: '2d10', flat: level, type: 'radiant' }],
        area: { shape: 'emanation', size: 30, origin: 'self' },
        foes: true,
      });

  // Trickery Domain: the illusion is placed within 30 feet, and moved later (no Channel Divinity) as a bonus action
  for (const key of ['invoke-duplicity', 'invoke-duplicity-2014'])
    if (has(key)) {
      const there = !!state.duplicate;
      const extra: Partial<HeroAbility> = {
        range: `${there ? 120 : 30} láb`,
        area: CELL,
        special: 'duplicate',
        ...(there || key === 'invoke-duplicity' ? { castingTime: 'bonus' as const } : {}),
        ...(there ? { uses: 0 } : {}),
      };
      const name = there ? 'Invoke Duplicity: az illúzió mozgatása' : 'Invoke Duplicity';
      add('duplicity', name, key, '', extra);
      if (has('tricksters-transposition')) add('duplicity:swap', `${name} és helycsere`, key, '', { ...extra, swap: true });
    }

  // the teleports
  const teleport = (key: string, name: string, feature: string, ft: number, extra: Partial<HeroAbility>) =>
    add(key, name, feature, '', { range: `${ft} láb`, area: CELL, special: 'teleport', castingTime: 'bonus', ...extra });
  if (has('shadow-step')) {
    teleport('shadow-step', 'Shadow Step', 'shadow-step', 60, { edge: 'melee' });
    if (has('improved-shadow-step'))
      teleport('shadow-step:strike', 'Improved Shadow Step (1 fókusz, ütéssel)', 'improved-shadow-step', 60, { edge: 'melee', strike: true });
  }
  if (has('arcane-charge') && state.charge) teleport('arcane-charge', 'Arcane Charge', 'arcane-charge', 30, { noCost: true });
  if (has('psychic-teleportation')) {
    const sides = psiDie(level);
    teleport('psychic-teleport', 'Psychic Teleportation', 'psychic-teleportation', 10 * sides, { perPoint: { ft: 10, sides } });
  }

  // the Warrior of the Elements' burst, in the kind of damage chosen
  if (has('elemental-burst'))
    for (const type of ['acid', 'cold', 'fire', 'lightning', 'thunder']) {
      const dice = `3d${martialDie(level, true)}`;
      add(`burst:${type}`, `Elemental Burst (${type})`, 'elemental-burst', dice, {
        range: '120 láb',
        save: { ability: 'dex', half: true },
        damage: [{ dice, flat: 0, type }],
        area: { shape: 'sphere', size: 20, origin: 'point' },
        saveDc: dcOf('wis'),
        uses: 2,
      });
    }

  // the Archfey
  const minds = [
    ['charmed', 'Elbájol'],
    ['frightened', 'Megrémít'],
  ] as const;
  for (const [c, word] of minds) {
    if (has('fey-presence-2014'))
      add(`fey-presence:${c}`, `Fey Presence (${word})`, 'fey-presence-2014', '', {
        save: { ability: 'wis', half: false },
        area: { shape: 'cube', size: 10, origin: 'self' },
        conditions: [c],
        conditionRounds: 1,
      });
    if (has('dark-delirium-2014'))
      add(`dark-delirium:${c}`, `Dark Delirium (${word})`, 'dark-delirium-2014', '', {
        range: '60 láb',
        save: { ability: 'wis', half: false },
        conditions: [c],
        conditionRounds: 10,
        concentration: true,
        fragile: true,
      });
  }
  // Abjure Foes: as many creatures as the Charisma modifier
  if (has('abjure-foes'))
    add('abjure-foes', 'Abjure Foes', 'abjure-foes', '', {
      range: '60 láb',
      save: { ability: 'wis', half: false },
      conditions: ['frightened'],
      conditionRounds: 10,
      effects: { '5e': { targets: { base: Math.max(1, d.mods.cha), perSlot: 0 } } },
      fragile: true,
    });
  if (has('steps-of-the-fey'))
    for (const [step, name] of [
      ['refresh', 'Refreshing Step: 1d10 ideiglenes HP'],
      ['taunt', 'Taunting Step: a szomszédok hátránnyal támadnak mást'],
      ['vanish', 'Disappearing Step: láthatatlanság'],
      ['dread', 'Dreadful Step: 2d10 pszichikai sebzés'],
    ] as const) {
      if ((step === 'vanish' || step === 'dread') && !has('misty-escape')) continue;
      teleport(`steps:${step}`, `Misty Step – ${name}`, 'steps-of-the-fey', 30, { step, ...(state.bewitch ? { noCost: true, uses: 0 } : {}) });
    }

  // Travel Along the Tree: only in a rage; free as it starts
  if (has('travel-along-the-tree') && state.raging) {
    const free = state.travel ? { noCost: true } : {};
    teleport('travel', 'Travel Along the Tree', 'travel-along-the-tree', 60, free);
    if (!state.travelFar) teleport('travel:far', 'Travel Along the Tree (dühönként egyszer)', 'travel-along-the-tree', 150, { ...free, far: true });
  }
  // the wild magic's teleports
  const now = (name: string) => !!state.id && stateOn({ id: state.id, riders: state.riders }, name);
  if (now(WILD.teleport)) teleport('wild-teleport', 'Vad mágia: teleport', 'wild-magic-surge', 60, { noCost: true, uses: 0, spends: WILD.teleport });
  if (now(WILD.step)) teleport('wild-step', 'Vad mágia: villanás', 'wild-magic-surge', 20, { uses: 0 });
  if (has('warping-implosion'))
    teleport('implosion', 'Warping Implosion', 'warping-implosion', 120, { castingTime: 'action', uses: 0, implode: true, orPoints: 5 });
  if (has('moonlight-step')) teleport('moonlight-step', 'Moonlight Step', 'moonlight-step', 30, { edge: 'any' });
  return out;
}
