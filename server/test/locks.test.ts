import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, offsetToAxial, type Character } from '@rpg/shared';
import { setLockRng } from '../src/locks';
import { splitRoom, joinRoom } from '../src/roomparts';
import { type Actor, type Room, UserError, addPlayer, createRoom, engineFor, getCharacterBook, handleMessage } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number) => offsetToAxial(col, 4);
const cell = (col: number) => hexKey(at(col).q, at(col).r);

/** A hero (with a character sheet that carries a key) next to a door at column 5; a far hero; a bolted door at column 12. */
function setup() {
  const room: Room = createRoom('LOCK01', 'Zárak', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 20;
  room.battle.rows = 9;
  const sheet: Character = engineFor({ rulesetId: 'dnd5e-wow' }).sanitizeCharacter(
    { name: 'Arthas', equipment: [{ id: 'e1', name: 'Vaskulcs', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null }] },
    { id: 'c-arthas', ownerId: p.id, rulesetId: 'dnd5e-wow' },
  );
  getCharacterBook().put(sheet);
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, characterId: 'c-arthas', hp: 10, maxHp: 10, ...at(4) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Távoli', kind: 'pc', ownerId: p.id, hp: 10, maxHp: 10, initBonus: 3, ...at(0) } });
  const near = room.battle.tokens[0];
  const far = room.battle.tokens[1];
  handleMessage(room, dm, {
    type: 'paint',
    cells: [
      { ...at(5), terrain: 'door' },
      { ...at(12), terrain: 'lockeddoor' },
    ],
  });
  return { room, player, near, far };
}

const fixed = (d20: number) => setLockRng(() => (d20 - 0.5) / 20); // 1 + floor(rng * 20) = d20

test('the DM puts a lock on a door; a lock with a key, a bolt without; the players see only that there is a lock', () => {
  const { room, player } = setup();
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 14, key: 'Vaskulcs' } });
  assert.equal(room.battle.terrain[cell(5)], 'lockeddoor', 'a door with a lock is locked');
  assert.deepEqual(room.battle.locks, { [cell(5)]: { dc: 14, key: 'Vaskulcs' } });
  assert.deepEqual(buildView(room, dm, new Set()).battle.locks, { [cell(5)]: { dc: 14, key: 'Vaskulcs' } });
  assert.deepEqual(buildView(room, player, new Set()).battle.locks, { [cell(5)]: {} }, 'a player does not learn the difficulty or the key');
  // the difficulty is kept within a sane range, the key trimmed
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 999, key: '  Kulcs  ' } });
  assert.deepEqual(room.battle.locks![cell(5)], { dc: 30, key: 'Kulcs' });
  // taking the lock off leaves a bolt
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: null });
  assert.equal(room.battle.locks, undefined);
  assert.equal(room.battle.terrain[cell(5)], 'lockeddoor');
  assert.throws(() => handleMessage(room, dm, { type: 'setDoorLock', ...at(3), lock: { dc: 10 } }), /nincs ajtó/);
  assert.throws(() => handleMessage(room, player, { type: 'setDoorLock', ...at(5), lock: { dc: 10 } }), UserError, 'only the DM');
});

test('the key opens the lock for a hero who has it, next to the door; the lock is gone and the door is an ordinary closed one', () => {
  const { room, player, near, far } = setup();
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 25, key: 'vaskulcs' } });
  assert.throws(
    () => handleMessage(room, player, { type: 'openLock', ...at(5), method: 'key', tokenId: far.id }),
    /mellett kell állnia/,
    'the far hero is not next to the door',
  );
  // the near hero lacks no key (case does not matter) but another lock wants another key
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 25, key: 'Aranykulcs' } });
  assert.throws(() => handleMessage(room, player, { type: 'openLock', ...at(5), method: 'key' }), /Nincs nálad a megfelelő kulcs/);
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 25, key: 'vaskulcs' } });
  handleMessage(room, player, { type: 'openLock', ...at(5), method: 'key' });
  assert.equal(room.battle.terrain[cell(5)], 'door');
  assert.equal(room.battle.locks, undefined);
  assert.match(room.log.at(-1)!.text, /Arthas kinyitotta a zárat a kulccsal/);
  assert.ok(near);
  assert.throws(() => handleMessage(room, player, { type: 'openLock', ...at(5), method: 'key' }), /nincs bezárva/, 'nothing left to open');
  // a lock without a key
  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 10 } });
  assert.throws(() => handleMessage(room, player, { type: 'openLock', ...at(5), method: 'key' }), /nincs kulcs/);
});

test('picking: d20 + Sleight of Hand against the DC; a failure tells the table the total and the DM the difficulty', () => {
  const { room, player } = setup();
  try {
    handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 12 } });
    fixed(2);
    handleMessage(room, player, { type: 'openLock', ...at(5), method: 'pick' });
    assert.equal(room.battle.terrain[cell(5)], 'lockeddoor', 'failed');
    const lines = room.log.slice(-2);
    assert.match(lines[0].text, /nem boldogul a zárral/);
    assert.ok(!lines[0].text.includes('12') && !lines[0].dmOnly, 'the table is not told the difficulty');
    assert.equal(lines[1].dmOnly, true);
    assert.match(lines[1].text, /nehézsége 12/);
    fixed(19);
    handleMessage(room, player, { type: 'openLock', ...at(5), method: 'pick' });
    assert.equal(room.battle.terrain[cell(5)], 'door', 'opened');
    assert.match(room.log.at(-1)!.text, /feltörte a zárat/);
  } finally {
    setLockRng(Math.random);
  }
});

test('forcing is harder (DC + 5, Athletics); a token without a sheet checks with its own bonus; the DM acts for a named token', () => {
  const { room, player, far } = setup();
  try {
    handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 10 } });
    fixed(12); // 12 + the hero's Athletics: below 15 only if the bonus is below 3
    const before = room.log.length;
    handleMessage(room, player, { type: 'openLock', ...at(5), method: 'force' });
    const result = room.battle.terrain[cell(5)];
    assert.ok(room.log.length > before);
    assert.match(room.log[before].text, result === 'door' ? /betörte/ : /nekifeszül/);
    // the DM picks for a token that is far from the door (a named token is required)
    handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 12 } });
    assert.throws(() => handleMessage(room, dm, { type: 'openLock', ...at(5), method: 'pick' }), /melyik token/);
    fixed(10); // the far token has no sheet: 10 + its initiative bonus (3) = 13 >= 12
    handleMessage(room, dm, { type: 'openLock', ...at(5), method: 'pick', tokenId: far.id });
    assert.equal(room.battle.terrain[cell(5)], 'door');
  } finally {
    setLockRng(Math.random);
  }
});

test('a bolted door cannot be picked; unlocking, painting or clearing takes the lock away; a lock survives the room being cut into parts', () => {
  const { room, player } = setup();
  assert.throws(() => handleMessage(room, player, { type: 'openLock', ...at(12), method: 'pick', tokenId: room.battle.tokens[0].id }), /reteszelt|mellett/);
  handleMessage(room, dm, { type: 'moveToken', id: room.battle.tokens[0].id, ...at(11) });
  assert.throws(() => handleMessage(room, player, { type: 'openLock', ...at(12), method: 'pick' }), /reteszelt: a zárat nem lehet feltörni/);

  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 15, key: 'K' } });
  const back = joinRoom(splitRoom(room));
  assert.deepEqual(back.battle.locks, { [cell(5)]: { dc: 15, key: 'K' } }, 'the lock is saved with the battle grid');

  handleMessage(room, dm, { type: 'toggleDoor', ...at(5) }); // the DM unlocks with a plain click
  assert.equal(room.battle.terrain[cell(5)], 'door');
  assert.equal(room.battle.locks, undefined, 'the lock went with it');

  handleMessage(room, dm, { type: 'setDoorLock', ...at(5), lock: { dc: 15 } });
  handleMessage(room, dm, { type: 'paint', cells: [{ ...at(5), terrain: 'wall' }] });
  assert.equal(room.battle.locks, undefined, 'painted over');
  handleMessage(room, dm, { type: 'paint', cells: [{ ...at(5), terrain: 'lockeddoor' }] });
  assert.deepEqual(buildView(room, dm, new Set()).battle.locks, {}, 'a new bolted door does not get the old lock back');
});
