import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial } from '@rpg/shared';
import { addPlayer, createRoom, getCatalog, handleMessage, setAttackRng, setCatalog, type Actor } from '../src/rooms';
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
  hpFormula: '7d10',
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
  actions: [
    { name: 'Multiattack', text: 'The ogre makes two club attacks.' },
    { name: 'Club', text: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage.' },
  ],
};

/** A hero (30 ft speed, 5 ft hexes) and an ogre two hexes apart; both have initiative, combat not started. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [OGRE] }));
  setAttackRng(() => 0.5);
  const room = createRoom('ECO001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const q = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  const mate: Actor = { role: 'player', playerId: q.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const add = (name: string, kind: 'pc' | 'npc', col: number, ownerId?: string) =>
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, ownerId, hp: 40, maxHp: 40, ac: 12, speed: 30, ...offsetToAxial(col, 5) } });
  add('Arthas', 'pc', 5, p.id);
  add('Thrall', 'pc', 3, q.id);
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'ogre' });
  const pc = room.battle.tokens.find((t) => t.name === 'Arthas')!;
  const friend = room.battle.tokens.find((t) => t.name === 'Thrall')!;
  const ogre = room.battle.tokens.find((t) => t.monsterId === 'ogre')!;
  handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(7, 5) }); // 2 hexes = 10 ft
  pc.initiative = 15;
  friend.initiative = 10;
  ogre.initiative = 20;
  return { room, player, mate, pc, friend, ogre, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

const startOn = (room: ReturnType<typeof setup>['room'], tokenId: string) => {
  handleMessage(room, dm, { type: 'startCombat' });
  while (room.battle.combat.turnTokenId !== tokenId) handleMessage(room, dm, { type: 'nextTurn' });
};
const log = (room: ReturnType<typeof setup>['room']) => room.log.map((l) => l.text);
/** A token with no bestiary entry has no attacks of its own: a monster would take an opportunity attack at once, this one is only offered it. */
const plain = (t: ReturnType<typeof setup>['ogre']) => void delete t.monsterId;
const sword = (id: string, to: string, extra: object = {}) => ({
  type: 'attack' as const,
  attackerId: id,
  targetId: to,
  custom: { name: 'Kard', bonus: 5, damage: '1d8+3', rangeFt: 15 },
  d20: [12],
  dmg: [[4]],
  ...extra,
});

test('action: the Attack action is spent by the first attack; a second is refused, the next turn gives it back', () => {
  const { room, player, pc, ogre, done } = setup();
  try {
    startOn(room, pc.id);
    handleMessage(room, player, sword(pc.id, ogre.id));
    assert.equal(pc.actionUsed, true);
    assert.throws(() => handleMessage(room, player, sword(pc.id, ogre.id)), /akciód már elhasználtad/);
    // the DM is bound too in the hero's own turn (#36); the ↺ refund gives the action back
    assert.throws(() => handleMessage(room, dm, sword(pc.id, ogre.id)), /akciód már elhasználtad/);
    handleMessage(room, dm, { type: 'turnAction', id: pc.id, kind: 'refund', which: 'action' });
    handleMessage(room, dm, sword(pc.id, ogre.id));
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    assert.equal(pc.actionUsed, undefined, 'a new turn: the action is back');
    handleMessage(room, player, sword(pc.id, ogre.id));
  } finally {
    done();
  }
});

test("action: a monster's Multiattack and a hero's Extra Attack give more attacks from one action", () => {
  const { room, player, pc, ogre, done } = setup();
  try {
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) }); // next to the hero
    startOn(room, ogre.id);
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: pc.id, attackId: 'm1', d20: [12], dmg: [[4, 4]] });
    assert.deepEqual([ogre.actionUsed, ogre.attacksLeft], [true, 1], 'two club attacks: one is left');
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: pc.id, attackId: 'm1', d20: [12], dmg: [[4, 4]] });
    assert.deepEqual([ogre.actionUsed, ogre.attacksLeft], [true, undefined], 'the action is used up');
    // the hero has no Extra Attack at a plain token (no sheet): one attack per action
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    handleMessage(room, player, sword(pc.id, ogre.id));
    assert.equal(pc.attacksLeft, undefined);
  } finally {
    done();
  }
});

test('actions: Dash adds the base speed, Disengage stops the opportunity warning, Dodge and Help change the dice', () => {
  const { room, player, mate, pc, friend, ogre, done } = setup();
  try {
    startOn(room, pc.id);
    const move = (col: number) => handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(col, 5) });
    // 30 ft = 6 hexes: from col 5 the hero can reach col 11 at most (the ogre stands at col 7: step around is not possible here, so go left)
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(20, 8) }); // somewhere open
    const spent = pc.movementUsed;
    assert.equal(spent, 0);
    assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(28, 8) }), /nincs elég mozgásod/i);
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'dash' });
    assert.deepEqual([pc.actionUsed, pc.dashes], [true, 1]);
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(28, 8) }); // 8 hexes: 60 ft budget now
    assert.throws(() => handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'dodge' }), /akciód már elhasználtad/, 'Dash was the action');
    void move;

    // Dodge: attacks against the dodging token have disadvantage (two d20s, the lower counts)
    handleMessage(room, dm, { type: 'nextTurn' }); // friend (10)... order: ogre 20, pc 15, friend 10
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    handleMessage(room, mate, { type: 'turnAction', id: friend.id, kind: 'dodge' });
    assert.equal(friend.dodging, true);
    handleMessage(room, dm, { type: 'nextTurn' }); // the ogre
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(4, 5) });
    handleMessage(room, dm, { type: 'attack', attackerId: ogre.id, targetId: friend.id, attackId: 'm1', d20: [15, 3], dmg: [[4, 4]] });
    assert.match(
      log(room)
        .filter((l) => l.includes('⚔'))
        .at(-1)!,
      /2d20 \[15, 3\] → 3/,
      'disadvantage against a dodging target',
    );
    assert.ok(room.log.some((l) => l.dmOnly && l.text.includes('hátrány: Védekezés (Dodge)')));
    // ... until its next turn
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    assert.equal(friend.dodging, undefined);

    // Help: the helped ally attacks with advantage, once
    handleMessage(room, mate, { type: 'turnAction', id: friend.id, kind: 'help', targetId: pc.id });
    assert.equal(pc.helpedBy, friend.id);
    assert.throws(() => handleMessage(room, mate, { type: 'turnAction', id: friend.id, kind: 'help', targetId: ogre.id }), /akciód|szövetségest/);
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    assert.equal(pc.helpedBy, friend.id, "the Help waits for the ally's attack");
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(5, 5) });
    handleMessage(room, player, sword(pc.id, ogre.id, { d20: [3, 14] }));
    assert.match(
      log(room)
        .filter((l) => l.includes('⚔'))
        .at(-1)!,
      /2d20 \[3, 14\] → 14/,
      'advantage from Help',
    );
    assert.equal(pc.helpedBy, undefined, 'and it is used up');
  } finally {
    done();
  }
});

test('bonus action and reaction: once a turn / round; opportunity attacks are announced and answered with a reaction', () => {
  const { room, player, mate, pc, friend, ogre, done } = setup();
  plain(ogre); // no bestiary entry, no attack of its own: the offer waits for the DM
  try {
    startOn(room, pc.id);
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'bonus', note: 'Healing Word' });
    assert.throws(() => handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'bonus' }), /bónusz cselekvésed/);
    assert.ok(log(room).some((l) => l.includes('Arthas bónusz cselekvést használt: Healing Word')));
    assert.throws(() => handleMessage(room, mate, { type: 'turnAction', id: friend.id, kind: 'dodge' }), /Nem a te köröd/);

    // moving away from the ogre without Disengage: the table is told
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(6, 5) }); // next to the ogre (col 7)
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(4, 5) });
    assert.ok(log(room).some((l) => l.includes('Arthas elhagyta Ogre hatókörét: lehetőségi támadás')));
    // Disengage: no warning
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(6, 5) });
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'disengage' });
    const warnings = () => log(room).filter((l) => l.includes('lehetőségi támadás')).length;
    const before = warnings();
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(4, 5) });
    assert.equal(warnings(), before);

    // a reaction attack out of turn: only with the reaction, once
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(5, 5) });
    handleMessage(room, dm, { type: 'nextTurn' }); // the friend's turn
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    assert.throws(() => handleMessage(room, player, sword(pc.id, ogre.id)), /Nem a te köröd/);
    handleMessage(room, player, sword(pc.id, ogre.id, { reaction: true }));
    assert.equal(pc.reactionUsed, true);
    assert.throws(() => handleMessage(room, player, sword(pc.id, ogre.id, { reaction: true })), /reakciód már elhasználtad/);
    assert.throws(() => handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'reaction' }), /reakciód/);
    // refund: a mistake can be taken back
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'refund', which: 'reaction' });
    assert.equal(pc.reactionUsed, undefined);
    assert.throws(() => handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'refund' }), /Mit adjak/);
    // the reaction is back at the start of the hero's own turn
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'reaction' });
    handleMessage(room, dm, { type: 'nextTurn' }); // the ogre
    handleMessage(room, dm, { type: 'nextTurn' }); // the hero
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    assert.equal(pc.reactionUsed, undefined);
  } finally {
    done();
  }
});

test('economy: only in combat; the end of combat clears it', () => {
  const { room, player, pc, ogre, done } = setup();
  try {
    assert.throws(() => handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'dodge' }), /csak harcban/);
    handleMessage(room, player, sword(pc.id, ogre.id)); // outside combat: no economy at all
    handleMessage(room, player, sword(pc.id, ogre.id));
    assert.equal(pc.actionUsed, undefined);
    startOn(room, pc.id);
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'dodge' });
    assert.equal(pc.dodging, true);
    handleMessage(room, dm, { type: 'endCombat' });
    assert.deepEqual([pc.actionUsed, pc.dodging], [undefined, undefined]);
  } finally {
    done();
  }
});

test("opportunity attack: leaving the reach puts an offer on the enemy; the reaction attack strikes where the mover stood; one per reaction; the offer ends with the mover's turn", () => {
  const { room, player, pc, ogre, done } = setup();
  plain(ogre); // no bestiary entry, no attack of its own: the offer waits for the DM
  try {
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) }); // next to Arthas (5 ft)
    startOn(room, pc.id);
    const here = { q: pc.q, r: pc.r };
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) }); // 4 hexes away: out of the ogre's reach
    assert.deepEqual(ogre.opportunity, [{ id: pc.id, ...here }], 'the offer remembers the cell Arthas left');
    // the ogre's reaction attack: Arthas is 20 ft away now, but it is struck at the old cell
    assert.throws(
      () => handleMessage(room, dm, sword(ogre.id, pc.id, { custom: { name: 'Club', bonus: 6, damage: '2d8+4', rangeFt: 5 } })),
      /Nem a te köröd|túl messze|Túl messze/i,
      'without the reaction flag it is no opportunity attack',
    );
    const hp = pc.hp;
    handleMessage(
      room,
      dm,
      sword(ogre.id, pc.id, { reaction: true, custom: { name: 'Club', bonus: 6, damage: '2d8+4', rangeFt: 5 }, d20: [15], dmg: [[5, 5]] }),
    );
    assert.ok(pc.hp < hp, 'it hit');
    assert.equal(ogre.reactionUsed, true);
    assert.equal(ogre.opportunity, undefined, 'the offer is taken');
    // a second one needs a second reaction
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(1, 5) });
    assert.equal(ogre.opportunity, undefined, 'no reaction left, nothing on offer');
  } finally {
    done();
  }
});

test("opportunity attack: only melee, an untaken offer ends with the mover's turn, Disengage makes none", () => {
  const { room, player, pc, ogre, done } = setup();
  plain(ogre); // no bestiary entry, no attack of its own: the offer waits for the DM
  try {
    room.battle.tokens = room.battle.tokens.filter((x) => x.name !== 'Thrall'); // out of the way
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) });
    startOn(room, pc.id);
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(3, 5) });
    assert.equal(ogre.opportunity?.length, 1);
    handleMessage(room, dm, { type: 'nextTurn' }); // the mover's turn ends: the offer is gone
    assert.equal(ogre.opportunity, undefined);
    // Disengage: no offer at all
    startOn(room, pc.id);
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(4, 5) });
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'disengage' });
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(1, 5) });
    assert.equal(ogre.opportunity, undefined);
  } finally {
    done();
  }
});

test('10 ft hexes: an adjacent enemy is in reach (melee, opportunity attack), the offers go to the owner and the DM only, a hidden mover makes none', () => {
  const { room, player, pc, ogre, done } = setup();
  plain(ogre); // no bestiary entry, no attack of its own: the offer waits for the DM
  try {
    room.battle.feetPerHex = 10; // an atlas map with 10 ft per hex
    room.battle.tokens = room.battle.tokens.filter((x) => x.name !== 'Thrall');
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) }); // next to Arthas = 10 ft
    // a melee attack with a 5 ft reach still reaches the next hex
    handleMessage(room, player, {
      type: 'attack',
      attackerId: pc.id,
      targetId: ogre.id,
      custom: { name: 'Kard', bonus: 5, damage: '1d8+3', rangeFt: 5 },
      d20: [12],
      dmg: [[4]],
    });
    assert.ok(ogre.hp < 59, 'it hit from the next hex');
    startOn(room, pc.id);
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) });
    assert.equal(ogre.opportunity?.length, 1, 'the ogre was next to Arthas: an offer, though one hex is 10 ft');
    const theirs = buildView(room, player, new Set()).battle.tokens.find((x) => x.id === ogre.id)!;
    assert.equal(theirs.opportunity, undefined, 'a player does not get the enemy offers');
    assert.ok(buildView(room, dm, new Set()).battle.tokens.find((x) => x.id === ogre.id)!.opportunity, 'the DM does');
  } finally {
    done();
  }
  // a hidden mover: no offer
  const h = setup();
  plain(h.ogre);
  try {
    h.room.battle.feetPerHex = 10;
    h.room.battle.tokens = h.room.battle.tokens.filter((x) => x.name !== 'Thrall');
    handleMessage(h.room, dm, { type: 'moveToken', id: h.ogre.id, ...offsetToAxial(6, 5) });
    h.pc.hidden = true;
    startOn(h.room, h.pc.id);
    handleMessage(h.room, h.player, { type: 'moveToken', id: h.pc.id, ...offsetToAxial(2, 5) });
    assert.equal(h.ogre.opportunity, undefined, 'a hidden creature leaves quietly');
  } finally {
    h.done();
  }
});

test('opportunity attack: only passing through a reach draws it too; of two equally long ways the one that stays clear is walked; it can be turned down', () => {
  const { room, player, mate, pc, ogre, done } = setup();
  plain(ogre); // no bestiary entry, no attack of its own: the offer waits for the DM
  try {
    room.battle.tokens = room.battle.tokens.filter((x) => x.name !== 'Thrall');
    const put = (t: typeof pc, col: number, row: number) => handleMessage(room, dm, { type: 'moveToken', id: t.id, ...offsetToAxial(col, row) });
    const walk = (col: number, row: number) => handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(col, row) });
    put(pc, 3, 5);
    put(ogre, 5, 5); // two hexes away: Arthas does not start in its reach
    startOn(room, pc.id);
    walk(8, 7); // six steps along the ogre's side, or six that stay away from it
    assert.equal(ogre.opportunity, undefined);
    assert.equal(pc.movementUsed, 6, 'the choice costs nothing');

    handleMessage(room, dm, { type: 'endCombat' });
    pc.initiative = 15;
    ogre.initiative = 20;
    for (const row of [4, 6]) for (let col = 0; col < 30; col++) room.battle.terrain[`${offsetToAxial(col, row).q},${offsetToAxial(col, row).r}`] = 'wall';
    delete room.battle.terrain[`${offsetToAxial(5, 4).q},${offsetToAxial(5, 4).r}`]; // a niche beside the corridor
    put(pc, 3, 5);
    put(ogre, 5, 4);
    startOn(room, pc.id);
    walk(8, 5); // the only way goes past the niche
    assert.equal(room.battle.tokens.find((t) => t.id === ogre.id)!.opportunity?.length, 1, 'neither the start nor the end is in its reach');
    assert.throws(
      () => handleMessage(room, mate, { type: 'rule', action: 'passOpportunity', payload: { id: ogre.id, moverId: pc.id } }),
      /Ez nem a te karaktered/,
    );
    handleMessage(room, dm, { type: 'rule', action: 'passOpportunity', payload: { id: ogre.id, moverId: pc.id } });
    assert.equal(ogre.opportunity, undefined);
    assert.equal(ogre.reactionUsed, undefined, 'the reaction is kept');
  } finally {
    done();
  }
});

test('opportunity attack: a monster takes it at once, with its own melee attack, once per round; Disengage and a hidden mover make none', () => {
  const { room, player, pc, ogre, done } = setup();
  try {
    room.battle.tokens = room.battle.tokens.filter((x) => x.name !== 'Thrall');
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) }); // next to Arthas
    startOn(room, pc.id);
    const hp = pc.hp;
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) }); // out of the ogre's reach
    assert.ok(pc.hp < hp, 'the ogre struck at once: nobody had to tell it');
    assert.equal(ogre.reactionUsed, true, 'it was its reaction');
    assert.equal(ogre.opportunity, undefined, 'nothing is left on offer');
    assert.ok(
      log(room).some((l) => l.includes('⚔') && l.includes('Ogre → Arthas (Club)')),
      'it is in the log, as an attack of the ogre',
    );
    assert.ok(!log(room).some((l) => l.includes('lehetőségi támadás (reakció)!')), 'no warning: it needed no answer');

    // the reaction is spent: a second walk past it draws nothing, until its own turn gives the reaction back
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(5, 5) });
    const second = pc.hp;
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) });
    assert.equal(pc.hp, second);

    // Disengage: the ogre lets the hero go
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    assert.equal(ogre.reactionUsed, undefined, 'the reaction came back with the ogre turn');
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(5, 5) });
    handleMessage(room, player, { type: 'turnAction', id: pc.id, kind: 'disengage' });
    const safe = pc.hp;
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) });
    assert.equal(pc.hp, safe);
    assert.equal(ogre.reactionUsed, undefined);
  } finally {
    done();
  }
});

test('opportunity attack: a monster that is down or cannot act does not strike; a hidden hero leaves quietly; the heroes only get an offer', () => {
  const { room, player, mate, pc, friend, ogre, done } = setup();
  try {
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) });
    startOn(room, pc.id);
    ogre.conditions.push('stunned');
    const hp = pc.hp;
    handleMessage(room, player, { type: 'moveToken', id: pc.id, ...offsetToAxial(2, 5) });
    assert.equal(pc.hp, hp, 'a stunned ogre takes no reaction');
    ogre.conditions = ogre.conditions.filter((c) => c !== 'stunned');

    // a hero's own opportunity attack is still an offer: the player answers it
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(5, 5) });
    handleMessage(room, dm, { type: 'nextTurn' }); // the friend
    handleMessage(room, dm, { type: 'nextTurn' }); // the ogre
    assert.equal(room.battle.combat.turnTokenId, ogre.id);
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(7, 5) }); // the ogre leaves the reach of Arthas
    assert.deepEqual(
      pc.opportunity?.map((o) => o.id),
      [ogre.id],
      'the hero is offered it, nothing happens by itself',
    );
    assert.equal(ogre.hp, 59);
    void mate;
    void friend;
  } finally {
    done();
  }
});

test("#36: the DM is bound by the economy in the token's own turn: Multiattack, then no more attacks, actions or bonus actions; out of turn the DM is free", () => {
  const { room, pc, ogre, done } = setup();
  try {
    handleMessage(room, dm, { type: 'moveToken', id: ogre.id, ...offsetToAxial(6, 5) }); // next to the hero
    startOn(room, ogre.id);
    const club = { type: 'attack' as const, attackerId: ogre.id, targetId: pc.id, attackId: 'm1', d20: [12], dmg: [[4, 4]] };
    handleMessage(room, dm, club);
    handleMessage(room, dm, club);
    assert.throws(() => handleMessage(room, dm, club), /akciód már elhasználtad/, 'a third attack is refused');
    assert.throws(() => handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'dash' }), /akciód már elhasználtad/);
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'bonus' });
    assert.throws(() => handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'bonus' }), /bónusz cselekvésed már/);
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'reaction' });
    assert.throws(() => handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'reaction' }), /reakciód már/);
    // the hero's turn: the DM may still act for the ogre out of turn (nothing of its turn is spent)
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, pc.id);
    handleMessage(room, dm, { type: 'turnAction', id: ogre.id, kind: 'dash' });
  } finally {
    done();
  }
});

// ---------- who leaves without an opportunity attack (issue #7) ----------

/** The ogre's turn, next to Arthas: it walks away. Was the hero offered the attack? */
function ogreLeaves(traits: { name: string; text: string }[], change: (w: ReturnType<typeof setup>) => void = () => {}): boolean {
  const w = setup();
  try {
    setCatalog(mergeCatalogs(getCatalog(), { monsters: [{ ...OGRE, traits }] }));
    handleMessage(w.room, dm, { type: 'moveToken', id: w.ogre.id, ...offsetToAxial(6, 5) });
    startOn(w.room, w.ogre.id);
    change(w);
    handleMessage(w.room, dm, { type: 'moveToken', id: w.ogre.id, ...offsetToAxial(9, 5) });
    return !!w.pc.opportunity?.some((o) => o.id === w.ogre.id);
  } finally {
    w.done();
  }
}

test('#7: Flyby (2014) and Agile (2024) leave the reach without an opportunity attack, other traits do not', () => {
  assert.equal(ogreLeaves([]), true);
  assert.equal(ogreLeaves([{ name: 'Flyby', text: "The owl doesn't provoke opportunity attacks when it flies out of an enemy's reach." }]), false);
  assert.equal(ogreLeaves([{ name: 'Agile', text: "The deer doesn't provoke an Opportunity Attack when it moves out of an enemy's reach." }]), false);
  assert.equal(ogreLeaves([{ name: 'Keen Smell', text: 'The ogre has advantage on Perception checks that rely on smell.' }]), true);
});

test('#7: an opportunity attack needs a mover one can see: none at an invisible one or by a blinded one, unless another sense helps', () => {
  assert.equal(
    ogreLeaves([], (w) => w.ogre.conditions.push('invisible')),
    false,
  );
  assert.equal(
    ogreLeaves([], (w) => w.pc.conditions.push('blinded')),
    false,
  );
  // the other way round: an invisible hero leaves the ogre, then one with blindsight
  for (const senses of [[], ['Blindsight 60 ft.']]) {
    const w = setup();
    try {
      setCatalog(mergeCatalogs(getCatalog(), { monsters: [{ ...OGRE, senses }] }));
      handleMessage(w.room, dm, { type: 'moveToken', id: w.ogre.id, ...offsetToAxial(6, 5) });
      startOn(w.room, w.pc.id);
      w.pc.conditions.push('invisible');
      handleMessage(w.room, w.player, { type: 'moveToken', id: w.pc.id, ...offsetToAxial(2, 5) });
      assert.equal(!!w.ogre.reactionUsed, senses.length > 0);
    } finally {
      w.done();
    }
  }
});
