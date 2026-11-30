import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Accounts } from '../src/accounts';
import { closeDb } from '../src/db';

const HOUR = 3600_000;

test('an image key opens pictures for the right user, is stable for an hour, lapses, and dies with the session', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-key-'));
  try {
    let now = Date.UTC(2026, 10, 30, 10, 20); // 10:20
    const accounts = new Accounts(dir, () => now);
    const a = await accounts.register('Alfa', 'jelszo-12345');
    const b = await accounts.register('Beta', 'jelszo-12345');

    const ka = accounts.imageKey(a.token)!;
    const kb = accounts.imageKey(b.token)!;
    assert.notEqual(ka.key, kb.key);
    assert.equal(accounts.authenticateImageKey(ka.key)?.id, a.user.id);
    assert.equal(accounts.authenticateImageKey(kb.key)?.id, b.user.id);
    assert.ok(!ka.key.includes(a.token), 'the session token is nowhere in the key');
    assert.equal(accounts.imageKey('nincs-ilyen-token'), null);

    // the same key all through the hour (the browser's cache keeps working), a new one in the next hour
    now += 30 * 60_000; // 10:50
    assert.equal(accounts.imageKey(a.token)!.key, ka.key);
    now += 20 * 60_000; // 11:10
    const next = accounts.imageKey(a.token)!;
    assert.notEqual(next.key, ka.key);
    assert.equal(accounts.authenticateImageKey(ka.key)?.id, a.user.id, 'the old key still works for a while (the page may not have renewed yet)');
    assert.equal(accounts.authenticateImageKey(next.key)?.id, a.user.id);

    // a key lives one to two hours: the one from 10:20 ends at 12:00
    assert.equal(ka.expiresAt, Date.UTC(2026, 10, 30, 12, 0));
    now = ka.expiresAt;
    assert.equal(accounts.authenticateImageKey(ka.key), null, 'expired');
    assert.equal(accounts.authenticateImageKey(next.key)?.id, a.user.id, 'the newer one is still good');

    // forged: another expiry, another user's signature, a wrong shape, a session token, nothing
    const [sid, exp, sig] = next.key.split('.');
    assert.equal(accounts.authenticateImageKey(`${sid}.${Number(exp) + HOUR}.${sig}`), null, 'a longer expiry breaks the signature');
    assert.equal(accounts.authenticateImageKey(`${sid}.${exp}.${'0'.repeat(32)}`), null);
    assert.equal(accounts.authenticateImageKey(`${kb.key.split('.')[0]}.${exp}.${sig}`), null, 'another session id with this signature');
    assert.equal(accounts.authenticateImageKey(a.token), null, 'a session token is not an image key');
    for (const junk of ['', 'a.b.c', undefined, null, 42, ['x']]) assert.equal(accounts.authenticateImageKey(junk), null);

    // logging out ends the key at once
    const kb2 = accounts.imageKey(b.token)!;
    accounts.logout(a.token);
    assert.equal(accounts.authenticateImageKey(next.key), null);
    assert.equal(accounts.authenticateImageKey(kb2.key)?.id, b.user.id, 'the other user is not affected');

    // the signing secret is kept: a restart (a new Accounts on the same database) still accepts the keys
    const again = new Accounts(dir, () => now);
    assert.equal(again.authenticateImageKey(kb2.key)?.id, b.user.id);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
