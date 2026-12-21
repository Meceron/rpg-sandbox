import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyScene, mergeCatalogs, offsetToAxial, sanitizeCharacter, type Character } from '@rpg/shared';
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
  type Actor as RoomActor,
} from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: RoomActor = { role: 'dm', playerId: null };
let seq = 0;

function makeCharacter(ownerId: string, partial: object = {}): Character {
  const c = sanitizeCharacter(partial, catalogOf('dnd5e-wow'), { id: `dmc${++seq}`, ownerId, rulesetId: 'dnd5e-wow' }, () => `e${++seq}`);
  getCharacterBook().put(c);
  return c;
}
const fails = (fn: () => void, re: RegExp) => assert.throws(fn, (e: Error) => re.test(e.message));

function table() {
  const room = createRoom(`DMC${++seq}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const player: RoomActor = { role: 'player', playerId: p.id };
  const hero = makeCharacter(p.id, { name: 'Lyra', raceId: 'elf', classId: 'wizard', level: 3 });
  const npc = makeCharacter('u-dm', { name: 'Garrick', raceId: 'human', classId: 'fighter', level: 2 });
  handleMessage(room, player, { type: 'attachCharacter', characterId: hero.id });
  return { room, player, hero, npc };
}

test('the DM brings a character of their own account into the party: a support NPC the DM plays', () => {
  const { room, player, hero, npc } = table();
  handleMessage(room, dm, { type: 'attachCharacter', characterId: npc.id });
  assert.ok(room.attached['u-dm'].includes(npc.id));

  // only their own: not a player's character, and a player cannot bring the DM's
  fails(() => handleMessage(room, dm, { type: 'attachCharacter', characterId: hero.id }), /nem a te karaktered/);
  fails(() => handleMessage(room, player, { type: 'attachCharacter', characterId: npc.id }), /nem a te karaktered/);

  // the party card says so; the sheet stays the DM's (a player's view has only their own)
  const card = buildView(room, player, new Set()).party.find((m) => m.characterId === npc.id)!;
  assert.equal(card.npc, true);
  assert.equal(card.playerName, 'DM');
  assert.equal(buildView(room, player, new Set()).party.find((m) => m.characterId === hero.id)!.npc, undefined);
  assert.deepEqual(
    buildView(room, player, new Set()).characters.map((c) => c.id),
    [hero.id],
  );
  assert.deepEqual(
    buildView(room, dm, new Set())
      .characters.map((c) => c.id)
      .sort(),
    [hero.id, npc.id].sort(),
  );

  // the DM takes it out again
  handleMessage(room, dm, { type: 'detachCharacter', characterId: npc.id });
  assert.ok(!room.attached['u-dm'].includes(npc.id));
  assert.equal(
    buildView(room, dm, new Set()).party.some((m) => m.characterId === npc.id),
    false,
  );
});

test('a DM character has a token on the party side that only the DM moves', () => {
  const { room, player, npc } = table();
  handleMessage(room, dm, { type: 'attachCharacter', characterId: npc.id });
  handleMessage(room, dm, { type: 'spawnCharacter', id: npc.id });
  const tok = room.battle.tokens.find((t) => t.characterId === npc.id)!;
  assert.equal(tok.kind, 'pc', 'on the side of the party (fog, opportunity attacks and the like treat it as one of them)');
  assert.equal(tok.ownerId, null, 'no player owns it');
  const free = { q: tok.q + 1, r: tok.r };
  fails(() => handleMessage(room, player, { type: 'moveToken', id: tok.id, q: free.q, r: free.r }), /nem a te karaktered/);
  handleMessage(room, dm, { type: 'moveToken', id: tok.id, q: free.q, r: free.r });
  assert.deepEqual({ q: tok.q, r: tok.r }, free);
  // a sheet change keeps it that way
  handleMessage(room, dm, { type: 'saveCharacter', character: { ...npc, name: 'Garrick II' } });
  assert.equal(room.battle.tokens.find((t) => t.characterId === npc.id)!.ownerId, null);
});

test('a DM character is left out of what is shared out by itself; the DM gives it its share by hand', () => {
  const { room, hero, npc } = table();
  handleMessage(room, dm, { type: 'attachCharacter', characterId: npc.id });
  room.adventure.scenes.push({
    ...emptyScene('s1'),
    loot: [{ id: 'l1', name: 'Pénz', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null, coins: { gp: 10 } }],
  });
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: 'party' });
  assert.deepEqual(getCharacterBook().get(hero.id)!.coins, { gp: 10 }, 'the player has the whole share');
  assert.deepEqual(getCharacterBook().get(npc.id)!.coins ?? {}, {}, 'the DM character none');
  // by hand
  handleMessage(room, dm, { type: 'reward', rewards: [{ characterId: npc.id, xp: 50, coins: { gp: 5 } }] });
  assert.equal(getCharacterBook().get(npc.id)!.xp, 50);
  assert.deepEqual(getCharacterBook().get(npc.id)!.coins, { gp: 5 });
});

test('the DM can bring only so many characters', () => {
  const { room } = table();
  for (let i = 0; i < 6; i++)
    handleMessage(room, dm, { type: 'attachCharacter', characterId: makeCharacter('u-dm', { name: `N${i}`, classId: 'fighter' }).id });
  fails(
    () => handleMessage(room, dm, { type: 'attachCharacter', characterId: makeCharacter('u-dm', { name: 'Egy sok', classId: 'fighter' }).id }),
    /legfeljebb 6/,
  );
});

test('a chest shares its coins and its loot rolls among the players only, not the DM character', () => {
  const { room, hero, npc } = table();
  handleMessage(room, dm, { type: 'attachCharacter', characterId: npc.id });
  handleMessage(room, dm, {
    type: 'saveChest',
    chest: { q: 1, r: 1, coins: { gp: 10 }, items: [{ id: 'i1', name: 'Gyűrű', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null }] },
  });
  handleMessage(room, dm, { type: 'openChest', id: room.battle.chests![0].id });
  assert.deepEqual(getCharacterBook().get(hero.id)!.coins, { gp: 10 }, 'the player has the whole share');
  assert.deepEqual(getCharacterBook().get(npc.id)!.coins ?? {}, {});
  assert.deepEqual(
    room.lootRolls![0].eligible.map((e) => e.characterId),
    [hero.id],
    'only the player rolls for the item',
  );
});

const BRUTE = {
  id: 'dmc-brute',
  name: 'Brute',
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 30,
  hpFormula: '4d10',
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 14, dex: 10, con: 12, int: 8, wis: 8, cha: 8 },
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
  actions: [{ name: 'Club', text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 3) bludgeoning damage.' }],
};

/** A fight where the DM plays both sides: their own character (a support NPC) and a monster, with a player watching. */
function fight() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [BRUTE] }));
  setAttackRng(() => 0.5);
  const { room, player, npc } = table();
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'attachCharacter', characterId: npc.id });
  handleMessage(room, dm, { type: 'spawnCharacter', id: npc.id });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: BRUTE.id });
  const hero = room.battle.tokens.find((t) => t.characterId === npc.id)!;
  const brute = room.battle.tokens.find((t) => t.monsterId === BRUTE.id)!;
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...offsetToAxial(5, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: brute.id, ...offsetToAxial(6, 5) });
  hero.initiative = 15;
  brute.initiative = 10;
  return { room, player, hero, brute, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}
const logText = (room: ReturnType<typeof fight>['room']) => room.log.map((l) => l.text);

test('a DM character and a monster fight, both played by the DM: the turns, the attacks, the opportunity attack', () => {
  const { room, player, hero, brute, done } = fight();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, hero.id, 'the DM character has the first turn (initiative 15)');

    // the DM attacks with the character's own attack list (from its sheet)
    const options = attackOptionsForActor(room, dm, hero.id);
    assert.ok(options.length > 0, 'the sheet gives the DM character attacks');
    const hp = brute.hp;
    handleMessage(room, dm, { type: 'attack', attackerId: hero.id, targetId: brute.id, attackId: options[0].id, d20: [15], dmg: [[4]] });
    assert.ok(brute.hp < hp, 'it hit the monster');
    assert.ok(
      logText(room).some((l) => l.includes('⚔') && l.includes('Garrick') && l.includes('Brute')),
      'the table sees the attack',
    );

    // a player has no say in the DM character's turn
    fails(
      () =>
        handleMessage(room, player, { type: 'attack', attackerId: hero.id, targetId: brute.id, custom: { name: 'Kard', bonus: 5, damage: '1d8' }, d20: [15] }),
      /nem a te karaktered/,
    );
    fails(() => handleMessage(room, player, { type: 'nextTurn' }), /saját körödet/);
    fails(() => handleMessage(room, player, { type: 'turnAction', id: hero.id, kind: 'dodge' }), /nem a te|Nem a te/i);

    // the turn goes on to the monster, which the DM plays as well
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, brute.id);
    const heroHp = hero.hp;
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: brute.id,
      targetId: hero.id,
      attackId: attackOptionsForActor(room, dm, brute.id)[0].id,
      d20: [15],
      dmg: [[5]],
    });
    assert.ok(hero.hp < heroHp, 'the monster hit the DM character');

    // the monster walks away from the DM character: it is offered an opportunity attack (to the DM, who plays it)
    handleMessage(room, dm, { type: 'moveToken', id: brute.id, ...offsetToAxial(9, 5) });
    assert.deepEqual(
      hero.opportunity?.map((o) => o.id),
      [brute.id],
      'the offer is on the DM character',
    );
    assert.ok(buildView(room, dm, new Set()).battle.tokens.find((t) => t.id === hero.id)!.opportunity, 'the DM sees it');
    assert.equal(buildView(room, player, new Set()).battle.tokens.find((t) => t.id === hero.id)!.opportunity, undefined, 'a player does not');
    const before = brute.hp;
    handleMessage(room, dm, { type: 'attack', attackerId: hero.id, targetId: brute.id, attackId: options[0].id, d20: [15], dmg: [[4]], reaction: true });
    assert.ok(brute.hp < before, 'the opportunity attack hit where the monster stood');
    assert.equal(hero.reactionUsed, true);
    assert.equal(hero.opportunity, undefined, 'the offer is taken');
  } finally {
    done();
  }
});

test('a DM character that is brought down dies like a hero: the DM rolls its death saves; the monster that falls is dead', () => {
  const { room, player, hero, brute, done } = fight();
  try {
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'nextTurn' }); // the monster
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: brute.id,
      targetId: hero.id,
      custom: { name: 'Csapás', bonus: 5, damage: String(hero.hp + 2), rangeFt: 5 },
      d20: [15],
    });
    assert.equal(hero.hp, 0);
    assert.ok(hero.deathSaves, 'the DM character is dying: a hero, not a monster');
    assert.ok(hero.conditions.includes('unconscious'));
    fails(() => handleMessage(room, player, { type: 'deathSave', id: hero.id, d20: 15 }), /nem a te karaktered/);
    handleMessage(room, dm, { type: 'deathSave', id: hero.id, d20: 14 });
    assert.deepEqual(hero.deathSaves, { successes: 1, failures: 0 });

    // healed by the DM, it fights on and drops the monster
    handleMessage(room, dm, { type: 'updateToken', id: hero.id, patch: { hp: 6 } });
    assert.deepEqual([hero.hp, hero.deathSaves], [6, undefined]);
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, hero.id);
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: hero.id,
      targetId: brute.id,
      custom: { name: 'Kard', bonus: 5, damage: '99', rangeFt: 5 },
      d20: [15],
    });
    assert.deepEqual([brute.hp, brute.dead], [0, true]);
    assert.ok(logText(room).some((l) => l.includes('Brute elesett')));
  } finally {
    done();
  }
});
