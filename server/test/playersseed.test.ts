import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NAMES, PLAYER_COUNT, USERNAME, generatePassword, playerNames } from '../src/seed/players-lib';

test('without names the seed makes five default players', () => {
  assert.equal(playerNames([]).length, PLAYER_COUNT);
  assert.deepEqual(playerNames([]), DEFAULT_NAMES);
  assert.ok(DEFAULT_NAMES.every((n) => USERNAME.test(n)));
});

test('given names: exactly five, valid, and different whatever the case', () => {
  assert.deepEqual(playerNames(['Anna', 'Béla', 'Cili', 'Dani', 'Emma']), ['Anna', 'Béla', 'Cili', 'Dani', 'Emma']);
  assert.deepEqual(playerNames([' Anna ', '', 'Béla', 'Cili', 'Dani', 'Emma']).length, 5, 'blanks and spaces are dropped');
  assert.throws(() => playerNames(['Anna', 'Béla']), /Pontosan 5/);
  assert.throws(() => playerNames(['Anna', 'Béla', 'Cili', 'Dani', 'Em']), /3–24/);
  assert.throws(() => playerNames(['Anna', 'Béla', 'Cili', 'Dani', 'Ann a']), /3–24/);
  assert.throws(() => playerNames(['Anna', 'anna', 'Cili', 'Dani', 'Emma']), /ismétlődés/);
});

test('a generated password is long, grouped, and free of look-alike characters; two are never the same', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const p = generatePassword();
    assert.match(p, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
    assert.ok(!/[01OIl]/.test(p), `look-alike character in ${p}`);
    seen.add(p);
  }
  assert.equal(seen.size, 200);
  assert.ok(generatePassword().length >= 8, 'the server needs at least 8');
  assert.equal(
    generatePassword(8, () => 0),
    'aaaa-aaaa',
    'the random source is injectable',
  );
});
