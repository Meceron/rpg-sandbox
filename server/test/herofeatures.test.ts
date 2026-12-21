// The features of the race, the subclass and the worn items that the engine applies by itself (resistances, saves with advantage, the
// options of the sheet ...), and the magic items' numbers in a fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeKey, mergeCatalogs, offsetToAxial, sanitizeCharacter, type Character, type ClassDef, type ItemDef, type RaceDef } from '@rpg/shared';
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
import { saveEdge } from '../src/rules/damage5e';
import { heroOf } from '../src/rules/features5e';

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

const cls = (id: string, name: string, hitDie: number, extra: Partial<ClassDef> = {}): ClassDef => ({
  id,
  name,
  source: 'builtin',
  hitDie,
  saves: ['str', 'con'],
  skillCount: 2,
  skillOptions: [],
  features: [],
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

const HUNTERS_MARK = {
  id: 'hunters-mark-t',
  name: "Hunter's Mark",
  source: 'builtin',
  level: 1,
  school: 'D',
  castingTime: 'bonus',
  castingText: '1 bónusz akció',
  range: '90 láb',
  components: 'V',
  duration: '1 óra',
  concentration: true,
  ritual: false,
  classes: ['Ranger'],
  text: 'You magically mark one creature you can see within range as your quarry. Until the spell ends, you deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.',
};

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
  spellOf('burn-t', 'Burning Hands', 1, { save: { ability: 'dex', half: true }, damage: [{ dice: '2d6', flat: 0, type: 'fire' }] }),
  spellOf('fireball-t', 'Fireball', 3, { save: { ability: 'dex', half: true }, damage: [{ dice: '8d6', flat: 0, type: 'fire' }] }),
  spellOf('armor-t', 'Mage Armor', 1, { school: 'A', range: 'Érintés', duration: '8 óra', text: 'You touch a willing creature.' }),
];

const CLASSES: ClassDef[] = [
  cls('fighter-x', 'Fighter', 10),
  {
    ...cls('zealot-x', 'Barbarian', 12),
    features: [{ level: 1, name: 'Rage', text: 'You can imbue yourself with a primal power called Rage ...' }],
    subclasses: [
      {
        id: 'zealot',
        name: 'Path of the Zealot',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Divine Fury',
            text: 'On each of your turns while your Rage is active, the first creature you hit with a weapon or an Unarmed Strike takes extra damage equal to 1d6 plus half your Barbarian level (round down).',
          },
        ],
      },
    ],
  },
  {
    ...cls('cleric-x', 'Cleric', 8, { spellcasting: 'wis', caster: 'full', saves: ['wis', 'cha'] }),
    features: [{ level: 7, name: 'Blessed Strikes', text: 'Divine power infuses you in battle. You gain one of the following options of your choice.' }],
    subclasses: [
      {
        id: 'tempest',
        name: 'Tempest Domain',
        source: 'builtin',
        features: [
          {
            level: 8,
            name: 'Divine Strike',
            text: 'Once on each of your turns when you hit a creature with a weapon attack, you can cause the attack to deal an extra 1d8 thunder damage to the target. When you reach 14th level, the extra damage increases to 2d8.',
          },
        ],
      },
    ],
  },
  {
    ...cls('ranger-sub', 'Ranger', 10),
    subclasses: [
      {
        id: 'fey',
        name: 'Fey Wanderer',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Dreadful Strikes',
            text: 'When you hit a creature with a weapon, you can deal an extra 1d4 Psychic damage to the target, which can take this extra damage only once per turn.',
          },
        ],
      },
      {
        id: 'gloom',
        name: 'Gloom Stalker',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Dread Ambusher',
            text: 'Dreadful Strike. When you attack a creature and hit it with a weapon, you can deal an extra 2d6 Psychic damage. You can use this benefit only once per turn, you can use it a number of times equal to your Wisdom modifier (minimum of once). Initiative Bonus. When you roll Initiative, you can add your Wisdom modifier to the roll.',
          },
        ],
      },
    ],
  },
  {
    ...cls('wizard-x', 'Wizard', 6, { spellcasting: 'int', caster: 'full', saves: ['int', 'wis'] }),
    subclasses: [
      {
        id: 'abjurer',
        name: 'Abjurer',
        source: 'builtin',
        features: [
          { level: 3, name: 'Arcane Ward', text: 'When you cast an Abjuration spell with a spell slot, you can ... create a magical ward on yourself.' },
        ],
      },
    ],
  },
  {
    ...cls('sorcerer-x', 'Sorcerer', 6, { spellcasting: 'cha', caster: 'full', saves: ['con', 'cha'] }),
    subclasses: [
      {
        id: 'draconic',
        name: 'Draconic Sorcery',
        source: 'builtin',
        features: [
          {
            level: 6,
            name: 'Elemental Affinity',
            text: 'Choose one of those types: Acid, Cold, Fire, Lightning, or Poison.\nYou have Resistance to that damage type, and when you cast a spell that deals damage of that type, you can add your Charisma modifier to one damage roll of that spell.',
          },
        ],
      },
    ],
  },
  cls('ranger-x', 'Ranger', 10, {
    spellcasting: 'wis',
    caster: 'half',
    spellPrep: { mode: 'list', count: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15] },
    features: [
      {
        level: 1,
        name: 'Favored Enemy',
        text: "You always have the Hunter's Mark spell prepared. You can cast it twice without expending a spell slot, and you regain all expended uses of this ability when you finish a Long Rest.",
      },
    ],
  }),
  {
    ...cls('barbarian-x', 'Barbarian', 12),
    features: [{ level: 1, name: 'Rage', text: 'You can imbue yourself with a primal power called Rage ...' }],
    subclasses: [
      {
        id: 'totem',
        name: 'Path of the Totem Warrior',
        source: 'builtin',
        features: [{ level: 3, name: 'Totem Spirit', text: 'At 3rd level, when you adopt this path, you choose a totem spirit and gain its feature.' }],
      },
      {
        id: 'wildheart',
        name: 'Path of the Wild Heart',
        source: 'builtin',
        features: [
          {
            level: 3,
            name: 'Rage of the Wilds',
            text: 'Whenever you activate your Rage, you gain one of the following options of your choice.\nBear. While your Rage is active ...\nEagle. ...\nWolf. ...',
          },
        ],
      },
    ],
  },
];
const RACES: RaceDef[] = [
  { id: 'human', name: 'Human', source: 'builtin', speed: 30, abilityBonus: {}, traits: [] },
  {
    id: 'dwarf-x',
    name: 'Dwarf',
    source: 'builtin',
    speed: 25,
    abilityBonus: {},
    traits: [{ name: 'Dwarven Resilience', text: 'You have advantage on saving throws against poison, and you have resistance against poison damage.' }],
  },
  {
    id: 'dragonborn-x',
    name: 'Dragonborn',
    source: 'builtin',
    speed: 30,
    abilityBonus: {},
    traits: [
      { name: 'Draconic Ancestry', text: 'Your lineage stems from a dragon progenitor. Choose the kind of dragon from the Draconic Ancestors table.' },
      { name: 'Damage Resistance', text: 'You have Resistance to the damage type determined by your Draconic Ancestry trait.' },
    ],
  },
  {
    id: 'gnome-x',
    name: 'Gnome',
    source: 'builtin',
    speed: 25,
    abilityBonus: {},
    traits: [{ name: 'Gnome Cunning', text: 'You have advantage on all Intelligence, Wisdom, and Charisma saving throws against magic.' }],
  },
];
const ITEMS: ItemDef[] = [
  weapon('greatsword-t', 'Greatsword', '2d6 slashing', ['Heavy', 'Two-Handed']),
  weapon('longsword-t', 'Longsword', '1d8 slashing', ['Versatile (1d10)']),
  weapon('dagger-t', 'Dagger', '1d4 piercing', ['Finesse', 'Light', 'Thrown']),
];

/** One hero next to an ogre (AC 11, 59 HP) at (5,5)/(6,5), and a second hero (no sheet) at (7,5); the dice of the server: always the middle. */
function setup(
  classId: string,
  opts: { race?: string; level?: number; equipment?: Partial<Character['equipment'][number]>[]; sheet?: Partial<Character> } = {},
) {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [OGRE], classes: CLASSES, items: ITEMS, races: RACES, spells: [HUNTERS_MARK, ...SPELLS] } as never));
  setAttackRng(() => 0.5);
  const room: Room = createRoom(`HF${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-lyra-${++seq}`);
  const q = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    {
      name: 'Hős',
      classId,
      raceId: opts.race ?? 'human',
      level: opts.level ?? 5,
      abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
      equipment: (opts.equipment ?? []).map((e) => ({ qty: 1, kind: 'item', equipped: true, name: e.itemId ?? 'x', ...e })),
      ...opts.sheet,
    },
    catalogOf('dnd5e-wow'),
    { id: `hf${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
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
  const mate: Actor = { role: 'player', playerId: q.id };
  const edit = (patch: Partial<Character>) => {
    const book = getCharacterBook();
    book.put({ ...book.get(me.characterId!)!, ...patch });
  };
  return { room, player, mate, me, friend, ogre, sheet, edit, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}
type Ctx = ReturnType<typeof setup>;

const startOn = (room: Room, tokenId: string) => {
  handleMessage(room, dm, { type: 'startCombat' });
  while (room.battle.combat.turnTokenId !== tokenId) handleMessage(room, dm, { type: 'nextTurn' });
};
const log = (room: Room) => room.log.map((l) => l.text);
/** A hand-typed hit of the DM's creature: +20, 2d6+4 of the type (the dice 3, 3: 10 damage). */
const blow = (id: string, to: string, type: string, extra: object = {}) => ({
  type: 'attack' as const,
  attackerId: id,
  targetId: to,
  custom: { name: 'Csapás', bonus: 20, damage: '2d6+4', type, rangeFt: 5 },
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

test('race: a Dwarf resists poison and saves against being poisoned with advantage; a Gnome against magic on Int/Wis/Cha', () => {
  const w = setup('fighter-x', { race: 'dwarf-x' });
  const { room, me, ogre, done } = w;
  try {
    me.hp = me.maxHp = 100;
    handleMessage(room, dm, blow(ogre.id, me.id, 'poison'));
    assert.equal(me.hp, 100 - 5, log(room).slice(-3).join('\n'));
    handleMessage(room, dm, blow(ogre.id, me.id, 'fire'));
    assert.equal(me.hp, 95 - 10);
    assert.equal(saveEdge(room, me, 'con', { conditions: ['poisoned'] }), 'Dwarven Resilience');
    assert.equal(saveEdge(room, me, 'con', { conditions: ['charmed'] }), '');
  } finally {
    done();
  }
  const g = setup('fighter-x', { race: 'gnome-x' });
  try {
    assert.equal(saveEdge(g.room, g.me, 'wis', { magic: true }), 'Gnome Cunning');
    assert.equal(saveEdge(g.room, g.me, 'wis'), '', 'not against a mundane effect');
    assert.equal(saveEdge(g.room, g.me, 'dex', { magic: true }), '');
  } finally {
    g.done();
  }
});

test("race: the Dragonborn's chosen ancestry gives its resistance; a worn, attuned Ring of Resistance the one in its name", () => {
  const w = setup('fighter-x', {
    race: 'dragonborn-x',
    sheet: { options: { 'draconic ancestry': 'ancestry-silver' } },
    equipment: [{ name: 'Ring of Resistance (Fire)', attuned: true }],
  });
  const { room, me, ogre, done } = w;
  try {
    me.hp = me.maxHp = 100;
    handleMessage(room, dm, blow(ogre.id, me.id, 'cold'));
    handleMessage(room, dm, blow(ogre.id, me.id, 'fire'));
    assert.equal(me.hp, 100 - 5 - 5, log(room).slice(-6).join('\n'));
  } finally {
    done();
  }
});

test('Totem Warrior Bear / Wild Heart Bear: raging, resistance to nearly all; Wolf: allies attack an enemy next to the barbarian with advantage', () => {
  const w = setup('barbarian-x', { sheet: { subclassId: 'totem', options: { 'totem spirit': 'totem-bear' } } });
  const { room, player, me, ogre, done } = w;
  try {
    me.hp = me.maxHp = 100;
    handleMessage(room, player, { type: 'rule', action: 'feature', payload: { id: me.id, key: 'rage' } });
    assert.ok(me.raging);
    handleMessage(room, dm, blow(ogre.id, me.id, 'fire'));
    assert.equal(me.hp, 95);
    handleMessage(room, dm, blow(ogre.id, me.id, 'psychic'));
    assert.equal(me.hp, 85, 'the 2014 bear does not resist psychic');
    // 2024: force is not resisted
    w.edit({ subclassId: 'wildheart', options: { 'rage of the wilds': 'wilds-bear' } });
    handleMessage(room, dm, blow(ogre.id, me.id, 'force'));
    assert.equal(me.hp, 75);
    handleMessage(room, dm, blow(ogre.id, me.id, 'thunder'));
    assert.equal(me.hp, 70);
    // Wolf: the friend's attack at the ogre next to the raging barbarian
    w.edit({ options: { 'rage of the wilds': 'wilds-wolf' } });
    handleMessage(room, w.mate, {
      type: 'attack',
      attackerId: w.friend.id,
      targetId: ogre.id,
      custom: { name: 'Íj', bonus: 5, damage: '1d8', type: 'piercing', rangeFt: 80 },
      d20: [3, 18],
      dmg: [[4]],
    });
    assert.match(log(room).slice(-3).join('\n'), /előny: Wolf/);
  } finally {
    done();
  }
});

test("2024 Ranger's Favored Enemy: Hunter's Mark is always prepared, cast without a slot as often as the level gives (2, then 3 at level 5)", () => {
  const w = setup('ranger-x', { level: 1, sheet: { abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 10 } } });
  const { room, player, me, ogre, done } = w;
  try {
    const cast = (extra: object = {}) =>
      handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: HUNTERS_MARK.id, targetIds: [ogre.id], featFree: true, ...extra });
    cast();
    assert.match(log(room).join('\n'), /Favored Enemy/);
    cast();
    failsWith(() => cast(), /már elhasználtad/);
    handleMessage(room, player, { type: 'longRest', id: me.id });
    w.edit({ level: 5 });
    cast();
    cast();
    cast();
    failsWith(() => cast(), /már elhasználtad/);
  } finally {
    done();
  }
});

test('subclass strikes: Divine Fury (raging, once a turn), Divine Strike (thunder, once a turn), Fey Wanderer, Gloom Stalker', () => {
  const z = setup('zealot-x', { level: 6, sheet: { subclassId: 'zealot' }, equipment: [{ itemId: 'greatsword-t', name: 'Greatsword' }] });
  try {
    startOn(z.room, z.me.id);
    handleMessage(z.room, z.player, { type: 'rule', action: 'feature', payload: { id: z.me.id, key: 'rage' } });
    const sword = attackOptionsForActor(z.room, z.player, z.me.id).find((o) => o.name.startsWith('Greatsword'))!;
    handleMessage(z.room, z.player, swing(z, sword.id));
    assert.match(log(z.room).slice(-8).join('\n'), /Divine Fury: \+1d6\+3 sugárzó/);
    const n = log(z.room).length;
    delete z.me.actionUsed;
    delete z.me.attacksLeft;
    handleMessage(z.room, z.player, swing(z, sword.id));
    assert.ok(
      !log(z.room)
        .slice(n)
        .some((l) => l.includes('Divine Fury')),
      'once a turn',
    );
  } finally {
    z.done();
  }
  const c = setup('cleric-x', { level: 8, sheet: { subclassId: 'tempest' }, equipment: [{ itemId: 'longsword-t', name: 'Longsword' }] });
  try {
    startOn(c.room, c.me.id);
    const sword = attackOptionsForActor(c.room, c.player, c.me.id).find((o) => o.name.startsWith('Longsword'))!;
    handleMessage(c.room, c.player, swing(c, sword.id));
    assert.match(log(c.room).slice(-8).join('\n'), /Divine Strike: \+1d8 thunder/);
  } finally {
    c.done();
  }
  const f = setup('ranger-sub', { level: 3, sheet: { subclassId: 'fey' }, equipment: [{ itemId: 'longsword-t', name: 'Longsword' }] });
  try {
    startOn(f.room, f.me.id);
    const sword = attackOptionsForActor(f.room, f.player, f.me.id).find((o) => o.name.startsWith('Longsword'))!;
    handleMessage(f.room, f.player, swing(f, sword.id));
    assert.match(log(f.room).slice(-8).join('\n'), /Dreadful Strikes: \+1d4 pszichikai/);
  } finally {
    f.done();
  }
  const g = setup('ranger-sub', {
    level: 3,
    sheet: { subclassId: 'gloom', abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 14, cha: 10 } },
    equipment: [{ itemId: 'longsword-t', name: 'Longsword' }],
  });
  try {
    assert.equal(heroOf(g.room, g.me)!.d.initiative, 0 + 2, 'Wisdom on the initiative');
    startOn(g.room, g.me.id);
    const sword = attackOptionsForActor(g.room, g.player, g.me.id).find((o) => o.name.startsWith('Longsword'))!;
    handleMessage(g.room, g.player, swing(g, sword.id));
    assert.match(log(g.room).slice(-8).join('\n'), /Dreadful Strike: \+2d6 pszichikai sebzés \(1 maradt/);
  } finally {
    g.done();
  }
});

test('2024 Blessed Strikes: the chosen Divine Strike works like the domain one (radiant)', () => {
  const c = setup('cleric-x', {
    level: 7,
    sheet: { options: { 'blessed strikes': 'blessed-divine-strike' } },
    equipment: [{ itemId: 'longsword-t', name: 'Longsword' }],
  });
  try {
    startOn(c.room, c.me.id);
    const sword = attackOptionsForActor(c.room, c.player, c.me.id).find((o) => o.name.startsWith('Longsword'))!;
    handleMessage(c.room, c.player, swing(c, sword.id));
    assert.match(log(c.room).slice(-8).join('\n'), /Divine Strike: \+1d8 radiant/);
  } finally {
    c.done();
  }
});

test('Arcane Ward: an Abjuration spell with a slot weaves it (2 × level + Int), it takes the damage first, a long rest ends it', () => {
  const w = setup('wizard-x', {
    level: 4,
    sheet: { subclassId: 'abjurer', spells: ['armor-t'], abilities: { str: 10, dex: 10, con: 14, int: 16, wis: 10, cha: 10 } },
  });
  const { room, player, me, ogre, done } = w;
  try {
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'armor-t', targetIds: [me.id], slot: 1 });
    assert.deepEqual(me.ward, { hp: 11, max: 11 }, log(room).slice(-4).join('\n'));
    const hp = me.hp;
    handleMessage(room, dm, blow(ogre.id, me.id, 'slashing'));
    assert.equal(me.hp, hp);
    assert.equal(me.ward!.hp, 1);
    handleMessage(room, dm, blow(ogre.id, me.id, 'slashing'));
    assert.equal(me.hp, hp - 9);
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'armor-t', targetIds: [me.id], slot: 2 });
    assert.equal(me.ward!.hp, 4);
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.equal(me.ward, undefined);
  } finally {
    done();
  }
});

test('2024 Elemental Affinity: the chosen type is resisted, and its spells add the Charisma modifier', () => {
  const w = setup('sorcerer-x', {
    level: 6,
    sheet: {
      subclassId: 'draconic',
      options: { 'elemental affinity': 'affinity-fire' },
      spells: ['burn-t'],
      abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 16 },
    },
  });
  const { room, player, me, ogre, done } = w;
  try {
    assert.ok(heroOf(room, me)!.d.defense.resist.includes('fire'));
    const hp = ogre.hp;
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'burn-t', targetIds: [ogre.id], slot: 1 });
    assert.match(log(room).join('\n'), /Elemental Affinity: \+3 fire/);
    assert.ok(hp - ogre.hp >= 3);
  } finally {
    done();
  }
});

test('magic weapons by name: Flame Tongue adds 2d6 fire when attuned; a Giant Slayer is +1 and adds 2d6 to a giant; both count as magical', () => {
  const w = setup('fighter-x', {
    equipment: [
      { itemId: 'longsword-t', name: 'Flame Tongue Longsword', attuned: true },
      { itemId: 'greatsword-t', name: 'Greatsword (Giant Slayer)', equipped: false },
    ],
  });
  const { room, player, me, done } = w;
  try {
    const flame = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('Flame Tongue'))!;
    assert.deepEqual(
      flame.damage.map((p) => `${p.dice} ${p.type}`),
      ['1d8 slashing', '2d6 fire'],
    );
    assert.ok(flame.magical);
    // the other weapon in hand
    const swap = () =>
      getCharacterBook()
        .get(me.characterId!)!
        .equipment.map((e) => ({ ...e, equipped: !e.equipped }));
    w.edit({ equipment: swap() });
    const slayer = attackOptionsForActor(room, player, me.id).find((o) => o.name.includes('Giant Slayer'))!;
    assert.equal(slayer.bonus, 3 + 3 + 1, 'Str +3, proficiency +3, +1');
    assert.equal(slayer.slayer?.vs[0], 'giant');
    startOn(room, me.id);
    handleMessage(room, player, swing(w, slayer.id));
    assert.match(log(room).slice(-8).join('\n'), /Giant Slayer\): \+2d6 slashing sebzés \(giant\)/);
    // not attuned: a plain longsword
    w.edit({ equipment: swap().map((e) => ({ ...e, attuned: false })) });
    const plain = attackOptionsForActor(room, player, me.id).find((o) => o.name.startsWith('Flame Tongue'))!;
    assert.equal(plain.damage.length, 1);
  } finally {
    done();
  }
});

test('charged items: a Wand of Fireballs casts Fireball with its own DC 15 for charges (one more a level), refuses when empty or not attuned; a long rest regains 1d6+1', () => {
  const w = setup('fighter-x', { equipment: [{ name: 'Wand of Fireballs', attuned: true, equipped: true }] });
  const { room, player, me, ogre, done } = w;
  try {
    const wand = getCharacterBook()
      .get(me.characterId!)!
      .equipment.find((e) => e.name === 'Wand of Fireballs')!;
    const cast = (slot: number) =>
      handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'fireball-t', targetIds: [ogre.id], slot, itemId: wand.id });
    // a fighter does not know Fireball: from the wand it is cast all the same
    cast(4);
    assert.equal(me.featureUsed?.[chargeKey(wand.id)], 2);
    const text = log(room).slice(-6).join('\n');
    assert.match(text, /DC 15/);
    assert.match(text, /Wand of Fireballs: 2 töltet, 5\/7 maradt, 4\. szinten/);
    me.featureUsed = { ...me.featureUsed, [chargeKey(wand.id)]: 6 };
    failsWith(() => cast(4), /2 töltetet kér, 1 van benne/);
    cast(3);
    assert.match(log(room).join('\n'), /elfogyott az utolsó töltete/);
    // a long rest: 1d6+1 back (the middle die: 4 + 1)
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.equal(me.featureUsed?.[chargeKey(wand.id)], 2);
    // not attuned: refused
    w.edit({
      equipment: getCharacterBook()
        .get(me.characterId!)!
        .equipment.map((e) => ({ ...e, attuned: false })),
    });
    failsWith(() => cast(3), /hangolódnod kell/);
  } finally {
    done();
  }
});
