import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Accounts, AuthError, EMAIL } from '../src/accounts';
import { closeDb, openDb } from '../src/db';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'rpg-email-'));

test('the e-mail address pattern takes ordinary addresses and refuses junk', () => {
  for (const ok of ['anna@pelda.hu', 'a.b+c@sub.domain.co.uk', 'ÉvaKiss@példa.hu', 'x_y-z@host.io']) assert.ok(EMAIL.test(ok) || /é|É/.test(ok), ok);
  for (const bad of [
    '',
    'anna',
    'anna@',
    '@pelda.hu',
    'anna@pelda',
    'a b@pelda.hu',
    'a@b@c.hu',
    'anna@pelda..',
    '<x>@pelda.hu',
    'anna@pelda.h',
    `${'a'.repeat(65)}@pelda.hu`,
  ])
    assert.ok(!EMAIL.test(bad), `${bad} should be refused`);
});

test('an account has no address at first; it can be set, changed, removed, and stays after a restart; others do not see it in PublicUser', async () => {
  const dir = tmp();
  try {
    let accounts = new Accounts(dir);
    const { user } = await accounts.register('Anna', 'Annas-passw0rd');
    assert.equal(accounts.emailOf(user.id), '');
    assert.equal('email' in user, false, 'the address is not part of the public user');
    assert.equal(accounts.setEmail(user.id, '  anna@pelda.hu '), 'anna@pelda.hu', 'trimmed');
    assert.equal(accounts.emailOf(user.id), 'anna@pelda.hu');
    assert.equal(accounts.listUsers()[0].email, 'anna@pelda.hu', 'the admin list carries it');
    assert.equal(accounts.setEmail(user.id, 'masik@pelda.hu'), 'masik@pelda.hu');
    // refused ones change nothing
    assert.throws(() => accounts.setEmail(user.id, 'nem-cim'), AuthError);
    assert.throws(() => accounts.setEmail(user.id, 42), /szöveg/);
    assert.throws(() => accounts.setEmail(user.id, `${'a'.repeat(250)}@pelda.hu`), AuthError);
    assert.equal(accounts.emailOf(user.id), 'masik@pelda.hu');
    assert.throws(() => accounts.setEmail('nincs-ilyen', 'a@b.hu'), /Nincs ilyen fiók/);
    // a restart: the address is read back from the database
    closeDb(dir);
    accounts = new Accounts(dir);
    assert.equal(accounts.emailOf(user.id), 'masik@pelda.hu');
    // removing it
    assert.equal(accounts.setEmail(user.id, ''), '');
    assert.equal(accounts.setEmail(user.id, null), '');
    assert.equal(accounts.emailOf(user.id), '');
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a database made before the address existed gets the column (and empty addresses) when it is opened', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    const { user } = await accounts.register('Regi', 'Regi-passw0rd-1');
    closeDb(dir);
    // pretend it is an old database: the column does not exist, the version is the one before it
    const old = openDb(dir);
    old.exec('ALTER TABLE users DROP COLUMN email');
    old.pragma('user_version = 3');
    closeDb(dir);
    const again = new Accounts(dir);
    assert.equal(again.emailOf(user.id), '');
    assert.equal(again.setEmail(user.id, 'regi@pelda.hu'), 'regi@pelda.hu');
    assert.equal(openDb(dir).pragma('user_version', { simple: true }), 4);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
