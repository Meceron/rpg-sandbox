import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, sanitizeCharacter, summonChoices, type MonsterDef, type SpellDef } from '@rpg/shared';
import {
  addPlayer,
  attackOptionsFor,
  catalogOf,
  createRoom,
  getCatalog,
  getCharacterBook,
  handleMessage,
  setCatalog,
  type Actor,
  type Room,
} from '../src/rooms';

const spell = (id: string, name: string, level = 1): SpellDef => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'C',
  castingTime: 'action',
  castingText: '1 akció',
  range: '10 láb',
  components: 'V, S',
  duration: 'Koncentráció',
  concentration: id === 'conjure-animals',
  ritual: false,
  text: '',
});
const FAMILIAR = spell('find-familiar', 'Find Familiar');
const ANIMALS = spell('conjure-animals', 'Conjure Animals', 3);

const monster = (id: string, name: string, type: string, crNum: number, extra: Partial<MonsterDef> = {}): MonsterDef => ({
  id,
  name,
  source: 'WoW',
  size: 'S',
  type,
  cr: String(crNum),
  crNum,
  ac: 12,
  hp: 7,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 8, dex: 14, con: 10, int: 3, wis: 12, cha: 6 },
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
  actions: [{ name: 'Bite', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage.' }],
  bonus: [],
  reactions: [],
  legendary: [],
  ...extra,
});
const OWL = monster('owl', 'Owl', 'beast', 0);
const CAT = monster('cat', 'Cat', 'beast', 0);
const WOLF = monster('wolf', 'Wolf', 'beast', 0.25);
const BEAR = monster('bear', 'Brown Bear', 'beast', 1);
const TROLL = monster('troll', 'Troll', 'giant', 5);
const DRAKE = monster('drake', 'Big Cat', 'beast', 3); // too strong for Conjure Animals
const MONSTERS = [OWL, CAT, WOLF, BEAR, TROLL, DRAKE];

const dm: Actor = { role: 'dm', playerId: null };

test('summonChoices: fixed names for a familiar, a type and a CR cap for Conjure Animals, nothing for other spells', () => {
  assert.deepEqual(
    summonChoices(FAMILIAR, MONSTERS).map((m) => m.name),
    ['Cat', 'Owl'],
  );
  assert.deepEqual(
    summonChoices(ANIMALS, MONSTERS).map((m) => m.name),
    ['Cat', 'Owl', 'Wolf', 'Brown Bear'],
    'beasts up to CR 2, weakest first',
  );
  assert.deepEqual(summonChoices({ name: 'Fireball' }, MONSTERS), []);
  // one entry per name: the first book wins
  assert.equal(summonChoices(FAMILIAR, [OWL, { ...OWL, id: 'owl2', source: 'XMM' }]).length, 1);
});

function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [FAMILIAR, ANIMALS], monsters: MONSTERS }));
  const room: Room = createRoom('SMB001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', 'u-lyra-smb');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    { name: 'Lyra', classId: 'wizard', level: 5, abilities: { int: 16 }, spells: ['find-familiar', 'conjure-animals'] },
    catalogOf('dnd5e-wow'),
    { id: 'smb-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => 'e',
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const cast = (spellId: string, extra: object = {}) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId, ...extra });
  const pick = (name: string) => catalogOf(room.rulesetId, room.worldId).monsters.find((m) => m.name === name)!; // the real bestiary may hold the same name: whichever won the merge
  const summoned = () => room.battle.tokens.find((t) => t.summon?.by === me.id);
  return { room, me, cast, summoned, pick, done: () => setCatalog(prev) };
}

test('a summon with a picked stat block gets its HP, AC, speed, attacks and the bestiary link', () => {
  const { room, cast, summoned, pick, done } = setup();
  try {
    const owl = pick('Owl');
    cast('find-familiar', { summonId: owl.id });
    const t = summoned()!;
    assert.equal(t.monsterId, owl.id);
    assert.equal(t.name, 'Owl (Lyra)');
    assert.deepEqual([t.hp, t.maxHp, t.ac, t.speed, t.initBonus], [owl.hp, owl.hp, owl.ac, owl.speed, owl.initBonus]);
    assert.equal(t.kind, 'pc', "the owner sees its HP like a hero's");
    assert.deepEqual(
      attackOptionsFor(room, t).map((o) => o.name),
      ['Bite'],
    );
    assert.ok(room.log.some((l) => /megidézte: Owl \(7 HP, VÉ 12\)/.test(l.text)));
    // a new cast replaces it
    cast('find-familiar', { summonId: pick('Cat').id });
    assert.equal(room.battle.tokens.filter((x) => x.summon).length, 1);
    assert.equal(summoned()!.monsterId, pick('Cat').id);
  } finally {
    done();
  }
});

test('a pick the spell does not allow, or none at all, leaves the plain placeholder', () => {
  const { room, cast, summoned, pick, done } = setup();
  try {
    cast('find-familiar', { summonId: pick('Troll').id });
    assert.equal(summoned()!.monsterId, null);
    assert.equal(summoned()!.hp, 10);
    assert.ok(room.log.some((l) => /nem idézhető vele/.test(l.text)));
    cast('find-familiar');
    assert.equal(summoned()!.monsterId, null);
    assert.equal(room.battle.tokens.filter((x) => x.summon).length, 1);
    // Conjure Animals: a beast of CR 2 or less is fine, the stronger one is not
    cast('conjure-animals', { slot: 3, summonId: pick('Big Cat').id });
    assert.equal(room.battle.tokens.find((x) => x.summon?.spell === 'Conjure Animals')!.monsterId, null);
    cast('conjure-animals', { slot: 3, summonId: pick('Brown Bear').id });
    assert.equal(room.battle.tokens.find((x) => x.summon?.spell === 'Conjure Animals')!.monsterId, pick('Brown Bear').id);
  } finally {
    done();
  }
  void dm;
});
