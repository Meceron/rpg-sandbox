// The rarer subclass features and the Dragonborn's Breath Weapon: the auras of a paladin, the reactions that change an attack roll, the
// abilities aimed on the map (a breath, a teleport), the choices a hit offers. Every hero here is made of the features the test names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter, speedOf, type Character, type ClassDef, type ItemDef, type RaceDef } from '@rpg/shared';
import {
  addPlayer,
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
import { immuneTo, saveBonusOf } from '../src/rules/zones5e';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const monster = (id: string, extra: object = {}) => ({
  id,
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
  ...extra,
});
const weapon = (id: string, name: string, damage: string, properties: string[] = [], mastery: string[] = []): ItemDef => ({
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
  mastery,
  text: '',
});
const spellOf = (id: string, name: string, level: number, extra: object = {}) => ({
  id,
  name,
  source: 'builtin',
  level,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  ...extra,
});
const SPELLS = [
  spellOf('sacred-t', 'Sacred Flame', 0, { save: { ability: 'dex', half: false }, damage: [{ dice: '1d8', flat: 0, type: 'radiant' }] }),
  spellOf('bolt-t', 'Fire Bolt', 0, { attack: 'ranged', damage: [{ dice: '1d10', flat: 0, type: 'fire' }] }),
  spellOf('shock-t', 'Lightning Touch', 1, { save: { ability: 'con', half: true }, damage: [{ dice: '2d8', flat: 0, type: 'lightning' }] }),
  spellOf('foresee-t', 'Augury', 2, { school: 'D', range: 'Önmaga' }),
];
const RACES: RaceDef[] = [
  { id: 'human', name: 'Human', source: 'builtin', speed: 30, abilityBonus: {}, traits: [] },
  ...(['14', '24'] as const).map((y) => ({
    id: `dragonborn-${y}`,
    name: 'Dragonborn',
    source: 'builtin',
    speed: 30,
    abilityBonus: {},
    traits: [
      { name: 'Draconic Ancestry', text: 'Choose one type of dragon.' },
      {
        name: 'Breath Weapon',
        text:
          y === '14'
            ? "You can use your action to exhale destructive energy. After you use your breath weapon, you can't use it again until you complete a short or long rest."
            : 'When you take the Attack action on your turn, you can replace one of your attacks with an exhalation of magical energy.',
      },
    ],
  })),
];
const ITEMS: ItemDef[] = [
  weapon('greatsword-t', 'Greatsword', '2d6 slashing', ['Heavy', 'Two-Handed']),
  weapon('longsword-t', 'Longsword', '1d8 slashing', ['Versatile (1d10)']),
  weapon('dagger-t', 'Dagger', '1d4 piercing', ['Finesse', 'Light', 'Thrown (20/60)']),
];

type Feature = [name: string, text?: string];
interface Opts {
  level?: number;
  race?: string;
  cls?: Partial<ClassDef>;
  className?: string;
  equipment?: Partial<Character['equipment'][number]>[];
  sheet?: Partial<Character>;
}
/**
 * One hero with the given features next to an ogre (AC 11, 59 HP) at (5,5)/(6,5), and a companion with no sheet (AC 14, 30/40 HP) at (7,5).
 * The dice of the server: always the middle (d20 11, d4 3, d6 4, d8 5, d10 6, d12 7).
 */
function setup(features: Feature[], opts: Opts = {}) {
  const prev = getCatalog();
  const id = `cls-${++seq}`;
  const made: ClassDef = {
    id,
    name: opts.className ?? 'Fighter',
    source: 'builtin',
    hitDie: 10,
    saves: ['str', 'con'],
    skillCount: 2,
    skillOptions: [],
    features: features.map(([name, text]) => ({ level: 1, name, text: text ?? '' })),
    ...opts.cls,
  };
  setCatalog(mergeCatalogs(prev, { monsters: [monster('ogre')], classes: [made], items: ITEMS, races: RACES, spells: SPELLS } as never));
  setAttackRng(() => 0.5);
  const room: Room = createRoom(`SC${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-lyra-${++seq}`);
  const q = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    {
      name: 'Hős',
      classId: id,
      raceId: opts.race ?? 'human',
      level: opts.level ?? 5,
      abilities: { str: 16, dex: 14, con: 14, int: 16, wis: 16, cha: 16 },
      equipment: (opts.equipment ?? []).map((e) => ({ qty: 1, kind: 'item', equipped: true, name: e.itemId ?? 'x', ...e })),
      ...opts.sheet,
    },
    catalogOf('dnd5e-wow'),
    { id: `sc${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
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
  me.hp = me.maxHp = 100;
  const mate: Actor = { role: 'player', playerId: q.id };
  return { room, player, mate, me, friend, ogre, sheet };
}
type Ctx = ReturnType<typeof setup>;
/** A test of one hero: the catalog and the dice are put back whatever happens. */
function hero(name: string, features: Feature[], opts: Opts, run: (w: Ctx) => void): void {
  test(name, () => {
    const prev = getCatalog();
    try {
      run(setup(features, opts));
    } finally {
      setCatalog(prev);
      setAttackRng(Math.random);
    }
  });
}

const startOn = (room: Room, tokenId: string) => {
  if (!room.battle.combat.active) handleMessage(room, dm, { type: 'startCombat' });
  do handleMessage(room, dm, { type: 'nextTurn' });
  while (room.battle.combat.turnTokenId !== tokenId);
};
const log = (room: Room) => room.log.map((l) => l.text);
const tail = (room: Room) => log(room).slice(-12).join('\n');
/** A hand-typed attack of the DM's creature: +5, 2d6+4 of the type (the dice 3, 3: 10 damage), with this d20. */
const blow = (w: Ctx, to: { id: string }, d20: number, extra: object = {}) =>
  handleMessage(w.room, dm, {
    type: 'attack',
    attackerId: w.ogre.id,
    targetId: to.id,
    custom: { name: 'Csapás', bonus: 5, damage: '2d6+4', type: 'fire', rangeFt: 5 },
    d20: [d20],
    dmg: [[3, 3]],
    ...extra,
  } as never);
const swing = (w: Ctx, attackId: string, extra: object = {}) =>
  handleMessage(w.room, w.player, { type: 'attack', attackerId: w.me.id, targetId: w.ogre.id, attackId, d20: [12], ...extra } as never);
const feature = (w: Ctx, key: string, extra: object = {}, by: Actor = w.player) =>
  handleMessage(w.room, by, { type: 'rule', action: 'feature', payload: { id: w.me.id, key, ...extra } });
const cast = (w: Ctx, spellId: string, extra: object = {}) => handleMessage(w.room, w.player, { type: 'cast', casterId: w.me.id, spellId, ...extra } as never);
/** Answer the ask of this kind waiting on the token. */
const answer = (w: Ctx, t: { asks?: { id: string; kind: string }[]; id: string }, kind: string, use = true) => {
  const a = t.asks?.find((x) => x.kind === kind);
  assert.ok(a, `no ${kind} asked: ${JSON.stringify(t.asks)}\n${tail(w.room)}`);
  handleMessage(w.room, dm, { type: 'rule', action: 'answerAsk', payload: { id: t.id, ask: a.id, use } });
};
const failsWith = (fn: () => void, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof UserError && re.test(e.message));
const at = (c: number, r: number) => offsetToAxial(c, r);
const place = (w: Ctx, t: { id: string }, c: number, r: number) => handleMessage(w.room, dm, { type: 'moveToken', id: t.id, ...at(c, r) });

// ---------- Breath Weapon ----------

const ancestry = (colour: string) => ({ options: { 'draconic ancestry': `ancestry-${colour}` } });

hero(
  "2014 Breath Weapon: an action, the ancestry's shape and save, half on a success, once until a rest",
  [],
  { race: 'dragonborn-14', level: 6, sheet: ancestry('red') },
  (w) => {
    const { room, me, ogre } = w;
    startOn(room, me.id);
    // DC 8 + 2 + 3 = 13; the ogre's Dex save 11 - 1 = 10 fails: 3d6 of 4s
    cast(w, 'hero:breath-2014', { aim: at(6, 5) });
    assert.equal(ogre.hp, 59 - 12, tail(room));
    assert.equal(me.actionUsed, true);
    delete me.actionUsed;
    failsWith(() => cast(w, 'hero:breath-2014', { aim: at(6, 5) }), /nincs több használat/i);
    handleMessage(room, dm, { type: 'endCombat' });
    handleMessage(room, w.player, { type: 'rule', action: 'shortRest', payload: { id: me.id } });
    assert.equal(me.featureUsed?.['breath-weapon-2014'], undefined);
  },
);

hero(
  '2024 Breath Weapon: takes the place of one attack of the Attack action, a cone or a line, as many as the proficiency bonus',
  [['Extra Attack', 'You can attack twice instead of once whenever you take the Attack action on your turn.']],
  { race: 'dragonborn-24', level: 5, sheet: ancestry('blue'), equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    const { room, me, ogre, friend } = w;
    startOn(room, me.id);
    // the line reaches both (30 feet): 2d10 of 6s = 12
    cast(w, 'hero:breath:line', { aim: at(7, 5) });
    assert.equal(ogre.hp, 59 - 12, tail(room));
    assert.ok(friend.hp < 30, 'a line hits the friend too');
    assert.equal(me.attacksLeft, 1, 'the other attack of the action is left');
    assert.equal(me.featureUsed?.['breath-weapon'], 1);
    cast(w, 'hero:breath:cone', { aim: at(6, 5) });
    assert.equal(me.attacksLeft, undefined);
    failsWith(() => cast(w, 'hero:breath:cone', { aim: at(6, 5) }), /akciódat már elhasználtad/i);
  },
);

test('Breath Weapon: a hero of another race has none', () => {
  const prev = getCatalog();
  try {
    const w = setup([]);
    failsWith(() => cast(w, 'hero:breath:cone', { aim: at(6, 5) }), /nincs ilyen/i);
  } finally {
    setCatalog(prev);
  }
});

// ---------- the paladin's auras ----------

const PROTECTION: Feature = ['Aura of Protection', 'You and your allies within 10 feet gain a bonus to saving throws equal to your Charisma modifier.'];

hero('Aura of Protection: Charisma on the saves of the paladin and the allies within 10 feet, while it can act', [PROTECTION], { level: 6 }, (w) => {
  const { room, me, friend, ogre } = w;
  const own = 2 + 3; // Con 14, proficient
  assert.equal(saveBonusOf(room, me, 'con'), own + 3);
  assert.equal(saveBonusOf(room, friend, 'con'), 3, 'two hexes away');
  assert.equal(saveBonusOf(room, ogre, 'con'), 3, 'not the enemy (its own +3)');
  place(w, friend, 8, 5);
  assert.equal(saveBonusOf(room, friend, 'con'), 0, 'three hexes away');
  me.conditions.push('unconscious');
  assert.equal(saveBonusOf(room, me, 'con'), own);
});

hero(
  'Aura of Devotion: nobody of its side can be charmed in it',
  [PROTECTION, ['Aura of Devotion', "You and friendly creatures within 10 feet of you can't be charmed while you are conscious."]],
  { level: 7 },
  (w) => {
    assert.equal(immuneTo(w.room, w.friend, 'charmed'), true);
    assert.equal(immuneTo(w.room, w.friend, 'frightened'), false);
    assert.equal(immuneTo(w.room, w.ogre, 'charmed'), false);
  },
);

hero(
  'Aura of Warding (2024): the allies resist necrotic, psychic and radiant damage',
  [PROTECTION, ['Aura of Warding', 'you and your allies have Resistance to Necrotic, Psychic, and Radiant damage while in your Aura of Protection.']],
  { level: 7 },
  (w) => {
    blow(w, w.friend, 15, { custom: { name: 'Csapás', bonus: 5, damage: '2d6+4', type: 'necrotic', rangeFt: 5 } });
    assert.equal(w.friend.hp, 30 - 5, tail(w.room));
    blow(w, w.friend, 15);
    assert.equal(w.friend.hp, 25 - 10);
  },
);

hero(
  'Aura of Warding (2014): the allies resist the damage of spells, of any type',
  [['Aura of Warding', 'You and friendly creatures within 10 feet of you have resistance to damage from spells.']],
  { level: 7 },
  (w) => {
    handleMessage(w.room, dm, { type: 'cast', casterId: w.ogre.id, spellId: 'shock-t', targetIds: [w.friend.id], saveDc: 30 } as never);
    assert.equal(w.friend.hp, 30 - 5, tail(w.room));
    blow(w, w.friend, 15);
    assert.equal(w.friend.hp, 25 - 10, 'a blow is no spell');
  },
);

hero(
  'Aura of Alacrity: 10 feet for the paladin, and for an ally that starts its turn in the aura until the end of its next turn',
  [PROTECTION, ['Aura of Alacrity', 'Your Speed increases by 10 feet.']],
  { level: 7 },
  (w) => {
    assert.equal(speedOf(w.me), 40);
    startOn(w.room, w.friend.id);
    assert.equal(speedOf(w.friend), 40);
    handleMessage(w.room, dm, { type: 'nextTurn' });
    assert.equal(speedOf(w.ogre), 40, 'the ogre is no ally (its own 40)');
    assert.equal(speedOf(w.friend), 30);
  },
);

hero(
  'Undying Sentinel: 0 hit points become 1 (2024: and three times the level back), once until a long rest',
  [
    [
      'Undying Sentinel',
      'When you are reduced to 0 Hit Points and not killed outright, you can drop to 1 Hit Points instead, and you regain a number of Hit Points equal to three times your Paladin level.',
    ],
  ],
  { level: 15 },
  (w) => {
    w.me.hp = 5;
    blow(w, w.me, 18);
    assert.equal(w.me.hp, 46, tail(w.room));
    w.me.hp = 5;
    blow(w, w.me, 18);
    assert.equal(w.me.hp, 0);
  },
);

hero(
  'Glorious Defense: the reaction adds Charisma to the AC of an ally within 10 feet, and a miss lets the paladin strike back',
  [['Glorious Defense', 'You can turn defense into a sudden strike.']],
  { level: 15, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.ogre.id);
    // 10 + 5 = 15 against AC 14: a hit that +3 turns into a miss
    blow(w, w.friend, 10);
    assert.equal(w.friend.hp, 30, 'the hit waits for the answer');
    answer(w, w.me, 'glorious');
    assert.equal(w.friend.hp, 30, tail(w.room));
    assert.equal(w.me.reactionUsed, true);
    assert.equal(w.me.opportunity?.[0]?.id, w.ogre.id, 'the strike back');
    swing(w, 'w0', { reaction: true, d20: [15] });
    assert.ok(w.ogre.hp < 59, tail(w.room));
    // a hit the bonus cannot turn away asks nothing
    delete w.me.reactionUsed;
    delete w.ogre.actionUsed;
    blow(w, w.friend, 19);
    assert.equal(w.friend.hp, 20);
  },
);

hero(
  'Inspiring Smite: after a Divine Smite, 2d8 + level temporary hit points shared among the allies within 30 feet',
  [
    ['Channel Divinity', 'You can channel divine energy. Divine Sense.'],
    ['Divine Smite', ''],
    ['Inspiring Smite', 'Immediately after you cast Divine Smite, you can expend one use of your Channel Divinity and distribute Temporary Hit Points.'],
  ],
  { level: 5, className: 'Paladin', cls: { spellcasting: 'cha', caster: 'half' }, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'inspiring-smite'), /Isteni sújtás/);
    swing(w, 'w0', { smite: 1 });
    feature(w, 'inspiring-smite');
    // 5 + 5 + 5 = 15 between the two of them
    assert.equal((w.me.tempHp ?? 0) + (w.friend.tempHp ?? 0), 15, tail(w.room));
    assert.equal(w.me.featureUsed?.['channel-divinity'], 1);
  },
);

// ---------- Wild Heart: Eagle ----------

hero(
  'Eagle (2024 Wild Heart): the rage begins with Disengage and Dash; later both take a bonus action',
  [
    ['Rage', 'You can imbue yourself with a primal power called Rage ...'],
    ['Rage of the Wilds', 'Bear. ...\nEagle. ...\nWolf. ...'],
  ],
  { sheet: { options: { 'rage of the wilds': 'wilds-eagle' } } },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'wilds-eagle'), /dühöngés/i);
    feature(w, 'rage');
    assert.equal(w.me.disengaged, true);
    assert.equal(w.me.dashes, 1);
    delete w.me.bonusUsed;
    feature(w, 'wilds-eagle');
    assert.equal(w.me.dashes, 2);
    assert.equal(w.me.bonusUsed, true);
  },
);

// ---------- clerics ----------

const CLERIC = { className: 'Cleric', cls: { spellcasting: 'wis', caster: 'full' } as Partial<ClassDef> };

hero(
  'Radiance of the Dawn: 2d10 + the level radiant to every enemy within 30 feet, half on a save, a Channel Divinity',
  [['Channel Divinity: Radiance of the Dawn', 'As an action, you present your holy symbol.']],
  { ...CLERIC, level: 5 },
  (w) => {
    startOn(w.room, w.me.id);
    // DC 14; the ogre 11 + 3 = 14 saves: (12 + 5) / 2
    cast(w, 'hero:radiance');
    assert.equal(w.ogre.hp, 59 - 8, tail(w.room));
    assert.equal(w.friend.hp, 30, 'the ally is spared');
    assert.equal(w.me.featureUsed?.['channel-divinity'], 1);
  },
);

const FLARE24: Feature = [
  'Warding Flare',
  'When a creature that you can see within 30 feet of yourself makes an attack roll, you can take a Reaction to impose Disadvantage on the attack roll.',
];
hero(
  'Warding Flare (2024): disadvantage on an attack at an ally; Improved: temporary hit points for it',
  [FLARE24, ['Improved Warding Flare', 'You regain all expended uses of your Warding Flare when you finish a Short Rest or Long Rest.']],
  { ...CLERIC, level: 6 },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 15);
    assert.equal(w.friend.hp, 30, 'waits for the answer');
    answer(w, w.me, 'flare');
    // two d20s of 11 + 5 hit AC 14: 10 damage, 4 + 4 + 3 of it temporary
    assert.equal(w.friend.hp, 30, tail(w.room));
    assert.equal(w.friend.tempHp, 1);
    assert.equal(w.me.reactionUsed, true);
    assert.equal(w.me.featureUsed?.['warding-flare'], 1);
  },
);
hero(
  'Warding Flare (2014): only for an attack at the cleric itself',
  [
    [
      'Warding Flare',
      'When you are attacked by a creature within 30 feet of you that you can see, you can use your reaction to impose disadvantage on the attack roll.',
    ],
  ],
  { ...CLERIC, level: 3 },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 15);
    assert.equal(w.friend.hp, 20, 'nobody is asked');
    delete w.ogre.actionUsed;
    blow(w, w.me, 15);
    answer(w, w.me, 'flare', false);
    assert.equal(w.me.hp, 90);
  },
);

hero(
  'Corona of Light: enemies within 60 feet save against fire and radiant spells with disadvantage',
  [
    [
      'Corona of Light',
      'As a Magic action, you cause yourself to emit an aura of sunlight. You can use this feature a number of times equal to your Wisdom modifier.',
    ],
  ],
  { ...CLERIC, level: 17, sheet: { spells: ['sacred-t'] } },
  (w) => {
    feature(w, 'corona-of-light');
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    assert.match(tail(w.room), /DEX mentő.*hátrány/);
  },
);

hero(
  'Wrath of the Storm: the reaction burns whoever hits the cleric from next to it; Destructive Wrath makes the dice the highest',
  [
    ['Wrath of the Storm', 'you can use your reaction to cause the creature to make a Dexterity saving throw.'],
    ['Channel Divinity: Destructive Wrath', 'to deal maximum damage, instead of rolling.'],
    ['Thunderbolt Strike', 'when you deal lightning damage to a Large or smaller creature, you can also push it up to 10 feet away from you.'],
  ],
  { ...CLERIC, level: 6, sheet: { spells: ['shock-t'] } },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 15);
    answer(w, w.me, 'wrath');
    // DC 14, Dex 11 - 1 = 10 fails: 2d8 of 5s; pushed away 10 feet by the lightning (the friend stands behind it: not at all)
    assert.equal(w.ogre.hp, 59 - 10, tail(w.room));
    feature(w, 'destructive-wrath');
    delete w.me.reactionUsed;
    delete w.ogre.actionUsed;
    place(w, w.friend, 12, 12);
    blow(w, w.me, 15);
    answer(w, w.me, 'wrath');
    assert.equal(w.ogre.hp, 49 - 16, tail(w.room));
    assert.equal(w.me.featureUsed?.['channel-divinity'], 1);
    assert.deepEqual({ q: w.ogre.q, r: w.ogre.r }, at(8, 5), 'pushed two hexes');
  },
);

hero(
  'War Priest (2024): a weapon attack as a bonus action, Wisdom modifier times',
  [['War Priest', 'As a Bonus Action, you can make one attack with a weapon or an Unarmed Strike.']],
  { ...CLERIC, level: 3, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    swing(w, 'w0', { bonusAttack: 'war-priest' });
    assert.equal(w.me.bonusUsed, true);
    assert.equal(w.me.actionUsed, undefined);
    assert.equal(w.me.featureUsed?.['war-priest'], 1);
    swing(w, 'w0');
    failsWith(() => swing(w, 'w0', { bonusAttack: 'war-priest' }), /bónusz cselekvésedet már/);
  },
);
hero(
  'War Priest (2014): only after the Attack action',
  [['War Priest', 'When you use the Attack action, you can make one weapon attack as a bonus action.']],
  { ...CLERIC, level: 3, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'w0', { bonusAttack: 'war-priest' }), /Előbb támadj/);
    swing(w, 'w0');
    swing(w, 'w0', { bonusAttack: 'war-priest' });
    assert.equal(w.me.bonusUsed, true);
  },
);

hero(
  "Guided Strike: +10 turns the cleric's miss into a hit (no reaction), and in 2024 an ally's (its reaction)",
  [
    [
      'Guided Strike',
      'When you or a creature within 30 feet of you misses with an attack roll, you can expend one use of your Channel Divinity and give that roll a +10 bonus.',
    ],
  ],
  { ...CLERIC, level: 3, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    swing(w, 'w0', { d20: [2] });
    assert.equal(w.ogre.hp, 59);
    answer(w, w.me, 'guided');
    assert.ok(w.ogre.hp < 59, tail(w.room));
    assert.equal(w.me.reactionUsed, undefined);
    handleMessage(w.room, dm, { type: 'nextTurn' });
    const before = w.ogre.hp;
    handleMessage(w.room, w.mate, {
      type: 'attack',
      attackerId: w.friend.id,
      targetId: w.ogre.id,
      custom: { name: 'Bárd', bonus: 3, damage: '1d8', type: 'slashing', rangeFt: 5 },
      d20: [3],
    } as never);
    answer(w, w.me, 'guided');
    assert.ok(w.ogre.hp < before, tail(w.room));
    assert.equal(w.me.reactionUsed, true);
    assert.equal(w.me.featureUsed?.['channel-divinity'], 2);
  },
);
hero(
  "War God's Blessing (2014): the reaction gives an ally's miss +10; Avatar of Battle: half of the nonmagical weapon damage",
  [
    [
      "Channel Divinity: War God's Blessing",
      'when a creature within 30 feet of you makes an attack roll, you can use your reaction to grant that creature a +10 bonus to the roll.',
    ],
    ['Avatar of Battle', 'you gain resistance to bludgeoning, piercing, and slashing damage from nonmagical attacks.'],
  ],
  { ...CLERIC, level: 17 },
  (w) => {
    startOn(w.room, w.friend.id);
    handleMessage(w.room, w.mate, {
      type: 'attack',
      attackerId: w.friend.id,
      targetId: w.ogre.id,
      custom: { name: 'Bárd', bonus: 3, damage: '1d8', type: 'slashing', rangeFt: 5 },
      d20: [3],
    } as never);
    answer(w, w.me, 'blessing');
    assert.ok(w.ogre.hp < 59, tail(w.room));
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 15, { custom: { name: 'Bunkó', bonus: 5, damage: '2d6+4', type: 'slashing', rangeFt: 5 } });
    assert.equal(w.me.hp, 95, tail(w.room));
  },
);

hero(
  'Invoke Duplicity (2024): the illusion next to the target gives advantage; it moves with a bonus action, and swaps places',
  [
    ['Invoke Duplicity', 'As a Bonus Action, you can expend one use of your Channel Divinity to create a perfect visual illusion of yourself.'],
    ["Trickster's Transposition", 'you can teleport, swapping places with the illusion.'],
  ],
  { ...CLERIC, level: 6, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'hero:duplicity', { aim: at(6, 4) });
    assert.equal(w.me.bonusUsed, true);
    assert.deepEqual({ q: w.me.duplicate!.q, r: w.me.duplicate!.r }, at(6, 4));
    swing(w, 'w0', { d20: [2, 15] });
    assert.match(tail(w.room), /előny: Invoke Duplicity/);
    delete w.me.bonusUsed;
    cast(w, 'hero:duplicity:swap', { aim: at(7, 4) });
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(7, 4));
    assert.deepEqual({ q: w.me.duplicate!.q, r: w.me.duplicate!.r }, at(5, 5));
    assert.equal(w.me.featureUsed?.['channel-divinity'], 1, 'moving it costs no Channel Divinity');
  },
);

hero(
  'Cloak of Shadows (2014 Trickery): invisible until it attacks',
  [
    [
      'Channel Divinity: Cloak of Shadows',
      'As an action, you become invisible until the end of your next turn. You become visible if you attack or cast a spell.',
    ],
  ],
  { ...CLERIC, level: 6, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'trickery-cloak');
    assert.ok(w.me.conditions.includes('invisible'));
    delete w.me.actionUsed;
    swing(w, 'w0', { d20: [2, 15] });
    assert.ok(!w.me.conditions.includes('invisible'), tail(w.room));
    assert.ok(w.ogre.hp < 59, 'the attack still went with advantage');
  },
);

// ---------- bards ----------

const BARD = { className: 'Bard', cls: { spellcasting: 'cha', caster: 'full' } as Partial<ClassDef> };
const INSPIRE: Feature = ['Bardic Inspiration', 'You can supernaturally inspire others.'];

hero(
  'Cutting Words: a die of Bardic Inspiration comes off the roll that hit an ally',
  [INSPIRE, ['Cutting Words', 'you can use your reaction to expend one of your uses of Bardic Inspiration, subtracting the number rolled.']],
  { ...BARD, level: 5 },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 10); // 15 vs 14, a d8 of 5
    answer(w, w.me, 'cutting');
    assert.equal(w.friend.hp, 30, tail(w.room));
    assert.equal(w.me.featureUsed?.['bardic-inspiration'], 1);
    delete w.ogre.actionUsed;
    delete w.me.reactionUsed;
    blow(w, w.friend, 18); // 23: no d8 is enough
    assert.equal(w.friend.hp, 20);
  },
);

hero(
  'Peerless Skill (2024): the bard adds the die to its own miss; it is kept when it is not enough',
  [INSPIRE, ['Peerless Skill', 'When you make an ability check or attack roll and fail, you can expend one use of Bardic Inspiration.']],
  { ...BARD, level: 14, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    // +3 +5 = 8: a 2 makes 10 vs 11, the d10 of 6 is enough
    swing(w, 'w0', { d20: [2] });
    answer(w, w.me, 'peerless');
    assert.ok(w.ogre.hp < 59, tail(w.room));
    assert.equal(w.me.featureUsed?.['bardic-inspiration'], 1);
  },
);

const VALOR: Feature = [
  'Combat Inspiration',
  'A creature that has a Bardic Inspiration die from you can use it for one of the following effects. Defense. Offense.',
];
hero('Combat Inspiration: the die on the AC against a hit (a reaction), or on the damage of a hit', [INSPIRE, VALOR], { ...BARD, level: 5 }, (w) => {
  feature(w, 'bardic-inspiration', { targetId: w.friend.id });
  startOn(w.room, w.ogre.id);
  blow(w, w.friend, 10);
  answer(w, w.friend, 'combatinsp');
  assert.equal(w.friend.hp, 30, tail(w.room));
  assert.equal(w.friend.inspiration, undefined);
  startOn(w.room, w.me.id);
  feature(w, 'bardic-inspiration', { targetId: w.friend.id });
  handleMessage(w.room, dm, { type: 'nextTurn' });
  handleMessage(w.room, w.mate, {
    type: 'attack',
    attackerId: w.friend.id,
    targetId: w.ogre.id,
    custom: { name: 'Bárd', bonus: 3, damage: '1d8', type: 'slashing', rangeFt: 5 },
    d20: [15],
    onHit: ['inspire'],
  } as never);
  assert.equal(w.ogre.hp, 59 - 5 - 5, tail(w.room));
  assert.equal(w.friend.inspiration, undefined);
});

hero(
  "Valor (2024): a cantrip in place of an attack, and Battle Magic's bonus attack after a spell of an action",
  [
    [
      'Extra Attack',
      'You can attack twice instead of once whenever you take the Attack action on your turn. In addition, you can cast one of your cantrips that has a casting time of an action in place of one of those attacks.',
    ],
    ['Battle Magic', 'After you cast a spell that has a casting time of an action, you can make one attack with a weapon as a Bonus Action.'],
  ],
  { ...BARD, level: 14, equipment: [{ itemId: 'longsword-t' }], sheet: { spells: ['bolt-t'] } },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'w0', { bonusAttack: 'battle-magic' }), /varázsolj/i);
    cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
    assert.equal(w.me.attacksLeft, 1, tail(w.room));
    swing(w, 'w0', { bonusAttack: 'battle-magic' });
    assert.equal(w.me.bonusUsed, true);
    assert.equal(w.me.attacksLeft, 1);
  },
);
