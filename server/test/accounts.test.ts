import { test } from 'node:test';
import { closeDb, openDb } from '../src/db';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AuthError, Accounts } from '../src/accounts';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'rpg-acc-'));

test('register + login + authenticate + logout', async () => {
  const dir = tmp();
  try {
    const acc = new Accounts(dir);
    const { user, token } = await acc.register('Arthas', 'lichking99');
    assert.equal(user.username, 'Arthas');
    assert.equal(acc.authenticate(token)?.id, user.id);

    const again = await acc.login('arthas', 'lichking99'); // names are case-insensitive
    assert.equal(again.user.id, user.id);
    assert.notEqual(again.token, token);
    assert.equal(acc.authenticate(again.token)?.id, user.id);

    acc.logout(token);
    assert.equal(acc.authenticate(token), null);
    assert.equal(acc.authenticate(again.token)?.id, user.id, 'other sessions stay valid');
    assert.equal(acc.authenticate(''), null);
    assert.equal(acc.authenticate('garbage'), null);
    acc.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('password change: needs the old password, ends the other sessions, keeps the asking one', async () => {
  const dir = tmp();
  try {
    const acc = new Accounts(dir);
    const { user, token } = await acc.register('Sylvanas', 'bansheequeen1');
    const other = await acc.login('sylvanas', 'bansheequeen1');
    await assert.rejects(acc.changePassword(user.id, 'wrong-password', 'User1234', token), (e: AuthError) => e.status === 401);
    await assert.rejects(acc.changePassword(user.id, 'bansheequeen1', 'short', token), AuthError, 'the new password is checked too');
    assert.equal(acc.authenticate(other.token)?.id, user.id, 'a failed change changes nothing');

    await acc.changePassword(user.id, 'bansheequeen1', 'User1234', token);
    assert.equal(acc.authenticate(token)?.id, user.id, 'the session that changed it stays signed in');
    assert.equal(acc.authenticate(other.token), null, 'other sessions are signed out');
    await assert.rejects(acc.login('sylvanas', 'bansheequeen1'), (e: AuthError) => e.status === 401);
    assert.equal((await acc.login('sylvanas', 'User1234')).user.id, user.id);
    await assert.rejects(acc.changePassword('nope', 'a', 'User12345'), AuthError);
    acc.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('registration validation and duplicate names', async () => {
  const dir = tmp();
  try {
    const acc = new Accounts(dir);
    await acc.register('Jaina', 'proudmoore1');
    await assert.rejects(acc.register('jaina', 'otherpass1'), (e: AuthError) => e.status === 409);
    await assert.rejects(acc.register('ab', 'longenough1'), AuthError); // too short
    await assert.rejects(acc.register('has space', 'longenough1'), AuthError);
    await assert.rejects(acc.register('<script>', 'longenough1'), AuthError);
    await assert.rejects(acc.register('Thrall', 'short'), AuthError);
    await assert.rejects(acc.register('Thrall', 'x'.repeat(200)), AuthError);
    assert.equal((await acc.register('Árpád_01', 'hosszujelszo1')).user.username, 'Árpád_01'); // accents are fine
    assert.equal(acc.userCount(), 2);
    acc.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('wrong password / unknown user give the same error; brute force is rate limited', async () => {
  const dir = tmp();
  try {
    let t = 1_000_000;
    const acc = new Accounts(dir, () => t);
    await acc.register('Sylvanas', 'bansheequeen1');
    const wrong = await acc.login('Sylvanas', 'nope-nope').catch((e: AuthError) => e);
    const unknown = await acc.login('Nobody', 'nope-nope').catch((e: AuthError) => e);
    assert.ok(wrong instanceof AuthError && unknown instanceof AuthError);
    assert.equal(wrong.message, unknown.message);
    assert.equal(wrong.status, 401);

    for (let i = 0; i < 8; i++) await acc.login('Sylvanas', 'bad-' + i, '1.2.3.4').catch(() => undefined);
    await assert.rejects(acc.login('Sylvanas', 'bansheequeen1', '1.2.3.4'), (e: AuthError) => e.status === 429); // even the right password is blocked
    assert.ok((await acc.login('Sylvanas', 'bansheequeen1', '9.9.9.9')).token, 'another client is not affected');
    t += 11 * 60 * 1000;
    assert.ok((await acc.login('Sylvanas', 'bansheequeen1', '1.2.3.4')).token, 'the block expires');
    acc.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sessions expire; data survives a restart; the password is never stored in clear', async () => {
  const dir = tmp();
  try {
    let t = 5_000_000;
    const acc = new Accounts(dir, () => t);
    const { token, user } = await acc.register('Illidan', 'notprepared1');
    acc.flush();

    const db = openDb(dir);
    const raw = JSON.stringify([db.prepare('SELECT * FROM users').all(), db.prepare('SELECT * FROM sessions').all()]);
    assert.equal(raw.includes('notprepared1'), false);
    assert.equal(raw.includes(token), false, 'only a hash of the session token is stored');
    assert.ok(raw.includes('scrypt$'));

    const reloaded = new Accounts(dir, () => t);
    assert.equal(reloaded.authenticate(token)?.id, user.id);
    assert.ok((await reloaded.login('illidan', 'notprepared1')).token);

    t += 31 * 24 * 3600 * 1000;
    assert.equal(reloaded.authenticate(token), null, 'session expired after 30 days');
    reloaded.flush();
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
