// The features of the race, the subclass and the worn items that the engine applies by itself (resistances, saves with advantage, the
// options of the sheet ...), and the magic items' numbers in a fight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter, type Character, type ClassDef, type ItemDef, type RaceDef } from '@rpg/shared';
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

const CLASSES: ClassDef[] = [
  cls('fighter-x', 'Fighter', 10),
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
  setCatalog(mergeCatalogs(prev, { monsters: [OGRE], classes: CLASSES, items: ITEMS, races: RACES, spells: [HUNTERS_MARK] } as never));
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
