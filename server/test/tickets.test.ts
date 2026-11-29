import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tickets } from '../src/tickets';

test('a WebSocket ticket works once, for its room, within its time', () => {
  let now = 0;
  const t = new Tickets(30_000, () => now);
  const a = t.issue('user1', 'ROOM0001');
  assert.match(a, /^[0-9a-f]{48}$/);
  assert.equal(t.redeem(a, 'ROOM0001'), 'user1');
  assert.equal(t.redeem(a, 'ROOM0001'), null, 'used up');
  const b = t.issue('user1', 'ROOM0001');
  assert.equal(t.redeem(b, 'OTHER001'), null, 'another room');
  assert.equal(t.redeem(b, 'ROOM0001'), null, 'a wrong try used it up as well');
  const c = t.issue('user2', 'ROOM0001');
  now = 30_001;
  assert.equal(t.redeem(c, 'ROOM0001'), null, 'expired');
  assert.equal(t.redeem(null, 'ROOM0001'), null);
  assert.equal(t.redeem('nincs-ilyen', 'ROOM0001'), null);
});

test('tickets: two issued to one user are different; the expired ones are swept; a flood does not grow without end', () => {
  let now = 0;
  const t = new Tickets(1000, () => now);
  assert.notEqual(t.issue('u', 'R'), t.issue('u', 'R'));
  now = 5000;
  t.issue('u', 'R'); // issuing sweeps the old ones
  assert.equal(t.size(), 1);
  for (let i = 0; i < 6000; i++) t.issue(`u${i}`, 'R');
  assert.ok(t.size() <= 5001);
});
