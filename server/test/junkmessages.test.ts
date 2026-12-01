import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, offsetToAxial } from '@rpg/shared';
import { type Actor, UserError, createRoom, handleMessage } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };

// Found by the end-to-end session (npm run test:e2e): a DM message with junk where an object belongs used to throw a TypeError in the handler
// (the player saw "Szerverhiba"). A message the server cannot use is refused with a readable error, or its junk parts are skipped.

test('an addToken without a token (or with a list or a string instead) is refused, not a crash', () => {
  const room = createRoom('JUNK0001', 'Teszt', 'dnd5e-wow', 'u');
  for (const junk of [null, undefined, [], 'x', 5]) {
    assert.throws(
      () => handleMessage(room, dm, { type: 'addToken', token: junk as never }),
      (e: unknown) => e instanceof UserError && /Érvénytelen token/.test(e.message),
    );
  }
  assert.equal(room.battle.tokens.length, 0, 'nothing was added');
});

test('a paint list with junk in it skips the junk and paints the rest', () => {
  const room = createRoom('JUNK0002', 'Teszt', 'dnd5e-wow', 'u');
  const ok = offsetToAxial(3, 3);
  handleMessage(room, dm, {
    type: 'paint',
    cells: [null, 5, 'x', [], { q: 'a' }, { q: 1.5, r: 2, terrain: 'wall' }, { q: 1, r: 1, terrain: 'lava' }, { ...ok, terrain: 'wall' }] as never,
  });
  assert.deepEqual(Object.keys(room.battle.terrain), [hexKey(ok.q, ok.r)], 'only the one good cell was painted (no fractional or unknown-terrain cell)');
});
