// The rarer subclass features and the Dragonborn's Breath Weapon: the auras of a paladin, the reactions that change an attack roll, the
// abilities aimed on the map (a breath, a teleport), the choices a hit offers. Every hero here is made of the features the test names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acOf,
  distance,
  mergeCatalogs,
  offsetToAxial,
  sanitizeCharacter,
  speedOf,
  type Character,
  type ClassDef,
  type ItemDef,
  type RaceDef,
} from '@rpg/shared';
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
import { attackOptionsFor } from '../src/rules/dnd5e';
import { buildView } from '../src/roomView';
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
/** The three beasts of a Beast Master, as the importer writes them (the numbers of the ranger are still words). */
const COMPANIONS = (
  [
    [
      'Land',
      'M',
      40,
      '1d8 + 2 plus your Wisdom modifier Bludgeoning, Piercing, or Slashing damage (your choice). If the beast moved at least 20 feet straight toward the target before the hit, the target takes an extra 1d6 damage, and the target has the Prone condition if it is a Large or smaller creature.',
    ],
    [
      'Sea',
      'M',
      5,
      '1d6 + 2 plus your Wisdom modifier Bludgeoning or Piercing damage (your choice), and the target has the Grappled condition (escape DC equals your spell save DC).',
    ],
    ['Sky', 'S', 10, '1d4 + 3 plus your Wisdom modifier Slashing damage.'],
  ] as const
).map(([kind, size, speed, hit]) =>
  monster(`beast-${kind.toLowerCase()}-t`, {
    name: `Beast of the ${kind}`,
    size,
    type: 'beast',
    ac: 10,
    hp: 1,
    speed,
    abilities: { str: 14, dex: 14, con: 15, int: 8, wis: 14, cha: 11 },
    actions: [{ name: "Beast's Strike", text: `Közelharci támadás: Bonus equals your spell attack modifier, reach 5 ft. Találat: ${hit}` }],
  }),
);
const CLAW_BEAST = monster('claw-t', {
  name: 'Claw Beast',
  type: 'beast',
  actions: [{ name: 'Claw', text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage.' }],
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
  setCatalog(
    mergeCatalogs(prev, { monsters: [monster('ogre'), CLAW_BEAST, ...COMPANIONS], classes: [made], items: ITEMS, races: RACES, spells: SPELLS } as never),
  );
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
  'The auras are listed among the active effects of whoever stands in them (#2), and go when it walks out',
  [PROTECTION, ['Aura of Devotion', "You and friendly creatures within 10 feet of you can't be charmed while you are conscious."]],
  { level: 7 },
  (w) => {
    const { room, me, friend, ogre, mate } = w;
    const aurasOf = (id: string) => buildView(room, mate, new Set()).battle.tokens.find((t) => t.id === id)?.auras;
    assert.deepEqual(
      aurasOf(friend.id)?.map((a) => [a.name, a.what, a.by]),
      [
        ['Aura of Protection', '+3 a mentőkre', me.id],
        ['Aura of Devotion', 'nem bájolható el', me.id],
      ],
    );
    assert.equal(aurasOf(me.id)?.length, 2);
    assert.equal(aurasOf(ogre.id), undefined, 'not the enemy');
    place(w, friend, 8, 5);
    assert.equal(aurasOf(friend.id), undefined, 'out of the aura');
  },
);

hero(
  'Fancy Footwork (#7): the creature it made a melee attack at cannot strike when it walks away in the turn',
  [
    [
      'Fancy Footwork',
      "During your turn, if you make a melee attack against a creature, that creature can't make Opportunity Attacks against you for the rest of your turn.",
    ],
  ],
  { equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    const { room, me, ogre } = w;
    delete ogre.monsterId; // a plain token: the attack would stay an offer
    startOn(room, me.id);
    blow(w, ogre, 2, { attackerId: me.id });
    place(w, me, 2, 5);
    assert.equal(ogre.opportunity, undefined);
    // the next turn starts over
    startOn(room, ogre.id);
    place(w, me, 5, 5);
    startOn(room, me.id);
    place(w, me, 2, 5);
    assert.deepEqual(
      (w.ogre as { opportunity?: { id: string }[] }).opportunity?.map((o) => o.id),
      [me.id],
    );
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

// ---------- monks ----------

const MARTIAL: Feature[] = [['Martial Arts'], ["Monk's Focus"]];
const OPEN24: Feature = ['Open Hand Technique', "Addle. The target can't make Opportunity Attack until the start of its next turn. Push. Topple."];

hero('Open Hand Technique (2024): a hit of the Flurry topples, pushes or addles the target, one of them a hit', [...MARTIAL, OPEN24], { level: 13 }, (w) => {
  const { me, ogre, room, friend } = w;
  place(w, friend, 12, 12);
  startOn(room, me.id);
  failsWith(() => swing(w, 'unarmed', { onHit: ['oh-prone'] }), /Flurry/);
  feature(w, 'flurry-of-blows');
  failsWith(() => swing(w, 'unarmed', { onHit: ['oh-prone', 'oh-push'] }), /csak az egyik/);
  // DC 8 + 5 + 3 = 16: Dex 11 - 1 fails
  swing(w, 'unarmed', { onHit: ['oh-prone'] });
  assert.ok(ogre.conditions.includes('prone'), tail(room));
  swing(w, 'unarmed', { onHit: ['oh-push'], d20: [12, 12] });
  assert.deepEqual({ q: ogre.q, r: ogre.r }, at(9, 5), tail(room));
  assert.equal(me.actionUsed, undefined);
});
hero('Open Hand: an addled creature makes no opportunity attack', [...MARTIAL, OPEN24], { level: 13 }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'flurry-of-blows');
  swing(w, 'unarmed', { onHit: ['oh-addle'] });
  handleMessage(w.room, w.player, { type: 'moveToken', id: w.me.id, ...at(3, 5) });
  assert.equal(w.ogre.opportunity, undefined, tail(w.room));
  assert.equal(w.ogre.reactionUsed, undefined);
});
hero(
  "Open Hand Technique (2014): no reactions at all until the end of the monk's next turn",
  [
    ['Martial Arts'],
    ['Ki'],
    ['Open Hand Technique', "It must succeed on a Dexterity saving throw or be knocked prone. It can't take reactions until the end of your next turn."],
  ],
  { level: 13 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'flurry-of-blows');
    swing(w, 'unarmed', { onHit: ['oh-addle'] });
    startOn(w.room, w.friend.id);
    const react = () => blow(w, w.friend, 15, { reaction: true });
    failsWith(react, /reakció/);
    startOn(w.room, w.me.id);
    startOn(w.room, w.friend.id);
    react();
  },
);
hero(
  'Wholeness of Body (2024): a bonus action, the Martial Arts die and Wisdom, Wisdom modifier times',
  [...MARTIAL, ['Wholeness of Body', 'As a Bonus Action, you can roll your Martial Arts die.']],
  { level: 6 },
  (w) => {
    w.me.hp = 50;
    startOn(w.room, w.me.id);
    feature(w, 'wholeness-of-body');
    assert.equal(w.me.hp, 50 + 5 + 3); // the 2024 die at 6th level: a d8
    assert.equal(w.me.bonusUsed, true);
    assert.equal(w.me.featureUsed?.['wholeness-of-body'], 1);
  },
);
hero(
  'Wholeness of Body (2014): an action, three times the level, once a long rest',
  [...MARTIAL, ['Wholeness of Body', 'As an action, you can regain hit points equal to three times your monk level.']],
  { level: 6 },
  (w) => {
    w.me.hp = 50;
    startOn(w.room, w.me.id);
    feature(w, 'wholeness-of-body-2014');
    assert.equal(w.me.hp, 68);
    assert.equal(w.me.actionUsed, true);
  },
);
hero(
  'Quivering Palm (2024): 4 focus on an unarmed hit, then an action: 10d12 force, half on a save',
  [...MARTIAL, ['Quivering Palm', 'you can expend 4 Focus Points to start these imperceptible vibrations. 10d12 Force damage']],
  { level: 17 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'quivering-palm'), /rezgés/);
    swing(w, 'unarmed', { onHit: ['quiver'] });
    assert.equal(w.me.featureUsed?.ki, 4);
    const hp = w.ogre.hp;
    startOn(w.room, w.me.id);
    // DC 17: Con 11 + 3 fails: 70 damage
    feature(w, 'quivering-palm');
    assert.equal(w.ogre.hp, Math.max(0, hp - 70), tail(w.room));
    failsWith(() => feature(w, 'quivering-palm'), /akció|rezgés/);
  },
);
hero(
  'Quivering Palm (2014): 3 ki, a failed save drops the creature to 0',
  [['Martial Arts'], ['Ki'], ['Quivering Palm', 'you can spend 3 ki points. If it fails, it is reduced to 0 hit points.']],
  { level: 17 },
  (w) => {
    w.ogre.maxHp = w.ogre.hp = 500;
    startOn(w.room, w.me.id);
    swing(w, 'unarmed', { onHit: ['quiver'] });
    assert.equal(w.me.featureUsed?.ki, 3);
    startOn(w.room, w.me.id);
    feature(w, 'quivering-palm-2014');
    assert.equal(w.ogre.hp, 0);
  },
);

hero(
  'Shadow Step: a bonus-action teleport, then advantage on the next melee attack of the turn',
  [...MARTIAL, ['Shadow Step', 'you can use a Bonus Action to teleport up to 60 feet.']],
  { level: 6 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => cast(w, 'hero:shadow-step', { aim: at(6, 5) }), /áll valaki/);
    failsWith(() => cast(w, 'hero:shadow-step', { aim: at(20, 5) }), /messze/);
    cast(w, 'hero:shadow-step', { aim: at(6, 6) });
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(6, 6));
    assert.equal(w.ogre.opportunity, undefined, 'a teleport draws no attack');
    assert.equal(w.me.bonusUsed, true);
    swing(w, 'unarmed', { d20: [3, 12] });
    assert.match(tail(w.room), /előny: Shadow Step/);
    assert.equal(w.me.edge, undefined);
  },
);
hero(
  'Cloak of Shadows (2024 monk): 3 focus, invisible for a minute whatever it does, and the Flurry is free',
  [...MARTIAL, ['Cloak of Shadows', 'you can expend 3 Focus Points to shroud yourself with shadows for 1 minute.']],
  { level: 17 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'shadow-cloak');
    assert.ok(w.me.conditions.includes('invisible'));
    assert.equal(w.me.featureUsed?.ki, 3);
    feature(w, 'flurry-of-blows');
    assert.equal(w.me.featureUsed?.ki, 3);
    swing(w, 'unarmed', { d20: [12, 12] });
    assert.ok(w.me.conditions.includes('invisible'));
  },
);
hero(
  'Cloak of Shadows (2014 monk): invisible until it attacks',
  [['Martial Arts'], ['Ki'], ['Cloak of Shadows', 'you can use your action to become invisible. You remain invisible until you make an attack.']],
  { level: 11 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'shadow-cloak-2014');
    assert.ok(w.me.conditions.includes('invisible'));
    startOn(w.room, w.me.id);
    swing(w, 'unarmed', { d20: [12, 12] });
    assert.ok(!w.me.conditions.includes('invisible'));
  },
);
hero(
  "Opportunist: another creature's hit next to the monk offers it a reaction attack",
  [['Opportunist', 'Whenever a creature within 5 feet of you is hit by an attack made by a creature other than you, you can use your reaction.']],
  { level: 17 },
  (w) => {
    startOn(w.room, w.friend.id);
    handleMessage(w.room, w.mate, {
      type: 'attack',
      attackerId: w.friend.id,
      targetId: w.ogre.id,
      custom: { name: 'Bárd', bonus: 9, damage: '1d8', type: 'slashing', rangeFt: 5 },
      d20: [15],
    } as never);
    assert.equal(w.me.opportunity?.[0]?.id, w.ogre.id, tail(w.room));
    swing(w, 'unarmed', { reaction: true });
    assert.equal(w.me.reactionUsed, true);
  },
);
hero(
  'Elemental Attunement: 10 more feet of reach for the fists, and a hit may drag the target; Elemental Burst: 3 martial dice in 20 feet',
  [
    ...MARTIAL,
    ['Elemental Attunement', 'At the start of your turn, you can expend 1 Focus Point.'],
    ['Elemental Burst', 'you can expend 2 Focus Points to cause elemental energy to burst.'],
    ['Elemental Epitome', 'Empowered Strikes.'],
  ],
  { level: 17 },
  (w) => {
    place(w, w.friend, 20, 15);
    place(w, w.ogre, 8, 5);
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'unarmed'), /messze/);
    feature(w, 'elemental-attunement');
    assert.equal(w.me.bonusUsed, undefined);
    // DC 17: Str 11 + 4 = 15 fails; 1d12 + 3 and one more d12 (Epitome)
    swing(w, 'unarmed', { onHit: ['el-pull'] });
    assert.deepEqual({ q: w.ogre.q, r: w.ogre.r }, at(6, 5), tail(w.room));
    assert.equal(w.ogre.hp, 59 - 10 - 7);
    const hp = w.ogre.hp;
    delete w.me.actionUsed;
    delete w.me.attacksLeft;
    cast(w, 'hero:burst:cold', { aim: at(8, 5) });
    assert.equal(w.ogre.hp, hp - 21, tail(w.room)); // 3d12 of 7s
    assert.equal(w.me.featureUsed?.ki, 3);
  },
);

// ---------- fighters ----------

const SWORD = { equipment: [{ itemId: 'longsword-t' }] };
hero(
  'War Magic (2014): a cantrip with the action, then a weapon attack as a bonus action',
  [['War Magic', 'when you use your action to cast a cantrip, you can make one weapon attack as a bonus action.']],
  { ...SWORD, level: 7, sheet: { spells: ['sacred-t'] } },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'w0', { bonusAttack: 'war-magic' }), /varázsolj/i);
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    swing(w, 'w0', { bonusAttack: 'war-magic' });
    assert.equal(w.me.bonusUsed, true);
  },
);
hero(
  'Eldritch Strike: a weapon hit makes the next save against a spell of the knight go with disadvantage, once',
  [
    [
      'Eldritch Strike',
      'When you hit a creature with an attack using a weapon, that creature has Disadvantage on the next saving throw it makes against a spell you cast.',
    ],
  ],
  { ...SWORD, level: 10, sheet: { spells: ['sacred-t'] } },
  (w) => {
    startOn(w.room, w.me.id);
    swing(w, 'w0');
    startOn(w.room, w.me.id);
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    assert.match(tail(w.room), /Eldritch Strike – hátrány/);
    const n = log(w.room).length;
    delete w.me.actionUsed;
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    assert.doesNotMatch(log(w.room).slice(n).join('\n'), /Eldritch Strike/);
  },
);
hero(
  'Arcane Charge: the Action Surge brings a 30-foot teleport',
  [['Action Surge'], ['Arcane Charge', 'you gain the ability to teleport up to 30 feet to an unoccupied space you can see when you use your Action Surge.']],
  { ...SWORD, level: 15 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => cast(w, 'hero:arcane-charge', { aim: at(6, 6) }), /nincs ilyen/i);
    swing(w, 'w0');
    feature(w, 'action-surge');
    cast(w, 'hero:arcane-charge', { aim: at(6, 6) });
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(6, 6));
    assert.equal(w.me.actionUsed, undefined);
    failsWith(() => cast(w, 'hero:arcane-charge', { aim: at(5, 5) }), /nincs ilyen/i);
  },
);

const PSI: Feature = ['Psionic Power', 'You harbor a wellspring of psionic energy within yourself.'];
hero(
  'Psi Warrior: Psionic Strike adds a die and Intelligence once a turn, Telekinetic Thrust moves the target; one die comes back with a short rest',
  [PSI, ['Psionic Strike'], ['Telekinetic Thrust'], ['Extra Attack', 'You can attack twice instead of once whenever you take the Attack action on your turn.']],
  { ...SWORD, level: 13 },
  (w) => {
    place(w, w.friend, 12, 12);
    startOn(w.room, w.me.id);
    // 1d8 + 3 = 8, then 1d10 + 3 = 9 force; DC 8 + 3 + 5 = 16: Str 15 fails
    swing(w, 'w0', { onHit: ['psi-move'] });
    assert.equal(w.ogre.hp, 59 - 8 - 9, tail(w.room));
    assert.deepEqual({ q: w.ogre.q, r: w.ogre.r }, at(8, 5));
    assert.equal(w.me.featureUsed?.psi, 1);
    place(w, w.ogre, 6, 5);
    failsWith(() => swing(w, 'w0', { onHit: ['psi'] }), /körönként|körben/i);
    handleMessage(w.room, dm, { type: 'endCombat' });
    handleMessage(w.room, w.player, { type: 'rule', action: 'shortRest', payload: { id: w.me.id } });
    assert.equal(w.me.featureUsed?.psi, undefined);
  },
);
hero(
  "Protective Field: the reaction takes a die and Intelligence off an ally's damage",
  [PSI, ['Protective Field', 'you can take a Reaction to expend one Psionic Energy Die.']],
  { level: 5 },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 15);
    assert.equal(w.friend.hp, 30, 'the damage waits');
    answer(w, w.me, 'field');
    // 10 - (5 + 3)
    assert.equal(w.friend.hp, 28, tail(w.room));
    assert.equal(w.me.reactionUsed, true);
    assert.equal(w.me.featureUsed?.psi, 1);
  },
);
hero(
  'Guarded Mind ends charm and fright for a die; Bulwark of Force gives half cover, first free, then for a die',
  [PSI, ['Guarded Mind', 'you can expend a Psionic Energy Die and end every effect'], ['Bulwark of Force', 'You can shield yourself and others.']],
  { level: 15 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'psi-guarded-mind'), /Elbájolt|Megrémült|bűvölve/);
    w.me.conditions.push('frightened');
    feature(w, 'psi-guarded-mind');
    assert.ok(!w.me.conditions.includes('frightened'));
    assert.equal(w.me.featureUsed?.psi, 1);
    const ac = acOf(w.friend);
    feature(w, 'bulwark-of-force');
    assert.equal(acOf(w.friend), ac + 2);
    assert.equal(w.me.featureUsed?.psi, 1);
    delete w.me.bonusUsed;
    feature(w, 'bulwark-of-force');
    assert.equal(w.me.featureUsed?.psi, 2);
    assert.equal(acOf(w.friend), ac + 2, 'it does not add up');
  },
);

// ---------- rogues ----------

hero(
  'Magical Ambush: an invisible caster gives disadvantage on the save',
  [['Magical Ambush', 'If you have the Invisible condition when you cast a spell on a creature, it has Disadvantage on any saving throw.']],
  { level: 9, sheet: { spells: ['sacred-t'] } },
  (w) => {
    startOn(w.room, w.me.id);
    w.me.conditions.push('invisible');
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    assert.match(tail(w.room), /Magical Ambush – hátrány/);
  },
);
const BLADES: Feature[] = [PSI, ['Psychic Blades', 'You can manifest shimmering blades of psychic energy.']];
hero(
  'Psychic Blades: a 1d6 psychic finesse weapon, thrown 60 feet, and a second of 1d4 as a bonus action; Homing Strikes spends its die only when it helps',
  [...BLADES, ['Homing Strikes', 'If this causes the attack to hit, the die is expended.']],
  { level: 9 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'psyblade', { bonusAttack: 'psychic-blade' }), /Előbb támadj/);
    swing(w, 'psyblade');
    assert.equal(w.ogre.hp, 59 - 4 - 3, tail(w.room));
    swing(w, 'psyblade', { bonusAttack: 'psychic-blade', d20: [12, 12] });
    assert.equal(w.ogre.hp, 52 - 3 - 3, tail(w.room));
    startOn(w.room, w.me.id);
    delete w.me.vexes;
    // 2 + 3 + 4 = 9 against 11: the d8 (5) is enough
    swing(w, 'psyblade', { d20: [2] });
    answer(w, w.me, 'homing');
    assert.equal(w.ogre.hp, 46 - 7, tail(w.room));
    assert.equal(w.me.featureUsed?.psi, 1);
  },
);
hero(
  'Psychic Teleportation: a die, ten feet for each point; Psychic Veil: invisible once, then for a die',
  [...BLADES, ['Psychic Teleportation'], ['Psychic Veil', 'you gain the Invisible condition for 1 hour']],
  { level: 13 },
  (w) => {
    startOn(w.room, w.me.id);
    // 1d10 = 6: 60 feet; asked for 70
    cast(w, 'hero:psychic-teleport', { aim: at(5, 19) });
    assert.equal(w.me.bonusUsed, true);
    assert.equal(w.me.featureUsed?.psi, 1);
    const far = Math.abs(at(5, 5).r - w.me.r);
    assert.equal(far, 12, 'as far as the die let it');
    feature(w, 'psychic-veil');
    assert.ok(w.me.conditions.includes('invisible'));
    assert.equal(w.me.featureUsed?.psi, 1);
  },
);
hero(
  'Rend Mind: a Sneak Attack with the blade may stun for a minute, once, then for three dice',
  [...BLADES, ['Sneak Attack'], ['Rend Mind', 'you can force that target to make a Wisdom saving throw']],
  { level: 17 },
  (w) => {
    startOn(w.room, w.me.id);
    // the friend stands next to the ogre: Sneak Attack; DC 8 + 2 + 6 = 16, Wis 11 - 2 fails
    w.ogre.hp = w.ogre.maxHp = 500;
    swing(w, 'psyblade', { onHit: ['rend'] });
    assert.ok(w.ogre.conditions.includes('stunned'), tail(w.room));
    assert.equal(w.me.featureUsed?.psi, undefined);
    startOn(w.room, w.me.id);
    w.ogre.conditions = [];
    swing(w, 'psyblade', { onHit: ['rend'], d20: [12, 12] });
    assert.equal(w.me.featureUsed?.psi, 3, tail(w.room));
  },
);

// ---------- sorcerers ----------

const FONT: Feature = ['Font of Magic'];
const SORCERER = {
  className: 'Sorcerer',
  cls: { spellcasting: 'cha', caster: 'full' } as Partial<ClassDef>,
  sheet: { spells: ['shock-t', 'bolt-t', 'foresee-t'] },
};
const mateBlow = (w: Ctx, d20: number, extra: object = {}) =>
  handleMessage(w.room, w.mate, {
    type: 'attack',
    attackerId: w.friend.id,
    targetId: w.ogre.id,
    custom: { name: 'Bárd', bonus: 3, damage: '1d8', type: 'slashing', rangeFt: 5 },
    d20: [d20],
    ...extra,
  } as never);

hero(
  'Tides of Chaos: advantage on the next d20; a spell with a slot brings it back with a Wild Magic Surge',
  [
    ['Tides of Chaos', 'give yourself Advantage on one D20 Test. If you do cast a Sorcerer spell with a spell slot, you automatically roll on the table.'],
    ['Wild Magic Surge', 'If you roll a 20, roll on the table. / Wild Magic Surge / 01–50: Your hair falls out. / 51–100: You turn blue.'],
  ],
  { ...SORCERER, level: 5, equipment: [{ itemId: 'dagger-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'tides-of-chaos');
    swing(w, 'w0', { d20: [2, 15] });
    assert.match(tail(w.room), /előny: Tides of Chaos/);
    assert.equal(w.me.tides, undefined);
    failsWith(() => feature(w, 'tides-of-chaos'), /nincs több használat/);
    startOn(w.room, w.me.id);
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    assert.match(tail(w.room), /Wild Magic Surge.*51[\s\S]*You turn blue/);
    assert.equal(w.me.featureUsed?.['tides-of-chaos'], undefined);
  },
);
hero('Wild Magic Surge: only on the d20 of its edition', [['Wild Magic Surge', 'If you roll a 20, roll on the table.']], { ...SORCERER, level: 5 }, (w) => {
  startOn(w.room, w.me.id);
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.match(tail(w.room), /Wild Magic: d20 \[11\]/);
  assert.doesNotMatch(tail(w.room), /Wild Magic Surge!/);
});
hero(
  "Bend Luck: a d4 on an ally's miss or off an enemy's hit, for a sorcery point and the reaction",
  [FONT, ['Bend Luck', 'you can take a Reaction and spend 1 Sorcery Point to roll 1d4.']],
  { ...SORCERER, level: 6 },
  (w) => {
    startOn(w.room, w.friend.id);
    mateBlow(w, 6); // 9 against 11
    answer(w, w.me, 'luck');
    assert.ok(w.ogre.hp < 59, tail(w.room));
    assert.equal(w.me.featureUsed?.sorcery, 1);
    startOn(w.room, w.ogre.id);
    delete w.me.reactionUsed;
    blow(w, w.friend, 10); // 15 against 14
    answer(w, w.me, 'luck');
    assert.equal(w.friend.hp, 30, tail(w.room));
  },
);
hero(
  'Restore Balance: the advantage of an enemy is taken away',
  [['Restore Balance', 'When a creature you can see within 60 feet of yourself is about to roll a d20 with Advantage or Disadvantage']],
  { ...SORCERER, level: 5 },
  (w) => {
    startOn(w.room, w.ogre.id);
    w.friend.conditions.push('prone');
    blow(w, w.friend, 15, { d20: [15, 3] });
    answer(w, w.me, 'balance');
    assert.match(tail(w.room), /Restore Balance/);
    assert.match(tail(w.room), /d20 \[\d+\]/);
    assert.equal(w.me.featureUsed?.['restore-balance'], 1);
    assert.equal(w.me.reactionUsed, true);
  },
);
hero('Bastion of Law: d8s for sorcery points, spent on the damage as it comes', [FONT, ['Bastion of Law']], { ...SORCERER, level: 6 }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'bastion-of-law', { targetId: w.friend.id, mode: '3' });
  assert.deepEqual(w.friend.bastion, { dice: 3, by: w.me.id });
  assert.equal(w.me.featureUsed?.sorcery, 3);
  startOn(w.room, w.ogre.id);
  blow(w, w.friend, 15); // 10 damage: two d8 of 5
  assert.equal(w.friend.hp, 30, tail(w.room));
  assert.equal(w.friend.bastion?.dice, 1);
});
hero(
  'Trance of Order: no advantage against the sorcerer, a d20 of 9 or lower counts as 10; once, then for 5 points',
  [FONT, ['Trance of Order']],
  { ...SORCERER, level: 14, equipment: [{ itemId: 'dagger-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'trance-of-order');
    swing(w, 'w0', { d20: [1] });
    assert.ok(w.ogre.hp < 59, tail(w.room));
    startOn(w.room, w.ogre.id);
    w.me.conditions.push('prone');
    blow(w, w.me, 15);
    assert.doesNotMatch(tail(w.room), /2d20/);
    startOn(w.room, w.me.id);
    feature(w, 'trance-of-order');
    assert.equal(w.me.featureUsed?.sorcery, 5);
  },
);

// ---------- warlocks ----------

const WARLOCK = { className: 'Warlock', cls: { spellcasting: 'cha', caster: 'pact' } as Partial<ClassDef> };
hero(
  'Fey Presence (2014): a 10-foot cube of fear or charm until the end of the next turn; Dark Delirium: a minute, over when it is hurt',
  [
    ['Fey Presence', 'As an action, you can cause each creature in a 10-foot cube originating from you to make a Wisdom saving throw.'],
    ['Dark Delirium', 'As an action, choose a creature that you can see within 60 feet of you.'],
  ],
  { ...WARLOCK, level: 14 },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'hero:fey-presence:frightened', { aim: at(6, 5) });
    assert.ok(w.ogre.conditions.includes('frightened'), tail(w.room));
    startOn(w.room, w.me.id);
    assert.ok(!w.ogre.conditions.includes('frightened'));
    cast(w, 'hero:dark-delirium:charmed', { targetIds: [w.ogre.id] });
    assert.ok(w.ogre.conditions.includes('charmed'), tail(w.room));
    assert.ok(w.me.conditions.includes('concentrating'));
    startOn(w.room, w.friend.id);
    mateBlow(w, 15);
    assert.ok(!w.ogre.conditions.includes('charmed'), tail(w.room));
  },
);
const STEPS: Feature = ['Steps of the Fey', 'You can cast Misty Step without expending a spell slot. Refreshing Step. Taunting Step.'];
hero(
  'Steps of the Fey: a Misty Step with a gift: temporary hit points, or a taunt; Dreadful Step from level 6',
  [STEPS, ['Misty Escape', 'Disappearing Step. Dreadful Step.']],
  { ...WARLOCK, level: 6 },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'hero:steps:refresh', { aim: at(5, 8) });
    assert.equal(w.me.tempHp, 6);
    assert.equal(w.me.featureUsed?.['steps-of-the-fey'], 1);
    startOn(w.room, w.me.id);
    cast(w, 'hero:steps:dread', { aim: at(6, 6) });
    // DC 14: Wis 11 - 2 fails: 2d10 of 6s
    assert.equal(w.ogre.hp, 59 - 12, tail(w.room));
    startOn(w.room, w.me.id);
    cast(w, 'hero:steps:taunt', { aim: at(3, 3) });
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 15);
    assert.match(tail(w.room), /hátrány: Taunting Step/);
  },
);
hero(
  'Beguiling Defenses (2024): no charm; the reaction halves a hit and turns it back',
  [['Beguiling Defenses', 'You are immune to the Charmed condition. you can take a Reaction to reduce the damage you take by half.']],
  { ...WARLOCK, level: 10 },
  (w) => {
    assert.equal(immuneTo(w.room, w.me, 'charmed'), true);
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 15);
    answer(w, w.me, 'beguiling');
    assert.equal(w.me.hp, 95, tail(w.room));
    // DC 15: Wis 9 fails
    assert.equal(w.ogre.hp, 54);
    assert.equal(w.me.featureUsed?.['beguiling-defenses'], 1);
  },
);
hero(
  'Entropic Ward: disadvantage on the attack, and a miss gives advantage back',
  [['Entropic Ward', 'When a creature makes an attack roll against you, you can use your reaction to impose disadvantage on that roll.']],
  { ...WARLOCK, level: 6, equipment: [{ itemId: 'dagger-t' }] },
  (w) => {
    startOn(w.room, w.ogre.id);
    setAttackRng(() => 0.05);
    blow(w, w.me, 15);
    answer(w, w.me, 'entropic');
    assert.equal(w.me.hp, 100, tail(w.room));
    startOn(w.room, w.me.id);
    swing(w, 'w0', { d20: [3, 12] });
    assert.match(tail(w.room), /előny: .*Entropic Ward/);
  },
);
hero(
  'Clairvoyant Combatant: a failed save ties the creature: disadvantage against the warlock, advantage for it; Thought Shield gives psychic damage back',
  [
    ['Clairvoyant Combatant', 'you can force that creature to make a Wisdom saving throw.'],
    ['Thought Shield', 'whenever a creature deals psychic damage to you, that creature takes the same amount of damage that you do.'],
  ],
  { ...WARLOCK, level: 10, equipment: [{ itemId: 'dagger-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'clairvoyant-combatant', { targetId: w.ogre.id });
    assert.equal(w.me.bond, w.ogre.id, tail(w.room));
    swing(w, 'w0', { d20: [3, 12] });
    assert.match(tail(w.room), /előny: Clairvoyant Combatant/);
    const hp = w.ogre.hp;
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 15, { custom: { name: 'Elmecsapás', bonus: 15, damage: '2d6', type: 'psychic', rangeFt: 5 }, d20: [15, 14] });
    assert.match(tail(w.room), /hátrány: Clairvoyant Combatant/);
    const took = 100 - w.me.hp;
    assert.ok(took > 0);
    assert.equal(w.ogre.hp, hp - took, tail(w.room));
  },
);

// ---------- wizards ----------

const WIZARD = { className: 'Wizard', cls: { spellcasting: 'int', caster: 'full' } as Partial<ClassDef>, sheet: { spells: ['foresee-t', 'sacred-t'] } };
hero(
  'Portent: a d20 rolled at the long rest decides the next roll of a creature; a third from level 14; one a turn',
  [
    ['Portent', 'roll two d20s and record the numbers rolled.'],
    ['Greater Portent', 'Roll three d20s.'],
  ],
  { ...WIZARD, level: 14 },
  (w) => {
    handleMessage(w.room, w.player, { type: 'longRest', id: w.me.id });
    assert.deepEqual(w.me.portent, [11, 11, 11]);
    w.me.portent = [1, 20, 7];
    startOn(w.room, w.ogre.id);
    feature(w, 'portent', { targetId: w.ogre.id, mode: '1' });
    assert.deepEqual(w.me.portent, [20, 7]);
    failsWith(() => feature(w, 'portent', { targetId: w.ogre.id, mode: '20' }), /körönként/);
    blow(w, w.friend, 19);
    assert.equal(w.friend.hp, 30, tail(w.room));
    startOn(w.room, w.me.id);
    feature(w, 'portent', { targetId: w.ogre.id, mode: '20' });
    cast(w, 'sacred-t', { targetIds: [w.ogre.id] });
    assert.equal(w.ogre.hp, 59, tail(w.room));
    assert.equal(w.ogre.foretold, undefined);
  },
);
hero(
  'Expert Divination: a divination spell with a slot of level 2 gives a lower one back',
  [['Expert Divination', 'When you cast a Divination spell using a level 2+ spell slot, you regain one expended spell slot.']],
  { ...WIZARD, level: 6 },
  (w) => {
    w.me.slotsUsed = [2, 0, 0, 0, 0, 0, 0, 0, 0];
    startOn(w.room, w.me.id);
    cast(w, 'foresee-t', { targetIds: [], slot: 2 });
    assert.deepEqual(w.me.slotsUsed.slice(0, 2), [1, 1], tail(w.room));
  },
);
hero(
  'Illusory Self: the reaction turns even a natural 20 into a miss',
  [['Illusory Self', 'When a creature hits you with an attack roll, you can take a Reaction to interpose an illusory duplicate.']],
  { ...WIZARD, level: 10 },
  (w) => {
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 20);
    answer(w, w.me, 'illusory');
    assert.equal(w.me.hp, 100, tail(w.room));
    assert.equal(w.me.featureUsed?.['illusory-self'], 1);
  },
);

// ---------- the World Tree ----------

const BARBARIAN = {
  className: 'Barbarian',
  equipment: [{ itemId: 'longsword-t' }],
  sheet: { abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 } },
};
const RAGE: Feature = ['Rage', 'You can enter a Rage as a Bonus Action.'];
hero(
  'Vitality of the Tree: temporary hit points as the rage starts; each turn some for a creature within 10 feet, gone with the rage',
  [RAGE, ['Vitality of the Tree', 'Vitality Surge. Life-Giving Force.']],
  { ...BARBARIAN, level: 5 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'vitality-of-the-tree', { targetId: w.friend.id }), /dühöngés/i);
    feature(w, 'rage');
    assert.equal(w.me.tempHp, 5, tail(w.room));
    feature(w, 'vitality-of-the-tree', { targetId: w.friend.id }); // 2d6 of 4s, two hexes away
    assert.equal(w.friend.tempHp, 8);
    failsWith(() => feature(w, 'vitality-of-the-tree', { targetId: w.friend.id }), /körönként/i);
    feature(w, 'rage'); // the rage ends
    assert.equal(w.friend.tempHp ?? 0, 0, 'the gift vanishes with the rage');
    assert.equal(w.me.tempHp, 5, 'the surge stays');
  },
);
hero(
  'Branches of the Tree: the reaction pulls a creature starting its turn next to the barbarian, and stops it',
  [RAGE, ['Branches of the Tree', 'you can take a Reaction to summon spectral branches of the World Tree around it.']],
  { ...BARBARIAN, level: 6 },
  (w) => {
    startOn(w.room, w.ogre.id);
    assert.equal(w.ogre.asks, undefined);
    assert.equal(w.me.asks, undefined, 'not without a rage');
    startOn(w.room, w.me.id);
    feature(w, 'rage');
    w.me.rageFed = true;
    place(w, w.ogre, 10, 5);
    startOn(w.room, w.friend.id);
    assert.equal(w.me.asks, undefined, 'a companion is not asked about');
    startOn(w.room, w.ogre.id);
    setAttackRng(() => 0.1); // the save: 3 + 4 against 8 + 3 + 3
    answer(w, w.me, 'branches');
    assert.equal(distance(w.me, w.ogre), 1, tail(w.room));
    assert.equal(w.ogre.halted, true);
    assert.equal(w.me.reactionUsed, true);
  },
);
hero(
  'Battering Roots: on its own turn 10 feet more reach with a heavy or versatile weapon, and a Push or a Topple with the hit',
  [['Battering Roots', 'During your turn, your reach is 10 feet greater with any Melee weapon that has the Heavy or Versatile property.']],
  { ...BARBARIAN, level: 10, equipment: [{ itemId: 'longsword-t' }, { itemId: 'dagger-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => swing(w, 'w1', { onHit: ['roots-push'] }), /Heavy/i);
    place(w, w.ogre, 8, 5);
    swing(w, 'w0', { onHit: ['roots-push'] });
    assert.equal(w.ogre.hp < 59, true, tail(w.room));
    assert.equal(distance(w.me, w.ogre), 5, 'pushed 10 feet');
    startOn(w.room, w.friend.id);
    place(w, w.ogre, 8, 5);
    failsWith(() => swing(w, 'w0', { reaction: true }), /messze/i);
    startOn(w.room, w.me.id);
    setAttackRng(() => 0.1);
    swing(w, 'w0', { onHit: ['roots-topple'] });
    assert.ok(w.ogre.conditions.includes('prone'), tail(w.room));
  },
);
hero(
  'Travel Along the Tree: a teleport free as the rage starts, a bonus action later, 150 feet once a rage',
  [RAGE, ['Travel Along the Tree', 'When you activate your Rage and as a Bonus Action while your Rage is active, you can teleport up to 60 feet.']],
  { ...BARBARIAN, level: 14 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => cast(w, 'hero:travel', { aim: at(5, 12) }), /nincs ilyen/i);
    feature(w, 'rage');
    cast(w, 'hero:travel', { aim: at(5, 12) }); // the bonus action went with the rage: this one is free
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(5, 12), tail(w.room));
    failsWith(() => cast(w, 'hero:travel', { aim: at(5, 5) }), /bónusz cselekvésedet/i);
    w.me.rageFed = true;
    startOn(w.room, w.me.id);
    cast(w, 'hero:travel:far', { aim: at(25, 12) });
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(25, 12));
    assert.equal(w.me.bonusUsed, true);
    delete w.me.bonusUsed;
    failsWith(() => cast(w, 'hero:travel:far', { aim: at(5, 12) }), /nincs ilyen/i);
  },
);

// ---------- the Beast Master ----------

const RANGER = { className: 'Ranger', cls: { spellcasting: 'wis', caster: 'half' } as Partial<ClassDef>, equipment: [{ itemId: 'longsword-t' }] };
const COMPANION: Feature = [
  'Primal Companion',
  'You magically summon a primal beast. Choose its stat block: Beast of the Land, Beast of the Sea, or Beast of the Sky.',
];
const TRAINING: Feature = [
  'Exceptional Training',
  'whenever it hits with an attack roll and deals damage, it can deal your choice of Force damage or its normal damage type.',
];
const beastOf = (w: Ctx) => w.room.battle.tokens.find((t) => t.summon?.by === w.me.id)!;
const maul = (w: Ctx, extra: object = {}) =>
  handleMessage(w.room, w.player, { type: 'attack', attackerId: beastOf(w).id, targetId: w.ogre.id, attackId: 'm0', d20: [12], ...extra } as never);

hero("Primal Companion: the beast comes with the ranger's numbers, one at a time, out of a fight", [COMPANION], { ...RANGER, level: 5 }, (w) => {
  feature(w, 'primal-companion', { mode: 'land' });
  const land = beastOf(w);
  // AC 13 + 3, 5 + 5 a level, attack +3 +3, Wisdom 3
  assert.deepEqual([land.name.includes('Beast of the Land'), land.ac, land.maxHp, land.speed], [true, 16, 30, 40], tail(w.room));
  assert.equal(land.ownerId, w.me.ownerId);
  const strike = attackOptionsFor(w.room, land)[0];
  assert.deepEqual([strike.bonus, strike.damage], [6, [{ dice: '1d8', flat: 5, type: 'bludgeoning' }]]);
  assert.equal(saveBonusOf(w.room, land, 'str'), 2 + 3, 'Primal Bond: the proficiency bonus on every save');
  feature(w, 'primal-companion', { mode: 'sky' });
  assert.equal(w.room.battle.tokens.filter((t) => t.summon).length, 1, 'the new one replaces the old');
  assert.deepEqual([beastOf(w).maxHp, attackOptionsFor(w.room, beastOf(w))[0].damage[0].type], [24, 'slashing']);
  startOn(w.room, w.me.id);
  failsWith(() => feature(w, 'primal-companion', { mode: 'sea' }), /harcon kívül/i);
});
hero(
  "The beast strikes in the ranger's turn: for the bonus action or for one attack of the Attack action",
  [COMPANION, ['Extra Attack', 'You can attack twice instead of once whenever you take the Attack action on your turn.']],
  { ...RANGER, level: 5 },
  (w) => {
    feature(w, 'primal-companion', { mode: 'sky' });
    place(w, beastOf(w), 6, 4);
    startOn(w.room, w.ogre.id);
    failsWith(() => maul(w, { command: true }), /köröd/i);
    startOn(w.room, w.me.id);
    failsWith(() => maul(w), /parancs/i);
    maul(w, { command: true });
    // 1d4 (3) + 3 + 3
    assert.equal(w.ogre.hp, 59 - 9, tail(w.room));
    assert.equal(w.me.bonusUsed, true);
    failsWith(() => maul(w, { command: true }), /bónusz cselekvésedet/i);
    maul(w, { forgo: true });
    assert.equal(w.me.attacksLeft, 1);
    assert.equal(beastOf(w).reactionUsed, undefined, 'a command takes no reaction');
    swing(w, 'w0');
    failsWith(() => maul(w, { forgo: true }), /akciója/i);
  },
);
hero(
  "Bestial Fury: two strikes for a command, and the force of the ranger's Hunter's Mark once a turn; Exceptional Training: force damage",
  [
    COMPANION,
    TRAINING,
    [
      'Bestial Fury',
      "the beast can use it twice. In addition, the first time each turn it hits a creature under the effect of your Hunter's Mark spell, the beast deals extra Force damage.",
    ],
  ],
  { ...RANGER, level: 11 },
  (w) => {
    feature(w, 'primal-companion', { mode: 'sky' });
    place(w, beastOf(w), 6, 4);
    startOn(w.room, w.me.id);
    w.me.mark = { targetId: w.ogre.id, spell: "Hunter's Mark", dice: '1d6', type: 'force' };
    const force = attackOptionsFor(w.room, beastOf(w)).find((o) => o.damage[0].type === 'force');
    assert.ok(force, 'the strike as force damage too');
    maul(w, { command: true, attackId: force.id });
    // 9 + the mark's d6 (4)
    assert.equal(w.ogre.hp, 59 - 13, tail(w.room));
    maul(w);
    assert.equal(w.ogre.hp, 59 - 13 - 9, 'the second strike is part of the command, the mark went with the first');
    failsWith(() => maul(w), /parancs/i);
  },
);
hero('The charge of the Beast of the Land: 1d6 more and prone, after 20 feet of way', [COMPANION], { ...RANGER, level: 3 }, (w) => {
  feature(w, 'primal-companion', { mode: 'land' });
  const beast = beastOf(w);
  place(w, beast, 6, 4);
  startOn(w.room, w.me.id);
  failsWith(() => maul(w, { command: true, onHit: ['charge'] }), /20 láb/);
  beast.movementUsed = 4;
  maul(w, { command: true, onHit: ['charge'] });
  // 1d8 (5) + 5, 1d6 (4)
  assert.equal(w.ogre.hp, 59 - 14, tail(w.room));
  assert.ok(w.ogre.conditions.includes('prone'));
});
hero('The strike of the Beast of the Sea grapples, with the save DC of the ranger', [COMPANION], { ...RANGER, level: 5 }, (w) => {
  feature(w, 'primal-companion', { mode: 'sea' });
  place(w, beastOf(w), 6, 4);
  startOn(w.room, w.me.id);
  maul(w, { command: true });
  assert.deepEqual([w.ogre.grappledBy?.by, w.ogre.grappledBy?.escape], [beastOf(w).id, 14], tail(w.room));
});
hero(
  'A command may be a Dash, a Disengage or a Dodge; with Exceptional Training it comes beside the strike; it is over with the next turn',
  [COMPANION, TRAINING],
  { ...RANGER, level: 7 },
  (w) => {
    feature(w, 'primal-companion', { mode: 'sky' });
    const beast = beastOf(w);
    place(w, beast, 6, 4);
    startOn(w.room, w.me.id);
    maul(w, { command: true });
    feature(w, 'companion-command', { mode: 'disengage' });
    assert.equal(beast.disengaged, true, tail(w.room));
    failsWith(() => feature(w, 'companion-command', { mode: 'dash' }), /bónusz cselekvésedet/i);
    beast.reactionUsed = true;
    startOn(w.room, w.me.id);
    assert.deepEqual([beast.disengaged, beast.reactionUsed], [undefined, undefined], 'a new turn for the beast too');
    feature(w, 'companion-command', { mode: 'dodge' });
    assert.deepEqual([beast.dodging, w.me.bonusUsed], [true, true]);
  },
);

// ---------- the Moon ----------

const DRUID = { className: 'Druid', cls: { spellcasting: 'wis', caster: 'full' } as Partial<ClassDef>, equipment: [{ itemId: 'dagger-t' }] };
hero(
  'Moonlight Step: a teleport as a bonus action, advantage on the next attack, as many as Wisdom',
  [['Moonlight Step', 'As a Bonus Action, you teleport up to 30 feet, and you have Advantage on the next attack roll you make before the end of this turn.']],
  { ...DRUID, level: 10 },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'hero:moonlight-step', { aim: at(6, 4) });
    assert.deepEqual({ q: w.me.q, r: w.me.r }, at(6, 4), tail(w.room));
    assert.equal(w.me.featureUsed?.['moonlight-step'], 1);
    swing(w, 'w0', { d20: [3, 12] });
    assert.match(tail(w.room), /előny: Moonlight Step/);
  },
);
hero(
  "Lunar Form: 2d10 radiant with the form's attack, once a turn, only in a form",
  [['Lunar Form', "Improved Lunar Radiance. Once per turn, you can deal an extra 2d10 Radiant damage to a target you hit with a Wild Shape form's attack."]],
  { ...DRUID, level: 14 },
  (w) => {
    startOn(w.room, w.me.id);
    swing(w, 'w0');
    assert.doesNotMatch(tail(w.room), /Lunar/);
    delete w.me.actionUsed;
    w.me.wild = { monsterId: 'claw-t', name: 'Claw Beast', edition: '2024', moon: true, own: { ac: 12, speed: 30, initBonus: 2 } };
    const hp = w.ogre.hp;
    swing(w, 'm0');
    // 7 (1d8 + 2, the die 5), 2d10 of 6s
    assert.equal(w.ogre.hp, hp - 7 - 12, tail(w.room));
    delete w.me.actionUsed;
    swing(w, 'm0');
    assert.equal(w.ogre.hp, hp - 7 - 12 - 7);
  },
);
hero(
  "Primal Strike (2014): the form's attacks are magical",
  [['Primal Strike', 'your attacks in beast form count as magical for the purpose of overcoming resistance and immunity.']],
  { ...DRUID, level: 6 },
  (w) => {
    w.me.wild = { monsterId: 'claw-t', name: 'Claw Beast', edition: '2014', own: { ac: 12, speed: 30, initBonus: 2 } };
    assert.equal(attackOptionsFor(w.room, w.me)[0].magical, true);
  },
);

// ---------- the 2024 texts of the base classes' features, and what the playtest of the subclasses turned up ----------
hero(
  "2024 monk: a d8 at 5th level, a free Disengage or Dash, both halves of the move for a point; the open hand's choices show only in a flurry",
  [...MARTIAL, OPEN24],
  { level: 5 },
  (w) => {
    const { room, player, me } = w;
    const view = () => buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    assert.equal(attackOptionsFor(room, me).find((o) => o.id === 'unarmed')!.damage[0].dice, '1d8');
    assert.ok(!view().features!.some((f) => f.key === 'step-disengage'), 'the 2024 Step of the Wind is one move');
    startOn(room, me.id);
    feature(w, 'monk-disengage');
    assert.equal(me.disengaged, true);
    delete me.bonusUsed;
    feature(w, 'monk-dash');
    assert.equal(me.dashes, 1);
    assert.equal(me.featureUsed?.ki, undefined, 'neither costs a point');
    delete me.bonusUsed;
    delete me.disengaged;
    feature(w, 'patient-defense');
    assert.equal(me.dodging, true);
    assert.equal(me.disengaged, true);
    assert.equal(me.featureUsed?.ki, 1);
    delete me.bonusUsed;
    delete me.disengaged;
    feature(w, 'step-dash');
    assert.equal(me.dashes, 2);
    assert.equal(me.disengaged, true);
    delete me.bonusUsed;
    assert.equal(view().hitOptions, undefined, 'no flurry yet: nothing to choose');
    feature(w, 'flurry-of-blows');
    assert.equal(me.flurry, 2);
    assert.equal(view().hitOptions?.length, 3);
  },
);
hero(
  '2024 Heightened Focus: three strikes in the flurry, temporary hit points with Patient Defense',
  [...MARTIAL, ['Heightened Focus']],
  { level: 10 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'flurry-of-blows');
    assert.equal(w.me.flurry, 3);
    delete w.me.bonusUsed;
    feature(w, 'patient-defense');
    assert.equal(w.me.tempHp, 10, 'two d8 of 5s');
  },
);
hero('2014 monk: a d6 at 5th level, every move costs a ki point', [['Martial Arts'], ['Ki']], { level: 5 }, (w) => {
  assert.equal(attackOptionsFor(w.room, w.me).find((o) => o.id === 'unarmed')!.damage[0].dice, '1d6');
  startOn(w.room, w.me.id);
  failsWith(() => feature(w, 'monk-dash'), /nincs ilyen/);
  feature(w, 'step-dash');
  assert.equal(w.me.disengaged, undefined);
  assert.equal(w.me.featureUsed?.ki, 1);
});

/** Uses and cost of the feature as the player sees it. */
const shown = (w: Ctx, key: string) => {
  const f = buildView(w.room, w.player, new Set())
    .battle.tokens.find((t) => t.id === w.me.id)!
    .features!.find((x) => x.key === key)!;
  return { max: f.max, cost: f.cost, recharge: f.recharge };
};
hero(
  'Second Wind, Rage and Lay on Hands follow the edition of their text (2024)',
  [
    ['Second Wind', 'You can use this feature twice. You regain one expended use when you finish a Short Rest.'],
    ['Rage', 'You regain one expended use when you finish a Short Rest, and all of them when you finish a Long Rest.'],
    ['Lay on Hands', 'As a Bonus Action, you can touch a creature (which could be yourself) and draw power from the pool.'],
  ],
  { level: 20 },
  (w) => {
    assert.deepEqual(shown(w, 'second-wind'), { max: 4, cost: 'bonus', recharge: 'long' });
    assert.equal(shown(w, 'rage').max, 6);
    assert.equal(shown(w, 'lay-on-hands').cost, 'bonus');
    // a short rest gives one of the spent uses back
    w.me.hp = 1;
    feature(w, 'second-wind');
    feature(w, 'second-wind');
    assert.equal(w.me.featureUsed?.['second-wind'], 2);
    handleMessage(w.room, w.player, { type: 'rule', action: 'shortRest', payload: { id: w.me.id } });
    assert.equal(w.me.featureUsed?.['second-wind'], 1);
  },
);
hero(
  'Second Wind and Lay on Hands follow the edition of their text (2014)',
  [
    ['Second Wind', 'Once you use this feature, you must finish a short or long rest before you can use it again.'],
    ['Lay on Hands', 'As an action, you can touch a creature and draw power from the pool.'],
  ],
  { level: 20 },
  (w) => {
    assert.deepEqual(shown(w, 'second-wind'), { max: 1, cost: 'bonus', recharge: 'short' });
    assert.equal(shown(w, 'lay-on-hands').cost, 'action');
  },
);

const SACRED14 =
  'As an action, you can imbue one weapon that you are holding with positive energy, using your Channel Divinity. For 1 minute, you add your Charisma modifier.';
const SACRED24 =
  'When you take the Attack action, you can expend one use of your Channel Divinity to imbue one Melee weapon that you are holding with positive energy. For 10 minutes, you add your Charisma modifier.';
hero('Sacred Weapon (2024): no action, ten minutes', [['Sacred Weapon', SACRED24]], { className: 'Paladin' }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'sacred-weapon');
  assert.equal(w.me.actionUsed, undefined);
  assert.equal(w.me.riders?.[0].rounds, 100);
});
hero('Sacred Weapon (2014) named by itself: an action, a minute', [['Sacred Weapon', SACRED14]], { className: 'Paladin' }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'sacred-weapon-2014');
  assert.equal(w.me.actionUsed, true);
  assert.equal(w.me.riders?.[0].rounds, 10);
});
hero(
  "Stalker's Flurry: the Dreadful Strike grows to 2d8",
  [['Dread Ambusher', 'Dreadful Strike. You deal an extra 2d6 Psychic damage.'], ["Stalker's Flurry"]],
  { level: 11, equipment: [{ itemId: 'longsword-t' }] },
  (w) => {
    startOn(w.room, w.me.id);
    swing(w, 'w0');
    assert.match(tail(w.room), /Dreadful Strike: \+2d8 pszichikai/);
  },
);
hero('A shove with no room behind the target says so', [...MARTIAL, OPEN24], { level: 13 }, (w) => {
  const { room, me, ogre } = w;
  place(w, me, 1, 5);
  place(w, ogre, 0, 5); // the edge of the map is behind it
  startOn(room, me.id);
  feature(w, 'flurry-of-blows');
  swing(w, 'unarmed', { onHit: ['oh-push'] });
  assert.match(tail(room), /sikertelen; a helyén marad/);
});
