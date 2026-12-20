import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeCatalogs,
  metamagicCost,
  metamagicFits,
  metamagicOf,
  offsetToAxial,
  sanitizeCharacter,
  type ClassDef,
  type FeatDef,
  type SpellDef,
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

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const spell = (p: Partial<SpellDef> & { id: string; name: string }): SpellDef => ({
  source: 'builtin',
  level: 1,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V, S',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  ...p,
});
const BURST = spell({ id: 'mm-burst', name: 'Burst', save: { ability: 'dex', half: true }, damage: [{ dice: '2d6', flat: 0, type: 'fire' }] });
const BOLT = spell({ id: 'mm-bolt', name: 'Bolt', level: 0, range: '30 láb', attack: 'ranged', damage: [{ dice: '1d10', flat: 0, type: 'fire' }] });
const CHARM = spell({
  id: 'mm-charm',
  name: 'Charm',
  text: 'One creature you can see within range makes a Wisdom saving throw.', // any creature: the ogre is a giant
  higher: 'You can target one additional creature for each spell slot level above 1.',
  save: { ability: 'wis', half: false },
});
const SORCERER = {
  id: 'sorc-t',
  name: 'Sorcerer',
  source: 'builtin',
  hitDie: 6,
  saves: ['con', 'cha'],
  skillCount: 2,
  skillOptions: [],
  spellcasting: 'cha',
  caster: 'full',
  features: [
    { level: 2, name: 'Font of Magic', text: 'You have 2 Sorcery Points ... as shown in the Sorcery Points column of the Sorcerer Features table.' },
    ...[2, 3, 4, 5].map((level) => ({ level, name: 'Metamagic', text: '' })),
  ],
} as ClassDef;
const OPTIONS = ['Careful', 'Distant', 'Empowered', 'Heightened', 'Quickened', 'Seeking', 'Transmuted', 'Twinned'].map((n): FeatDef => ({
  id: `mm-${n.toLowerCase()}`,
  name: `${n} Spell`,
  source: 'builtin',
  category: 'metamagic',
  text: '',
}));
const MONSTER = {
  id: 'mm-ogre',
  name: 'Ogre',
  source: 'builtin',
  size: 'L',
  type: 'giant',
  ac: 11,
  hp: 59,
  speed: 40,
  cr: '2',
  abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 },
  saves: [],
  skills: [],
  senses: '',
  languages: '',
  traits: [],
  bonus: [],
  reactions: [],
  legendary: [],
  actions: [],
};

/** A level 5 sorcerer (Cha 16: +3, 5 sorcery points) knowing every option, an ally and an ogre; the dice: a d20 -> 11, a d6 -> 4. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { classes: [SORCERER], feats: OPTIONS, spells: [BURST, BOLT, CHARM], monsters: [MONSTER] } as never));
  setAttackRng(() => 0.5);
  const room: Room = createRoom(`MM${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-lyra-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 40;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    { name: 'Lyra', classId: 'sorc-t', raceId: 'human', level: 5, abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 16 } },
    catalogOf('dnd5e-wow'),
    { id: `mm${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => `e${++seq}`,
  );
  getCharacterBook().put({ ...sheet, feats: OPTIONS.map((f) => f.id), spells: [BURST.id, BOLT.id, CHARM.id] });
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Thrall', kind: 'pc', hp: 30, maxHp: 30, ac: 14, speed: 30, ...offsetToAxial(6, 5) } });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'mm-ogre' });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const friend = room.battle.tokens.find((t) => t.name === 'Thrall')!;
  const ogre = room.battle.tokens.find((t) => t.monsterId === 'mm-ogre')!;
  handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(8, 5) });
  ogre.hp = ogre.maxHp = 59;
  me.initiative = 15;
  friend.initiative = 10;
  ogre.initiative = 5;
  return { room, player, me, friend, ogre, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

const cast = (id: string, spellId: string, extra: object = {}) => ({ type: 'cast' as const, casterId: id, spellId, slot: 1, ...extra });
const log = (room: Room) => room.log.map((l) => l.text);
const failsWith = (fn: () => void, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof UserError && re.test(e.message));
const points = (t: { featureUsed?: Record<string, number> }) => 5 - (t.featureUsed?.sorcery ?? 0);

test('Metamagic: Quickened takes the bonus action, Careful spares the own side, Heightened gives disadvantage; the points go with the cast', () => {
  const { room, player, me, friend, ogre, done } = setup();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    // Quickened (2 points): the action stays
    handleMessage(room, player, cast(me.id, BURST.id, { targetIds: [ogre.id], metamagic: 'quickened' }));
    assert.deepEqual([me.bonusUsed, !!me.actionUsed, points(me)], [true, false, 3]);
    assert.ok(log(room).some((l) => /Metamágia: Quickened Spell \(2 varázslópont, 3 maradt\)/.test(l)));
    // a refused cast costs nothing: the bonus action is gone, so a second Quickened is refused
    failsWith(() => handleMessage(room, player, cast(me.id, BURST.id, { targetIds: [ogre.id], metamagic: 'quickened' })), /bónusz/);
    assert.equal(points(me), 3);
    // Careful (1): the ally is spared (2024: no damage at all), the ogre saves as usual
    const before = friend.hp;
    handleMessage(room, player, cast(me.id, BURST.id, { targetIds: [friend.id, ogre.id], metamagic: 'careful' }));
    assert.equal(friend.hp, before);
    assert.ok(log(room).some((l) => /Thrall: Careful Spell – sikeres mentő, nem éri baj/.test(l)));
    assert.equal(points(me), 2);
    // Heightened (2): the ogre's save is rolled twice, the lower stands
    handleMessage(room, dm, { type: 'nextTurn' });
    while (room.battle.combat.turnTokenId !== me.id) handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, player, cast(me.id, BURST.id, { targetIds: [ogre.id], metamagic: 'heightened' }));
    assert.ok(log(room).some((l) => /DEX mentő d20 \[11\] \(hátrány: 11, 11\)/.test(l)));
    assert.equal(points(me), 0);
    // no points left
    failsWith(
      () => handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'transmuted', metamagicType: 'cold' })),
      /1 varázslópontba kerül \(0 van\)/,
    );
  } finally {
    done();
  }
});

test('Metamagic: Empowered rerolls the low dice, Transmuted swaps the type, Twinned one more target, Distant twice the range; unknown or unfitting refused', () => {
  const { room, player, me, friend, ogre, done } = setup();
  try {
    // Empowered: 2d6 rolled 1, 1 (below average) -> both rerolled to 6 (Cha +3: up to three dice)
    const rolls = [0, 0, 0.99, 0.99];
    setAttackRng(() => rolls.shift() ?? 0.5);
    handleMessage(room, player, cast(me.id, BURST.id, { targetIds: [ogre.id], metamagic: 'empowered' }));
    assert.ok(log(room).some((l) => /Empowered Spell: újradobott kockák 1 → 6, 1 → 6/.test(l)));
    // the ogre's Dex save 11 - 1 = 10 fails against DC 14: the full 12
    assert.equal(ogre.hp, 59 - 12);
    setAttackRng(() => 0.5);
    // Transmuted: the fire bolt is cold now
    handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'transmuted', metamagicType: 'cold' }));
    assert.ok(log(room).some((l) => /Bolt.*cold/.test(l)));
    failsWith(
      () => handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'transmuted', metamagicType: 'force' })),
      /sebzéstípust/,
    );
    // Twinned: Charm takes one creature at 1st level, two with the option
    failsWith(() => handleMessage(room, player, cast(me.id, CHARM.id, { targetIds: [ogre.id, friend.id] })), /Legfeljebb 1 célpont/);
    handleMessage(room, player, cast(me.id, CHARM.id, { targetIds: [ogre.id, friend.id], metamagic: 'twinned' }));
    // Distant: the 30 ft Bolt reaches the ogre at 50 ft
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(15, 5) });
    failsWith(() => handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id] })), /túl messze/);
    handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'distant' }));
    assert.equal(points(me), 1);
    // not for this spell / not known
    failsWith(() => handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'careful' })), /nem használható/);
    failsWith(() => handleMessage(room, player, cast(me.id, BOLT.id, { targetIds: [ogre.id], metamagic: 'subtle' })), /nem ismered/);
    assert.equal(points(me), 1);
  } finally {
    done();
  }
});

test('Metamagic costs and fits: the 2014 Twinned costs the slot level, Heightened 3; Quickened needs an action, Careful a save', () => {
  const old = metamagicOf([
    { name: 'Twinned Spell', source: 'PHB', category: 'metamagic' },
    { name: 'Heightened Spell', source: 'PHB', category: 'metamagic' },
    { name: 'Quickened Spell', source: 'XPHB', category: 'metamagic' },
    { name: 'Careful Spell', source: 'XPHB', category: 'metamagic' },
    { name: 'Alert', source: 'XPHB', category: 'origin' },
  ]);
  const by = (k: string) => old.find((o) => o.key === k)!;
  assert.deepEqual(
    old.map((o) => [o.key, o.old]),
    [
      ['twinned', true],
      ['heightened', true],
      ['quickened', false],
      ['careful', false],
    ],
  );
  assert.equal(metamagicCost(by('twinned'), CHARM, 3), 3);
  assert.equal(metamagicCost(by('twinned'), BOLT, 0), 1);
  assert.equal(metamagicCost(by('heightened'), BURST, 1), 3);
  assert.ok(metamagicFits(by('twinned'), BOLT) && metamagicFits(by('twinned'), CHARM));
  assert.ok(!metamagicFits(by('quickened'), { ...BURST, castingTime: 'bonus' }));
  assert.ok(!metamagicFits(by('careful'), BOLT));
});
