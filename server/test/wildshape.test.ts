import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter, type ClassDef, type MonsterDef, type SpellDef } from '@rpg/shared';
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
  wildFormList,
  type Actor,
  type Room,
} from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const monster = (id: string, name: string, extra: Partial<MonsterDef> = {}): MonsterDef => ({
  id,
  name,
  source: 'WoW',
  size: 'M',
  type: 'beast',
  cr: '1/4',
  crNum: 0.25,
  ac: 12,
  hp: 11,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 14, dex: 14, con: 12, int: 3, wis: 12, cha: 6 },
  initBonus: 2,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  actions: [{ name: 'Bite', text: 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.' }],
  bonus: [],
  reactions: [],
  legendary: [],
  image: `${id}.webp`,
  ...extra,
});
const BEASTS = [
  monster('wolf-t', 'Wolf'),
  monster('bear-t', 'Brown Bear', { cr: '1', crNum: 1, hp: 22, ac: 11, size: 'L' }),
  monster('hawk-t', 'Hawk', { speedText: '10 ft., fly 60 ft.' }),
  monster('ogre-t', 'Ogre', { type: 'giant', cr: '2', crNum: 2, hp: 59, ac: 11, actions: [] }),
];

const druid = (id: string, features: { name: string; text?: string }[]): ClassDef => ({
  id,
  name: 'Druid',
  source: 'builtin',
  hitDie: 8,
  saves: ['int', 'wis'],
  skillCount: 2,
  skillOptions: [],
  spellcasting: 'wis',
  features: features.map((f) => ({ level: 1, ...f })),
});
const NEW = { name: 'Wild Shape', text: 'As a Bonus Action, you shape-shift. Known Forms. You know four Beast forms.' };
const OLD = { name: 'Wild Shape', text: 'You can use your action to magically assume the shape of a beast.' };
const CLASSES = [
  druid('druid24', [NEW]),
  druid('moon24', [NEW, { name: 'Circle Forms' }, { name: 'Circle of the Moon Spells', text: '3: Cure Wounds, Moonbeam' }]),
  druid('druid14', [OLD]),
  druid('moon14', [OLD, { name: 'Circle Forms' }, { name: 'Combat Wild Shape' }]),
];

const SPELL = {
  id: 'ws-spark',
  name: 'Spark',
  source: 'builtin',
  level: 0,
  school: '',
  castingTime: 'action',
  range: '30 ft.',
  text: '',
} as unknown as SpellDef;

/** A druid (Wisdom 16, AC 10 without armour) at (5,5) next to an ogre at (6,5). */
function setup(classId: string, level = 5) {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: BEASTS, classes: CLASSES, spells: [SPELL] }));
  setAttackRng(() => 0.5);
  const room: Room = createRoom(`WS${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-ws-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    { name: 'Druida', classId, raceId: 'human', level, abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 }, equipment: [] },
    catalogOf('dnd5e-wow'),
    { id: `ws${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => `e${++seq}`,
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre-t' });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const ogre = room.battle.tokens.find((t) => t.monsterId === 'ogre-t')!;
  handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) });
  const use = (actor: Actor, extra: object) =>
    handleMessage(room, actor, {
      type: 'rule',
      action: 'feature',
      payload: { id: me.id, key: classId.endsWith('14') ? 'wild-shape-2014' : 'wild-shape', ...extra },
    });
  /** The ogre's hand-typed axe: 2d6+4 with the dice 3 and 3 = 10 damage. */
  const axe = (times = 1) => {
    for (let i = 0; i < times; i++)
      handleMessage(room, dm, {
        type: 'attack',
        attackerId: ogre.id,
        targetId: me.id,
        custom: { name: 'Fejsze', bonus: 20, damage: '2d6+4', type: 'slashing', rangeFt: 5 },
        d20: [15],
        dmg: [[3, 3]],
      });
  };
  return { room, player, me, ogre, sheet, use, axe, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}
const failsWith = (fn: () => void, re: RegExp) => assert.throws(fn, (e: unknown) => e instanceof UserError && re.test(e.message));

test('2024: the beast gives AC, speed, attacks and temporary HP; the own HP stay; turning back puts everything back', () => {
  const w = setup('druid24');
  const { room, player, me, use, done } = w;
  try {
    const own = { ac: me.ac, hp: me.hp, maxHp: me.maxHp, speed: me.speed, initBonus: me.initBonus };
    assert.deepEqual(
      wildFormList(room, me).map((f) => f.name),
      ['Wolf'],
      'level 5: CR 1/2, no flying',
    );
    failsWith(() => use(player, { formId: 'bear-t' }), /nem veheted fel/);
    use(player, { formId: 'wolf-t' });
    assert.equal(me.wild?.name, 'Wolf');
    assert.deepEqual([me.ac, me.speed, me.hp, me.maxHp, me.tempHp], [12, 40, own.hp, own.maxHp, 5]);
    assert.equal(me.featureUsed?.['wild-shape'], 1);
    assert.deepEqual(
      attackOptionsForActor(room, player, me.id).map((o) => o.name),
      ['Bite'],
    );
    const view = buildView(room, player, new Set<string>()).battle.tokens.find((t) => t.id === me.id)!;
    assert.equal(view.monsterImage, 'wolf-t.webp');
    failsWith(() => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: SPELL.id, targetIds: [] }), /Állatalakban/);

    // the sheet writes the hero's numbers again: the form stays on top
    handleMessage(room, player, { type: 'spawnCharacter', id: w.sheet.id });
    assert.deepEqual([me.ac, me.speed, me.wild?.own.ac], [12, 40, own.ac]);

    use(player, { mode: 'revert' });
    assert.equal(me.wild, undefined);
    assert.deepEqual({ ac: me.ac, hp: me.hp, maxHp: me.maxHp, speed: me.speed, initBonus: me.initBonus }, own);
    assert.equal(me.featureUsed?.['wild-shape'], 1, 'turning back spends nothing');
  } finally {
    done();
  }
});

test('2024: a bonus action in combat; two uses, one back with a short rest; incapacitation ends the form', () => {
  const w = setup('druid24');
  const { room, player, me, use, done } = w;
  try {
    me.initiative = 20;
    w.ogre.initiative = 1;
    handleMessage(room, dm, { type: 'startCombat' });
    use(player, { formId: 'wolf-t' });
    assert.equal(me.bonusUsed, true);
    failsWith(() => use(player, { mode: 'revert' }), /bónusz/);
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: ['stunned'] } });
    assert.equal(me.wild, undefined, 'a stunned druid cannot hold the form');
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: [] } });
    handleMessage(room, dm, { type: 'endCombat' });
    use(player, { formId: 'wolf-t' });
    use(player, { mode: 'revert' });
    failsWith(() => use(player, { formId: 'wolf-t' }), /nincs több használat/);
    handleMessage(room, player, { type: 'rule', action: 'shortRest', payload: { id: me.id, dice: 0 } });
    use(player, { formId: 'wolf-t' });
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.wild, undefined, 'a long rest ends it');
    assert.equal(me.featureUsed, undefined);
  } finally {
    done();
  }
});

test('2024 Circle of the Moon: CR a third of the level, AC 13 + Wisdom, three times the temporary HP', () => {
  const w = setup('moon24', 6);
  const { room, player, me, use, done } = w;
  try {
    assert.deepEqual(
      wildFormList(room, me).map((f) => f.name),
      ['Wolf', 'Brown Bear'],
    );
    use(player, { formId: 'bear-t' });
    assert.deepEqual([me.ac, me.tempHp], [16, 18]);
    assert.deepEqual(
      attackOptionsForActor(room, player, me.id).map((o) => o.name),
      ['Bite', 'Bite (radiant)'],
    );
  } finally {
    done();
  }
});

test('2014: the token has the beast HP; what runs past them hits the druid, who is back in their own shape', () => {
  const w = setup('druid14');
  const { room, player, me, use, axe, done } = w;
  try {
    const own = { hp: me.hp, maxHp: me.maxHp, ac: me.ac };
    use(player, { formId: 'wolf-t' });
    assert.deepEqual([me.hp, me.maxHp, me.ac, me.tempHp], [11, 11, 12, undefined]);
    axe();
    assert.equal(me.hp, 1);
    axe(); // 10 damage against 1 beast HP: 9 run over
    assert.equal(me.wild, undefined);
    assert.deepEqual({ hp: me.hp, maxHp: me.maxHp, ac: me.ac }, { ...own, hp: own.hp - 9 });
    assert.ok(room.log.some((l) => /alak elfogyott/.test(l.text)));

    // set to 0 by hand: back with the hit points from before, not dying
    const before = me.hp;
    use(player, { formId: 'wolf-t' });
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { hp: 0 } });
    assert.equal(me.wild, undefined);
    assert.equal(me.hp, before);
    assert.ok(!me.conditions.includes('unconscious'));
  } finally {
    done();
  }
});

test('2014: overflow past the last HP fells the druid; the Circle of the Moon heals the form with a spell slot', () => {
  const w = setup('druid14');
  const { player, me, use, axe, done } = w;
  try {
    me.hp = 4;
    use(player, { formId: 'wolf-t' });
    axe(2);
    assert.equal(me.wild, undefined);
    assert.equal(me.hp, 0);
    assert.ok(me.conditions.includes('unconscious'));
    failsWith(() => use(dm, { formId: 'wolf-t' }), /eszméletlen|nem cselekedhetsz/);
  } finally {
    done();
  }
  const m = setup('moon14', 3);
  try {
    m.use(m.player, { formId: 'bear-t' });
    failsWith(() => m.use(m.player, { mode: 'heal', slot: 1 }), /tele van|varázshelyed/);
  } finally {
    m.done();
  }
});
