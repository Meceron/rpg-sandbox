// Stairs between the floors of a building: a pair of linked pieces of furniture, and the creatures that go over them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STAIRS_COST, distance, hexKey, offsetToAxial, stairsEnd, type Token } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, type Actor } from '../src/rooms';
import { applySceneBattle, snapshotBattle } from '../src/scenes';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 5) => offsetToAxial(col, row);

/** Two floors side by side with a wall between them, stairs up at column 4 and down at column 20, a hero on the stairs. */
function setup(code: string) {
  const room = createRoom(code, 'Teszt', 'dnd5e-wow', 'u-dm');
  const player: Actor = { role: 'player', playerId: addPlayer(room, 'Lyra', `u-${code}`).id };
  const b = room.battle;
  b.cols = 30;
  b.rows = 12;
  for (let r = 0; r < 12; r++) for (const c of [12, 13]) b.terrain[hexKey(at(c, r).q, at(c, r).r)] = 'wall';
  const put = (kind: string, col: number, row = 5) => {
    handleMessage(room, dm, { type: 'saveFurniture', item: { kind, ...at(col, row) } });
    return b.furniture!.at(-1)!;
  };
  const up = put('stairsup', 4);
  const down = put('stairsdown', 20);
  const add = (name: string, kind: 'pc' | 'npc', col: number, row = 5) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, hp: 20, maxHp: 20, ac: 10, speed: 30, ...at(col, row) } });
    const t = b.tokens.find((x) => x.name === name)!;
    if (kind === 'pc') t.ownerId = player.playerId;
    return t;
  };
  const hero = add('Hős', 'pc', 4);
  const go = (who: Actor, t: Token) => handleMessage(room, who, { type: 'useStairs', id: t.id });
  const where = (t: Token) => hexKey(t.q, t.r);
  const key = (col: number, row = 5) => hexKey(at(col, row).q, at(col, row).r);
  return { room, b, player, put, up, down, add, hero, go, where, key };
}

test('two stairs put down one after the other belong together; a third waits for a fourth', () => {
  const { b, up, down, put } = setup('STA001');
  assert.equal(stairsEnd(b.furniture, up)!.id, down.id);
  const third = put('stairsup', 8);
  assert.equal(stairsEnd(b.furniture, third), undefined);
  assert.equal(stairsEnd(b.furniture, put('stairsdown', 25))!.id, third.id);
  assert.equal(stairsEnd(b.furniture, up)!.id, down.id);
});

test('a hero goes over and back, only from the stairs, only with their own token', () => {
  const { room, player, hero, go, where, key } = setup('STA002');
  const fx = go(player, hero);
  assert.equal(where(hero), key(20));
  assert.deepEqual(
    fx.map((f) => f.fx.type === 'move' && f.fx.kind),
    ['teleport'],
  );
  assert.match(room.log.at(-1)!.text, /Hős felment/);
  go(player, hero);
  assert.equal(where(hero), key(4));
  assert.match(room.log.at(-1)!.text, /Hős lement/);
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(6) });
  assert.throws(() => go(player, hero), /lépcsőn kell/);
  hero.ownerId = 'other';
  assert.throws(() => go(player, hero), /nem a te/);
});

test('stairs without another end lead nowhere, moved ones still belong together', () => {
  const { room, player, down, hero, go, where, key } = setup('STA003');
  handleMessage(room, dm, { type: 'saveFurniture', item: { id: down.id, ...at(25) } });
  go(player, hero);
  assert.equal(where(hero), key(25));
  go(player, hero);
  handleMessage(room, dm, { type: 'removeFurniture', id: down.id });
  assert.throws(() => go(player, hero), /sehová/);
});

test('in a fight it costs movement and needs the turn; an enemy at the top holds it, a friend only makes one step aside', () => {
  const { room, b, player, add, hero, go, where } = setup('STA004');
  const ogre = add('Ogre', 'npc', 20);
  const friend = add('Barát', 'pc', 6);
  Object.assign(b.combat, { active: true, round: 1, turnTokenId: friend.id });
  for (const t of b.tokens) t.initiative = 10;
  assert.throws(() => go(player, hero), /köröd/);
  b.combat.turnTokenId = hero.id;
  assert.throws(() => go(player, hero), /elállja/);
  Object.assign(ogre, at(28));
  Object.assign(friend, at(20));
  go(player, hero);
  assert.equal(distance(hero, friend), 1);
  assert.equal(hero.movementUsed, STAIRS_COST);
  Object.assign(hero, at(4));
  hero.movementUsed = 5;
  assert.throws(() => go(player, hero), /mozgásod/);
  // the DM moves their creatures for free
  Object.assign(friend, at(1));
  Object.assign(hero, at(2));
  Object.assign(ogre, at(4));
  go(dm, ogre);
  assert.equal(where(ogre), hexKey(at(20).q, at(20).r));
  assert.equal(ogre.movementUsed, 0);
  assert.equal(room.log.at(-1)!.dmOnly, true);
});

test('those who follow come along onto the same floor, but not from behind a wall', () => {
  const { room, b, player, add, hero, go } = setup('STA005');
  const pets = Array.from({ length: 9 }, (_, i) => add(`Társ ${i}`, 'pc', 1 + (i % 3), 7 + Math.floor(i / 3)));
  const far = add('Bezárt', 'pc', 10, 11);
  for (const c of [at(9, 11), at(11, 11), at(9, 10), at(10, 10), at(11, 10)]) b.terrain[hexKey(c.q, c.r)] = 'wall';
  for (const p of [...pets, far]) handleMessage(room, player, { type: 'updateToken', id: p.id, patch: { follows: hero.id } });
  const left = hexKey(far.q, far.r);
  go(player, hero);
  const col = (t: Token) => t.q + (t.r - (t.r & 1)) / 2;
  for (const p of pets) assert.ok(col(p) > 13, `${p.name} ${col(p)}`);
  assert.equal(new Set(b.tokens.map((t) => hexKey(t.q, t.r))).size, b.tokens.length);
  assert.equal(hexKey(far.q, far.r), left);
});

test('under the fog the other floor is seen only by going there; a saved scene keeps the stairs joined', () => {
  const { room, b, player, down, hero, go } = setup('STA006');
  b.fog = { enabled: true, visionFt: 60, explored: [] };
  handleMessage(room, dm, { type: 'saveFurniture', item: { kind: 'bed', ...at(1, 1) } });
  const seen = () => buildView(room, player, new Set()).battle.furniture.some((f) => f.id === down.id);
  assert.equal(seen(), false);
  go(player, hero);
  assert.equal(seen(), true);
  applySceneBattle(room, snapshotBattle(room));
  const stairs = room.battle.furniture!.filter((f) => f.link);
  assert.equal(stairs.length, 2);
  assert.equal(stairsEnd(room.battle.furniture, stairs[0])!.id, stairs[1].id);
});
