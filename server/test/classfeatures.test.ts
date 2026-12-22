import { setLootRng } from '../src/chests';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coinValue,
  distance,
  masteryCount,
  masteryFits,
  neighbors,
  speedOf,
  emptyScene,
  emptyShop,
  historyLine,
  mergeCatalogs,
  lockProgress,
  type Character,
  offsetToAxial,
  sanitizeCharacter,
  type ClassDef,
  type ItemDef,
  type RaceDef,
  type Token,
} from '@rpg/shared';
import {
  addPlayer,
  attackOptionsForActor,
  catalogOf,
  createRoom,
  getCatalog,
  getCharacterBook,
  handleMessage,
  setAttackRng,
  setCatalog,
  UserError,
  type Actor,
  type Room,
} from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const OGRE = {
  id: 'ogre',
  name: 'Ogre',
  source: 'WoW',
  size: 'L',
  type: 'giant',
  cr: '2',
  crNum: 2,
  ac: 11,
  hp: 59,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  initBonus: 0,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  bonus: [],
  reactions: [],
  legendary: [],
  actions: [],
};

const cls = (id: string, name: string, hitDie: number, features: string[], extra: Partial<ClassDef> = {}): ClassDef => ({
  id,
  name,
  source: 'builtin',
  hitDie,
  saves: ['str', 'con'],
  skillCount: 2,
  skillOptions: [],
  features: features.map((f) => ({ level: 1, name: f })),
  ...extra,
});
const weapon = (id: string, name: string, damage: string, properties: string[] = []): ItemDef => ({
  id,
  name,
  source: 'builtin',
  category: 'weapon',
  kind: 'item',
  rarity: '',
  weight: 3,
  valueCp: 1000,
  dexCap: null,
  damage,
  properties,
  mastery: [],
  text: '',
});
const CLASSES = [
  cls('barbarian', 'Barbár', 12, ['Rage']),
  cls('paladin', 'Paladin', 10, ['Lay on Hands', 'Divine Smite'], { spellcasting: 'cha' }),
  cls('monk', 'Szerzetes', 8, ['Ki', 'Martial Arts']),
  cls('dodger', 'Kitérő', 8, ['Uncanny Dodge']),
  cls('bard', 'Bárd', 8, ['Bardic Inspiration']),
  cls('fighter-en', 'Fighter', 10, ['Second Wind', 'Action Surge (one use)']),
  cls('warlock', 'Warlock', 8, [], { spellcasting: 'cha' }),
  {
    ...cls('fighter-bm', 'Fighter', 10, []),
    subclasses: [{ id: 'bm', name: 'Battle Master', source: 'builtin', features: [{ level: 3, name: 'Combat Superiority', text: 'superiority dice' }] }],
  },
  {
    ...cls('paladin-oath', 'Paladin', 10, [], { spellcasting: 'cha' }),
    subclasses: [
      {
        id: 'devotion',
        name: 'Oath of Devotion',
        source: 'builtin',
        features: [{ level: 3, name: 'Sacred Weapon', text: 'When you take the Attack action ...' }],
      },
      {
        id: 'vengeance',
        name: 'Oath of Vengeance',
        source: 'builtin',
        features: [{ level: 3, name: 'Vow of Enmity', text: 'When you take the Attack action ...' }],
      },
      {
        id: 'ancients14',
        name: 'Oath of the Ancients',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Channel Divinity',
            text: "Nature's Wrath. You can use your Channel Divinity to invoke primeval forces ... Turn the Faithless ...",
          },
        ],
      },
    ],
  },
  {
    ...cls('cleric-life', 'Cleric', 8, [], { spellcasting: 'wis', caster: 'full' }),
    subclasses: [
      {
        id: 'life',
        name: 'Life Domain',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Disciple of Life',
            text: 'When a spell you cast with a spell slot restores Hit Points to a creature, that creature regains additional Hit Points.',
          },
          { level: 3, name: 'Preserve Life', text: 'As a Magic action, you present your Holy Symbol and expend a use of your Channel Divinity ...' },
          { level: 6, name: 'Blessed Healer', text: 'The healing spells you cast on others heal you as well.' },
        ],
      },
    ],
  },
  {
    ...cls('wizard-evo', 'Wizard', 6, [], { spellcasting: 'int', caster: 'full', saves: ['int', 'wis'] }),
    subclasses: [
      {
        id: 'evo',
        name: 'Evoker',
        source: 'builtin',
        features: [
          {
            level: 6,
            name: 'Potent Cantrip',
            text: 'When you cast a cantrip at a creature and you miss with the attack roll or the target succeeds on a saving throw against the cantrip, the target takes half the cantrip’s damage (if any) but suffers no additional effect from the cantrip.',
          },
          {
            level: 10,
            name: 'Empowered Evocation',
            text: 'Whenever you cast a Wizard spell from the Evocation school, you can add your Intelligence modifier to one damage roll of that spell.',
          },
        ],
      },
    ],
  },
  {
    ...cls('fighter-ch', 'Fighter', 10, []),
    subclasses: [
      {
        id: 'champion',
        name: 'Champion',
        source: 'builtin',
        features: [
          { level: 3, name: 'Remarkable Athlete', text: 'Thanks to your athleticism, you have Advantage on Initiative rolls and Strength (Athletics) checks.' },
          {
            level: 18,
            name: 'Survivor',
            text: 'Defy Death. You have Advantage on Death Saving Throws ... Heroic Rally. At the start of each of your turns, you regain Hit Points ...',
          },
        ],
      },
    ],
  },
  {
    ...cls('warlock-fiend', 'Warlock', 8, [], { spellcasting: 'cha' }),
    subclasses: [
      {
        id: 'fiend',
        name: 'Fiend Patron',
        source: 'builtin',
        features: [{ level: 3, name: 'Dark One’s Blessing', text: 'When you reduce an enemy to 0 Hit Points, you gain Temporary Hit Points ...' }],
      },
    ],
  },
  {
    ...cls('rogue-as', 'Rogue', 8, ['Sneak Attack']),
    subclasses: [
      {
        id: 'assassin',
        name: 'Assassin',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Assassinate',
            text: 'Initiative. You have Advantage on Initiative rolls. Surprising Strikes. During the first round of each combat, you have Advantage on attack rolls against any creature that hasn’t taken a turn.',
          },
        ],
      },
    ],
  },
  {
    ...cls('barbarian-bz', 'Barbarian', 12, ['Rage']),
    features: [
      { level: 1, name: 'Rage', text: 'You can imbue yourself with a primal power called Rage ...' },
      {
        level: 2,
        name: 'Reckless Attack',
        text: 'When you make your first attack roll on your turn, you can decide to attack recklessly. Doing so gives you Advantage on attack rolls using Strength until the start of your next turn, but attack rolls against you have Advantage during that time.',
      },
    ],
    subclasses: [
      {
        id: 'berserker',
        name: 'Path of the Berserker',
        source: 'builtin',
        features: [
          { level: 3, name: 'Frenzy', text: 'If you use Reckless Attack while your Rage is active, you deal extra damage ...' },
          { level: 6, name: 'Mindless Rage', text: 'You have Immunity to the Charmed and Frightened conditions while your Rage is active.' },
          { level: 10, name: 'Retaliation', text: 'When you take damage from a creature that is within 5 feet of you, you can take a Reaction ...' },
          {
            level: 10,
            name: 'Intimidating Presence',
            text: 'As a Bonus Action, you can strike terror into others. When you do so, each creature of your choice in a 30-foot Emanation originating from you must make a Wisdom saving throw (DC 8 plus your Strength modifier and Proficiency Bonus). On a failed save, a creature has the Frightened condition for 1 minute.',
          },
        ],
      },
    ],
  },
  {
    ...cls('barbarian-bz14', 'Barbarian', 12, ['Rage']),
    features: [
      { level: 1, name: 'Rage', text: 'In battle, you fight with primal ferocity.' },
      {
        level: 2,
        name: 'Reckless Attack',
        text: 'Doing so gives you advantage on melee weapon attack rolls using Strength during this turn, but attack rolls against you have advantage until your next turn.',
      },
    ],
    subclasses: [
      {
        id: 'berserker14',
        name: 'Path of the Berserker',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Frenzy',
            text: 'You can go into a frenzy when you rage. If you do so, for the duration of your rage you can make a single melee weapon attack as a bonus action on each of your turns after this one.',
          },
          {
            level: 10,
            name: 'Intimidating Presence',
            text: 'You can use your action to frighten someone with your menacing presence. When you do so, choose one creature that you can see within 30 feet of you. If the creature can see or hear you, it must succeed on a Wisdom saving throw (DC equal to 8 + your proficiency bonus + your Charisma modifier) or be frightened of you until the end of your next turn.',
          },
        ],
      },
    ],
  },
  {
    ...cls('ranger-h', 'Ranger', 10, []),
    subclasses: [
      {
        id: 'hunter',
        name: 'Hunter',
        source: 'builtin',
        features: [
          { level: 3, name: "Hunter's Prey", text: 'Colossus Slayer. ... Horde Breaker. ...' },
          { level: 7, name: 'Defensive Tactics', text: 'Escape the Horde. ... Multiattack Defense. When a creature hits you ...' },
          {
            level: 3,
            name: "Hunter's Lore",
            text: "While a creature is marked by your Hunter's Mark, you know whether that creature has any Immunities, Resistances, or Vulnerabilities.",
          },
          {
            level: 11,
            name: "Superior Hunter's Prey",
            text: "Once per turn when you deal damage to a creature marked by your Hunter's Mark, you can also deal that spell's extra damage to a different creature.",
          },
          {
            level: 15,
            name: "Superior Hunter's Defense",
            text: 'When you take damage, you can take a Reaction to give yourself Resistance to that damage and any other damage of the same type until the end of the current turn.',
          },
        ],
      },
      {
        id: 'hunter14',
        name: 'Hunter',
        source: 'builtin',
        features: [
          { level: 3, name: "Hunter's Prey", text: 'At 3rd level, you gain one of the following features of your choice.' },
          { level: 7, name: 'Defensive Tactics', text: 'At 7th level, you gain one of the following features of your choice.' },
          { level: 15, name: "Superior Hunter's Defense", text: 'At 15th level, you gain one of the following features of your choice.' },
        ],
      },
    ],
  },
  {
    ...cls('rogue-th', 'Rogue', 8, ['Sneak Attack']),
    subclasses: [
      {
        id: 'thief',
        name: 'Thief',
        source: 'builtin',
        features: [
          { level: 3, name: 'Fast Hands', text: 'As a Bonus Action, you can do one of the following ...' },
          { level: 17, name: 'Thief’s Reflexes', text: 'You can take two turns during the first round of any combat ...' },
        ],
      },
    ],
  },
  {
    ...cls('fighter-wm', 'Fighter', 10, []),
    features: [{ level: 1, name: 'Weapon Mastery', text: 'You can use the mastery properties of three kinds of Simple or Martial weapons of your choice.' }],
  },
];
const RACES: RaceDef[] = [
  { id: 'halforc', name: 'Félork', source: 'builtin', speed: 30, abilityBonus: {}, traits: [{ name: 'Relentless Endurance' }, { name: 'Savage Attacks' }] },
  { id: 'human24', name: 'Human', source: 'builtin', speed: 30, abilityBonus: {}, traits: [{ name: 'Resourceful' }] },
];
const ITEMS = [
  weapon('greatsword-t', 'Greatsword', '2d6 slashing', ['Heavy', 'Two-Handed']),
  weapon('dagger-t', 'Dagger', '1d4 piercing', ['Finesse', 'Light', 'Thrown']),
  weapon('club-t', 'Club', '1d4 bludgeoning', ['Light']),
  weapon('longbow-t', 'Longbow', '1d8 piercing', ['Ammunition', 'Heavy', 'Two-Handed']),
  weapon('glaive-t', 'Glaive', '1d10 slashing', ['Heavy', 'Reach', 'Two-Handed']),
  weapon('lxbow-t', 'Light Crossbow', '1d8 piercing', ['Ammunition', 'Loading', 'Two-Handed']),
  weapon('hxbow-t', 'Hand Crossbow', '1d6 piercing', ['Ammunition', 'Light', 'Loading']),
  { ...weapon('warhammer-t', 'Warhammer', '1d8 bludgeoning', ['Versatile (1d10)']), mastery: ['Push'] },
  { ...weapon('mace-t', 'Mace', '1d6 bludgeoning'), mastery: ['Sap'] },
  { ...weapon('sickle-t', 'Sickle', '1d4 slashing', ['Light']), mastery: ['Nick'] },
  { ...weapon('greataxe-t', 'Greataxe', '1d12 slashing', ['Heavy', 'Two-Handed']), mastery: ['Cleave'] },
  { ...weapon('shortsword-t', 'Shortsword', '1d6 piercing', ['Finesse', 'Light']), mastery: ['Vex'] },
  { ...weapon('slowclub-t', 'Greatclub', '1d8 bludgeoning', ['Two-Handed']), mastery: ['Slow'] },
];

/**
 * One hero of the class (level 5) next to an ogre (AC 11, 59 HP), and a mate token on the far side of the ogre. The dice are fixed: a d20 -> 11, a d6 -> 4, a d10 -> 6.
 * The hero is at (5,5), the ogre at (6,5), the mate at (7,5); combat has not started.
 */
function setup(
  classId: string,
  abilities: Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>> = {},
  equipment: string[] = [],
  level = 5,
  raceId = 'human',
) {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [OGRE], classes: CLASSES, items: ITEMS, races: RACES }));
  setAttackRng(() => 0.5);
  const room: Room = createRoom(`CF${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-lyra-${++seq}`);
  const q = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  const mate: Actor = { role: 'player', playerId: q.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    {
      name: 'Hős',
      classId,
      raceId,
      level,
      abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10, ...abilities },
      equipment: equipment.map((itemId) => ({ name: itemId, qty: 1, kind: 'item', equipped: true, itemId })),
    },
    catalogOf('dnd5e-wow'),
    { id: `cf${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => `e${++seq}`,
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  handleMessage(room, dm, {
    type: 'addToken',
    token: { name: 'Thrall', kind: 'pc', ownerId: q.id, hp: 30, maxHp: 40, ac: 14, speed: 30, ...offsetToAxial(7, 5) },
  });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre' });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const friend = room.battle.tokens.find((t) => t.name === 'Thrall')!;
  const ogre = room.battle.tokens.find((t) => t.monsterId === 'ogre')!;
  handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) });
  me.initiative = 15;
  friend.initiative = 10;
  ogre.initiative = 5;
  ogre.hp = ogre.maxHp = 59;
  return { room, player, mate, me, friend, ogre, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

type Ctx = ReturnType<typeof setup>;
const startOn = (room: Room, tokenId: string) => {
  handleMessage(room, dm, { type: 'startCombat' });
  while (room.battle.combat.turnTokenId !== tokenId) handleMessage(room, dm, { type: 'nextTurn' });
};
const use = (room: Room, actor: Actor, t: Token, key: string, extra: object = {}) =>
  handleMessage(room, actor, { type: 'rule', action: 'feature', payload: { id: t.id, key, ...extra } });
const shortRest = (room: Room, actor: Actor, t: Token, dice: number) =>
  handleMessage(room, actor, { type: 'rule', action: 'shortRest', payload: { id: t.id, dice } });
const log = (room: Room) => room.log.map((l) => l.text);
const slash = (id: string, to: string, extra: object = {}) => ({
  type: 'attack' as const,
  attackerId: id,
  targetId: to,
  custom: { name: 'Fejsze', bonus: 20, damage: '2d6+4', type: 'slashing', rangeFt: 5 },
  d20: [15],
  dmg: [[3, 3]],
  ...extra,
});
const swing = (w: Ctx, attackId: string, extra: object = {}) => ({
  type: 'attack' as const,
  attackerId: w.me.id,
  targetId: w.ogre.id,
  attackId,
  d20: [12],
  ...extra,
});
const failsWith = (fn: () => void, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof UserError && re.test(e.message));

test('Second Wind: a bonus action, 1d10 + level HP, once until a short rest; not when the HP are full', () => {
  const w = setup('fighter', { str: 16 });
  const { room, player, me, done } = w;
  try {
    failsWith(() => use(room, player, me, 'second-wind'), /tele van/);
    me.hp = 10;
    startOn(room, me.id);
    use(room, player, me, 'second-wind');
    assert.equal(me.hp, 10 + 6 + 5, 'd10 -> 6, plus the level 5');
    assert.equal(me.bonusUsed, true);
    assert.equal(me.featureUsed?.['second-wind'], 1);
    me.hp = 10;
    delete me.bonusUsed;
    failsWith(() => use(room, player, me, 'second-wind'), /nincs több használat/);
    handleMessage(room, dm, { type: 'endCombat' });
    shortRest(room, player, me, 0);
    assert.equal(me.featureUsed, undefined, 'a short rest gives it back');
    use(room, player, me, 'second-wind');
    assert.equal(me.hp, 21);
  } finally {
    done();
  }
});

test('a feature of the built-in Hungarian class and an English "(one use)" name are both known', () => {
  const w = setup('fighter-en');
  try {
    const f = buildView(w.room, w.player, new Set()).battle.tokens.find((t) => t.id === w.me.id)!.features!;
    assert.deepEqual(f.map((x) => x.key).sort(), ['action-surge', 'second-wind']);
    assert.equal(f.find((x) => x.key === 'action-surge')!.max, 1);
    // the other player sees the feature list as well (it is no secret), but cannot use it
    failsWith(() => use(w.room, w.mate, w.me, 'second-wind'), /nem a te karaktered/);
  } finally {
    w.done();
  }
});

test("in combat a feature needs the hero's own turn and a free bonus action; the DM bends that with a refund", () => {
  const w = setup('fighter', { str: 16 });
  const { room, player, me, friend, done } = w;
  try {
    me.hp = 10;
    startOn(room, friend.id);
    failsWith(() => use(room, player, me, 'second-wind'), /Nem a te köröd/);
    startOn(room, me.id);
    me.bonusUsed = true;
    failsWith(() => use(room, player, me, 'second-wind'), /bónusz cselekvésedet/);
    failsWith(() => use(room, dm, me, 'second-wind'), /bónusz cselekvésedet/); // in the hero's turn the DM is bound too (#36)
    handleMessage(room, dm, { type: 'turnAction', id: me.id, kind: 'refund', which: 'bonus' });
    use(room, dm, me, 'second-wind');
    assert.ok(me.hp > 10, 'the DM could');
    me.conditions.push('stunned');
    delete me.bonusUsed;
    failsWith(() => use(room, player, me, 'second-wind'), /nem cselekedhet/);
    failsWith(() => use(room, player, me, 'no-such-feature'), /nincs ilyen/);
    failsWith(() => use(room, player, me, 'sneak-attack'), /nincs ilyen/); // automatic features have no button
  } finally {
    done();
  }
});

test('Action Surge: gives the action back, only after the first one is spent, in combat', () => {
  const w = setup('fighter', { str: 16 });
  const { room, player, me, ogre, done } = w;
  try {
    failsWith(() => use(room, player, me, 'action-surge'), /csak harcban/);
    startOn(room, me.id);
    failsWith(() => use(room, player, me, 'action-surge'), /Előbb használd el/);
    handleMessage(room, player, { type: 'turnAction', id: me.id, kind: 'dodge' });
    assert.equal(me.actionUsed, true);
    use(room, player, me, 'action-surge');
    assert.equal(me.actionUsed, undefined, 'a new action');
    assert.equal(me.bonusUsed, undefined, 'it costs no bonus action');
    handleMessage(room, player, { type: 'turnAction', id: me.id, kind: 'dash' });
    failsWith(() => use(room, player, me, 'action-surge'), /nincs több használat/);
    assert.ok(ogre.hp > 0);
  } finally {
    done();
  }
});

test('Rage: +2 melee damage, half of the weapon damage taken, ends with the fight (or by hand), and comes back on a long rest', () => {
  const w = setup('barbarian', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    startOn(room, me.id);
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] })); // 7 + 3 (Str)
    assert.equal(ogre.hp, 59 - 10);
    delete me.actionUsed;
    delete me.attacksLeft;
    use(room, player, me, 'rage');
    assert.equal(me.raging, true);
    assert.equal(me.bonusUsed, true);
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 49 - 12, '+2 while raging');
    assert.ok(log(room).some((l) => l.includes('dühöng')));
    // the ogre hits the raging hero: 2d6+4 slashing = 10 -> 5
    const before = me.hp;
    handleMessage(room, dm, slash(ogre.id, me.id));
    assert.equal(before - me.hp, 5);
    assert.ok(log(room).some((l) => l.includes('a fizikai sebzés fele (10 → 5)')));
    // fire is not halved (a hand-typed fire attack)
    handleMessage(room, dm, slash(ogre.id, me.id, { custom: { name: 'Láng', bonus: 20, damage: '2d6+4', type: 'fire', rangeFt: 5 } }));
    assert.equal(before - me.hp, 5 + 10);
    // ending it by hand costs nothing and no use
    delete me.bonusUsed;
    use(room, player, me, 'rage');
    assert.equal(me.raging, undefined);
    assert.equal(me.bonusUsed, undefined);
    assert.equal(me.featureUsed?.rage, 1);
    use(room, player, me, 'rage');
    assert.equal(me.featureUsed?.rage, 2);
    handleMessage(room, dm, { type: 'endCombat' });
    assert.equal(me.raging, undefined, 'the fight is over, so is the rage');
    // two uses at level 5 are gone? a level 5 barbarian has 3
    assert.equal(
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)!
        .features!.find((f) => f.key === 'rage')!.left,
      1,
    );
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.featureUsed, undefined);
  } finally {
    done();
  }
});

test('Rage ends when the hero falls to 0 HP', () => {
  const w = setup('barbarian', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    startOn(room, me.id);
    use(room, player, me, 'rage');
    handleMessage(room, dm, slash(ogre.id, me.id, { custom: { name: 'Zúzás', bonus: 20, damage: '2d6+80', type: 'fire', rangeFt: 5 }, dmg: [[3, 3]] }));
    assert.equal(me.hp, 0);
    assert.equal(me.raging, undefined);
  } finally {
    done();
  }
});

test('Rage ends by itself at the end of a turn with no attack made and no damage taken since the last one', () => {
  const w = setup('barbarian', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const round = () => {
      handleMessage(room, dm, { type: 'nextTurn' }); // the hero's turn is over
      while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    };
    startOn(room, me.id);
    use(room, player, me, 'rage');
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    round();
    assert.equal(me.raging, true, 'it attacked: the rage goes on');
    // nothing this turn, but the ogre hit it since its last turn: kept
    handleMessage(room, dm, slash(ogre.id, me.id));
    round();
    assert.equal(me.raging, true, 'it took damage: the rage goes on');
    // neither: over
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(me.raging, undefined);
    assert.ok(log(room).some((l) => l.includes('dühe véget ér: ebben a körben nem támadott és nem sebződött')));
  } finally {
    done();
  }
});

test('Rage cannot start in heavy armor (a worn armor with no Dex bonus); medium armor is fine', () => {
  const w = setup('barbarian', { str: 16 }, ['greatsword-t']);
  const { room, player, me, done } = w;
  try {
    startOn(room, me.id);
    const sheet = getCharacterBook().get(me.characterId!)!;
    const wear = (dexCap: number | null) =>
      getCharacterBook().put({
        ...sheet,
        equipment: [...sheet.equipment, { id: 'a1', name: 'Páncél', qty: 1, kind: 'armor', equipped: true, ac: 16, dexCap }],
      });
    wear(0);
    failsWith(() => use(room, player, me, 'rage'), /nehéz páncélban nem dühönghet/);
    assert.equal(me.raging, undefined);
    assert.equal(me.bonusUsed, undefined, 'nothing spent');
    assert.equal(me.featureUsed?.rage, undefined);
    wear(2);
    use(room, player, me, 'rage');
    assert.equal(me.raging, true);
  } finally {
    done();
  }
});

test('Sneak Attack: +3d6 (level 5) with advantage or an ally next to the target, once a turn, with a finesse weapon', () => {
  const w = setup('rogue', { dex: 16 }, ['dagger-t']);
  const { room, player, me, friend, ogre, done } = w;
  try {
    startOn(room, me.id);
    // the mate stands 2 hexes from the ogre's other side: no help; no advantage: no sneak attack
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(9, 5) });
    handleMessage(room, player, swing(w, 'w0', { dmg: [[2]] }));
    assert.equal(ogre.hp, 59 - 5, 'a plain hit: 1d4 [2] + 3');
    // with advantage: +3d6 (each d6 -> 4 = 12)
    delete me.actionUsed;
    delete me.attacksLeft;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[2]], mode: 'adv', d20: [12, 5] }));
    assert.equal(ogre.hp, 54 - 5 - 12);
    assert.equal(me.sneakOn, `${room.battle.combat.round}:${me.id}`);
    assert.ok(log(room).some((l) => l.includes('Settenkedő támadás: +3d6')));
    // a second hit in the same turn gets nothing more
    delete me.actionUsed;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[2]], mode: 'adv', d20: [12, 5] }));
    assert.equal(ogre.hp, 37 - 5);
    // the next turn: an ally next to the target instead of advantage
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(7, 5) });
    for (let i = 0; i < 3; i++) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, me.id);
    delete me.actionUsed;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[2]] }));
    assert.equal(ogre.hp, 32 - 5 - 12, 'the ally is adjacent to the ogre');
  } finally {
    done();
  }
});

test('Sneak Attack: not with disadvantage, a miss spends nothing, a non-finesse weapon gets none', () => {
  const w = setup('rogue', { dex: 16, str: 16 }, ['dagger-t', 'greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    startOn(room, me.id);
    // a miss with advantage: nothing is spent
    handleMessage(room, player, swing(w, 'w0', { mode: 'adv', d20: [2, 3] }));
    assert.equal(ogre.hp, 59);
    assert.equal(me.sneakOn, undefined);
    // disadvantage + the adjacent ... no ally: no sneak, a plain hit
    delete me.actionUsed;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[2]], mode: 'adv', d20: [14, 9] }));
    assert.equal(ogre.hp, 59 - 5 - 12);
    // the greatsword (no finesse), even with advantage and a fresh turn
    me.sneakOn = undefined;
    delete me.sneakOn;
    delete me.actionUsed;
    ogre.hp = 59;
    handleMessage(room, player, swing(w, 'w2', { dmg: [[3, 4]], mode: 'adv', d20: [14, 9] }));
    assert.equal(ogre.hp, 59 - 10, '2d6 [7] + Str 3: no sneak dice');
  } finally {
    done();
  }
});

test('Cunning Action: Dash, Disengage or Hide as a bonus action; only for a hero who has it', () => {
  const rogue = setup('rogue', { dex: 16 });
  try {
    const { room, player, me } = rogue;
    startOn(room, me.id);
    handleMessage(room, player, { type: 'turnAction', id: me.id, kind: 'dash', bonus: true });
    assert.equal(me.bonusUsed, true);
    assert.equal(me.actionUsed, undefined, 'the action is still there');
    assert.equal(me.dashes, 1);
    failsWith(() => handleMessage(room, player, { type: 'turnAction', id: me.id, kind: 'disengage', bonus: true }), /bónusz cselekvésedet/);
    // a bonus Dodge is not a thing
    delete me.bonusUsed;
    handleMessage(room, player, { type: 'turnAction', id: me.id, kind: 'dodge', bonus: true });
    assert.equal(me.actionUsed, true, 'Dodge stays an action');
  } finally {
    rogue.done();
  }
  const fighter = setup('fighter');
  try {
    startOn(fighter.room, fighter.me.id);
    failsWith(() => handleMessage(fighter.room, fighter.player, { type: 'turnAction', id: fighter.me.id, kind: 'dash', bonus: true }), /Ravasz akció/);
  } finally {
    fighter.done();
  }
});

test('Lay on Hands: a pool of 5 x level, spent as it heals; touch only', () => {
  const w = setup('paladin', { cha: 14 });
  const { room, player, me, friend, done } = w;
  try {
    // the mate (30/40) is 2 hexes away: too far to touch
    failsWith(() => use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 5 }), /Érintésnyire/);
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(5, 6) });
    use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 6 });
    assert.equal(friend.hp, 36);
    assert.equal(me.featureUsed?.['lay-on-hands'], 6);
    // more than needed: only what heals is spent
    use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 100 });
    assert.equal(friend.hp, 40);
    assert.equal(me.featureUsed?.['lay-on-hands'], 10);
    failsWith(() => use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 5 }), /tele van/);
    // the hero itself (no target): full HP, nothing to heal
    failsWith(() => use(room, player, me, 'lay-on-hands', { amount: 3 }), /tele van/);
    // a downed ally gets up
    friend.hp = 0;
    friend.conditions.push('unconscious');
    friend.deathSaves = { successes: 1, failures: 1 };
    use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 3 });
    assert.equal(friend.hp, 3);
    assert.equal(friend.conditions.includes('unconscious'), false);
    assert.equal(friend.deathSaves, undefined);
    assert.equal(me.featureUsed?.['lay-on-hands'], 13);
    // the pool is 25: 12 are left; 100 is capped by what is left
    friend.hp = 1;
    use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 100 });
    assert.equal(friend.hp, 13);
    assert.equal(me.featureUsed?.['lay-on-hands'], 25);
    failsWith(() => use(room, player, me, 'lay-on-hands', { targetId: friend.id, amount: 1 }), /nincs több használat/);
  } finally {
    done();
  }
});

test('Bardic Inspiration: an ally gets a die that turns a close miss into a hit (and is kept when it would not help)', () => {
  const w = setup('bard', { cha: 16 });
  const { room, player, me, friend, ogre, done } = w;
  try {
    startOn(room, me.id);
    failsWith(() => use(room, player, me, 'bardic-inspiration', { targetId: me.id }), /Magadat/);
    failsWith(() => use(room, player, me, 'bardic-inspiration', { targetId: ogre.id }), /Szövetségest/);
    use(room, player, me, 'bardic-inspiration', { targetId: friend.id });
    assert.equal(friend.inspiration, 8, 'a d8 at level 5');
    assert.equal(me.bonusUsed, true);
    assert.equal(me.featureUsed?.['bardic-inspiration'], 1);
    // the mate's attack: 4 + 5 = 9 < AC 11; the d8 (-> 5) makes 14: a hit. A d20 of 1 is no hit whatever the die.
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(6, 6) });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: friend.id,
      targetId: ogre.id,
      custom: { name: 'Kard', bonus: 5, damage: '1d8+3', rangeFt: 5 },
      d20: [1],
      dmg: [[4]],
    });
    assert.equal(friend.inspiration, 8, 'a natural 1 misses anyway: the die is kept');
    handleMessage(room, dm, { type: 'turnAction', id: friend.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: friend.id,
      targetId: ogre.id,
      custom: { name: 'Kard', bonus: 5, damage: '1d8+3', rangeFt: 5 },
      d20: [4],
      dmg: [[4]],
      reaction: true,
    });
    assert.equal(friend.inspiration, undefined, 'used');
    assert.equal(ogre.hp, 59 - 7);
    assert.ok(log(room).some((l) => l.includes('inspirációs kockája: +5')));
  } finally {
    done();
  }
});

test('Bardic Inspiration: a die that cannot turn the miss around is kept; the die goes away with the fight', () => {
  const w = setup('bard', { cha: 16 });
  const { room, player, me, friend, ogre, done } = w;
  try {
    startOn(room, me.id);
    use(room, player, me, 'bardic-inspiration', { targetId: friend.id });
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(6, 6) });
    handleMessage(room, dm, { type: 'nextTurn' });
    // 2 + 5 = 7, the die gives 5: 12 would hit; a bonus of -3 makes it 2 + 5 - 3 ... use d20 [2], bonus 0: 2 + 5 = 7 < 11
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: friend.id,
      targetId: ogre.id,
      custom: { name: 'Kard', bonus: 0, damage: '1d8+3', rangeFt: 5 },
      d20: [2],
      dmg: [[4]],
    });
    assert.equal(friend.inspiration, 8, '2 + 0 + 5 = 7 is not enough');
    assert.equal(ogre.hp, 59);
    handleMessage(room, dm, { type: 'endCombat' });
    assert.equal(friend.inspiration, undefined);
  } finally {
    done();
  }
});

test('Arcane Recovery: back out of combat, within half the level in slot levels, none of 6th level or more', () => {
  const w = setup('wizard', { int: 16 });
  const { room, player, me, done } = w;
  try {
    failsWith(() => use(room, player, me, 'arcane-recovery'), /Nincs elhasznált/);
    me.slotsUsed = [4, 3, 2, 0, 0, 0, 0, 0, 0]; // everything of a level 5 wizard (4/3/2)
    startOn(room, me.id);
    failsWith(() => use(room, player, me, 'arcane-recovery'), /harcon kívül/);
    handleMessage(room, dm, { type: 'endCombat' });
    use(room, player, me, 'arcane-recovery');
    // budget 3: one 3rd level slot comes back (highest first)
    assert.deepEqual(me.slotsUsed?.slice(0, 3), [4, 3, 1]);
    assert.equal(me.featureUsed?.['arcane-recovery'], 1);
    failsWith(() => use(room, player, me, 'arcane-recovery'), /nincs több használat/);
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.slotsUsed, undefined);
    assert.equal(me.featureUsed, undefined);
  } finally {
    done();
  }
});

test('short rest: hit dice heal (a die + Con each) and are spent; a long rest gives half of them back; a pact caster gets the slots back', () => {
  const w = setup('fighter', { con: 14 });
  const { room, player, me, done } = w;
  try {
    const view = () => buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    assert.deepEqual(view().hitDice, { die: 10, left: 5, max: 5 });
    me.hp = 1;
    shortRest(room, player, me, 2);
    assert.equal(me.hp, 1 + 2 * (6 + 2), 'd10 -> 6, plus the Con +2, two dice');
    assert.equal(me.hitDiceUsed, 2);
    failsWith(() => shortRest(room, player, me, 4), /Csak 3 életerő-kockád/);
    // it stops at full HP: the unused dice are not spent
    me.hp = me.maxHp - 3;
    shortRest(room, player, me, 3);
    assert.equal(me.hp, me.maxHp);
    assert.equal(me.hitDiceUsed, 3);
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.hitDiceUsed, 1, 'half of the 5 dice: 2 are back');
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.hitDiceUsed, undefined);
    // in combat only the DM
    startOn(room, me.id);
    failsWith(() => shortRest(room, player, me, 1), /Harc közben/);
    handleMessage(room, dm, { type: 'endCombat' });
    // at 0 HP nobody rests
    me.hp = 0;
    failsWith(() => shortRest(room, player, me, 1), /eszméletlen/);
  } finally {
    done();
  }
  const lock = setup('warlock', { cha: 16 });
  try {
    lock.me.slotsUsed = [0, 2, 0, 0, 0, 0, 0, 0, 0];
    shortRest(lock.room, lock.player, lock.me, 0);
    assert.equal(lock.me.slotsUsed, undefined);
  } finally {
    lock.done();
  }
});

test('junk payloads of the feature actions are refused, not crashes', () => {
  const w = setup('fighter');
  const { room, player, me, done } = w;
  try {
    for (const action of ['feature', 'shortRest']) {
      for (const junk of [null, undefined, 5, 'x', [], {}, { id: [] }, { id: 7 }, { id: me.id, key: {} }, { id: me.id, dice: 'many' }]) {
        try {
          handleMessage(room, player, { type: 'rule', action, payload: junk });
          if (action === 'shortRest' && junk && typeof junk === 'object' && (junk as { id?: unknown }).id === me.id) continue; // a valid rest of zero dice
          assert.fail(`${action} ${JSON.stringify(junk)} should have been refused`);
        } catch (e) {
          assert.ok(e instanceof UserError, `${action} ${JSON.stringify(junk)}: ${String(e)}`);
        }
      }
    }
    // the others' tokens are not yours
    const other = room.battle.tokens.find((t) => t.name === 'Thrall')!;
    failsWith(() => use(room, player, other, 'second-wind'), /nem a te karaktered/);
    // a monster has no sheet
    const ogre = room.battle.tokens.find((t) => t.monsterId === 'ogre')!;
    failsWith(() => use(room, dm, ogre, 'second-wind'), /karakterlap/);
  } finally {
    done();
  }
});

test('Ki: Flurry of Blows gives two unarmed strikes without the action; Martial Arts is a die and the better of Str / Dex', () => {
  const w = setup('monk', { dex: 16 });
  const { room, player, me, ogre, done } = w;
  try {
    const view = () => buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    assert.deepEqual(
      view()
        .features!.map((f) => f.key)
        .sort(),
      ['flurry-of-blows', 'patient-defense', 'step-dash', 'step-disengage'],
    );
    assert.equal(view().features![0].max, 5, 'the ki points are the level');
    failsWith(() => use(room, player, me, 'flurry-of-blows'), /csak harcban/);
    startOn(room, me.id);
    use(room, player, me, 'flurry-of-blows');
    assert.equal(me.flurry, 2);
    assert.equal(me.bonusUsed, true);
    assert.equal(me.featureUsed?.ki, 1);
    // 1d6 (level 5) + Dex 3 = 4 + 3; the d20 12 + 3 + 3 = 18 hits
    handleMessage(room, player, swing(w, 'unarmed', { dmg: [[4]] }));
    handleMessage(room, player, swing(w, 'unarmed', { dmg: [[4]] }));
    assert.equal(ogre.hp, 59 - 14);
    assert.equal(me.actionUsed, undefined, 'the strikes cost no action');
    assert.equal(me.flurry, undefined);
    handleMessage(room, player, swing(w, 'unarmed', { dmg: [[4]] }));
    assert.equal(me.actionUsed, true, 'the third one is the Attack action');
    handleMessage(room, player, swing(w, 'unarmed', { dmg: [[4]] })); // Extra Attack at level 5
    failsWith(() => handleMessage(room, player, swing(w, 'unarmed', { dmg: [[4]] })), /akciód már elhasználtad/);
  } finally {
    done();
  }
});

test('Ki: Patient Defense and Step of the Wind take a bonus action and a point of the same pool; a short rest gives the points back', () => {
  const w = setup('monk', { dex: 16 });
  const { room, player, me, done } = w;
  try {
    startOn(room, me.id);
    use(room, player, me, 'patient-defense');
    assert.equal(me.dodging, true);
    failsWith(() => use(room, player, me, 'step-dash'), /bónusz cselekvésedet/);
    delete me.bonusUsed;
    use(room, player, me, 'step-dash');
    assert.equal(me.dashes, 1);
    delete me.bonusUsed;
    use(room, player, me, 'step-disengage');
    assert.equal(me.disengaged, true);
    assert.equal(me.featureUsed?.ki, 3, 'one pool for the three');
    for (let i = 0; i < 2; i++) {
      delete me.bonusUsed;
      use(room, player, me, 'step-dash');
    }
    delete me.bonusUsed;
    failsWith(() => use(room, player, me, 'patient-defense'), /nincs több használat/);
    handleMessage(room, dm, { type: 'endCombat' });
    shortRest(room, player, me, 0);
    assert.equal(me.featureUsed, undefined, 'a short rest: the ki points are back');
  } finally {
    done();
  }
});

test('Divine Smite: a slot on a melee weapon hit adds radiant dice and is spent only on a hit; it needs a slot, the feature and a melee weapon', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500; // it has to survive all of this
    startOn(room, me.id);
    // a level 5 paladin has 4 first level and 2 second level slots. A 2nd level slot: 3d8 (each d8 -> 5 = 15)
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smite: 2 }));
    assert.equal(ogre.hp, 500 - 10 - 15);
    assert.deepEqual(me.slotsUsed?.slice(0, 2), [0, 1]);
    assert.ok(log(room).some((l) => l.includes('Isteni sújtás (2. szintű hely): +3d8')));
    // a miss spends nothing
    delete me.actionUsed;
    delete me.attacksLeft;
    handleMessage(room, player, swing(w, 'w0', { smite: 2, d20: [2] }));
    assert.deepEqual(me.slotsUsed?.slice(0, 2), [0, 1], 'a miss: the slot is not spent');
    // the second 2nd level slot goes, then none is left
    delete me.actionUsed;
    delete me.attacksLeft;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smite: 2 }));
    delete me.actionUsed;
    delete me.attacksLeft;
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { smite: 2 })), /Nincs szabad 2\. szintű/);
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { smite: 3 })), /Nincs szabad 3\. szintű/);
    assert.equal(me.actionUsed, undefined, 'a refused attack spends no action');
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smite: 1 }));
    assert.deepEqual(me.slotsUsed?.slice(0, 2), [1, 2]);
    // unarmed is no weapon
    delete me.actionUsed;
    delete me.attacksLeft;
    failsWith(() => handleMessage(room, player, swing(w, 'unarmed', { smite: 1 })), /fegyveres/);
  } finally {
    done();
  }
  const fighter = setup('fighter', { str: 16 }, ['greatsword-t']);
  try {
    startOn(fighter.room, fighter.me.id);
    failsWith(() => handleMessage(fighter.room, fighter.player, swing(fighter, 'w0', { smite: 1 })), /nincs Isteni sújtásod/);
  } finally {
    fighter.done();
  }
});

test('Uncanny Dodge: the player is asked first; yes: the reaction halves the hit; no reaction left, or out of combat: no question', () => {
  const w = setup('dodger');
  const { room, player, mate, me, ogre, done } = w;
  try {
    const answer = (who: Actor, use: boolean) =>
      handleMessage(room, who, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use } });
    // the ogre swings again and again in its turn: the DM gives its action back each time (#36)
    const hit = () => {
      if (room.battle.combat.active) handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
      handleMessage(room, dm, slash(ogre.id, me.id));
    };
    // out of combat: nothing happens
    const before = me.hp;
    handleMessage(room, dm, slash(ogre.id, me.id));
    assert.equal(before - me.hp, 10);
    assert.equal(me.asks, undefined);
    me.hp = me.maxHp;
    startOn(room, ogre.id);
    // the hit waits for the player's answer
    hit();
    assert.equal(me.hp, me.maxHp);
    assert.deepEqual(
      (me as Token).asks?.map((a) => [a.kind, a.text]),
      [['dodge', `${ogre.name} találata: 10 sebzés`]],
    );
    assert.equal(buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!.asks?.length, 1, 'the player sees it');
    assert.throws(() => answer(mate, true), /nem a te karaktered/);
    // a second hit meanwhile: no second question, the full damage
    hit();
    assert.equal(me.maxHp - me.hp, 10);
    answer(player, true);
    assert.equal(me.maxHp - me.hp, 15, '10 -> 5');
    assert.equal(me.reactionUsed, true);
    assert.equal(me.asks, undefined);
    assert.ok(log(room).some((l) => l.includes('Rendkívüli kitérése (reakció): a sebzés fele (10 → 5)')));
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: 'x', use: true } }), /már nem kell/);
    // no reaction left: no question, the full 10
    hit();
    assert.equal(me.maxHp - me.hp, 25);
    // the next round: asked again; no: the full damage, the reaction stays
    delete me.reactionUsed;
    hit();
    answer(player, false);
    assert.equal(me.maxHp - me.hp, 35);
    assert.equal(me.reactionUsed, undefined);
    // the end of the combat answers no
    me.hp = me.maxHp;
    hit();
    handleMessage(room, dm, { type: 'endCombat' });
    assert.equal(me.maxHp - me.hp, 10);
    assert.equal(me.asks, undefined);
  } finally {
    done();
  }
});

test('Relentless Endurance: one HP instead of falling, once; massive damage and a DM edit are not covered', () => {
  const w = setup('fighter', { con: 14 }, [], 5, 'halforc');
  const { room, me, ogre, done } = w;
  try {
    me.hp = 5;
    handleMessage(room, dm, slash(ogre.id, me.id)); // 10 damage
    assert.equal(me.hp, 1);
    assert.equal(me.conditions.includes('unconscious'), false);
    assert.equal(me.featureUsed?.['relentless-endurance'], 1);
    assert.ok(log(room).some((l) => l.includes('Kitartása')));
    handleMessage(room, dm, slash(ogre.id, me.id));
    assert.equal(me.hp, 0);
    assert.equal(me.conditions.includes('unconscious'), true, 'the second time it falls');
    // after a long rest the feature is back; massive damage kills at once, the feature or not
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    handleMessage(room, dm, slash(ogre.id, me.id, { custom: { name: 'Zúzás', bonus: 20, damage: '2d6+90', type: 'bludgeoning', rangeFt: 5 } }));
    assert.equal(me.dead, true);
  } finally {
    done();
  }
  const edit = setup('fighter', { con: 14 }, [], 5, 'halforc');
  try {
    handleMessage(edit.room, dm, { type: 'updateToken', id: edit.me.id, patch: { hp: 0 } });
    assert.equal(edit.me.hp, 0, 'the DM set it to 0 by hand');
    assert.equal(edit.me.conditions.includes('unconscious'), true);
  } finally {
    edit.done();
  }
});

test('Savage Attacks: a melee weapon critical hit rolls one more weapon die', () => {
  const w = setup('barbarian', { str: 16 }, ['greatsword-t'], 5, 'halforc');
  const { room, player, me, ogre, done } = w;
  try {
    startOn(room, me.id);
    // 2d6 [3, 4] + 3, doubled dice on a critical hit (each d6 -> 4: 8), and the half-orc's extra 2d6 (8)
    handleMessage(room, player, swing(w, 'w0', { d20: [20], dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 59 - (7 + 8 + 3 + 8));
    assert.ok(log(room).some((l) => l.includes('Vad támadás')));
  } finally {
    done();
  }
  const human = setup('barbarian', { str: 16 }, ['greatsword-t']);
  try {
    startOn(human.room, human.me.id);
    handleMessage(human.room, human.player, swing(human, 'w0', { d20: [20], dmg: [[3, 4]] }));
    assert.equal(human.ogre.hp, 59 - (7 + 8 + 3), 'a human gets no extra die');
  } finally {
    human.done();
  }
});

const mastered = (id: string, mastery: string): ItemDef => ({ ...weapon(id, id, '1d8 slashing'), mastery: [mastery] });
CLASSES.push(cls('master', 'Mester', 10, ['Weapon Mastery']));
ITEMS.push(mastered('vexblade', 'Vex'), mastered('sapblade', 'Sap'), mastered('grazeblade', 'Graze'), mastered('topplestaff', 'Topple'));

test('weapon mastery: Vex gives the next attack advantage, Sap the target disadvantage, both used up by that attack', () => {
  const w = setup('master', { str: 16 }, ['vexblade', 'sapblade']);
  const { room, ogre, me, done } = w;
  try {
    handleMessage(room, dm, swing(w, 'w0'));
    assert.equal(me.vexes, ogre.id);
    handleMessage(room, dm, { ...swing(w, 'w1'), d20: [12, 5] }); // advantage: two d20
    assert.equal(me.vexes, undefined);
    assert.equal(ogre.sapped, true);
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: ogre.id,
      targetId: me.id,
      custom: { name: 'Bunkó', bonus: 5, damage: '1d4', type: 'bludgeoning', rangeFt: 5 },
      d20: [12, 5],
    });
    assert.equal(ogre.sapped, undefined);
  } finally {
    done();
  }
});

test('weapon mastery: Graze hurts on a miss with the ability modifier, Topple knocks down on a failed save; without Weapon Mastery nothing', () => {
  const w = setup('master', { str: 16 }, ['grazeblade', 'topplestaff']);
  try {
    handleMessage(w.room, dm, { ...swing(w, 'w0'), d20: [1] });
    assert.equal(w.ogre.hp, 59 - 3, 'a miss still deals the Strength modifier');
    setAttackRng(() => 0.2); // the save: a 5
    handleMessage(w.room, dm, swing(w, 'w1'));
    assert.ok(w.ogre.conditions.includes('prone'), 'd20 5 + 3 is under the DC 14');
  } finally {
    w.done();
  }
  const plain = setup('fighter', { str: 16 }, ['grazeblade']);
  try {
    handleMessage(plain.room, dm, { ...swing(plain, 'w0'), d20: [1] });
    assert.equal(plain.ogre.hp, 59);
  } finally {
    plain.done();
  }
});

test('money: the DM gives and takes, a player passes their own to another hero or pays, never more than they have; a find is shared', () => {
  const w = setup('fighter');
  const { room, player, mate, me, done } = w;
  try {
    const id = me.characterId!;
    const coins = () => getCharacterBook().get(id)!.coins;
    handleMessage(room, dm, { type: 'money', to: id, coins: { gp: 10 } });
    assert.deepEqual(coins(), { gp: 10 });
    failsWith(() => handleMessage(room, player, { type: 'money', to: id, coins: { gp: 5 } }), /saját/);
    failsWith(() => handleMessage(room, mate, { type: 'money', from: id, coins: { gp: 5 } }), /saját/);
    handleMessage(room, player, { type: 'money', from: id, coins: { sp: 5 } });
    assert.deepEqual(coins(), { gp: 9, sp: 5 }, 'change is made');
    failsWith(() => handleMessage(room, player, { type: 'money', from: id, coins: { pp: 2 } }), /nincs ennyi/);
    room.adventure.scenes.push({
      ...emptyScene('s1'),
      loot: [{ id: 'l1', name: 'Pénz', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null, coins: { gp: 3 } }],
    });
    handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: 'party' });
    assert.deepEqual(coins(), { gp: 12, sp: 5 });
    assert.ok(log(room).some((l) => /szétosztotta/.test(l)));
    failsWith(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: 'party' }), /már odaadtad/);
  } finally {
    done();
  }
});

test('history: who changed money, XP and ability scores is kept on the hero; what a client sends as history is ignored', () => {
  const w = setup('fighter');
  const { room, me, done } = w;
  try {
    const id = me.characterId!;
    const get = () => getCharacterBook().get(id)!;
    handleMessage(room, dm, { type: 'money', to: id, coins: { gp: 10 } });
    handleMessage(room, dm, { type: 'saveCharacter', character: { ...get(), xp: get().xp + 100, history: [] } });
    const lines = get().history!.map(historyLine);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^DM, \+10 gp, \d{4}\.\d\d\.\d\d\. \d\d\.\d\d$/);
    assert.match(lines[1], /^DM, \+100 xp, /);
  } finally {
    done();
  }
});

test('reward: only the DM, XP and money to the heroes in one message, nothing given when a row is bad', () => {
  const w = setup('fighter');
  const { room, player, me, done } = w;
  try {
    const id = me.characterId!;
    const get = () => getCharacterBook().get(id)!;
    const xp = get().xp;
    const rewards = [{ characterId: id, xp: 300, coins: { gp: 4 } }];
    failsWith(() => handleMessage(room, player, { type: 'reward', rewards }), /DM/);
    failsWith(() => handleMessage(room, dm, { type: 'reward', rewards: [...rewards, { characterId: 'nobody', xp: 1 }] }), /Nincs ilyen/);
    assert.equal(get().xp, xp);
    handleMessage(room, dm, { type: 'reward', rewards });
    assert.equal(get().xp, xp + 300);
    assert.deepEqual(get().coins, { gp: 4 });
    assert.equal(get().history!.length, 2);
  } finally {
    done();
  }
});

test('chests: hidden until found, money shared on opening, items rolled for with need over greed', () => {
  const w = setup('fighter');
  const { room, player, mate, me, done } = w;
  try {
    const sheet = { ...getCharacterBook().get(me.characterId!)!, id: 'mate-hero', name: 'Társ', ownerId: mate.playerId!, equipment: [] };
    getCharacterBook().put(sheet);
    handleMessage(room, mate, { type: 'attachCharacter', characterId: sheet.id });
    const ids = Object.values(room.attached).flat();
    const [first, second] = ids;
    const owner = (id: string) => (id === me.characterId ? player : mate);
    handleMessage(room, dm, {
      type: 'saveChest',
      chest: { q: 1, r: 1, coins: { gp: 10 }, items: [{ id: 'i1', name: 'Gyűrű', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null }] },
    });
    const id = room.battle.chests![0].id;
    failsWith(() => handleMessage(room, player, { type: 'openChest', id }), /DM/);
    assert.deepEqual(buildView(room, player, new Set()).battle.chests, []);
    handleMessage(room, dm, { type: 'revealChest', id, revealed: true });
    assert.equal(buildView(room, player, new Set()).battle.chests[0].coins, undefined, 'a player does not see what is inside');
    handleMessage(room, dm, { type: 'openChest', id });
    const coins = ids.map((c) => coinValue(getCharacterBook().get(c)!.coins));
    assert.deepEqual(
      coins,
      ids.map(() => Math.floor(1000 / ids.length)),
    );
    const roll = room.lootRolls![0];
    let n = 90;
    setLootRng(() => n--);
    // the first greeds with the higher roll, the second needs
    handleMessage(room, dm, { type: 'lootChoice', rollId: roll.id, characterId: first, choice: 'greed' });
    handleMessage(room, owner(second), { type: 'lootChoice', rollId: roll.id, characterId: second, choice: 'need' });
    assert.deepEqual(room.lootRolls, []);
    const has = (c: string) =>
      getCharacterBook()
        .get(c)!
        .equipment.some((e) => e.name === 'Gyűrű');
    assert.equal(has(second), true, 'need beats greed');
    assert.equal(has(first), false);
  } finally {
    setLootRng(null);
    done();
  }
});

test('shop: buying takes the coins and gives the item; a sale waits for the DM; a closed shop is hidden', () => {
  const w = setup('fighter');
  const { room, player, mate, me, done } = w;
  try {
    setCatalog(mergeCatalogs(getCatalog(), { items: [{ ...weapon('rope-t', 'Rope', '', []), valueCp: 200 }] }));
    const id = me.characterId!;
    const hero = () => getCharacterBook().get(id)!;
    handleMessage(room, dm, { type: 'money', to: id, coins: { gp: 5 } });
    failsWith(() => handleMessage(room, player, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 1 }), /zárva/);
    failsWith(() => handleMessage(room, player, { type: 'saveShop', shop: { ...emptyShop(), open: true } }), /DM/);
    handleMessage(room, dm, { type: 'saveShop', shop: { ...emptyShop(), open: true, buyPct: 150, sellPct: 40 } });
    failsWith(() => handleMessage(room, mate, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 1 }), /nem a te/);
    failsWith(() => handleMessage(room, player, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 2 }), /nincs ennyi/);
    handleMessage(room, player, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 1 });
    assert.deepEqual(hero().coins, { gp: 2 });
    const rope = hero().equipment.find((e) => e.name === 'Rope')!;
    handleMessage(room, player, { type: 'sell', characterId: id, equipmentId: rope.id, qty: 1 });
    failsWith(() => handleMessage(room, player, { type: 'sell', characterId: id, equipmentId: rope.id, qty: 1 }), /nincs belőle/);
    const saleId = room.shop!.sales[0].id;
    failsWith(() => handleMessage(room, player, { type: 'sellDecision', saleId, accept: true }), /DM/);
    handleMessage(room, dm, { type: 'sellDecision', saleId, accept: true });
    assert.deepEqual(hero().coins, { gp: 2, sp: 8 });
    assert.equal(
      hero().equipment.some((e) => e.name === 'Rope'),
      false,
    );
    assert.ok(hero().history?.length);
    handleMessage(room, dm, { type: 'saveShop', shop: { ...room.shop!, open: false } });
    assert.equal(buildView(room, player, new Set()).shop, null);
  } finally {
    done();
  }
});

test('a sheet saved from an old copy does not undo what happened meanwhile: a sold item stays sold, a bought one stays', () => {
  const w = setup('fighter');
  const { room, player, me, done } = w;
  try {
    setCatalog(mergeCatalogs(getCatalog(), { items: [{ ...weapon('rope-t', 'Rope', '', []), valueCp: 200 }] }));
    const id = me.characterId!;
    const hero = () => structuredClone(getCharacterBook().get(id)!);
    handleMessage(room, dm, { type: 'money', to: id, coins: { gp: 10 } });
    handleMessage(room, dm, { type: 'saveShop', shop: { ...emptyShop(), open: true, sellPct: 50 } });
    handleMessage(room, player, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 1 });
    const base = hero(); // the sheet as the player opened it
    const draft = { ...hero(), notes: 'új jegyzet' };
    handleMessage(room, player, { type: 'sell', characterId: id, equipmentId: base.equipment[0].id, qty: 1 });
    handleMessage(room, dm, { type: 'sellDecision', saleId: room.shop!.sales[0].id, accept: true });
    handleMessage(room, player, { type: 'saveCharacter', character: draft, base });
    assert.equal(hero().notes, 'új jegyzet');
    assert.deepEqual(hero().equipment, [], 'the sold rope does not come back');
    assert.deepEqual(hero().coins, { gp: 9 }, 'the price of the sale stays');
    // bought meanwhile, and a piece added on the sheet: both are there
    const before = hero();
    handleMessage(room, player, { type: 'buy', characterId: id, itemId: 'rope-t', qty: 1 });
    const own = { id: 'own', name: 'Kő', qty: 1, kind: 'item' as const, equipped: false, ac: 0, dexCap: null };
    handleMessage(room, player, { type: 'saveCharacter', character: { ...before, equipment: [own] }, base: before });
    assert.deepEqual(
      hero()
        .equipment.map((e) => e.name)
        .sort(),
      ['Kő', 'Rope'],
    );
    assert.deepEqual(hero().coins, { gp: 7 });
  } finally {
    done();
  }
});

test('progress lock: a player cannot type over XP, level or a chosen subclass; the DM can', () => {
  const w = setup('fighter');
  const { room, player, me, done } = w;
  try {
    const id = me.characterId!;
    const get = () => structuredClone(getCharacterBook().get(id)!);
    const save = (who: Actor, patch: object) => handleMessage(room, who, { type: 'saveCharacter', character: { ...get(), ...patch } });
    save(player, { level: 12, xp: 999999 });
    assert.deepEqual([get().level, get().xp], [5, 0]);
    save(player, { level: 1 });
    assert.equal(get().level, 5, 'no way down either');
    save(dm, { xp: 14000 }); // level 6 is earned
    save(player, { level: 9 });
    assert.equal(get().level, 6, 'only as far as the XP goes');
    save(dm, { level: 3 });
    assert.equal(get().level, 3);
    const cls = (extra: object): Character => ({ ...get(), ...extra });
    const catalog = catalogOf('dnd5e-wow');
    const chosen = cls({ subclassId: 'a' });
    const swapped = lockProgress(chosen, cls({ classId: 'monk', subclassId: 'b' }), catalog);
    assert.deepEqual([swapped.classId, swapped.subclassId], ['fighter', 'a']);
    assert.equal(lockProgress(get(), cls({ subclassId: 'early' }), catalog).subclassId, undefined, 'not due');
  } finally {
    done();
  }
});

test('Lucky: luck points from the feat (2024: the proficiency bonus, 2014: three), spent at any time, back with a long rest', () => {
  const w = setup('fighter', {}, [], 5);
  const { room, player, me, done } = w;
  try {
    const feat = (id: string, text: string) => ({ id, name: 'Lucky', source: 'builtin', category: 'origin', text });
    setCatalog(
      mergeCatalogs(getCatalog(), {
        feats: [feat('lucky-24', 'You have a number of Luck Points equal to your Proficiency Bonus.'), feat('lucky-14', 'You have 3 luck points.')],
      } as never),
    );
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, backgroundId: undefined, feats: ['lucky-24'] });
    use(room, player, me, 'lucky');
    use(room, player, me, 'lucky');
    use(room, player, me, 'lucky');
    failsWith(() => use(room, player, me, 'lucky'), /nincs több használat/);
    assert.ok(log(room).some((l) => l.includes('szerencsepontot használ') && l.includes('0 maradt')));
    handleMessage(room, player, { type: 'longRest', id: me.id });
    use(room, player, me, 'lucky');
    // the 2014 feat: three points, whatever the level
    book.put({ ...book.get(me.characterId!)!, backgroundId: undefined, level: 9, feats: ['lucky-14'] });
    for (let i = 0; i < 3; i++) use(room, player, me, 'lucky-2014');
    failsWith(() => use(room, player, me, 'lucky-2014'), /nincs több használat/);
    failsWith(() => use(room, player, me, 'lucky'), /nincs ilyen/);
  } finally {
    done();
  }
});

test('Heroic Inspiration: the DM gives it, its holder spends it or hands it to a companion; a 2024 Human gets a Resourceful point of its own with a long rest', () => {
  const w = setup('fighter', {}, [], 5);
  const { room, player, mate, me, friend, done } = w;
  const heroic = (actor: Actor, t: Token, op: string, targetId?: string) =>
    handleMessage(room, actor, { type: 'rule', action: 'heroic', payload: { id: t.id, op, targetId } });
  try {
    failsWith(() => heroic(player, me, 'grant'), /a DM ad/);
    failsWith(() => heroic(player, me, 'use'), /nem rendelkezik/);
    heroic(dm, me, 'grant');
    assert.equal(me.heroicInspiration, true);
    failsWith(() => heroic(mate, me, 'use'), /nem a te karaktered/);
    heroic(player, me, 'give', friend.id);
    assert.equal(me.heroicInspiration, undefined);
    assert.equal(friend.heroicInspiration, true);
    heroic(dm, me, 'grant');
    failsWith(() => heroic(player, me, 'give', friend.id), /már rendelkezik/);
    heroic(player, me, 'use');
    assert.equal(me.heroicInspiration, undefined);
    assert.ok(log(room).some((l) => l.includes('felhasználta a hősi ihletét')));
    // a long rest: nothing for a hero without Resourceful
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.equal(me.heroicInspiration, undefined);
  } finally {
    done();
  }
  const human = setup('fighter', {}, [], 5, 'human24');
  const kinded = (actor: Actor, t: Token, op: string, targetId?: string) =>
    handleMessage(human.room, actor, { type: 'rule', action: 'heroic', payload: { id: t.id, kind: 'resourceful', op, targetId } });
  try {
    handleMessage(human.room, dm, { type: 'rule', action: 'heroic', payload: { id: human.me.id, op: 'grant' } });
    handleMessage(human.room, human.player, { type: 'longRest', id: human.me.id });
    assert.equal(human.me.resourceful, true, 'the Resourceful point');
    assert.equal(human.me.heroicInspiration, true, "the DM's stays: one of each");
    kinded(human.player, human.me, 'give', human.friend.id);
    assert.equal(human.me.resourceful, undefined);
    assert.equal(human.friend.resourceful, true, 'handed on like the other');
    assert.equal(human.me.heroicInspiration, true);
    handleMessage(human.room, human.player, { type: 'longRest', id: human.me.id });
    failsWith(() => kinded(human.player, human.me, 'give', human.friend.id), /már rendelkezik Resourceful-ponttal/);
    kinded(human.player, human.me, 'use');
    assert.equal(human.me.resourceful, undefined);
    assert.ok(log(human.room).some((l) => l.includes('felhasználta a Resourceful-pontját')));
  } finally {
    human.done();
  }
});

test("Health Funnel: hit dice + Cha each become the summon's temporary HP; damage takes them first; they do not add up; a long rest ends them", () => {
  const w = setup('fighter', { cha: 14 }, [], 5);
  const { room, player, mate, me, friend, done } = w;
  try {
    setCatalog(
      mergeCatalogs(getCatalog(), {
        feats: [{ id: 'funnel', name: 'Health Funnel', source: 'WoW', category: 'invocation', text: 'As a Bonus Action, you can expend Hit Point Dice.' }],
      } as never),
    );
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, backgroundId: undefined, feats: ['funnel'] });
    // the familiar: a summon of the hero
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name: 'Imp', kind: 'pc', ownerId: me.ownerId, hp: 10, maxHp: 10, ac: 13, speed: 30, ...offsetToAxial(5, 6) },
    });
    const imp = room.battle.tokens.find((t) => t.name === 'Imp')!;
    imp.summon = { by: me.id, spell: 'Find Familiar' };
    assert.ok(
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)
        ?.features?.some((f) => f.key === 'health-funnel'),
    );
    failsWith(() => use(room, player, me, 'health-funnel', { targetId: friend.id, amount: 1 }), /saját idézett lényedet/);
    // a fighter: d10 -> 6, + 2 each
    use(room, player, me, 'health-funnel', { targetId: imp.id, amount: 2 });
    assert.equal(imp.tempHp, 16);
    assert.equal(me.hitDiceUsed, 2);
    assert.ok(log(room).some((l) => /Health Funnel: 2× d10 \[6, 6\] \+ 2 kockánként = 16 → Imp 16 ideiglenes HP-t kap/.test(l)));
    // a smaller one does not replace it
    use(room, player, me, 'health-funnel', { targetId: imp.id, amount: 1 });
    assert.equal(imp.tempHp, 16);
    // damage: the temporary HP first, then the rest from the HP
    handleMessage(room, dm, slash(w.ogre.id, imp.id, { custom: { name: 'Csapás', bonus: 20, damage: '20', type: 'bludgeoning', rangeFt: 60 } }));
    assert.equal(imp.tempHp, undefined);
    assert.equal(imp.hp, 6);
    // no hit dice left: refused
    me.hitDiceUsed = 5;
    failsWith(() => use(room, player, me, 'health-funnel', { targetId: imp.id, amount: 1 }), /Nincs elkölthető/);
    imp.tempHp = 3;
    // another player's view of a monster hides the numbers; a hero's temp HP is seen
    assert.equal(buildView(room, mate, new Set()).battle.tokens.find((t) => t.id === imp.id)?.tempHp, 3);
    handleMessage(room, player, { type: 'longRest', id: imp.id });
    assert.equal(imp.tempHp, undefined);
  } finally {
    done();
  }
});

test('a smite spell rides on a melee weapon hit: its dice, the slot and the bonus action only on a hit, the save against its condition', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const wrath = {
      id: 'wrath-t',
      name: 'Wrathful Smite',
      source: 'XPHB',
      level: 1,
      school: 'N',
      castingTime: 'bonus',
      castingText: '1 bónusz akció',
      range: 'Önmaga',
      components: 'V',
      duration: '1 perc',
      concentration: false,
      ritual: false,
      damage: [{ dice: '1d6', flat: 0, type: 'necrotic' }],
      save: { ability: 'wis', half: false },
      conditions: ['frightened'],
      text: 'The target takes an extra 1d6 Necrotic damage from the attack, and it must succeed on a Wisdom saving throw or have the Frightened condition.',
    };
    setCatalog(mergeCatalogs(getCatalog(), { spells: [wrath] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['wrath-t'] });
    ogre.hp = ogre.maxHp = 500;
    // cast on its own it is refused: it goes with a hit
    failsWith(() => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'wrath-t', targetIds: [ogre.id] }), /Támadás panelen/);
    startOn(room, me.id);
    // a miss spends nothing
    handleMessage(room, player, swing(w, 'w0', { smiteSpell: 'wrath-t', d20: [2] }));
    assert.equal(me.slotsUsed, undefined);
    assert.equal(me.bonusUsed, undefined);
    assert.ok(log(room).some((l) => /Wrathful Smite nem sült el/.test(l)));
    delete me.actionUsed;
    delete me.attacksLeft;
    // a hit: 2d6 [3, 4] + 3 and the smite's 1d6 (a d6 -> 4); the ogre's Wisdom save (11 - 2) fails against DC 13
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smiteSpell: 'wrath-t' }));
    assert.equal(ogre.hp, 500 - 10 - 4);
    assert.deepEqual((me.slotsUsed as number[] | undefined)?.slice(0, 1), [1]);
    assert.equal(me.bonusUsed, true);
    assert.ok(ogre.conditions.includes('frightened'));
    assert.ok(log(room).some((l) => /✨ Wrathful Smite: \+1d6 necrotic sebzés/.test(l)));
    // the bonus action is gone: no second smite this turn
    delete me.actionUsed;
    delete me.attacksLeft;
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { smiteSpell: 'wrath-t' })), /bónusz cselekvésedet/);
  } finally {
    done();
  }
});

test('a buff on the weapon (Magic Weapon, Elemental Weapon): its bonus goes on the attack roll, its damage on a weapon hit', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500;
    me.riders = [
      { spell: 'Magic Weapon', by: me.id, dice: '', type: '', attackBonus: 1, flat: 1, weaponOnly: true },
      { spell: 'Elemental Weapon', by: me.id, dice: '1d4', type: 'fire', attackBonus: 1, weaponOnly: true },
    ];
    // 2d6 [3, 4] + 3, Magic Weapon +1, Elemental Weapon's d4 (-> 3)
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 500 - 10 - 1 - 3);
    assert.ok(log(room).some((l) => /✨ Magic Weapon: \+1 a támadásra, \+1 sebzés/.test(l)));
    assert.ok(log(room).some((l) => /✨ Elemental Weapon: \+1 a támadásra, \+1d4 fire sebzés/.test(l)));
    // the to-hit: the weapon's +6 (Str +3, proficiency +3) and the two +1s
    assert.ok(
      log(room).some((l) => l.includes('⚔') && l.includes('+ AB [6] + Magic Weapon [1] + Elemental Weapon [1] = 20')), // the parts by name (#20)
      log(room)
        .filter((l) => l.includes('⚔'))
        .join(' | '),
    );
  } finally {
    done();
  }
});

test('Magic Weapon goes on the weapon the caster picked (else the one in hand): only attacks with it get the bonus', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t', 'dagger-t']);
  const { room, player, me, ogre, done } = w;
  const prev = getCatalog();
  try {
    setCatalog(
      mergeCatalogs(prev, {
        spells: [
          spellOf(
            'magic-weapon-t',
            'Magic Weapon',
            2,
            'You touch a nonmagical weapon. Until the spell ends, that weapon becomes a magic weapon with a +1 bonus to attack rolls and damage rolls.',
            { range: 'Érintés', concentration: true },
          ),
        ],
      } as never),
    );
    ogre.hp = ogre.maxHp = 500;
    const sheet = getCharacterBook().get(me.characterId!)!;
    const dagger = sheet.equipment.find((e) => e.itemId === 'dagger-t')!;
    const cast = (extra: object) =>
      handleMessage(room, dm, { type: 'cast', casterId: me.id, spellId: 'magic-weapon-t', targetIds: [me.id], free: true, ...extra });
    cast({ weaponId: dagger.id });
    assert.deepEqual(
      me.riders?.map((r) => [r.spell, r.weaponId, r.weaponName]),
      [['Magic Weapon', dagger.id, dagger.name]],
    );
    assert.ok(log(room).some((l) => l.includes(`${me.name} (${dagger.name}): ezzel a fegyverrel +1 a támadásra, +1 sebzés`)));
    // the greatsword: nothing; the dagger (and its throw): +1 and +1
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 500 - 10);
    handleMessage(room, player, swing(w, 'w1', { dmg: [[2]] }));
    assert.equal(ogre.hp, 500 - 10 - (2 + 3 + 1));
    assert.ok(
      (
        log(room)
          .filter((l) => l.startsWith('⚔'))
          .at(-1) ?? ''
      ).includes('Magic Weapon [1]'),
    );
    // not picked: the weapon in hand (the first held); cast again, the old one ends
    cast({});
    assert.deepEqual(
      me.riders?.map((r) => r.weaponName),
      ['greatsword-t'],
    );
  } finally {
    done();
    setCatalog(prev);
  }
});

const spellOf = (id: string, name: string, level: number, text: string, extra: object = {}) => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'T',
  castingTime: 'action',
  castingText: '1 akció',
  range: '30 láb',
  components: 'V',
  duration: '1 perc',
  concentration: false,
  ritual: false,
  text,
  ...extra,
});

test('Searing Smite: the flames burn at the start of the target turns (2024: damage, then the save; 2014: the save first)', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const searing = spellOf(
      'searing-t',
      'Searing Smite',
      1,
      'As you hit the target, it takes an extra 1d6 Fire damage from the attack. At the start of each of its turns until the spell ends, the target takes 1d6 Fire damage and then makes a Constitution saving throw. On a failed save, the spell continues. On a successful save, the spell ends.',
      {
        castingTime: 'bonus',
        damage: [
          { dice: '1d6', flat: 0, type: 'fire' },
          { dice: '1d6', flat: 0, type: 'fire' },
        ],
        save: { ability: 'con', half: false },
        higher: 'All the damage increases by 1d6 for each spell slot level above 1.',
        higherDice: '1d6',
      },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [searing] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['searing-t'] });
    ogre.hp = ogre.maxHp = 500;
    startOn(room, me.id);
    // a hit with a 2nd-level slot: 2d6 [3, 4] + 3 and the smite's 2d6 (4 + 4); the flames take the slot's dice too
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smiteSpell: 'searing-t', smiteSlot: 2 }));
    assert.equal(ogre.hp, 500 - 10 - 8);
    assert.deepEqual([ogre.burning?.dice, ogre.burning?.type, ogre.burning?.dc, ogre.burning?.saveFirst], ['2d6', 'fire', 13, undefined]);
    // the ogre's turn: 2d6 (8) fire, then its Con save 11 + 3 = 14 against 13 puts the flames out
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, ogre.id);
    assert.equal(ogre.hp, 500 - 18 - 8);
    assert.equal(ogre.burning, undefined);
    assert.ok(log(room).some((l) => /🔥 Ogre ég \(Searing Smite\)/.test(l)));
    // 2014: the save comes first; a failure burns, and the flames go on
    ogre.burning = { spell: 'Searing Smite', by: me.id, dice: '1d6', type: 'fire', ability: 'con', dc: 20, saveFirst: true, concentration: true };
    const hp = ogre.hp;
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(ogre.hp, hp - 4);
    assert.ok(ogre.burning);
    // the caster's concentration ends: so do the flames
    me.conditions.push('concentrating');
    me.concentration = 'Searing Smite';
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: me.conditions.filter((c) => c !== 'concentrating') } });
    assert.equal(ogre.burning, undefined);
  } finally {
    done();
  }
});

test('Enlarge/Reduce: the chosen form, a Con save of an unwilling creature; the dice added or taken off a weapon / unarmed hit', () => {
  const w = setup('paladin', { cha: 18, str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const er = spellOf(
      'er-t',
      'Enlarge/Reduce',
      2,
      'If the target is an unwilling creature, it can make a Constitution saving throw.\nEnlarge. The target’s attacks with its enlarged weapons or Unarmed Strikes deal an extra 1d4 damage on a hit.\nReduce. The target’s attacks with its reduced weapons or Unarmed Strikes deal 1d4 less damage on a hit (this can’t reduce the damage below 1).',
      { concentration: true, save: { ability: 'con', half: false } },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [er] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['er-t'] });
    // the ogre: Con save 11 + 3 = 14 against DC 15 (8 + Cha 4 + 3) fails
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'er-t', targetIds: [ogre.id], riderType: 'reduce' });
    assert.deepEqual(
      ogre.riders?.map((r) => [r.spell, r.dice, r.minus, r.strSave, r.strike]),
      [['Enlarge/Reduce', '', '1d4', 'dis', true]],
    );
    assert.ok(log(room).some((l) => /Ogre CON-mentője: 11 → 14 \(DC 15\) – hat rá/.test(l)));
    failsWith(
      () => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'er-t', targetIds: [me.id], riderType: 'huge' }),
      /Válassz: enlarge \/ reduce/,
    );
    // the caster enlarges itself (no save for a willing one): the old casting ends
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'er-t', targetIds: [me.id], riderType: 'enlarge' });
    assert.equal(ogre.riders?.length ?? 0, 0);
    assert.deepEqual(
      me.riders?.map((r) => [r.dice, r.minus, r.strSave]),
      [['1d4', undefined, 'adv']],
    );
    // a greatsword hit: 2d6 [3, 4] + 3 and the 1d4 (-> 3)
    ogre.hp = ogre.maxHp = 500;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 500 - 10 - 3);
    // reduced: the d4 (3) comes off
    me.riders = [{ spell: 'Enlarge/Reduce', by: me.id, dice: '', type: '', minus: '1d4', strSave: 'dis', strike: true }];
    delete me.actionUsed;
    delete me.attacksLeft;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 500 - 13 - 7);
    assert.ok(log(room).some((l) => /🔽 Enlarge\/Reduce \(kicsinyítve\): −3 sebzés/.test(l)));
  } finally {
    done();
  }
});

test('Shillelagh: the club rolls the spell die of the caster level, with the spellcasting modifier', () => {
  const w = setup('warlock', { cha: 16, str: 10 }, ['club-t', 'greatsword-t']);
  const { room, player, me, done } = w;
  try {
    const sh = spellOf(
      'shillelagh-t',
      'Shillelagh',
      0,
      'For the duration, you can use your spellcasting ability instead of Strength for the attack and damage rolls of melee attacks using that weapon, and the weapon’s damage die becomes a d8. If the attack deals damage, it can be Force damage or the weapon’s normal damage type (your choice).',
      { castingTime: 'bonus', range: 'Önmaga', higher: 'The damage die changes when you reach levels 5 (d10), 11 (d12), and 17 (2d6).' },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [sh] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['shillelagh-t'] });
    const club = () => attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('club-t'))!;
    assert.deepEqual([club().bonus, club().damage[0].dice, club().damage[0].flat], [3, '1d4', 0]);
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'shillelagh-t', targetIds: [] });
    assert.deepEqual(
      me.riders?.map((r) => [r.weaponDie, r.castMod]),
      [['d10', 3]],
    );
    // level 5: a d10, Cha +3 instead of Str +0 on the attack and the damage
    assert.deepEqual([club().name, club().bonus, club().damage[0].dice, club().damage[0].flat], ['club-t (Shillelagh)', 6, '1d10', 3]);
    // 2024: a Force damage option beside it
    const force = attackOptionsForActor(room, player, me.id).find((o) => o.id === `${club().id}f`)!;
    assert.deepEqual([force.name, force.damage[0].type, force.damage[0].dice], ['club-t (Shillelagh, force)', 'force', '1d10']);
    // the greatsword is not touched (a warlock is not trained with it: no proficiency bonus)
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    assert.deepEqual([sword.bonus, sword.damage[0].dice, sword.untrained], [0, '2d6', true]);
  } finally {
    done();
  }
});

test('a 2014 smite is cast first (slot, bonus action, concentration) and lands with the next melee weapon hit; a miss keeps it waiting', () => {
  const w = setup('paladin', { str: 16, cha: 14 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const searing = spellOf(
      'searing14-t',
      'Searing Smite',
      1,
      'The next time you hit a creature with a melee weapon attack during the spell’s duration, your weapon flares with white-hot intensity, and the attack deals an extra 1d6 fire damage to the target and causes the target to ignite in flames.\nAt the start of each of its turns until the spell ends, the target must make a Constitution saving throw. On a failed save, it takes 1d6 fire damage. On a successful save, the spells ends.',
      {
        castingTime: 'bonus',
        range: 'Önmaga',
        concentration: true,
        damage: [
          { dice: '1d6', flat: 0, type: 'fire' },
          { dice: '1d6', flat: 0, type: 'fire' },
        ],
        save: { ability: 'con', half: false },
        higherDice: '1d6',
      },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [searing] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['searing14-t'] });
    ogre.hp = ogre.maxHp = 500;
    startOn(room, me.id);
    // it cannot be picked with the hit
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { smiteSpell: 'searing14-t' })), /előbb elmondandó/);
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'searing14-t', targetIds: [] });
    assert.deepEqual(me.smiteReady, { spellId: 'searing14-t', spell: 'Searing Smite', slot: 1 });
    assert.deepEqual((me.slotsUsed as number[] | undefined)?.slice(0, 1), [1]);
    assert.equal(me.bonusUsed, true);
    assert.ok(me.conditions.includes('concentrating'));
    // a miss: it waits
    handleMessage(room, player, swing(w, 'w0', { d20: [2] }));
    assert.ok(me.smiteReady);
    assert.ok(log(room).some((l) => /Searing Smite tovább vár/.test(l)));
    // a hit: 2d6 [3, 4] + 3 and the 1d6 (4); the flames, tied to the concentration; nothing more is spent
    delete me.actionUsed;
    delete me.attacksLeft;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]] }));
    assert.equal(ogre.hp, 500 - 10 - 4);
    assert.equal(me.smiteReady, undefined);
    assert.deepEqual((me.slotsUsed as number[] | undefined)?.slice(0, 1), [1]);
    assert.deepEqual([ogre.burning?.saveFirst, ogre.burning?.concentration], [true, true]);
    assert.ok(me.conditions.includes('concentrating'));
    // a new cast ends with the concentration when it never landed
    me.slotsUsed = Array(9).fill(0);
    delete me.bonusUsed;
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'searing14-t', targetIds: [] });
    assert.ok(me.smiteReady);
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: me.conditions.filter((c) => c !== 'concentrating') } });
    assert.equal(me.smiteReady, undefined);
  } finally {
    done();
  }
});

test('Thunderous Smite: a failed Strength save pushes the target 10 feet away and knocks it prone', () => {
  const w = setup('paladin', { str: 16, cha: 20 }, ['greatsword-t']);
  const { room, player, me, friend, ogre, done } = w;
  try {
    const thunder = spellOf(
      'thunder-t',
      'Thunderous Smite',
      1,
      'Your strike rings with thunder that is audible within 300 feet of you, and the target takes an extra 2d6 Thunder damage from the attack. Additionally, if the target is a creature, it must succeed on a Strength saving throw or be pushed 10 feet away from you and have the Prone condition.',
      { castingTime: 'bonus', range: 'Önmaga', damage: [{ dice: '2d6', flat: 0, type: 'thunder' }], save: { ability: 'str', half: false } },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [thunder] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['thunder-t'] });
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(5, 10) }); // out of the way
    ogre.hp = ogre.maxHp = 500;
    const at = { q: ogre.q, r: ogre.r };
    // the ogre's Str save 11 + 4 = 15 against DC 16 (8 + Cha 5 + 3) fails
    handleMessage(room, player, swing(w, 'w0', { dmg: [[3, 4]], smiteSpell: 'thunder-t' }));
    assert.ok(ogre.conditions.includes('prone'));
    assert.notDeepEqual({ q: ogre.q, r: ogre.r }, at);
    assert.ok(
      log(room).some((l) => /Thunderous Smite: Ogre 10 lábbal hátrébb kerül/.test(l)),
      log(room).join('\n'),
    );
  } finally {
    done();
  }
});

test('Pact of the Legion / the Chain: the familiar attacks with its reaction in place of one attack of its master, in the master turn', () => {
  const w = setup('warlock', { cha: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    setCatalog(
      mergeCatalogs(getCatalog(), {
        feats: [
          {
            id: 'legion',
            name: 'Pact of the Legion',
            source: 'WoW',
            category: 'invocation',
            text: 'Additionally, when you take the Attack action, you can forgo one of your own attacks to allow your familiar to make one attack with its Reaction.',
          },
        ],
      } as never),
    );
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, backgroundId: undefined, feats: [] });
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name: 'Fel Imp', kind: 'pc', ownerId: me.ownerId, hp: 10, maxHp: 10, ac: 13, speed: 30, ...offsetToAxial(5, 6) },
    });
    const imp = room.battle.tokens.find((t) => t.name === 'Fel Imp')!;
    imp.summon = { by: me.id, spell: 'Find Familiar' };
    imp.initiative = 1;
    ogre.hp = ogre.maxHp = 500;
    const bite = {
      type: 'attack' as const,
      attackerId: imp.id,
      targetId: ogre.id,
      custom: { name: 'Fullánk', bonus: 5, damage: '1d4+3', type: 'piercing', rangeFt: 30 },
      d20: [12],
      forgo: true,
    };
    startOn(room, me.id);
    // without the pact it is refused
    failsWith(() => handleMessage(room, player, bite), /nem engedheti át/);
    book.put({ ...book.get(me.characterId!)!, feats: ['legion'] });
    handleMessage(room, player, bite);
    assert.equal(ogre.hp, 500 - 6); // 1d4 (3) + 3
    assert.equal(imp.reactionUsed, true);
    assert.equal(me.actionUsed, true); // the warlock's one attack is gone
    assert.ok(log(room).some((l) => /🜏 Hős egy támadása helyett Fel Imp támad/.test(l)));
    failsWith(() => handleMessage(room, player, bite), /akciója már elfogyott/);
    // the master's own attack is gone too
    failsWith(() => handleMessage(room, player, swing(w, 'w0')), /akciód már elhasználtad/);
    // not in another turn
    handleMessage(room, dm, { type: 'nextTurn' });
    delete imp.reactionUsed;
    failsWith(() => handleMessage(room, player, bite), /Csak Hős körében/);
  } finally {
    done();
  }
});

test('Great Weapon Fighting: a 1 or 2 of the two-handed weapon dice counts as 3 (2024), the log tells it', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    setCatalog(
      mergeCatalogs(getCatalog(), {
        feats: [
          {
            id: 'gwf',
            name: 'Great Weapon Fighting',
            source: 'builtin',
            category: 'fighting-style',
            text: 'When you roll damage for an attack you make with a Melee weapon that you are holding with two hands, you can treat any 1 or 2 on a damage die as a 3.',
          },
        ],
      } as never),
    );
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, backgroundId: undefined, feats: ['gwf'] });
    ogre.hp = ogre.maxHp = 500;
    // 2d6 [1, 2] -> [3, 3], + 3
    handleMessage(room, player, swing(w, 'w0', { dmg: [[1, 2]] }));
    assert.equal(ogre.hp, 500 - 9);
    assert.ok(log(room).some((l) => /Great Weapon Fighting: 2 kocka 1-es \/ 2-es → 3/.test(l)));
    assert.ok(log(room).some((l) => /2d6 \[3, 3\] \+3 slashing/.test(l)));
  } finally {
    done();
  }
});

const COMBAT_FEATS = [
  {
    id: 'gwm14',
    name: 'Great Weapon Master',
    source: 'builtin',
    text: "Before you make a melee attack with a heavy weapon that you are proficient with, you can choose to take a -5 penalty to the attack roll. If the attack hits, you add +10 to the attack's damage.",
  },
  {
    id: 'gwm24',
    name: 'Great Weapon Master',
    source: 'builtin',
    text: 'Heavy Weapon Mastery. When you hit a creature with a weapon that has the Heavy property as part of the Attack action on your turn, you can cause the weapon to deal extra damage to the target. The extra damage equals your Proficiency Bonus.',
  },
  {
    id: 'ss14',
    name: 'Sharpshooter',
    source: 'builtin',
    text: "Attacking at long range doesn't impose disadvantage on your ranged weapon attack rolls. Before you make an attack with a ranged weapon that you are proficient with, you can choose to take a -5 penalty to the attack roll. If the attack hits, you add +10 to the attack's damage.",
  },
  {
    id: 'savage24',
    name: 'Savage Attacker',
    source: 'builtin',
    text: "Once per turn when you hit a target with a weapon, you can roll the weapon's damage dice twice and use either roll against the target.",
  },
];
COMBAT_FEATS.push(
  {
    id: 'sentinel14',
    name: 'Sentinel',
    source: 'builtin',
    text: "When you hit a creature with an opportunity attack, the creature's speed becomes 0 for the rest of the turn. Creatures provoke opportunity attacks from you even if they take the Disengage action before leaving your reach. When a creature within 5 feet of you makes an attack against a target other than you (and that target doesn't have this feat), you can use your reaction to make a melee weapon attack against the attacking creature.",
  },
  {
    id: 'sentinel24',
    name: 'Sentinel',
    source: 'builtin',
    text: "Guardian. Immediately after a creature within 5 feet of you takes the Disengage action or hits a target other than you with an attack, you can make an Opportunity Attack against that creature. Halt. When you hit a creature with an Opportunity Attack, the creature's Speed becomes 0 for the rest of the current turn.",
  },
  {
    id: 'pam24',
    name: 'Polearm Master',
    source: 'builtin',
    text: 'Pole Strike. Immediately after you take the Attack action and attack with a Quarterstaff, a Spear, or a weapon that has the Heavy and Reach properties, you can use a Bonus Action to make a melee attack with the opposite end of the weapon. Reactive Strike. While you are holding a Quarterstaff, a Spear, or a weapon that has the Heavy and Reach properties, you can take a Reaction to make one melee attack against a creature that enters the reach you have with that weapon.',
  },
);
const offeredTo = (t: Token, id: string): boolean => !!t.opportunity?.some((o) => o.id === id);
const toOgre = (w: Ctx) => {
  handleMessage(w.room, dm, { type: 'startCombat' });
  while (w.room.battle.combat.turnTokenId !== w.ogre.id) handleMessage(w.room, dm, { type: 'nextTurn' });
};

test('Sentinel (2014): Disengage does not save from it; its opportunity hit stops the creature where it was struck; another target attacked next to it', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, friend, done } = w;
  try {
    withFeats(w, ['sentinel14']);
    ogre.hp = ogre.maxHp = 500;
    toOgre(w);
    // the ogre attacks the mate next to the sentinel (a miss counts too in 2014)
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: friend.id, custom: { name: 'Bunkó', bonus: -20, damage: '1' }, d20: [2] });
    assert.ok(offeredTo(me, ogre.id));
    assert.ok(log(room).some((l) => l.includes('Sentinel, támadás reakcióval')));
    delete me.opportunity;
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'disengage' });
    const start = { q: ogre.q, r: ogre.r };
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, q: ogre.q, r: ogre.r + 3 });
    assert.ok(offeredTo(me, ogre.id), 'Disengage does not stop it');
    handleMessage(room, player, swing(w, 'w0', { reaction: true, dmg: [[4, 4]] }));
    assert.equal(ogre.hp, 500 - 11);
    assert.deepEqual({ q: ogre.q, r: ogre.r }, start, 'back where it was struck');
    assert.equal(ogre.halted, true);
    assert.ok(log(room).some((l) => l.includes('Sentinel: Ogre megáll')));
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(ogre.halted, undefined, 'only for that turn');
  } finally {
    done();
  }
});

test('Sentinel (2024): a hit on another creature next to it or a Disengage there draws its opportunity attack; a miss does not', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, me, ogre, friend, done } = w;
  try {
    withFeats(w, ['sentinel24']);
    toOgre(w);
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: friend.id, custom: { name: 'Bunkó', bonus: -20, damage: '1' }, d20: [2] });
    assert.equal(me.opportunity, undefined, 'a miss: nothing');
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: friend.id, custom: { name: 'Bunkó', bonus: 20, damage: '1' }, d20: [12] });
    assert.ok(offeredTo(me, ogre.id));
    delete me.opportunity;
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'disengage' });
    assert.ok(offeredTo(me, ogre.id), 'a Disengage next to it');
  } finally {
    done();
  }
});

test('Polearm Master: a creature stepping into the reach of the held glaive draws the attack; the butt end is a bonus action after the Attack action', () => {
  const w = setup('fighter-en', { str: 16 }, ['glaive-t']);
  const { room, player, me, ogre, friend, done } = w;
  try {
    withFeats(w, ['pam24']);
    friend.q += 10;
    ogre.hp = ogre.maxHp = 500;
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, q: me.q + 4, r: me.r });
    toOgre(w);
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, q: me.q + 1, r: me.r });
    assert.ok(me.opportunity?.some((o) => o.id === ogre.id && o.q === me.q + 1));
    assert.ok(log(room).some((l) => l.includes('belépett Hős rúdfegyverének hatókörébe')));
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    const pole = attackOptionsForActor(room, player, me.id).find((o) => o.id === 'pole')!;
    assert.deepEqual(pole.damage[0], { dice: '1d4', flat: 3, type: 'bludgeoning' });
    failsWith(() => handleMessage(room, player, swing(w, 'pole', { dmg: [[2]] })), /Előbb támadj az Attack akcióval/);
    handleMessage(room, player, swing(w, 'w0', { dmg: [[5]] }));
    handleMessage(room, player, swing(w, 'pole', { dmg: [[2]] }));
    assert.equal(ogre.hp, 500 - 8 - 5);
    assert.equal(me.bonusUsed, true);
    failsWith(() => handleMessage(room, player, swing(w, 'pole', { dmg: [[2]] })), /bónusz cselekvésedet/);
  } finally {
    done();
  }
});

COMBAT_FEATS.push(
  {
    id: 'mobile14',
    name: 'Mobile',
    source: 'builtin',
    text: "Your speed increases by 10 feet. When you make a melee attack against a creature, you don't provoke opportunity attacks from that creature for the rest of the turn, whether you hit or not.",
  },
  {
    id: 'speedy24',
    name: 'Speedy',
    source: 'builtin',
    text: 'Speed Increase. Your Speed increases by 10 feet. Agile Movement. Opportunity Attacks have Disadvantage against you.',
  },
);

test('Mobile (#7): no opportunity attack from the creature it made a melee attack at in the turn, a miss counts too; from the others there is', () => {
  for (const [feats, strikes, reacts] of [
    [['mobile14'], true, false],
    [['mobile14'], false, true],
    [[], true, true],
  ] as const) {
    const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
    try {
      withFeats(w, [...feats]);
      w.ogre.hp = w.ogre.maxHp = 500;
      handleMessage(w.room, dm, { type: 'startCombat' });
      while (w.room.battle.combat.turnTokenId !== w.me.id) handleMessage(w.room, dm, { type: 'nextTurn' });
      delete w.ogre.monsterId; // a plain token: the attack stays an offer, so it can be seen
      if (strikes) handleMessage(w.room, w.player, swing(w, 'w0', { d20: [2] }));
      handleMessage(w.room, dm, { type: 'moveToken', id: w.me.id, q: w.me.q - 3, r: w.me.r });
      assert.equal(offeredTo(w.ogre, w.me.id), reacts, `${feats.join()} ${strikes}`);
    } finally {
      w.done();
    }
  }
});

test('Speedy (#7): the opportunity attacks at the hero go with disadvantage', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  try {
    withFeats(w, ['speedy24']);
    handleMessage(w.room, dm, { type: 'startCombat' });
    while (w.room.battle.combat.turnTokenId !== w.me.id) handleMessage(w.room, dm, { type: 'nextTurn' });
    delete w.ogre.monsterId;
    handleMessage(w.room, dm, { type: 'moveToken', id: w.me.id, q: w.me.q - 3, r: w.me.r });
    assert.ok(offeredTo(w.ogre, w.me.id));
    handleMessage(w.room, dm, {
      type: 'attack',
      attackerId: w.ogre.id,
      targetId: w.me.id,
      reaction: true,
      custom: { name: 'Bunkó', bonus: 5, damage: '1d8', rangeFt: 5 },
    });
    assert.ok(
      log(w.room).some((l) => l.includes('Speedy')),
      log(w.room).slice(-3).join(' | '),
    );
  } finally {
    w.done();
  }
});

const withFeats = (w: Ctx, feats: string[]) => {
  setCatalog(mergeCatalogs(getCatalog(), { feats: COMBAT_FEATS } as never));
  const book = getCharacterBook();
  book.put({ ...book.get(w.me.characterId!)!, backgroundId: undefined, feats });
};

const withMasteries = (w: Ctx, masteries: string[]) => {
  const book = getCharacterBook();
  book.put({ ...book.get(w.me.characterId!)!, masteries });
};
const optionOf = (w: Ctx, item: string) => attackOptionsForActor(w.room, w.player, w.me.id).find((o) => o.name.startsWith(item))!;

test('Weapon Mastery: as many kinds as the class gives; only the chosen kinds use their mastery (none chosen: every weapon)', () => {
  assert.equal(masteryCount([{ name: 'Weapon Mastery', text: 'three kinds of Simple or Martial weapons' }], 'fighter', 'Fighter', 5), 4);
  assert.equal(masteryCount([{ name: 'Weapon Mastery', text: 'two kinds of Simple or Martial Melee weapons' }], 'barbarian', 'Barbarian', 10), 4);
  assert.equal(masteryCount([{ name: 'Weapon Mastery', text: 'two kinds of weapons' }], 'rogue', 'Rogue', 20), 2);
  assert.equal(masteryCount([], 'fighter', 'Fighter', 5), 0);
  assert.ok(masteryFits(['Longsword'], '+1 Longsword'));
  assert.ok(!masteryFits(['Longsword'], 'Shortsword'));
  const w = setup('fighter-wm', { str: 16 }, ['warhammer-t', 'mace-t']);
  try {
    assert.equal(optionOf(w, 'warhammer-t').mastery, 'Push');
    assert.equal(optionOf(w, 'mace-t').mastery, 'Sap', 'none chosen yet: every weapon');
    withMasteries(w, ['Warhammer']);
    assert.equal(optionOf(w, 'warhammer-t').mastery, 'Push');
    assert.equal(optionOf(w, 'mace-t').mastery, undefined, 'a kind not chosen has no mastery');
  } finally {
    w.done();
  }
});

test('Push: a hit pushes the creature 10 ft straight away (not when the attacker declines)', () => {
  const w = setup('fighter-wm', { str: 16 }, ['warhammer-t']);
  const { room, player, me, ogre, friend, done } = w;
  try {
    friend.q += 10; // out of the way
    ogre.hp = ogre.maxHp = 500;
    handleMessage(room, player, swing(w, optionOf(w, 'warhammer-t').id, { dmg: [[4]], noPush: true }));
    assert.equal(distance(me, ogre), 1, 'declined: it stays');
    handleMessage(room, player, swing(w, optionOf(w, 'warhammer-t').id, { dmg: [[4]] }));
    assert.equal(distance(me, ogre), 3, '10 ft = 2 hexes further');
    assert.ok(log(room).some((l) => l.includes('Push: Ogre 10 lábbal hátrébb kerül')));
  } finally {
    done();
  }
});

test("Slow: the hit creature has 10 ft less Speed until the attacker's next turn starts; two Slows do not add up", () => {
  const w = setup('fighter-wm', { str: 16 }, ['slowclub-t']);
  const { room, player, me, ogre, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500;
    startOn(room, me.id);
    handleMessage(room, player, swing(w, optionOf(w, 'slowclub-t').id, { dmg: [[4]] }));
    assert.equal(speedOf(ogre), 30);
    me.attacksLeft = 1;
    handleMessage(room, player, swing(w, optionOf(w, 'slowclub-t').id, { dmg: [[4]] }));
    assert.equal(speedOf(ogre), 30, 'not 20');
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(speedOf(ogre), 30, "still in the others' turns");
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(speedOf(ogre), 40, "over when the attacker's turn starts");
  } finally {
    done();
  }
});

test('Cleave: after a hit, one free attack at a creature next to the first, without the ability modifier; once a turn', () => {
  const w = setup('fighter-wm', { str: 16 }, ['greataxe-t']);
  const { room, player, me, ogre, friend, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500;
    // the mate stands next to both
    const spot = neighbors({ q: me.q, r: me.r }).find((h) => distance(h, ogre) === 1)!;
    friend.q = spot.q;
    friend.r = spot.r;
    friend.hp = friend.maxHp = 100;
    startOn(room, me.id);
    const axe = optionOf(w, 'greataxe-t').id;
    failsWith(() => handleMessage(room, player, swing(w, axe, { targetId: friend.id, cleave: true, dmg: [[6]] })), /nincs Cleave/);
    handleMessage(room, player, swing(w, axe, { dmg: [[6]] }));
    assert.equal(ogre.hp, 500 - 9);
    assert.equal(me.actionUsed, true);
    failsWith(() => handleMessage(room, player, swing(w, axe, { cleave: true, dmg: [[6]] })), /másik lény/);
    handleMessage(room, player, swing(w, axe, { targetId: friend.id, cleave: true, dmg: [[6]] }));
    assert.equal(friend.hp, 100 - 6, 'no Strength on the damage');
    me.attacksLeft = 1;
    handleMessage(room, player, swing(w, axe, { dmg: [[6]] }));
    failsWith(() => handleMessage(room, player, swing(w, axe, { targetId: friend.id, cleave: true, dmg: [[6]] })), /nincs Cleave/);
  } finally {
    done();
  }
});

test('Light: the extra attack with the other Light weapon is a bonus action, with Nick part of the Attack action; once a turn', () => {
  const w = setup('fighter-wm', { str: 16 }, ['shortsword-t', 'sickle-t']);
  const { room, player, me, ogre, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500;
    startOn(room, me.id);
    const sword = optionOf(w, 'shortsword-t').id;
    const sickle = optionOf(w, 'sickle-t').id;
    failsWith(() => handleMessage(room, player, swing(w, sickle, { offhand: true, dmg: [[3]] })), /Előbb támadj/);
    handleMessage(room, player, swing(w, sword, { dmg: [[4]] }));
    failsWith(() => handleMessage(room, player, swing(w, sword, { offhand: true, dmg: [[4]] })), /másik könnyű/);
    // the sickle has Nick: no bonus action; 1d4 [3], no Strength
    handleMessage(room, player, swing(w, sickle, { offhand: true, dmg: [[3]] }));
    assert.equal(ogre.hp, 500 - 7 - 3);
    assert.ok(!me.bonusUsed, 'Nick: part of the Attack action');
    failsWith(() => handleMessage(room, player, swing(w, sickle, { offhand: true, dmg: [[3]] })), /már megtetted/);
    // next turn the other way round: the shortsword (Vex, no Nick) takes the bonus action
    handleMessage(room, dm, { type: 'nextTurn' });
    while (room.battle.combat.turnTokenId !== me.id || !me.actionUsed) {
      if (room.battle.combat.turnTokenId === me.id) handleMessage(room, player, swing(w, sickle, { dmg: [[3]] }));
      else handleMessage(room, dm, { type: 'nextTurn' });
    }
    handleMessage(room, player, swing(w, sword, { offhand: true, dmg: [[4]] }));
    assert.equal(me.bonusUsed, true);
  } finally {
    done();
  }
});

const withSubclass = (w: Ctx, subclassId: string) => {
  const book = getCharacterBook();
  book.put({ ...book.get(w.me.characterId!)!, subclassId });
};
const featureOf = (w: Ctx, key: string) =>
  buildView(w.room, w.player, new Set())
    .battle.tokens.find((t) => t.id === w.me.id)!
    .features?.find((f) => f.key === key);

test('Battle Master: superiority dice (4 d8 at the 5th level) on the maneuvers: Trip, Precision only on a miss, Feinting with the bonus action', () => {
  const w = setup('fighter-bm', { str: 20 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { maneuver: 'trip', dmg: [[4, 4]] })), /fölénykockáid/);
    withSubclass(w, 'bm');
    assert.equal(featureOf(w, 'superiority')?.left, 4);
    ogre.hp = ogre.maxHp = 500;
    // +8 to hit, 12 -> 20 vs AC 11; 2d6 [4, 4] +5 + d8 (5); the ogre's Str save 11 +4 = 15 vs DC 8 +3 +5 = 16: prone
    handleMessage(room, player, swing(w, 'w0', { maneuver: 'trip', dmg: [[4, 4]] }));
    assert.equal(ogre.hp, 500 - 18);
    assert.ok(ogre.conditions.includes('prone'));
    assert.ok(log(room).some((l) => l.includes('Trip Attack: Ogre STR-mentője') && l.includes('a földre kerül')));
    assert.equal(featureOf(w, 'superiority')?.left, 3);
    ogre.conditions = ogre.conditions.filter((c) => c !== 'prone');
    // Precision on a hit: nothing spent; on a miss (AC 25: 20) the d8 (5) makes it 25, a hit
    handleMessage(room, player, swing(w, 'w0', { maneuver: 'precision', dmg: [[1, 1]] }));
    assert.equal(featureOf(w, 'superiority')?.left, 3);
    ogre.ac = 25;
    handleMessage(room, player, swing(w, 'w0', { maneuver: 'precision', dmg: [[1, 1]] }));
    assert.equal(featureOf(w, 'superiority')?.left, 2);
    assert.ok(log(room).some((l) => l.includes('Precision Attack: +5 a találatra (fölénykocka), célba talált')));
    // Feinting: advantage, the bonus action in a fight
    ogre.ac = 11;
    startOn(room, me.id);
    handleMessage(room, player, swing(w, 'w0', { maneuver: 'feinting', d20: [3, 12], dmg: [[1, 1]] }));
    assert.equal(me.bonusUsed, true);
    assert.equal(featureOf(w, 'superiority')?.left, 1);
    assert.ok(log(room).some((l) => l.includes('előny: Feinting Attack')));
    me.attacksLeft = 1;
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { maneuver: 'feinting', d20: [3, 12], dmg: [[1, 1]] })), /bónusz cselekvésedet/);
  } finally {
    done();
  }
});

test("Paladin oaths: Sacred Weapon adds Charisma to the weapon attacks, Vow of Enmity gives advantage, Nature's Wrath (2014) restrains", () => {
  const w = setup('paladin-oath', { str: 16, cha: 20 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withSubclass(w, 'devotion');
    ogre.hp = ogre.maxHp = 500;
    use(room, player, me, 'sacred-weapon');
    assert.equal(featureOf(w, 'sacred-weapon')?.left, 1, 'two uses at the 5th level (2024)');
    handleMessage(room, player, swing(w, 'w0', { dmg: [[4, 4]] }));
    assert.ok(log(room).some((l) => l.includes('Sacred Weapon [5]')));
    withSubclass(w, 'vengeance');
    use(room, player, me, 'vow-of-enmity', { targetId: ogre.id });
    assert.deepEqual(me.vow, { targetId: ogre.id, rounds: 10 });
    handleMessage(room, player, swing(w, 'w0', { d20: [3, 12], dmg: [[4, 4]] }));
    assert.ok(log(room).some((l) => l.includes('előny: Vow of Enmity')));
    // the 2014 Ancients: one creature, Strength (or Dexterity, the better) 11 +4 = 15 vs DC 8 +3 +5 = 16
    withSubclass(w, 'ancients14');
    me.featureUsed = {};
    use(room, player, me, 'natures-wrath-2014', { targetId: ogre.id });
    assert.ok(ogre.conditions.includes('restrained'));
    assert.equal(ogre.spellHolds?.[0]?.spell, "Nature's Wrath");
    failsWith(() => use(room, player, me, 'natures-wrath-2014', { targetId: ogre.id }), /nincs több használat/);
  } finally {
    done();
  }
});

test('Great Weapon Master (2014): -5 to hit for +10 damage with a heavy melee weapon only; a critical hit tells of the bonus attack', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t', 'club-t']);
  const { room, player, ogre, done } = w;
  try {
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { power: true, dmg: [[4, 4]] })), /nincs Great Weapon Master/);
    withFeats(w, ['gwm14']);
    ogre.hp = ogre.maxHp = 500;
    // +3 Str +3 prof -5 = +1; d20 12 -> 13 vs AC 11; 2d6 [4, 4] +3 +10
    handleMessage(room, player, swing(w, 'w0', { power: true, dmg: [[4, 4]] }));
    assert.equal(ogre.hp, 500 - 21);
    assert.ok(log(room).some((l) => l.includes('Great Weapon Master') && l.includes('−5 a találatra, +10 sebzés')));
    assert.ok(
      log(room).some((l) => l.includes('d20 [12] + AB [6] - Great Weapon Master [5] = 13')),
      'the to-hit names the -5',
    );
    const club = attackOptionsForActor(room, player, w.me.id).find((o) => o.name.startsWith('club-t'))!;
    failsWith(() => handleMessage(room, player, swing(w, club.id, { power: true, dmg: [[2]] })), /nehéz közelharci fegyverrel/);
    // a natural 20: the bonus-action attack is told
    handleMessage(room, player, swing(w, 'w0', { d20: [20], dmg: [[1, 1]] }));
    assert.ok(log(room).some((l) => l.includes('bónusz cselekvésként még egyszer támadhat')));
  } finally {
    done();
  }
});

test('Great Weapon Master (2024): a heavy weapon hit in the own turn adds the proficiency bonus, not as a reaction; no -5 / +10', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withFeats(w, ['gwm24']);
    ogre.hp = ogre.maxHp = 500;
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { power: true, dmg: [[4, 4]] })), /nincs Great Weapon Master/);
    startOn(room, me.id);
    handleMessage(room, player, swing(w, 'w0', { dmg: [[4, 4]] }));
    assert.equal(ogre.hp, 500 - (8 + 3 + 3), '2d6 +3 Str +3 proficiency');
    assert.ok(log(room).some((l) => l.includes('Great Weapon Master: +3 sebzés')));
    // out of its turn (an opportunity attack): no extra
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, player, swing(w, 'w0', { dmg: [[4, 4]], reaction: true }));
    assert.equal(ogre.hp, 500 - 14 - 11);
  } finally {
    done();
  }
});

test('Sharpshooter (2014): no disadvantage at long range, -5 / +10 with a ranged weapon', () => {
  const w = setup('fighter-en', { dex: 16 }, ['longbow-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withFeats(w, ['ss14']);
    room.battle.cols = 80;
    ogre.hp = ogre.maxHp = 500;
    ogre.q = me.q + 40; // 200 ft: beyond the longbow's 150
    ogre.r = me.r;
    // one d20 is enough (a disadvantage would want two); +3 Dex +3 prof -5 = +1, 12 -> 13 vs 11; 1d8 [5] +3 +10
    handleMessage(room, player, swing(w, 'w0', { power: true, dmg: [[5]] }));
    assert.equal(ogre.hp, 500 - 18);
    assert.ok(log(room).some((l) => l.includes('Sharpshooter: a nagy távolság nem ad hátrányt')));
    assert.ok(!log(room).some((l) => l.includes('hátrány: nagy távolság')));
  } finally {
    done();
  }
});

test('Savage Attacker (2024): once a turn the weapon dice of a hit are rolled again, the better counts', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withFeats(w, ['savage24']);
    ogre.hp = ogre.maxHp = 500;
    startOn(room, me.id);
    // [1, 1] rolled again -> [4, 4] (the d6 gives 4 here)
    handleMessage(room, player, swing(w, 'w0', { dmg: [[1, 1]] }));
    assert.equal(ogre.hp, 500 - 11);
    assert.ok(log(room).some((l) => l.includes('Savage Attacker: újradobva [4, 4], ez a jobb')));
    // a second hit in the same turn: as rolled
    me.attacksLeft = 1;
    handleMessage(room, player, swing(w, 'w0', { dmg: [[1, 1]] }));
    assert.equal(ogre.hp, 500 - 11 - 5);
  } finally {
    done();
  }
});

test('Channel Divinity (2024): Turn Undead frightens the undead near, Divine Spark heals or hurts; a short rest gives one use back', () => {
  const cleric = {
    ...cls('cleric-t', 'Cleric', 8, [], { spellcasting: 'wis' }),
    features: [
      {
        level: 1,
        name: 'Channel Divinity',
        text: 'You start with two such effects: Divine Spark and Turn Undead. You regain one of its expended uses when you finish a Short Rest.',
      },
    ],
  };
  const paladin24 = {
    ...cls('paladin-t', 'Paladin', 10, [], { spellcasting: 'cha' }),
    features: [{ level: 1, name: 'Channel Divinity', text: 'You start with one such effect: Divine Sense.' }],
  };
  const ZOMBIE = { ...OGRE, id: 'zombie', name: 'Zombie', type: 'undead', abilities: { ...OGRE.abilities, wis: 6 } };
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { classes: [cleric, paladin24], monsters: [ZOMBIE] } as never));
  const w = setup('cleric-t', { wis: 16 });
  const { room, player, me, ogre, done } = w;
  try {
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'zombie' });
    const zombie = room.battle.tokens.find((t) => t.monsterId === 'zombie')!;
    handleMessage(room, dm, { type: 'moveToken', id: zombie.id, ...offsetToAxial(5, 7) });
    const keys = () =>
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)
        ?.features?.map((f) => f.key) ?? [];
    assert.ok(keys().includes('turn-undead') && keys().includes('divine-spark') && !keys().includes('turn-undead-2014'));
    startOn(room, me.id);
    // the zombie: Wis 11 - 2 = 9 against DC 14 (8 + 3 + 3); the ogre is no undead
    use(room, player, me, 'turn-undead');
    assert.ok(zombie.conditions.includes('frightened') && zombie.conditions.includes('incapacitated'));
    assert.equal(zombie.conditionTurns?.frightened, 10);
    assert.ok(!ogre.conditions.includes('frightened'));
    assert.equal(me.featureUsed?.['channel-divinity'], 1);
    // Divine Spark (the DM gives the action back): 1d8 (5) + 3 necrotic; the ogre's Con save 11 + 3 = 14 meets DC 14: the half
    handleMessage(room, dm, { type: 'turnAction', id: me.id, kind: 'refund', which: 'action' });
    use(room, dm, me, 'divine-spark', { targetId: ogre.id, mode: 'necrotic' });
    assert.equal(ogre.hp, 59 - 4);
    handleMessage(room, dm, { type: 'turnAction', id: me.id, kind: 'refund', which: 'action' });
    failsWith(() => use(room, dm, me, 'divine-spark', { targetId: ogre.id, mode: 'heal' }), /nincs több használat/);
    // a short rest: one use back, not both
    handleMessage(room, dm, { type: 'endCombat' });
    shortRest(room, player, me, 0);
    assert.equal(me.featureUsed?.['channel-divinity'], 1);
    // a paladin's Channel Divinity has no Turn Undead
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, classId: 'paladin-t' });
    assert.ok(!keys().some((k) => k.startsWith('turn-undead') || k === 'divine-spark'));
  } finally {
    done();
    setCatalog(prev);
  }
});

test('Indomitable: armed ahead, it rolls the next failed save again (2024: plus the level), spends a use and is put away', () => {
  const fighter = {
    ...cls('fighter-ind', 'Fighter', 10, []),
    features: [
      {
        level: 9,
        name: 'Indomitable',
        text: 'If you fail a saving throw, you can reroll it with a bonus equal to your Fighter level. You must use the new roll.',
      },
    ],
  };
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { classes: [fighter] } as never));
  const w = setup('fighter-ind', { con: 14 }, [], 9);
  const { room, player, me, ogre, done } = w;
  try {
    const view = () =>
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)
        ?.features?.find((f) => f.key === 'indomitable');
    assert.deepEqual([view()?.left, view()?.max, view()?.active], [1, 1, undefined]);
    const hitAndSave = () => {
      me.conditions.push('concentrating');
      me.concentration = 'Bless';
      handleMessage(room, dm, slash(ogre.id, me.id));
      handleMessage(room, player, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 1 } });
    };
    const answer = (use: boolean) => handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use } });
    // not armed: the player is asked after the failed save; the spell waits for the answer; no: lost, the use stays
    hitAndSave();
    assert.ok(me.conditions.includes('concentrating'));
    assert.deepEqual(
      me.asks?.map((a) => a.kind),
      ['indomitable'],
    );
    answer(false);
    assert.ok(!me.conditions.includes('concentrating'));
    assert.equal(me.featureUsed?.indomitable, undefined);
    // asked, yes: rolled again, the same as armed
    hitAndSave();
    answer(true);
    assert.ok(me.conditions.includes('concentrating'));
    assert.equal(me.featureUsed?.indomitable, 1);
    delete me.featureUsed;
    // armed: the failed save (1 + bonus < 10) is rolled again, 11 + bonus + 9 keeps the spell
    use(room, player, me, 'indomitable');
    assert.equal(view()?.active, true);
    hitAndSave();
    assert.ok(me.conditions.includes('concentrating'));
    assert.ok(log(room).some((l) => /Indomitable: a sikertelen CON-mentőt \(\d+\) újradobja: d20 \[11\] \+\d+ \+9 \(szint\)/.test(l)));
    assert.equal((me as Token).featureUsed?.indomitable, 1);
    assert.equal(me.indomitable, undefined);
    // no use left: it cannot be armed, and the next failed save stands
    failsWith(() => use(room, player, me, 'indomitable'), /nincs több használat/);
    hitAndSave();
    assert.ok(!me.conditions.includes('concentrating'));
    // a 2014 text (no Fighter level): the other rule, the roll without a bonus
    const book = getCharacterBook();
    fighter.features[0].text = 'Beginning at 9th level, you can reroll a saving throw that you fail.';
    setCatalog(mergeCatalogs(prev, { classes: [fighter] } as never));
    book.put({ ...book.get(me.characterId!)! });
    const keys =
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)
        ?.features?.map((f) => f.key) ?? [];
    assert.ok(keys.includes('indomitable-2014') && !keys.includes('indomitable'));
  } finally {
    done();
    setCatalog(prev);
  }
});

test('Font of Magic: a slot turns into sorcery points (2024: no action), points into a spent slot (bonus action); never above the maximum', () => {
  const sorcerer = {
    ...cls('sorcerer-t', 'Sorcerer', 6, [], { spellcasting: 'cha', caster: 'full' }),
    features: [
      {
        level: 2,
        name: 'Font of Magic',
        text: 'You have 2 Sorcery Points, and you gain more as you reach higher levels, as shown in the Sorcery Points column of the Sorcerer Features table.',
      },
    ],
  } as ClassDef;
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { classes: [sorcerer] } as never));
  const w = setup('sorcerer-t', { cha: 16 });
  const { room, player, me, done } = w;
  try {
    const font = () =>
      buildView(room, player, new Set())
        .battle.tokens.find((t) => t.id === me.id)
        ?.features?.find((f) => f.key === 'font-of-magic');
    assert.deepEqual([font()?.left, font()?.max], [5, 5]);
    // full: a slot gives nothing
    failsWith(() => use(room, player, me, 'font-of-magic', { mode: 'toPoints', slot: 1 }), /tele vannak/);
    // points into a slot: only a spent one, 5th level at most
    failsWith(() => use(room, player, me, 'font-of-magic', { mode: 'toSlot', slot: 2 }), /Nincs elhasznált 2\./);
    me.slotsUsed = [0, 1, 0, 0, 0, 0, 0, 0, 0];
    startOn(room, me.id);
    use(room, player, me, 'font-of-magic', { mode: 'toSlot', slot: 2 });
    assert.equal(me.slotsUsed, undefined);
    assert.equal(me.featureUsed?.sorcery, 3);
    assert.equal(me.bonusUsed, true);
    me.slotsUsed = [1, 0, 0, 0, 0, 0, 0, 0, 0];
    failsWith(() => use(room, player, me, 'font-of-magic', { mode: 'toSlot', slot: 1 }), /bónusz cselekvésedet már/);
    me.slotsUsed = undefined;
    // a 3rd level slot gives 3 points back (2024: no action, the bonus action is already gone)
    use(room, player, me, 'font-of-magic', { mode: 'toPoints', slot: 3 });
    assert.equal(me.featureUsed?.sorcery, undefined);
    assert.equal(me.slotsUsed?.[2], 1);
    assert.ok(log(room).some((l) => /3\. szintű varázshelyet varázslópontokká alakít: 5 pont/.test(l)));
  } finally {
    done();
    setCatalog(prev);
  }
});

test('weapon and armor training: no proficiency bonus with an untrained weapon; untrained armor gives disadvantage and stops spellcasting', () => {
  const w = setup('warlock', { cha: 16, str: 14, dex: 12 }, ['club-t', 'greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    const flame = spellOf(
      'flame-t',
      'Sacred Flame',
      0,
      'Flame-like radiance descends on a creature that you can see within range. The target must succeed on a Dexterity saving throw or take 1d8 Radiant damage.',
      { save: { ability: 'dex', half: false }, damage: [{ dice: '1d8', flat: 0, type: 'radiant' }], duration: 'Azonnali' },
    );
    setCatalog(mergeCatalogs(getCatalog(), { spells: [flame] } as never));
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, spells: ['flame-t'] });
    const opt = (name: string) => attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith(name))!;
    // a warlock is trained with simple weapons (the club: Str +2, proficiency +3), not with a greatsword (Str +2 only)
    assert.deepEqual([opt('club-t').bonus, opt('club-t').untrained], [5, undefined]);
    assert.deepEqual([opt('greatsword-t').bonus, opt('greatsword-t').untrained], [2, true]);
    // light armor is fine
    const wear = (name: string, ac: number, dexCap: number | null) =>
      book.put({
        ...book.get(me.characterId!)!,
        equipment: [
          ...book.get(me.characterId!)!.equipment.filter((e) => e.kind === 'item'),
          { id: 'arm', name, qty: 1, kind: 'armor', equipped: true, ac, dexCap },
        ],
      });
    wear('Leather Armor', 11, null);
    startOn(room, me.id);
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'flame-t', targetIds: [ogre.id] });
    // chain mail: no spell, disadvantage on the attack and on a Dexterity save
    wear('Chain Mail', 16, 0);
    handleMessage(room, dm, { type: 'nextTurn' });
    startOn(room, me.id);
    failsWith(
      () => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'flame-t', targetIds: [ogre.id] }),
      /nem jártas ebben a páncélban \(Chain Mail\)/,
    );
    handleMessage(room, player, swing(w, opt('club-t').id, { d20: [12, 3] }));
    assert.ok(
      log(room).some((l) => l.includes('páncél jártasság nélkül')),
      log(room).slice(-3).join('\n'),
    );
    handleMessage(room, dm, { type: 'cast', casterId: ogre.id, spellId: 'flame-t', targetIds: [me.id] });
    assert.ok(
      log(room).some((l) => /DEX mentő d20 \[\d+\] \(hátrány: \d+, \d+\)/.test(l)),
      log(room).slice(-3).join('\n'),
    );
  } finally {
    done();
  }
});

const withSub = (w: Ctx, subclassId: string, extra: Partial<Character> = {}) => {
  const book = getCharacterBook();
  book.put({ ...book.get(w.me.characterId!)!, subclassId, ...extra });
};

test('Life Domain: Disciple of Life and Blessed Healer add to a slot heal; Preserve Life shares 5 × level up to half the maximum', () => {
  const w = setup('cleric-life', { wis: 16 }, [], 6);
  const { room, player, me, friend, done } = w;
  try {
    const cure = spellOf('cure-t', 'Cure Wounds', 1, 'A creature you touch regains a number of Hit Points.', {
      range: 'Érintés',
      heal: { dice: '2d8', addMod: true },
    });
    setCatalog(mergeCatalogs(getCatalog(), { spells: [cure] } as never));
    withSub(w, 'life', { spells: ['cure-t'] });
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(5, 6) });
    friend.hp = 5;
    me.hp = 10;
    // 2d8 [5, 5] + Wis 3 + Disciple of Life (2 + 1) = 16; the cleric heals 2 + 1 too
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'cure-t', targetIds: [friend.id], slot: 1 });
    assert.deepEqual([friend.hp, me.hp], [21, 13]);
    assert.ok(log(room).some((l) => l.includes('Disciple of Life: +3')));
    // Preserve Life: 30 HP; the mate first (2/40 -> 20), then the cleric (13 -> half of the maximum)
    friend.hp = 2;
    use(room, player, me, 'preserve-life');
    assert.deepEqual([friend.hp, me.hp, me.maxHp], [20, 22, 45]);
    failsWith(() => use(room, player, me, 'preserve-life'), /fele alatt/);
  } finally {
    done();
  }
});

test('Evocation: Potent Cantrip halves a saved or (2024) missed cantrip; Empowered Evocation adds Intelligence to an evocation spell', () => {
  const w = setup('wizard-evo', { int: 16 }, [], 10);
  const { room, player, me, ogre, done } = w;
  try {
    const bolt = spellOf('bolt-t', 'Fire Bolt', 0, 'Make a ranged spell attack.', {
      attack: 'ranged',
      damage: [{ dice: '1d10', flat: 0, type: 'fire' }],
      duration: 'Azonnali',
      school: 'V',
    });
    const flame = spellOf('flame-t', 'Sacred Flame', 0, 'Dexterity saving throw.', {
      save: { ability: 'dex', half: false },
      damage: [{ dice: '1d8', flat: 0, type: 'radiant' }],
      duration: 'Azonnali',
    });
    const burn = spellOf('burn-t', 'Burning Hands', 1, 'Dexterity saving throw.', {
      save: { ability: 'dex', half: true },
      damage: [{ dice: '2d6', flat: 0, type: 'fire' }],
      duration: 'Azonnali',
      school: 'V',
    });
    setCatalog(mergeCatalogs(getCatalog(), { spells: [bolt, flame, burn] } as never));
    withSub(w, 'evo', { spells: ['bolt-t', 'flame-t', 'burn-t'] });
    // a failed save: 2d6 [4, 4] + Int 3 = 11
    let hp = ogre.hp;
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'burn-t', targetIds: [ogre.id], slot: 1 });
    assert.equal(hp - ogre.hp, 11);
    // a saved cantrip: the 2d8 [8, 8] of level 10 halves to 8
    setAttackRng(() => 0.99);
    hp = ogre.hp;
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'flame-t', targetIds: [ogre.id] });
    assert.equal(hp - ogre.hp, 8);
    assert.ok(log(room).some((l) => l.includes('(a fele: Potent Cantrip)')));
    // a missed cantrip (a 1): 2d10 [10, 6] + Int 3 (Fire Bolt is an evocation) = 19, the half is 9 (shot from afar: next to the ogre a
    // ranged spell attack goes with disadvantage)
    ogre.q += 3;
    const seq = [0, 0.99];
    setAttackRng(() => seq.shift() ?? 0.5);
    hp = ogre.hp;
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'bolt-t', targetIds: [ogre.id] });
    assert.equal(hp - ogre.hp, 9);
    assert.ok(log(room).some((l) => l.includes('Potent Cantrip:')));
  } finally {
    done();
  }
});

test('Champion: Remarkable Athlete rolls initiative with advantage; Survivor heals a bloodied hero at the turn start, Defy Death', () => {
  const w = setup('fighter-ch', { con: 14 }, [], 18);
  const { room, me, done } = w;
  try {
    withSub(w, 'champion');
    // Defy Death: advantage (18 and the server's 11), the 18 counts as a 20
    me.hp = 0;
    me.deathSaves = { successes: 0, failures: 0 };
    handleMessage(room, dm, { type: 'deathSave', id: me.id, d20: 18 });
    assert.equal(me.hp, 1);
    assert.ok(log(room).some((l) => l.includes('Defy Death: előny (18, 11), a 18 20-nak számít')));
    me.initiative = null;
    handleMessage(room, w.player, { type: 'rollInitiative', ids: [me.id] });
    assert.ok(log(room).some((l) => l.includes('Kezdeményezés') && l.includes('Remarkable Athlete')));
    me.hp = 10;
    handleMessage(room, dm, { type: 'startCombat' });
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(me.hp, 17); // 5 + Con 2
  } finally {
    done();
  }
});

test('Fiend: Dark One’s Blessing gives temporary hit points for a dropped enemy; Assassin: advantage and the level on a first-round Sneak Attack', () => {
  const f = setup('warlock-fiend', { cha: 16 }, ['club-t']);
  try {
    withSub(f, 'fiend');
    f.ogre.hp = 1;
    const club = attackOptionsForActor(f.room, f.player, f.me.id).find((o) => o.name.startsWith('club-t'))!;
    handleMessage(f.room, f.player, swing(f, club.id));
    assert.equal(f.ogre.hp, 0);
    assert.equal(f.me.tempHp, 8); // Cha 3 + level 5
  } finally {
    f.done();
  }
  const w = setup('rogue-as', { dex: 16 }, ['dagger-t']);
  const { room, player, me, done } = w;
  try {
    withSub(w, 'assassin');
    startOn(room, me.id);
    const dagger = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('dagger-t'))!;
    handleMessage(room, player, swing(w, dagger.id, { d20: [12, 3] }));
    const lines = log(room).slice(-8).join('\n');
    assert.match(lines, /előny: Assassinate/);
    assert.match(lines, /\+5: Assassinate, első kör/);
  } finally {
    done();
  }
});

test('monster statblocks: Pack Tactics, a hit that grapples or asks a save, Magic Resistance, Regeneration, Undead Fortitude', () => {
  const w = setup('fighter-en', {}, []);
  const { room, me, friend, ogre, done } = w;
  try {
    const beast = {
      ...OGRE,
      traits: [
        {
          name: 'Pack Tactics',
          text: 'The ogre has advantage on an attack roll against a creature if at least one of its allies is within 5 feet of the creature.',
        },
        { name: 'Magic Resistance', text: 'The ogre has advantage on saving throws against spells and other magical effects.' },
        {
          name: 'Regeneration',
          text: "The ogre regains 10 hit points at the start of its turn. If the ogre takes acid or fire damage, this trait doesn't function at the start of the ogre's next turn.",
        },
        {
          name: 'Undead Fortitude',
          text: 'If damage reduces the ogre to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken ...',
        },
      ],
      actions: [
        {
          name: 'Constrict',
          text: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 13 (2d8 + 4) bludgeoning damage, and the target is grappled (escape DC 16). Until this grapple ends, the creature is restrained.',
        },
        {
          name: 'Bite',
          text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. On a failed save, the target is poisoned for 1 minute.',
        },
        {
          name: 'Claws',
          text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.',
        },
      ],
    };
    setCatalog(mergeCatalogs(getCatalog(), { monsters: [beast] } as never));
    me.hp = me.maxHp = 60;
    // a pc ally next to the hero is no pack mate of the ogre; a second ogre is
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: me.id, attackId: 'm0', d20: [15] });
    assert.ok(
      !log(room)
        .slice(-6)
        .some((l) => l.includes('Pack Tactics')),
    );
    assert.ok(me.conditions.includes('grappled') && me.conditions.includes('restrained'));
    assert.ok(log(room).some((l) => l.includes('megragadva (szabadulás DC 16)')));
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre' });
    const mate = room.battle.tokens.filter((t) => t.monsterId === 'ogre').find((t) => t.id !== ogre.id)!;
    handleMessage(room, dm, { type: 'moveToken', id: mate.id, ...offsetToAxial(4, 5) });
    // the bite (1d8 [5] + 3): the hero's Con save (d20 11 + 5) beats DC 11: half of 2d8 [5, 5], not poisoned
    const hp = me.hp;
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: me.id, attackId: 'm1', d20: [15, 3] });
    assert.ok(log(room).some((l) => /előny: .*Pack Tactics/.test(l)));
    assert.ok(
      log(room).some((l) => l.includes('CON-mentője') && l.includes('sikeres, 5 sebzés (a fele)')),
      log(room).slice(-5).join('\n'),
    );
    assert.equal(hp - me.hp, 8 + 5);
    assert.ok(!me.conditions.includes('poisoned'));
    // Regeneration: +10 at its turn start, not after fire
    ogre.hp = 30;
    friend.initiative = null;
    mate.initiative = null;
    handleMessage(room, dm, { type: 'startCombat' });
    while (room.battle.combat.turnTokenId !== ogre.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(ogre.hp, 40);
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: me.id,
      targetId: ogre.id,
      custom: { name: 'Fáklya', bonus: 20, damage: '5', type: 'fire', rangeFt: 5 },
      d20: [15],
    });
    handleMessage(room, dm, { type: 'nextTurn' });
    while (room.battle.combat.turnTokenId !== ogre.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(ogre.hp, 35);
    assert.ok(log(room).some((l) => l.includes('a Regeneration most nem működik')));
    // Undead Fortitude: 5 slashing from 5 HP: DC 10, d20 11 + Con 3 = 14 -> 1 HP; radiant drops it
    ogre.hp = 5;
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: me.id,
      targetId: ogre.id,
      custom: { name: 'Kard', bonus: 20, damage: '5', type: 'slashing', rangeFt: 5 },
      d20: [15],
    });
    assert.equal(ogre.hp, 1);
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: me.id,
      targetId: ogre.id,
      custom: { name: 'Fény', bonus: 20, damage: '5', type: 'radiant', rangeFt: 5 },
      d20: [15],
    });
    assert.ok(ogre.dead);
    // Magic Resistance: the mate saves against a spell with advantage
    const flame = spellOf('flame-t', 'Sacred Flame', 0, 'Dexterity saving throw.', {
      save: { ability: 'dex', half: false },
      damage: [{ dice: '1d8', flat: 0, type: 'radiant' }],
      duration: 'Azonnali',
    });
    setCatalog(mergeCatalogs(getCatalog(), { spells: [flame] } as never));
    handleMessage(room, dm, { type: 'cast', casterId: friend.id, spellId: 'flame-t', targetIds: [mate.id] });
    assert.ok(
      log(room).some((l) => l.includes('előny – Magic Resistance')),
      log(room).slice(-4).join('\n'),
    );
    // the ghoul's claws: a failed save paralyzes, and the hero repeats it at the end of each of its turns
    setAttackRng(() => 0);
    // (the ogre's grapple, and the restraint with it, ended when it died: no advantage now)
    handleMessage(room, dm, { type: 'attack', attackerId: mate.id, targetId: me.id, attackId: 'm2', d20: [15] });
    assert.ok(me.conditions.includes('paralyzed'), log(room).slice(-4).join('\n'));
    setAttackRng(() => 0.99);
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(!me.conditions.includes('paralyzed'), log(room).slice(-4).join('\n'));
  } finally {
    done();
  }
});

test('Berserker (2024): Reckless Attack, Frenzy, Mindless Rage, Retaliation', () => {
  const w = setup('barbarian-bz', { str: 16 }, ['greatsword-t'], 10);
  const { room, player, me, ogre, done } = w;
  try {
    withSub(w, 'berserker');
    me.conditions.push('frightened');
    startOn(room, me.id);
    use(room, player, me, 'rage');
    assert.ok(!me.conditions.includes('frightened'), 'Mindless Rage ends the fear');
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    handleMessage(room, player, swing(w, sword.id, { reckless: true, d20: [12, 3] }));
    let lines = log(room).slice(-8).join('\n');
    assert.match(lines, /vakmerően támad/);
    assert.match(lines, /előny: Reckless Attack/);
    assert.match(lines, /Frenzy: \+3d6/); // rage damage +3 at level 10
    assert.ok(me.reckless);
    // the ogre attacks the reckless barbarian with advantage; its hit draws Retaliation
    handleMessage(room, dm, slash(ogre.id, me.id, { d20: [15, 2] }));
    lines = log(room).slice(-6).join('\n');
    assert.match(lines, /Reckless Attack \(célpont\)/);
    assert.ok(me.opportunity?.some((o) => o.id === ogre.id && o.react));
    assert.match(lines, /Retaliation/);
    // the rage keeps fear away while it lasts
    assert.ok(me.mindless);
  } finally {
    done();
  }
});

test('Berserker (2014): Frenzy is chosen with the rage, a bonus-action attack in later turns, exhaustion at the end', () => {
  const w = setup('barbarian-bz14', { str: 16 }, ['greatsword-t'], 5);
  const { room, player, me, done } = w;
  try {
    withSub(w, 'berserker14');
    startOn(room, me.id);
    use(room, player, me, 'rage');
    use(room, player, me, 'frenzy-2014');
    assert.ok(me.frenzy);
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    failsWith(() => handleMessage(room, player, swing(w, sword.id, { frenzy: true })), /dühöngés kezdete utáni/);
    // Reckless Attack 2014: a melee weapon attack with Strength
    handleMessage(room, player, swing(w, sword.id, { reckless: true, d20: [12, 3] }));
    assert.match(log(room).slice(-6).join('\n'), /előny: Reckless Attack/);
    failsWith(() => handleMessage(room, player, swing(w, sword.id, { reckless: true })), /első támadásától|elhasználtad/);
    while (room.battle.combat.turnTokenId !== me.id || room.battle.combat.round < 2) handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(me.raging, log(room).slice(-5).join('\n'));
    handleMessage(room, player, swing(w, sword.id, { frenzy: true }));
    assert.ok(me.bonusUsed && !me.actionUsed);
    handleMessage(room, dm, { type: 'endCombat' });
    assert.deepEqual(me.exhaustion, { level: 1, rule: '2014' }, log(room).slice(-3).join('\n'));
    assert.ok(!me.raging && !me.frenzy);
  } finally {
    done();
  }
});

test("Hunter: the sheet's Hunter's Prey and Defensive Tactics options – Colossus Slayer, Horde Breaker, Multiattack Defense, Giant Killer", () => {
  const w = setup('ranger-h', { str: 16 }, ['greatsword-t'], 7);
  const { room, player, me, ogre, done } = w;
  try {
    withSub(w, 'hunter', { options: { "hunter's prey": 'colossus-slayer', 'defensive tactics': 'multiattack-defense' } });
    startOn(room, me.id);
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    // a hurt ogre: +1d8, once a turn
    ogre.hp = 50;
    handleMessage(room, player, swing(w, sword.id));
    assert.match(log(room).slice(-6).join('\n'), /Colossus Slayer/);
    delete me.actionUsed;
    const n = log(room).length;
    handleMessage(room, player, swing(w, sword.id));
    assert.ok(
      !log(room)
        .slice(n)
        .some((l) => l.includes('Colossus Slayer')),
    );
    // Multiattack Defense (2024): after a hit, the ogre's other attacks at the hunter this turn go with disadvantage
    handleMessage(room, dm, slash(ogre.id, me.id));
    handleMessage(room, dm, slash(ogre.id, me.id, { d20: [15, 3] }));
    assert.match(log(room).slice(-4).join('\n'), /hátrány: Multiattack Defense/);
    // Horde Breaker: one more attack at another creature next to the first target
    withSub(w, 'hunter', { options: { "hunter's prey": 'horde-breaker' } });
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre' });
    const second = room.battle.tokens.filter((t) => t.monsterId === 'ogre').find((t) => t.id !== ogre.id)!;
    handleMessage(room, dm, { type: 'moveToken', id: second.id, ...offsetToAxial(6, 6) });
    while (room.battle.combat.turnTokenId !== me.id || room.battle.combat.round < 2) handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, player, swing(w, sword.id));
    failsWith(() => handleMessage(room, player, { ...swing(w, sword.id), horde: true }), /másik lény/);
    handleMessage(room, player, { ...swing(w, sword.id), targetId: second.id, horde: true });
    assert.ok(me.actionUsed && me.hordeOn);
    failsWith(() => handleMessage(room, player, { ...swing(w, sword.id), targetId: second.id, horde: true }), /Horde Breaker/);
  } finally {
    done();
  }
  // 2014: the options of the rulebook's text; Giant Killer answers a Large creature's attack
  const h = setup('ranger-h', { str: 16 }, ['greatsword-t'], 15);
  try {
    withSub(h, 'hunter14', { options: { "hunter's prey": 'giant-killer', "superior hunter's defense": 'uncanny-dodge' } });
    startOn(h.room, h.me.id);
    handleMessage(h.room, dm, slash(h.ogre.id, h.me.id, { d20: [2] }));
    assert.ok(h.me.opportunity?.some((o) => o.id === h.ogre.id && o.react));
    assert.match(log(h.room).slice(-3).join('\n'), /Giant Killer/);
  } finally {
    h.done();
  }
  // Evasion (the 2014 Superior Hunter's Defense): a Dexterity save for half damage gives none on a success
  const e = setup('ranger-h', { str: 16, dex: 16 }, ['greatsword-t'], 15);
  try {
    withSub(e, 'hunter14', { options: { "superior hunter's defense": 'evasion' } });
    const beast = {
      ...OGRE,
      actions: [
        {
          name: 'Fire Spit',
          text: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 4 (1d8) piercing damage, and the target must make a DC 5 Dexterity saving throw, taking 9 (2d8) fire damage on a failed save, or half as much damage on a successful one.',
        },
      ],
    };
    setCatalog(mergeCatalogs(getCatalog(), { monsters: [beast] } as never));
    e.me.hp = e.me.maxHp = 100;
    handleMessage(e.room, dm, { type: 'attack', attackerId: e.ogre.id, targetId: e.me.id, attackId: 'm0', d20: [15] });
    const lines = log(e.room).slice(-5).join('\n');
    assert.match(lines, /Evasion – semmi sebzés/, lines);
    assert.equal(e.me.hp, 100 - 5); // only the bite: 1d8 [5]
  } finally {
    e.done();
  }
});

test("Thief: Fast Hands is a bonus action; Thief's Reflexes gives a second turn in the first round at initiative − 10", () => {
  const w = setup('rogue-th', { dex: 16 }, ['dagger-t'], 17);
  const { room, player, me, friend, ogre, done } = w;
  try {
    withSub(w, 'thief');
    friend.initiative = 4; // the thief 15, the ogre 5, the mate 4: the second turn (5) comes before the mate
    startOn(room, me.id);
    use(room, player, me, 'fast-hands');
    assert.ok(me.bonusUsed);
    failsWith(() => use(room, player, me, 'fast-hands'), /bónusz/);
    const order: string[] = [];
    for (let i = 0; i < 5; i++) {
      handleMessage(room, dm, { type: 'nextTurn' });
      order.push(`${room.battle.combat.round}:${room.battle.combat.turnTokenId}`);
    }
    assert.deepEqual(order, [`1:${ogre.id}`, `1:${me.id}`, `1:${friend.id}`, `2:${me.id}`, `2:${ogre.id}`]);
    assert.ok(log(room).some((l) => l.includes("Thief's Reflexes")));
  } finally {
    done();
  }
});

test('Exhaustion (2014): half speed at 2, disadvantage on attacks and saves at 3, half maximum HP at 4; a long rest takes a level off; 6 is death', () => {
  const w = setup('barbarian-bz14', { str: 16 }, ['greatsword-t'], 5);
  const { room, player, me, ogre, done } = w;
  try {
    me.hp = me.maxHp;
    const full = me.maxHp;
    const set = (level: number, rule = '2014') => handleMessage(room, player, { type: 'rule', action: 'exhaustion', payload: { id: me.id, level, rule } });
    set(2);
    assert.equal(speedOf(me), 15);
    set(3);
    startOn(room, me.id);
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    handleMessage(room, player, swing(w, sword.id, { d20: [12, 3] }));
    assert.match(log(room).slice(-6).join('\n'), /hátrány: Kimerültség/);
    set(4);
    assert.equal(me.maxHp, Math.floor(full / 2));
    assert.ok(me.hp <= me.maxHp);
    // the players may not touch another's exhaustion
    assert.throws(() => handleMessage(room, w.mate, { type: 'rule', action: 'exhaustion', payload: { id: me.id, level: 0 } }), /nem a te/);
    handleMessage(room, dm, { type: 'endCombat' });
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.equal(me.exhaustion?.level, 3);
    assert.equal(me.maxHp, full);
    assert.equal(me.hp, full);
    // a monster too: at 6 it dies
    handleMessage(room, dm, { type: 'rule', action: 'exhaustion', payload: { id: ogre.id, level: 6, rule: '2014' } });
    assert.ok(ogre.dead);
  } finally {
    done();
  }
});

test('Exhaustion (2024): -2 a level on attack rolls and saving throws, -5 feet a level', () => {
  const w = setup('barbarian-bz', { str: 16 }, ['greatsword-t'], 5);
  const { room, player, me, done } = w;
  try {
    handleMessage(room, player, { type: 'rule', action: 'exhaustion', payload: { id: me.id, level: 2, rule: '2024' } });
    assert.equal(speedOf(me), 20);
    startOn(room, me.id);
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    handleMessage(room, player, swing(w, sword.id, { d20: [12] }));
    assert.match(log(room).slice(-6).join('\n'), /Kimerültség/);
  } finally {
    done();
  }
});

test('Intimidating Presence: 2024 every enemy in 30 feet (a bonus action, once a long rest); 2014 one creature, and one that saved is safe', () => {
  const w = setup('barbarian-bz', { str: 16 }, ['greatsword-t'], 10);
  const { room, player, me, ogre, friend, done } = w;
  try {
    withSub(w, 'berserker');
    setAttackRng(() => 0); // the ogre's d20 1: fails
    startOn(room, me.id);
    use(room, player, me, 'intimidating-presence');
    assert.ok(ogre.conditions.includes('frightened'));
    assert.ok(!friend.conditions.includes('frightened'), 'only the enemies');
    assert.ok(me.bonusUsed);
    assert.ok(ogre.spellHolds?.some((h) => h.spell === 'Intimidating Presence'));
    failsWith(() => use(room, player, me, 'intimidating-presence'), /nincs több használat|bónusz/);
  } finally {
    done();
  }
  const h = setup('barbarian-bz14', { str: 16, cha: 14 }, ['greatsword-t'], 10);
  try {
    withSub(h, 'berserker14');
    setAttackRng(() => 0.99); // the ogre saves
    startOn(h.room, h.me.id);
    use(h.room, h.player, h.me, 'intimidating-presence-2014', { targetId: h.ogre.id });
    assert.ok(!h.ogre.conditions.includes('frightened'));
    assert.ok(h.me.actionUsed);
    delete h.me.actionUsed;
    failsWith(() => use(h.room, h.player, h.me, 'intimidating-presence-2014', { targetId: h.ogre.id }), /24 óráig/);
  } finally {
    h.done();
  }
});

test("2024 Hunter: Hunter's Lore shows the marked creature's resistances; Superior Hunter's Prey hurts a second creature; Superior Hunter's Defense halves a hit", () => {
  const w = setup('ranger-h', { str: 16 }, ['greatsword-t'], 15);
  const { room, player, me, ogre, friend, done } = w;
  try {
    withSub(w, 'hunter', { options: { "hunter's prey": 'colossus-slayer', 'defensive tactics': 'escape-the-horde' } });
    const tough = { ...OGRE, resist: ['fire'], immune: ['poison'], vulnerable: ['cold'] };
    setCatalog(mergeCatalogs(getCatalog(), { monsters: [tough] } as never));
    me.mark = { targetId: ogre.id, spell: "Hunter's Mark", dice: '1d6', type: '' };
    const seen = buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    assert.deepEqual(seen.markLore, { resist: ['fire'], immune: ['poison'], vulnerable: ['cold'] });
    // a second ogre next to the first: the mark's d6 goes to it too, once a turn
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre' });
    const second = room.battle.tokens.filter((t) => t.monsterId === 'ogre').find((t) => t.id !== ogre.id)!;
    handleMessage(room, dm, { type: 'moveToken', id: second.id, ...offsetToAxial(7, 6) });
    second.initiative = 1;
    second.hp = second.maxHp = 59;
    startOn(room, me.id);
    const sword = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('greatsword-t'))!;
    handleMessage(room, player, swing(w, sword.id, { preyTarget: second.id }));
    assert.ok(second.hp < 59, log(room).slice(-6).join('\n'));
    assert.match(log(room).slice(-6).join('\n'), /Superior Hunter's Prey/);
    // Superior Hunter's Defense: the ogre's hit is asked about; the reaction halves it and resists slashing until the turn ends
    while (room.battle.combat.turnTokenId !== ogre.id) handleMessage(room, dm, { type: 'nextTurn' });
    me.hp = me.maxHp = 100;
    handleMessage(room, dm, slash(ogre.id, me.id));
    const ask = me.asks?.find((a) => a.kind === 'hdefense');
    assert.ok(ask, log(room).slice(-4).join('\n'));
    handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: ask!.id, use: true } });
    assert.equal(me.hp, 100 - 5); // 2d6+4 of 3s = 10, halved
    assert.ok(me.reactionUsed);
    delete ogre.actionUsed;
    delete ogre.attacksLeft;
    handleMessage(room, dm, slash(ogre.id, me.id));
    assert.equal(me.hp, 95 - 5, 'the same type is resisted the rest of the turn');
    void friend;
  } finally {
    done();
  }
});

COMBAT_FEATS.push(
  {
    id: 'cbe14',
    name: 'Crossbow Expert',
    source: 'builtin',
    text: "You ignore the loading quality of crossbows with which you are proficient. Being within 5 feet of a hostile creature doesn't impose disadvantage on your ranged attack rolls. When you use the Attack action and attack with a one-handed weapon, you can use a bonus action to attack with a hand crossbow you are holding.",
  },
  {
    id: 'cbe24',
    name: 'Crossbow Expert',
    source: 'builtin',
    text: "Ignore Loading. You ignore the Loading property of the Hand Crossbow, Heavy Crossbow, and Light Crossbow. Firing in Melee. Being within 5 feet of an enemy doesn't impose Disadvantage on your attack rolls with Crossbows. Dual Wielding. When you make the extra attack of the Light property, you can add your ability modifier to the damage of the extra attack if that attack is with a Crossbow that has the Light property and you aren't already adding that modifier to the damage.",
  },
);

test('a ranged attack next to an enemy goes with disadvantage; a loading crossbow shoots once an action; Crossbow Expert (2024) ignores both', () => {
  const w = setup('monk', { dex: 16 }, ['lxbow-t']); // Extra Attack at the 5th level
  const { room, player, me, ogre, done } = w;
  try {
    ogre.hp = ogre.maxHp = 500;
    handleMessage(room, dm, { type: 'startCombat' });
    const xbow = optionOf(w, 'lxbow-t');
    assert.equal(xbow.loading, true);
    handleMessage(room, player, swing(w, xbow.id));
    assert.ok(
      log(room).some((l) => l.includes('hátrány: közeli ellenség')),
      'the ogre stands next to the shooter',
    );
    assert.equal(me.attacksLeft, 1, 'Extra Attack: one more attack of the action');
    failsWith(() => handleMessage(room, player, swing(w, xbow.id)), /Loading/);
    withFeats(w, ['cbe24']);
    room.log.length = 0;
    handleMessage(room, player, swing(w, xbow.id));
    assert.ok(!log(room).some((l) => l.includes('közeli ellenség')), 'Firing in Melee');
    assert.equal(me.attacksLeft, undefined, 'the second shot of the action went');
  } finally {
    done();
  }
});

test('Crossbow Expert (2014): a bonus-action shot with the hand crossbow after the Attack action', () => {
  const w = setup('fighter-en', { dex: 16 }, ['dagger-t', 'hxbow-t']);
  const { room, player, me, done } = w;
  try {
    w.ogre.hp = w.ogre.maxHp = 500;
    handleMessage(room, dm, { type: 'startCombat' });
    const hand = optionOf(w, 'hxbow-t');
    failsWith(() => handleMessage(room, player, swing(w, hand.id, { crossbow: true })), /2014-es Crossbow Expert/);
    withFeats(w, ['cbe14']);
    failsWith(() => handleMessage(room, player, swing(w, hand.id, { crossbow: true })), /Előbb támadj az Attack akcióval/);
    handleMessage(room, player, swing(w, optionOf(w, 'dagger-t').id));
    handleMessage(room, player, swing(w, hand.id, { crossbow: true }));
    assert.equal(me.bonusUsed, true);
    assert.equal(me.actionUsed, true);
    assert.ok(log(room).some((l) => l.includes('Crossbow Expert: bónusz lövés')));
    failsWith(() => handleMessage(room, player, swing(w, hand.id, { crossbow: true })), /bónusz cselekvésedet/);
  } finally {
    done();
  }
});

COMBAT_FEATS.push(
  {
    id: 'ms14',
    name: 'Mage Slayer',
    source: 'builtin',
    text: 'When a creature within 5 feet of you casts a spell, you can use your reaction to make a melee weapon attack against that creature. When you damage a creature that is concentrating on a spell, that creature has disadvantage on the saving throw it makes to maintain its concentration. You have advantage on saving throws against spells cast by creatures within 5 feet of you.',
  },
  {
    id: 'ms24',
    name: 'Mage Slayer',
    source: 'builtin',
    text: "Concentration Breaker. When you damage a creature that is concentrating, it has Disadvantage on the saving throw it makes to maintain Concentration. Guarded Mind. If you fail an Intelligence, a Wisdom, or a Charisma saving throw, you can cause yourself to succeed instead. Once you use this benefit, you can't use it again until you finish a Short or Long Rest.",
  },
);

test("Mage Slayer (2014): a hurt caster's concentration save goes with disadvantage; a spell cast next to the hero draws its reaction; advantage on the save", () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withFeats(w, ['ms14']);
    ogre.hp = ogre.maxHp = 500;
    ogre.conditions.push('concentrating');
    ogre.concentration = 'Teszt';
    handleMessage(room, player, swing(w, 'w0', { dmg: [[4, 4]] }));
    assert.ok(log(room).some((l) => /Constitution mentő: 2d20 hátránnyal \(Mage Slayer\)/.test(l)));
    // the ogre casts a spell next to the hero (a Wisdom save): the hero saves with advantage, and may strike back with its reaction
    const scare = spellOf('scare-t', 'Scare', 1, 'The target must succeed on a Wisdom saving throw or be frightened.', {
      save: { ability: 'wis', half: false },
      conditions: ['frightened'],
    });
    setCatalog(mergeCatalogs(getCatalog(), { spells: [scare] } as never));
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'cast', casterId: ogre.id, spellId: 'scare-t', targetIds: [me.id], slot: 1 });
    assert.ok(
      log(room).some((l) => l.includes('WIS mentő') && l.includes('Mage Slayer')),
      'advantage on the save',
    );
    assert.ok(offeredTo(me, ogre.id));
    assert.ok(log(room).some((l) => l.includes('Ogre varázsol Hős mellett: Mage Slayer')));
  } finally {
    done();
  }
});

test('Mage Slayer (2024): Guarded Mind turns a failed mental save into a success, once until a short rest', () => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withFeats(w, ['ms24']);
    setAttackRng(() => 0); // a 1 on every d20
    const scare = spellOf('scare-t', 'Scare', 1, 'The target must succeed on a Wisdom saving throw or be frightened.', {
      save: { ability: 'wis', half: false },
      conditions: ['frightened'],
    });
    setCatalog(mergeCatalogs(getCatalog(), { spells: [scare] } as never));
    handleMessage(room, dm, { type: 'cast', casterId: ogre.id, spellId: 'scare-t', targetIds: [me.id], slot: 1 });
    assert.equal(me.asks?.[0]?.kind, 'guardedmind');
    handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use: true } });
    assert.ok(!me.conditions.includes('frightened'), 'the save succeeded');
    assert.ok(log(room).some((l) => l.includes('Guarded Mind: a sikertelen WIS-mentő')));
    handleMessage(room, dm, { type: 'cast', casterId: ogre.id, spellId: 'scare-t', targetIds: [me.id], slot: 1 });
    assert.equal(me.asks, undefined, 'spent: nothing to ask');
    assert.ok(me.conditions.includes('frightened'));
  } finally {
    done();
  }
});

COMBAT_FEATS.push(
  {
    id: 'prot24',
    name: 'Protection',
    source: 'builtin',
    text: "When a creature you can see attacks a target other than you that is within 5 feet of you, you can take a Reaction to interpose your Shield if you're holding one. You impose Disadvantage on the triggering attack roll and all other attack rolls against the target until the start of your next turn if you remain within 5 feet of the target.",
  },
  {
    id: 'icpt24',
    name: 'Interception',
    source: 'builtin',
    text: 'When a creature you can see hits another creature within 5 feet of you with an attack roll, you can take a Reaction to reduce the damage dealt to the target by 1d10 plus your Proficiency Bonus. You must be holding a Shield or a Simple or Martial weapon to use this Reaction.',
  },
);
/** The hero's mate stands next to both the hero and the ogre; the hero holds a shield (and its weapon). */
const guardSetup = (feat: string) => {
  const w = setup('fighter-en', { str: 16 }, ['greatsword-t']);
  const cell = neighbors(w.me).find((n) => distance(n, w.ogre) === 1 && !(n.q === w.ogre.q && n.r === w.ogre.r))!;
  handleMessage(w.room, dm, { type: 'moveToken', id: w.friend.id, ...cell });
  withFeats(w, [feat]);
  const book = getCharacterBook();
  const c = book.get(w.me.characterId!)!;
  book.put({ ...c, equipment: [...c.equipment, { id: 'sh-t', name: 'Shield', qty: 1, kind: 'shield', equipped: true, ac: 2, dexCap: null }] });
  w.ogre.hp = w.ogre.maxHp = 500;
  toOgre(w);
  return w;
};
const club = (w: Ctx, extra: object = {}) => ({
  type: 'attack' as const,
  attackerId: w.ogre.id,
  targetId: w.friend.id,
  custom: { name: 'Bunkó', bonus: 5, damage: '2d8+4', type: 'bludgeoning' },
  d20: [12],
  dmg: [[5, 5]],
  ...extra,
});

test('Protection (2024): the hero is asked before the roll; its shield gives the attack disadvantage, and the others until its next turn', () => {
  const w = guardSetup('prot24');
  const { room, player, me, ogre, friend, done } = w;
  try {
    handleMessage(room, dm, club(w));
    assert.equal(friend.hp, 30, 'the attack waits for the answer');
    assert.equal(me.asks?.[0]?.kind, 'protect');
    handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use: true } });
    assert.equal(me.reactionUsed, true);
    assert.equal(friend.protectedBy, me.id);
    assert.ok(log(room).some((l) => l.includes('Protection (reakció)')));
    assert.ok(log(room).some((l) => l.includes('hátrány: Protection')));
    // the next attack at the mate: no question, still disadvantage
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
    room.log.length = 0;
    handleMessage(room, dm, club(w));
    assert.equal(me.asks, undefined);
    assert.ok(log(room).some((l) => l.includes('hátrány: Protection')));
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(friend.protectedBy, undefined, "over at the protector's turn");
  } finally {
    done();
  }
});

test('Protection: a "no" lets the attack go as it was; no shield, no question', () => {
  const w = guardSetup('prot24');
  const { room, player, me, friend, done } = w;
  try {
    handleMessage(room, dm, club(w));
    handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use: false } });
    assert.equal(friend.hp, 30 - 14, '12 + 5 hits AC 14: 5 + 5 + 4');
    assert.ok(!me.reactionUsed);
    const book = getCharacterBook();
    const c = book.get(me.characterId!)!;
    book.put({ ...c, equipment: c.equipment.filter((e) => e.kind !== 'shield') });
    handleMessage(room, dm, { type: 'turnAction', id: w.ogre.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, club(w));
    assert.equal(me.asks, undefined);
    assert.equal(friend.hp, 30 - 28);
  } finally {
    done();
  }
});

test('Interception: after a hit on the mate the hero is asked; its reaction takes 1d10 + proficiency off the damage', () => {
  const w = guardSetup('icpt24');
  const { room, player, me, ogre, friend, done } = w;
  try {
    handleMessage(room, dm, club(w));
    assert.equal(friend.hp, 30, 'the damage waits for the answer');
    assert.equal(me.asks?.[0]?.kind, 'intercept');
    handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: me.id, ask: me.asks![0].id, use: true } });
    // 14 damage; 1d10 (6) + 3 = 9 off
    assert.equal(friend.hp, 30 - 5);
    assert.equal(me.reactionUsed, true);
    assert.ok(log(room).some((l) => l.includes('Interception (reakció) – 1d10 [6] +3: 9-tel kevesebb sebzés (14 → 5)')));
    // its reaction is gone: the next hit lands at once
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, club(w));
    assert.equal(me.asks, undefined);
    assert.equal(friend.hp, 25 - 14);
  } finally {
    done();
  }
});

test('Riposte: a melee miss at the Battle Master offers it a reaction attack that carries the superiority die', () => {
  const w = setup('fighter-bm', { str: 20 }, ['greatsword-t']);
  const { room, player, me, ogre, done } = w;
  try {
    withSubclass(w, 'bm');
    ogre.hp = ogre.maxHp = 500;
    failsWith(() => handleMessage(room, player, swing(w, 'w0', { maneuver: 'riposte', dmg: [[4, 4]] })), /Riposte reakció/);
    toOgre(w);
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: me.id, custom: { name: 'Bunkó', bonus: -20, damage: '1' }, d20: [2] });
    assert.ok(me.opportunity?.some((o) => o.id === ogre.id && o.riposte));
    assert.ok(log(room).some((l) => l.includes('mellé ütött Hős ellen: Riposte')));
    // the reaction: 12 + 8 = 20 hits; 2d6 [4, 4] + 5 + d8 (5)
    handleMessage(room, player, swing(w, 'w0', { reaction: true, dmg: [[4, 4]] }));
    assert.equal(ogre.hp, 500 - 18);
    assert.equal(me.reactionUsed, true);
    assert.equal(featureOf(w, 'superiority')?.left, 3);
    assert.ok(log(room).some((l) => l.includes('Riposte: +1d8 sebzés')));
  } finally {
    done();
  }
});
