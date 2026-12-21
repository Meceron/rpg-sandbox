import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legendaryResistanceOf, mergeCatalogs, offsetToAxial, type MonsterDef } from '@rpg/shared';
import { createRoom, getCatalog, handleMessage, setAttackRng, setCatalog, addPlayer, type Actor } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

// A made-up wyrm in the 2014 wording (not a book's creature).
const WYRM: MonsterDef = {
  id: 'ash-wyrm',
  name: 'Ash Wyrm',
  source: 'WoW',
  size: 'H',
  type: 'dragon',
  cr: '14',
  crNum: 14,
  ac: 18,
  hp: 200,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 24, dex: 10, con: 22, int: 14, wis: 12, cha: 16 },
  initBonus: 0,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [{ name: 'Legendary Resistance (2/Day, or 3/Day in Lair)', text: 'If the wyrm fails a saving throw, it can choose to succeed instead.' }],
  actions: [
    { name: 'Tail', text: 'Melee Weapon Attack: +12 to hit, reach 15 ft., one target. Hit: 16 (2d8 + 7) bludgeoning damage.' },
    {
      name: 'Ash Breath (Recharge 5–6)',
      text: 'The wyrm exhales ash in a 30-foot cone. Each creature in that area must make a DC 19 Dexterity saving throw, taking 63 (18d6) fire damage on a failed save, or half as much damage on a successful one.',
    },
    { name: 'Roar (1/Day)', text: 'Each creature within 30 feet of the wyrm must succeed on a DC 15 Wisdom saving throw or become frightened for 1 minute.' },
  ],
  bonus: [],
  reactions: [],
  legendary: [
    { name: 'Tail Attack', text: 'The wyrm makes a tail attack.' },
    {
      name: 'Wing Attack (Costs 2 Actions)',
      text: 'Each creature within 10 feet of the wyrm must succeed on a DC 20 Dexterity saving throw or take 14 (2d6 + 7) bludgeoning damage and be knocked prone.',
    },
  ],
};

let seq = 0;
/** The wyrm at (5,5), a hero next to it (east) and one further along the cone, 30 x 20 grid. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [WYRM] }));
  setAttackRng(() => 0.5); // a d20 -> 11 (fails DC 19), a d6 -> 4 (no recharge on a 5-6)
  const room = createRoom('MAB001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Jaina', `u-jaina-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ash-wyrm' });
  const wyrm = room.battle.tokens.find((t) => t.monsterId === 'ash-wyrm')!;
  handleMessage(room, dm, { type: 'moveToken', id: wyrm.id, ...offsetToAxial(5, 5) });
  const add = (name: string, col: number) =>
    handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'pc', ownerId: p.id, hp: 100, maxHp: 100, ac: 10, speed: 30, ...offsetToAxial(col, 5) } });
  add('Jaina', 6);
  add('Thrall', 8);
  const [jaina, thrall] = ['Jaina', 'Thrall'].map((n) => room.battle.tokens.find((t) => t.name === n)!);
  wyrm.initiative = 20;
  jaina.initiative = 10;
  thrall.initiative = 5;
  const log = () => room.log.map((l) => l.text);
  return { room, player, wyrm, jaina, thrall, log, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

test('a breath weapon: aimed as a cone, everyone in it saves against its own DC; then it waits for a 5-6 at the start of the turn', () => {
  const { room, wyrm, jaina, thrall, log, done } = setup();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, wyrm.id);
    handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:1', aim: offsetToAxial(8, 5) });
    // 18d6 of 4s = 72 on a failed DC 19 save (d20 11, Dex +0)
    assert.equal(jaina.hp, 100 - 72);
    assert.equal(thrall.hp, 100 - 72);
    assert.ok(log().some((l) => l.includes('Ash Wyrm használja: Ash Breath')));
    assert.ok(log().some((l) => l.includes('DC 19')));
    assert.deepEqual(wyrm.abilityUsed, { 'actions:1': 1 });
    assert.equal(wyrm.actionUsed, true);
    // spent: refused until it recharges
    wyrm.actionUsed = false;
    assert.throws(
      () => handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:1', aim: offsetToAxial(8, 5) }),
      /még nem töltődött újra/,
    );
    // a round: the d6 shows 4, not enough; then a 6 brings it back (the DM sees the roll, the players do not)
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, wyrm.id);
    assert.deepEqual(wyrm.abilityUsed, { 'actions:1': 1 });
    const rollLine = room.log.find((l) => l.text.includes('újratöltés d6 = 4'));
    assert.equal(rollLine?.dmOnly, true);
    setAttackRng(() => 0.99);
    for (let i = 0; i < 3; i++) handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(wyrm.abilityUsed, undefined);
    assert.ok(log().some((l) => l.includes('d6 = 6') && l.includes('újra használható')));
  } finally {
    done();
  }
});

test('a per-day ability: used once, gone until a long rest; the DM can mark it ready by hand; players never see the uses', () => {
  const { room, wyrm, jaina, player, done } = setup();
  try {
    handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:2' });
    assert.ok(jaina.conditions.includes('frightened'), 'within 30 feet, a failed DC 15 save');
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:2' }), /a mai használatai elfogytak/);
    const seen = buildView(room, player, new Set()).battle.tokens.find((t) => t.id === wyrm.id)!;
    assert.equal(seen.abilityUsed, undefined);
    assert.deepEqual(buildView(room, dm, new Set()).battle.tokens.find((t) => t.id === wyrm.id)!.abilityUsed, { 'actions:2': 1 });
    // a fight's end does not bring back a daily use; a long rest does
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'endCombat' });
    assert.deepEqual(wyrm.abilityUsed, { 'actions:2': 1 });
    handleMessage(room, dm, { type: 'longRest', id: wyrm.id });
    assert.equal(wyrm.abilityUsed, undefined);
    // the DM's own mark, and back
    handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: wyrm.id, key: 'actions:2', used: 1 } });
    assert.deepEqual(wyrm.abilityUsed, { 'actions:2': 1 });
    handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: wyrm.id, key: 'actions:2', used: 0 } });
    assert.equal(wyrm.abilityUsed, undefined);
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'monsterUses', payload: { id: wyrm.id, key: 'actions:2', used: 1 } }), /DM/);
    assert.throws(() => handleMessage(room, player, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:1' }), /DM/);
  } finally {
    done();
  }
});

test('legendary actions: off its turn, paid from the pool (an attack and a save), back at the start of its turn', () => {
  const { room, wyrm, jaina, done } = setup();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    // not on its own turn
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 }), /más lény körének végén/);
    handleMessage(room, dm, { type: 'nextTurn' }); // the wyrm's turn ends: Jaina's turn
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 }), /saját köre után nem/);
    handleMessage(room, dm, { type: 'nextTurn' }); // Jaina's turn ends: Thrall's turn
    const before = jaina.hp;
    handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 });
    assert.equal(wyrm.legendaryUsed, 1);
    assert.equal(wyrm.reactionUsed, undefined, 'no reaction spent');
    assert.ok(jaina.hp < before, 'the tail hits (d20 11 + 12 against AC 10)');
    assert.ok(room.log.some((l) => l.text.includes('legendás akció: Tail Attack, 2/3 maradt')));
    // one at a turn end
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:legendary:1' }), /csak egy legendás akció/);
    // Wing Attack costs 2: with one left it is refused (a new turn end, by the DM's hand)
    delete wyrm.legendaryAt;
    wyrm.legendaryUsed = 2;
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:legendary:1' }), /1 legendás akciója maradt/);
    wyrm.legendaryUsed = 0;
    handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:legendary:1' });
    assert.equal(wyrm.legendaryUsed, 2);
    assert.ok(jaina.conditions.includes('prone'));
    // its turn: the pool is full again
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, wyrm.id);
    assert.equal(wyrm.legendaryUsed, undefined);
  } finally {
    done();
  }
});

test("legendary actions (#36): only right after another creature's turn, before the next one moves or acts", () => {
  const { room, wyrm, jaina, thrall, done } = setup();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' }); // after Jaina's turn, Thrall is up
    assert.equal(room.battle.combat.afterTurnOf, jaina.id);
    // Thrall has moved: the turn end is over
    handleMessage(room, dm, { type: 'moveToken', id: thrall.id, ...offsetToAxial(9, 5) });
    thrall.movementUsed = 1;
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 }), /ideje elmúlt/);
    // the next turn end (Thrall's): open again
    handleMessage(room, dm, { type: 'nextTurn' }); // the wyrm's own turn
    handleMessage(room, dm, { type: 'nextTurn' }); // Jaina, right after the wyrm: no
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 }), /saját köre után nem/);
    handleMessage(room, dm, { type: 'nextTurn' }); // Thrall, after Jaina
    handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 });
    assert.equal(wyrm.legendaryUsed, 1);
    // out of combat the DM is free
    handleMessage(room, dm, { type: 'endCombat' });
    handleMessage(room, dm, { type: 'attack', attackerId: wyrm.id, targetId: jaina.id, legendary: 0 });
  } finally {
    done();
  }
});

test('Legendary Resistance: read from the trait; armed by the DM, the next failed save succeeds and a use of the day is spent', () => {
  assert.deepEqual(legendaryResistanceOf(WYRM), { per: 2, lair: 3 });
  assert.deepEqual(legendaryResistanceOf({ traits: [{ name: 'Legendary Resistance (4/Day)' }] }), { per: 4 });
  assert.equal(legendaryResistanceOf({ traits: [{ name: 'Magic Resistance' }] }), null);
  const { room, player, wyrm, jaina, log, done } = setup();
  try {
    // a second wyrm in the cone of the first: it saves against the breath like anyone
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ash-wyrm' });
    const other = room.battle.tokens.find((t) => t.monsterId === 'ash-wyrm' && t.id !== wyrm.id)!;
    handleMessage(room, dm, { type: 'moveToken', id: other.id, ...offsetToAxial(7, 5) });
    const set = (payload: object) => handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: other.id, ...payload } });
    const breathe = () => {
      handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: wyrm.id, key: 'actions:1', used: 0 } });
      other.hp = 200;
      handleMessage(room, dm, { type: 'cast', casterId: wyrm.id, spellId: 'monster:actions:1', aim: offsetToAxial(8, 5) });
    };
    // not armed: the DM is asked after the failed save; the damage waits for the answer (the players see nothing of it)
    const answer = (use: boolean) => handleMessage(room, dm, { type: 'rule', action: 'answerAsk', payload: { id: other.id, ask: other.asks![0].id, use } });
    breathe();
    assert.equal(other.hp, 200);
    assert.deepEqual(
      other.asks?.map((a) => a.kind),
      ['legendary'],
    );
    assert.match(other.asks![0].text, /^sikertelen DEX-mentő \(\d+ vs DC \d+\)$/);
    assert.equal(buildView(room, player, new Set()).battle.tokens.find((t) => t.id === other.id)!.asks, undefined);
    assert.throws(
      () => handleMessage(room, player, { type: 'rule', action: 'answerAsk', payload: { id: other.id, ask: other.asks![0].id, use: true } }),
      /nem a te karaktered/,
    );
    answer(false);
    assert.equal(other.hp, 200 - 72);
    assert.equal(other.resistUsed, undefined);
    assert.equal(other.asks, undefined);
    // asked, and used: the save succeeds, half the damage, a use is spent
    breathe();
    answer(true);
    assert.equal(other.hp, 200 - 36);
    assert.equal(other.resistUsed, 1);
    other.resistUsed = undefined;
    // armed: half the damage, one use gone, the arming ends; the hero's failed save is no business of it
    set({ resistArmed: true });
    jaina.hp = 100;
    breathe();
    assert.equal(other.hp, 200 - 36);
    assert.equal(jaina.hp, 100 - 72);
    assert.equal(other.resistUsed, 1);
    assert.equal(other.resistArmed, undefined);
    assert.ok(log().some((l) => l.includes('Legendary Resistance: a sikertelen DEX-mentő')));
    assert.equal(room.log.find((l) => l.text.includes('1/2 Legendary Resistance maradt'))?.dmOnly, true);
    // the players learn nothing of the pool
    set({ resistArmed: true });
    const seen = buildView(room, player, new Set()).battle.tokens.find((t) => t.id === other.id)!;
    assert.deepEqual([seen.resistArmed, seen.resistUsed, seen.inLair], [undefined, undefined, undefined]);
    // the day's uses run out; in its lair there is one more
    breathe();
    assert.equal(other.resistUsed, 2);
    assert.throws(() => set({ resistArmed: true }), /elfogytak/);
    set({ inLair: true });
    set({ resistArmed: true });
    breathe();
    assert.equal(other.resistUsed, 3);
    // a long rest gives them back
    handleMessage(room, dm, { type: 'longRest', id: other.id });
    assert.equal(other.resistUsed, undefined);
    // only a monster that has the trait
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: jaina.id, resistArmed: true } }), /nem szörnytoken/);
  } finally {
    done();
  }
});
