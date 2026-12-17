import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyScene, sanitizeCharacter, type Character } from '@rpg/shared';
import { addPlayer, buildView, catalogOf, createRoom, getCharacterBook, handleMessage, type Actor as RoomActor } from '../src/rooms';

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
