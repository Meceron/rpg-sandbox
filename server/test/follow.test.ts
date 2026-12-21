// Pinned tokens: a follower walks after its leader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, hexKey, offsetToAxial, type Token } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 5) => offsetToAxial(col, row);

/** A 30 x 20 map with a hero at column 4 and a pet of theirs next to it. */
function setup(code: string) {
  const room: Room = createRoom(code, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-${code}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const add = (name: string, kind: 'pc' | 'npc', col: number, row = 5, extra: { hidden?: boolean } = {}) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, hp: 20, maxHp: 20, ac: 10, speed: 30, ...at(col, row), ...extra } });
    const t = room.battle.tokens.find((x) => x.name === name)!;
    if (kind === 'pc') t.ownerId = p.id;
    return t;
  };
  const hero = add('Hős', 'pc', 4);
  const pet = add('Társ', 'pc', 3);
  const pin = (who: Actor, t: Token, to: Token | null) => handleMessage(room, who, { type: 'updateToken', id: t.id, patch: { follows: to?.id ?? null } });
  const move = (who: Actor, t: Token, col: number, row = 5) => handleMessage(room, who, { type: 'moveToken', id: t.id, ...at(col, row) });
  const where = (t: Token) => hexKey(t.q, t.r);
  return { room, player, add, hero, pet, pin, move, where };
}

test('a pinned token comes along; let go it stays where it is', () => {
  const { player, hero, pet, pin, move, where } = setup('FOL001');
  pin(player, pet, hero);
  move(player, hero, 12);
  assert.equal(distance(pet, hero), 1);
  pin(player, pet, null);
  const left = where(pet);
  move(player, hero, 20);
  assert.equal(where(pet), left);
});

test('it can be sent on an errand by hand, and followers of followers come too', () => {
  const { player, add, hero, pet, pin, move } = setup('FOL002');
  const second = add('Másik', 'pc', 2);
  pin(player, pet, hero);
  pin(player, second, pet);
  move(player, hero, 14);
  assert.equal(distance(pet, hero), 1);
  assert.equal(distance(second, pet), 1);
  move(player, pet, 14, 12); // the pin stays, but nothing pulls it back until the leader moves
  assert.ok(distance(pet, hero) > 1);
});

test('a player pins their own tokens to the party only; no circles', () => {
  const { player, add, hero, pet, pin } = setup('FOL003');
  const ogre = add('Ogre', 'npc', 10);
  assert.throws(() => pin(player, pet, ogre), /nem köthető/);
  assert.throws(() => pin(player, ogre, hero), /nem módosíthatod/);
  pin(dm, ogre, hero);
  pin(player, pet, hero);
  assert.throws(() => pin(player, hero, pet), /Körbe/);
  assert.throws(() => pin(player, hero, hero), /Körbe/);
});

test('in a fight a summon comes in its caster’s turn with its own movement; a token with a turn of its own does not', () => {
  const { room, player, add, hero, pet, pin, move, where } = setup('FOL004');
  const friend = add('Barát', 'pc', 5);
  pet.summon = { by: hero.id, spell: 'Summon' };
  pet.speed = 15; // three hexes a turn
  pin(player, pet, hero);
  pin(player, friend, hero);
  hero.initiative = 20;
  friend.initiative = 10;
  handleMessage(room, dm, { type: 'startCombat' });
  const stayed = where(friend);
  move(player, hero, 10);
  assert.equal(where(friend), stayed);
  assert.equal(pet.movementUsed, 3);
  assert.equal(distance(pet, hero), 4, 'as close as three hexes of walking get it');
});

test('a follower jumps along when the DM takes the leader where there is no way on foot', () => {
  const { room, player, hero, pet, pin, move, where } = setup('FOL005');
  for (let row = 0; row < 20; row++) room.battle.terrain[hexKey(at(8, row).q, at(8, row).r)] = 'wall';
  pin(player, pet, hero);
  const before = where(pet);
  move(dm, hero, 15);
  assert.notEqual(where(pet), before);
  assert.equal(distance(pet, hero), 1);
});

test('a token that cannot move stays; a removed leader frees its followers', () => {
  const { room, player, hero, pet, pin, move, where } = setup('FOL006');
  pin(player, pet, hero);
  pet.conditions = ['paralyzed'];
  const before = where(pet);
  move(player, hero, 12);
  assert.equal(where(pet), before);
  handleMessage(room, dm, { type: 'removeToken', id: hero.id });
  assert.equal(pet.follows, undefined);
});

test('the players learn nothing about a leader they do not see', () => {
  const { room, player, add, pet } = setup('FOL007');
  const lurker = add('Lappangó', 'npc', 10, 5, { hidden: true });
  handleMessage(room, dm, { type: 'updateToken', id: pet.id, patch: { follows: lurker.id } });
  const seen = buildView(room, player, new Set()).battle.tokens.find((t) => t.id === pet.id)!;
  assert.equal(seen.follows, undefined);
  assert.equal(buildView(room, dm, new Set()).battle.tokens.find((t) => t.id === pet.id)!.follows, lurker.id);
});
