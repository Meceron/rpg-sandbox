// The kit of the hero feature tests (subclasses, wild magic, capstones): one hero made of the features the test names, next to an ogre and a
// companion, with the dice of the server at the middle, and the short ways to act with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter, type Character, type ClassDef, type ItemDef, type RaceDef } from '@rpg/shared';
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

export const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

export const monster = (id: string, extra: object = {}) => ({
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
export const weapon = (id: string, name: string, damage: string, properties: string[] = [], mastery: string[] = []): ItemDef => ({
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
export const spellOf = (id: string, name: string, level: number, extra: object = {}) => ({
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

export type Feature = [name: string, text?: string];
export interface Opts {
  level?: number;
  race?: string;
  cls?: Partial<ClassDef>;
  className?: string;
  equipment?: Partial<Character['equipment'][number]>[];
  sheet?: Partial<Character>;
  /** More spells for the catalog. */
  spells?: ReturnType<typeof spellOf>[];
  /** More feats for it (the metamagic options too). */
  feats?: object[];
}
/**
 * One hero with the given features next to an ogre (AC 11, 59 HP) at (5,5)/(6,5), and a companion with no sheet (AC 14, 30/40 HP) at (7,5).
 * The dice of the server: always the middle (d20 11, d4 3, d6 4, d8 5, d10 6, d12 7).
 */
export function setup(features: Feature[], opts: Opts = {}) {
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
    mergeCatalogs(prev, {
      monsters: [monster('ogre'), monster('fiend-t', { type: 'fiend' }), CLAW_BEAST, ...COMPANIONS],
      classes: [made],
      items: ITEMS,
      races: RACES,
      spells: [...SPELLS, ...(opts.spells ?? [])],
      ...(opts.feats ? { feats: opts.feats } : {}),
    } as never),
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
export type Ctx = ReturnType<typeof setup>;
/** A test of one hero: the catalog and the dice are put back whatever happens. */
export function hero(name: string, features: Feature[], opts: Opts, run: (w: Ctx) => void): void {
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

export const startOn = (room: Room, tokenId: string) => {
  if (!room.battle.combat.active) handleMessage(room, dm, { type: 'startCombat' });
  do handleMessage(room, dm, { type: 'nextTurn' });
  while (room.battle.combat.turnTokenId !== tokenId);
};
export const log = (room: Room) => room.log.map((l) => l.text);
export const tail = (room: Room) => log(room).slice(-12).join('\n');
/** A hand-typed attack of the DM's creature: +5, 2d6+4 of the type (the dice 3, 3: 10 damage), with this d20. */
export const blow = (w: Ctx, to: { id: string }, d20: number, extra: object = {}) =>
  handleMessage(w.room, dm, {
    type: 'attack',
    attackerId: w.ogre.id,
    targetId: to.id,
    custom: { name: 'Csapás', bonus: 5, damage: '2d6+4', type: 'fire', rangeFt: 5 },
    d20: [d20],
    dmg: [[3, 3]],
    ...extra,
  } as never);
export const swing = (w: Ctx, attackId: string, extra: object = {}) =>
  handleMessage(w.room, w.player, { type: 'attack', attackerId: w.me.id, targetId: w.ogre.id, attackId, d20: [12], ...extra } as never);
export const feature = (w: Ctx, key: string, extra: object = {}, by: Actor = w.player) =>
  handleMessage(w.room, by, { type: 'rule', action: 'feature', payload: { id: w.me.id, key, ...extra } });
export const cast = (w: Ctx, spellId: string, extra: object = {}) =>
  handleMessage(w.room, w.player, { type: 'cast', casterId: w.me.id, spellId, ...extra } as never);
/** Answer the ask of this kind waiting on the token. */
export const answer = (w: Ctx, t: { asks?: { id: string; kind: string }[]; id: string }, kind: string, use = true) => {
  const a = t.asks?.find((x) => x.kind === kind);
  assert.ok(a, `no ${kind} asked: ${JSON.stringify(t.asks)}\n${tail(w.room)}`);
  handleMessage(w.room, dm, { type: 'rule', action: 'answerAsk', payload: { id: t.id, ask: a.id, use } });
};
export const failsWith = (fn: () => void, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof UserError && re.test(e.message));
export const at = (c: number, r: number) => offsetToAxial(c, r);
export const place = (w: Ctx, t: { id: string }, c: number, r: number) => handleMessage(w.room, dm, { type: 'moveToken', id: t.id, ...at(c, r) });
