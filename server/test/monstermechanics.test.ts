import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formsOnly,
  gazeNeedsEyes,
  mergeCatalogs,
  monsterAllyAuras,
  monsterShapes,
  monsterAuras,
  monsterSwallow,
  stoneGaze,
  offsetToAxial,
  type MonsterDef,
} from '@rpg/shared';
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
    assert.match(log().find((l) => l.includes('elnyeli Jaina')) ?? '', /, 6d6 acid sebzés a szörny köreinek elején/); // what it will take: no dice yet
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

// a petrifying gaze in the 2014 wording, and a gaze action that needs the eyes to meet
const HAG = monster('stone-hag', 'Stone Hag', {
  size: 'M',
  traits: [
    {
      name: 'Petrifying Gaze',
      text: "When a creature that can see the hag's eyes starts its turn within 30 feet of the hag, the hag can force it to make a DC 14 Constitution saving throw if the hag isn't incapacitated and can see the creature. If the saving throw fails by 5 or more, the creature is instantly petrified. Otherwise, a creature that fails the save begins to turn to stone and is restrained. The restrained creature must repeat the saving throw at the end of its next turn, becoming petrified on a failure or ending the effect on a success. Unless surprised, a creature can avert its eyes to avoid the saving throw at the start of its turn.",
    },
  ],
  actions: [
    {
      name: 'Withering Gaze',
      text: 'The hag targets one creature it can see within 30 feet of it. If the target can see the hag, the target must succeed on a DC 13 Constitution saving throw against this magic or take 10 (3d6) necrotic damage.',
    },
    { name: 'Claw', text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.' },
  ],
});

test('gazes read from the statblock: the eyes have to meet; a petrifying one restrains first, a save failed by 5 petrifies at once', () => {
  const [a] = monsterAuras(HAG);
  assert.equal(a.trigger, 'enter');
  assert.equal(a.rangeFt, 30);
  assert.deepEqual(a.conditions, ['restrained']);
  assert.deepEqual(a.gaze, { eyes: true, stone: { byFive: true } });
  assert.equal(gazeNeedsEyes('Withering Gaze', HAG.actions[0].text), true);
  assert.equal(
    gazeNeedsEyes(
      'Rotting Gaze',
      'The nothic targets one creature it can see within 30 feet of it. The target must succeed on a DC 12 Constitution saving throw.',
    ),
    false,
  );
  assert.equal(gazeNeedsEyes('Claw', HAG.actions[1].text), false);
  // 2024: a cone, first and second failure
  assert.deepEqual(
    stoneGaze(
      'Constitution Saving Throw: DC 13, each creature in a 30-foot Cone. First Failure: The target has the Restrained condition. Second Failure: The target has the Petrified condition instead of the Restrained condition.',
    ),
    { byFive: false },
  );
  assert.equal(stoneGaze(HAG.actions[0].text), null);
});

test('a petrifying gaze: restrained at the start of the turn, petrified at the end of the next one; averted eyes and blindness spare', () => {
  const { room, player, spawn, add, log, done } = setup([HAG]);
  try {
    const hag = spawn('stone-hag', 5);
    const jaina = add('Jaina', 6);
    const thrall = add('Thrall', 4);
    hag.initiative = 20;
    jaina.initiative = 10;
    thrall.initiative = 5;
    handleMessage(room, player, { type: 'rule', action: 'avert', payload: { id: thrall.id, on: true } });
    assert.equal(thrall.averting, true);
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' }); // Jaina: d20 11 vs DC 14, failed by 3
    assert.ok(jaina.conditions.includes('restrained'));
    assert.ok(!jaina.conditions.includes('petrified'));
    assert.ok(log().some((l) => l.includes('kővé kezd válni')));
    handleMessage(room, dm, { type: 'nextTurn' }); // the end of this turn is not "the next"; Thrall looks away
    assert.ok(jaina.conditions.includes('restrained') && !jaina.conditions.includes('petrified'));
    assert.ok(!log().some((l) => l.includes('Thrall') && l.includes('Petrifying Gaze aurájában')));
    // Thrall attacks the hag with disadvantage, the hag attacks Thrall with advantage
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: thrall.id,
      targetId: hag.id,
      custom: { name: 'Fejsze', bonus: 5, damage: '1d8', type: 'slashing' },
      d20: [15, 3],
      dmg: [[4]],
    });
    assert.ok(log().some((l) => l.includes('elfordított tekintet')));
    handleMessage(room, dm, { type: 'nextTurn' }); // the hag
    handleMessage(room, dm, { type: 'nextTurn' }); // Jaina again: no new save while turning
    handleMessage(room, dm, { type: 'nextTurn' }); // the end of her next turn: d20 11 vs DC 14, petrified
    assert.ok(jaina.conditions.includes('petrified'));
    assert.ok(!jaina.conditions.includes('restrained'));
    assert.equal(jaina.spellHolds, undefined);
  } finally {
    done();
  }
});

test('a save failed by 5 or more petrifies at once; a gaze action passes a blinded creature by', () => {
  const { room, spawn, add, log, done } = setup([HAG]);
  try {
    const hag = spawn('stone-hag', 5);
    const jaina = add('Jaina', 6);
    const thrall = add('Thrall', 7);
    hag.initiative = 5;
    jaina.initiative = 20;
    thrall.initiative = 10;
    setAttackRng(() => 0.1); // a d20 -> 3
    handleMessage(room, dm, { type: 'startCombat' });
    assert.ok(jaina.conditions.includes('petrified'));
    assert.ok(log().some((l) => l.includes('azonnal')));
    thrall.conditions.push('blinded');
    handleMessage(room, dm, { type: 'cast', casterId: hag.id, spellId: 'monster:actions:0', targetIds: [thrall.id] });
    assert.equal(thrall.hp, 100);
    assert.ok(log().some((l) => l.includes('nem néz a szemébe')));
  } finally {
    done();
  }
});

// an aura that helps the allies (2024 wording), and a 2014 one against turning
const CHIEF = monster('war-chief', 'War Chief', {
  size: 'M',
  type: 'humanoid',
  traits: [
    {
      name: 'Aura of Authority',
      text: "While in a 10-foot Emanation originating from the chief, the chief and its allies have Advantage on attack rolls and saving throws, provided the chief doesn't have the Incapacitated condition.",
    },
  ],
  actions: [{ name: 'Spear', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' }],
});

test('an ally aura: the chief and its allies within 10 feet attack and save with advantage, not while it is incapacitated', async () => {
  const { allyAuraEdge } = await import('../src/rules/auras5e');
  const { room, spawn, add, log, done } = setup([CHIEF]);
  try {
    const chief = spawn('war-chief', 5);
    const jaina = add('Jaina', 7);
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Goblin', kind: 'npc', ownerId: null, hp: 10, maxHp: 10, ac: 12, ...offsetToAxial(6, 5) } });
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name: 'Far Goblin', kind: 'npc', ownerId: null, hp: 10, maxHp: 10, ac: 12, ...offsetToAxial(12, 5) },
    });
    const goblin = room.battle.tokens.find((t) => t.name === 'Goblin')!;
    const far = room.battle.tokens.find((t) => t.name === 'Far Goblin')!;
    assert.deepEqual(allyAuraEdge(room, goblin, 'attack'), ['Aura of Authority']);
    assert.deepEqual(allyAuraEdge(room, chief, 'save'), ['Aura of Authority']);
    assert.deepEqual(allyAuraEdge(room, far, 'attack'), []);
    assert.deepEqual(allyAuraEdge(room, jaina, 'save'), [], 'not the enemies');
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: goblin.id,
      targetId: jaina.id,
      custom: { name: 'Kés', bonus: 4, damage: '1d4', type: 'piercing' },
      d20: [5, 15],
      dmg: [[2]],
    });
    assert.ok(log().some((l) => l.includes('Aura of Authority')));
    chief.conditions.push('stunned');
    assert.deepEqual(allyAuraEdge(room, goblin, 'attack'), []);
  } finally {
    done();
  }
});

test('ally auras read from the statblock: the range, attacks or saves, only against turning, only undead allies', () => {
  assert.deepEqual(monsterAllyAuras(CHIEF), [{ index: 0, name: 'Aura of Authority', rangeFt: 10, attacks: true, saves: true, turningOnly: false, self: true }]);
  const marshal = {
    name: 'Marshal Undead',
    text: 'Unless the knight is incapacitated, it and undead creatures of its choice within 60 feet of it have advantage on saving throws against features that turn undead.',
  };
  assert.deepEqual(monsterAllyAuras({ traits: [marshal] }), [
    { index: 0, name: 'Marshal Undead', rangeFt: 60, attacks: false, saves: true, turningOnly: true, type: 'undead', self: true },
  ]);
  const pack = {
    name: 'Pack Tactics',
    text: "The wolf has advantage on an attack roll against a creature if at least one of the wolf's allies is within 5 feet of the creature.",
  };
  assert.deepEqual(monsterAllyAuras({ traits: [pack] }), []);
});

// a shapechanger in the 2014 wording (made up)
const SKINWALKER = monster('dune-skinwalker', 'Dune Skinwalker', {
  size: 'M',
  type: 'humanoid',
  traits: [
    {
      name: 'Shapechanger',
      text: 'The skinwalker can use its action to polymorph into a jackal-humanoid hybrid or into a jackal, or back into its true form, which is humanoid. Its statistics are the same in each form. It reverts to its true form if it dies.',
    },
  ],
  actions: [
    { name: 'Bite (Jackal or Hybrid Form Only)', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.' },
    { name: 'Scimitar (Humanoid or Hybrid Form Only)', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.' },
  ],
});

test('shapechanger forms read from the statblock: the true form, the forms the entries name', () => {
  assert.deepEqual(formsOnly('Bite (Bat or Vampire Form Only)'), ['bat', 'vampire']);
  assert.equal(formsOnly('Claw'), null);
  assert.deepEqual(monsterShapes(SKINWALKER), {
    section: 'traits',
    index: 0,
    name: 'Shapechanger',
    cost: 'action',
    trueForm: 'humanoid',
    forms: ['humanoid', 'jackal', 'hybrid'],
  });
});

test('shapechanging: the DM changes the form in its turn for its action; the attacks follow the form; dead, it reverts', () => {
  const { room, spawn, add, log, done } = setup([SKINWALKER]);
  try {
    const sk = spawn('dune-skinwalker', 5);
    const jaina = add('Jaina', 6);
    const attack = (attackId: string) => handleMessage(room, dm, { type: 'attack', attackerId: sk.id, targetId: jaina.id, attackId, d20: [15], dmg: [[3]] });
    assert.throws(() => attack('m0'), /nincs ilyen támadása/);
    handleMessage(room, dm, { type: 'rule', action: 'shape', payload: { id: sk.id, form: 'jackal' } });
    assert.equal(sk.form, 'jackal');
    attack('m0');
    assert.throws(() => attack('m1'), /nincs ilyen támadása/);
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'shape', payload: { id: sk.id, form: 'dragon' } }), /Nincs ilyen alakja/);
    // in a fight: its own turn, its action
    sk.initiative = 5;
    jaina.initiative = 20;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'shape', payload: { id: sk.id, form: 'hybrid' } }), /saját körében/);
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'rule', action: 'shape', payload: { id: sk.id, form: 'hybrid' } });
    assert.equal(sk.actionUsed, true);
    assert.ok(log().some((l) => l.includes('jackal → hybrid')));
    handleMessage(room, dm, { type: 'updateToken', id: sk.id, patch: { hp: 0 } });
    assert.equal(sk.form, undefined);
    assert.ok(log().some((l) => l.includes('eredeti alakjába')));
  } finally {
    done();
  }
});

test('escaping a grapple: an action, Athletics or Acrobatics against the escape DC; the grapple ends when the grappler falls or is out of reach', () => {
  const { room, player, spawn, add, log, done } = setup([MAW]);
  try {
    const maw = spawn('ash-maw', 5);
    const jaina = add('Jaina', 6);
    handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'm0', d20: [15], dmg: [[5, 5, 5]] });
    assert.equal(jaina.grappledBy?.escape, 16);
    maw.initiative = 5;
    jaina.initiative = 20;
    handleMessage(room, dm, { type: 'startCombat' });
    // d20 11 + 0 = 11 vs DC 16: still held, the action spent
    handleMessage(room, player, { type: 'rule', action: 'escape', payload: { id: jaina.id, skill: 'acrobatics' } });
    assert.ok(log().some((l) => l.includes('Akrobatika d20 [11]') && l.includes('nem sikerül')));
    assert.equal(jaina.actionUsed, true);
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'escape', payload: { id: jaina.id } }), /akciódat/);
    // a 20 next round
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    setAttackRng(() => 0.99);
    handleMessage(room, player, { type: 'rule', action: 'escape', payload: { id: jaina.id } });
    assert.equal(jaina.grappledBy, undefined);
    assert.ok(!jaina.conditions.includes('grappled'));
    // grappled again; the maw is pushed out of its 10-foot reach: the grapple ends
    setAttackRng(() => 0.5);
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'm0', d20: [15], dmg: [[5, 5, 5]] });
    assert.ok(jaina.conditions.includes('grappled'));
    handleMessage(room, dm, { type: 'moveToken', id: maw.id, ...offsetToAxial(5, 8) });
    assert.equal(jaina.grappledBy, undefined);
    assert.ok(log().some((l) => l.includes('már nem éri el')));
    // and when the grappler is stunned
    handleMessage(room, dm, { type: 'moveToken', id: maw.id, ...offsetToAxial(5, 5) });
    maw.actionUsed = false;
    handleMessage(room, dm, { type: 'attack', attackerId: maw.id, targetId: jaina.id, attackId: 'm0', d20: [15], dmg: [[5, 5, 5]] });
    handleMessage(room, dm, { type: 'updateToken', id: maw.id, patch: { conditions: ['stunned'] } });
    assert.ok(!jaina.conditions.includes('grappled'));
  } finally {
    done();
  }
});
