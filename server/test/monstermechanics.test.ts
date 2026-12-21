import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, monsterSwallow, offsetToAxial, type MonsterDef } from '@rpg/shared';
import { addPlayer, createRoom, getCatalog, handleMessage, setAttackRng, setCatalog, type Actor } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };

/** A made-up monster (not a book's creature) with the given actions and traits. */
const monster = (id: string, name: string, more: Partial<MonsterDef>): MonsterDef => ({
  id,
  name,
  source: 'WoW',
  size: 'H',
  type: 'monstrosity',
  cr: '11',
  crNum: 11,
  ac: 15,
  hp: 150,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 20, dex: 10, con: 18, int: 6, wis: 10, cha: 6 },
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
  actions: [],
  bonus: [],
  reactions: [],
  legendary: [],
  ...more,
});

// 2014 wording: a grappling bite, then a Swallow that bites a grappled creature once more
const MAW = monster('ash-maw', 'Ash Maw', {
  actions: [
    {
      name: 'Bite',
      text: 'Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 22 (3d10 + 6) piercing damage, and the target is grappled (escape DC 16).',
    },
    {
      name: 'Swallow',
      text: "The maw makes one bite attack against a Medium or smaller target it is grappling. If the attack hits, the target is also swallowed, and the grapple ends. While swallowed, the target is blinded and restrained, it has total cover against attacks and other effects outside the maw, and it takes 21 (6d6) acid damage at the start of each of the maw's turns. A maw can have only one creature swallowed at a time. If the maw takes 30 damage or more on a single turn from the swallowed creature, the maw must succeed on a DC 14 Constitution saving throw at the end of that turn or regurgitate the creature, which falls prone in a space within 10 feet of the maw. If the maw dies, a swallowed creature is no longer restrained by it and can escape from the corpse by using 15 feet of movement, exiting prone.",
    },
  ],
});

let seq = 0;
function setup(monsters: MonsterDef[], ruleset = 'dnd5e-wow') {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters }));
  setAttackRng(() => 0.5);
  const room = createRoom(`MMX${++seq}`, 'Teszt', ruleset, 'u-dm');
  const p = addPlayer(room, 'Jaina', `u-jaina-mm-${seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const spawn = (monsterId: string, col: number, row = 5) => {
    handleMessage(room, dm, { type: 'spawnMonster', monsterId });
    const m = room.battle.tokens.filter((t) => t.monsterId === monsterId).at(-1)!;
    handleMessage(room, dm, { type: 'moveToken', id: m.id, ...offsetToAxial(col, row) });
    return m;
  };
  const add = (name: string, col: number, row = 5, extra: object = {}) => {
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name, kind: 'pc', ownerId: p.id, hp: 100, maxHp: 100, ac: 10, speed: 30, ...offsetToAxial(col, row), ...extra },
    });
    return room.battle.tokens.find((t) => t.name === name)!;
  };
  const log = () => room.log.map((l) => l.text);
  return { room, player, spawn, add, log, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

test('Swallow read from the statblock: the bite it makes, the acid at the start of its turns, the threshold, the room inside', () => {
  const sw = monsterSwallow(MAW)!;
  assert.equal(sw.kind, 'attack');
  assert.equal(sw.attack, 'bite');
  assert.deepEqual(
    sw.damage.map((d) => [d.dice, d.type]),
    [['6d6', 'acid']],
  );
  assert.equal(sw.when, 'start');
  assert.equal(sw.threshold, 30);
  assert.equal(sw.dc, 14);
  assert.equal(sw.maxSize, 'M');
  assert.equal(sw.capacity, 1);
  assert.equal(sw.escapeFt, 15);
  assert.equal(monsterSwallow({ actions: MAW.actions.slice(0, 1), bonus: [], legendary: [] }), null);
});

test('swallowing: the bite grapples, the Swallow bites a grappled creature; inside it is blinded, restrained, out of reach, and digested', () => {
  const { room, spawn, add, log, done } = setup([MAW]);
  try {
    const maw = spawn('ash-maw', 5);
    const jaina = add('Jaina', 6);
    const thrall = add('Thrall', 9);
    // the Swallow goes only at a creature it grapples
    assert.throws(
      () => handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'swallow', d20: [15], dmg: [[5, 5, 5]] }),
      /megragadott/,
    );
    handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'm0', d20: [15], dmg: [[5, 5, 5]] });
    assert.deepEqual(jaina.grappledBy, { by: maw.id, escape: 16, restrained: false });
    maw.actionUsed = false;
    handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'swallow', d20: [15], dmg: [[5, 5, 5]] });
    assert.equal(jaina.swallowedBy?.by, maw.id);
    assert.equal(jaina.grappledBy, undefined);
    assert.ok(jaina.conditions.includes('blinded') && jaina.conditions.includes('restrained'));
    assert.ok(!jaina.conditions.includes('grappled'));
    assert.deepEqual([jaina.q, jaina.r], [maw.q, maw.r]);
    assert.ok(log().some((l) => l.includes('elnyeli Jaina')));
    // outside: total cover; inside: only the maw
    assert.throws(
      () =>
        handleMessage(room, dm, {
          type: 'attack',
          attackerId: thrall.id,
          targetId: jaina.id,
          custom: { name: 'Íj', bonus: 5, damage: '1d8', type: 'piercing', rangeFt: 150 },
          d20: [15],
          dmg: [[4]],
        }),
      /teljes fedezékben/,
    );
    assert.throws(
      () =>
        handleMessage(room, dm, {
          type: 'attack',
          attackerId: jaina.id,
          targetId: thrall.id,
          custom: { name: 'Tőr', bonus: 5, damage: '1d4', type: 'piercing' },
          d20: [15],
          dmg: [[4]],
        }),
      /csak az elnyelőt/,
    );
    // the maw moves: she goes with it
    handleMessage(room, dm, { type: 'moveToken', id: maw.id, ...offsetToAxial(5, 8) });
    assert.deepEqual([jaina.q, jaina.r], [maw.q, maw.r]);
    // the acid at the start of the maw's turn (6d6 of 4s)
    maw.initiative = 20;
    jaina.initiative = 10;
    thrall.initiative = 5;
    const before = jaina.hp;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, maw.id);
    assert.equal(jaina.hp, before - 24);
    assert.ok(log().some((l) => l.includes('gyomrában: 24 sebzés')));
  } finally {
    done();
  }
});

test('30 damage from inside in one turn: the maw saves or regurgitates her prone next to it; a dead maw lets her out', () => {
  const { room, spawn, add, log, done } = setup([MAW]);
  try {
    const maw = spawn('ash-maw', 5);
    const jaina = add('Jaina', 6);
    maw.initiative = 5;
    jaina.initiative = 20;
    handleMessage(room, dm, { type: 'rule', action: 'swallow', payload: { id: maw.id, targetId: jaina.id } });
    assert.equal(jaina.swallowedBy?.by, maw.id);
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, jaina.id);
    // a 30-damage blow from inside; the maw's Con save: d20 11 + 4 = 15 vs DC 14 passes
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: jaina.id,
      targetId: maw.id,
      custom: { name: 'Tőr', bonus: 5, damage: '30', type: 'piercing' },
      d20: [15],
      dmg: [[]],
    });
    assert.equal(maw.hp, 120);
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(log().some((l) => l.includes('30 sebzést kapott belülről') && l.includes('bent tartja')));
    assert.equal(jaina.swallowedBy?.by, maw.id);
    // the DM lets her out by hand
    handleMessage(room, dm, { type: 'rule', action: 'swallow', payload: { id: maw.id, release: true } });
    assert.equal(jaina.swallowedBy, undefined);
    assert.ok(jaina.conditions.includes('prone') && !jaina.conditions.includes('blinded'));
    assert.notDeepEqual([jaina.q, jaina.r], [maw.q, maw.r]);
    // swallowed again, then the maw dies: she climbs out of the corpse
    handleMessage(room, dm, { type: 'rule', action: 'swallow', payload: { id: maw.id, targetId: jaina.id } });
    handleMessage(room, dm, { type: 'updateToken', id: maw.id, patch: { hp: 0 } });
    assert.equal(jaina.swallowedBy, undefined);
    assert.ok(log().some((l) => l.includes('kimászik a tetemből (15 láb mozgás)')));
    // a Huge creature is too large for it
    const maw2 = spawn('ash-maw', 12);
    const maw3 = spawn('ash-maw', 13);
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'swallow', payload: { id: maw2.id, targetId: maw3.id } }), /nem nyelheti el/);
    assert.ok(log().some((l) => l.includes('túl nagy')));
  } finally {
    done();
  }
});
