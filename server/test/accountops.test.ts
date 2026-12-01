import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Accounts, AuthError } from '../src/accounts';
import { closeDb } from '../src/db';
import { generatePassword } from '../src/passwords';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'rpg-ops-'));

test('an admin can set a password without the old one: every session ends, the old password is dead, bad passwords are refused', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    const { user, token } = await accounts.register('Anna', 'Annas-passw0rd');
    assert.equal(accounts.userIdOf(' ANNA '), user.id, 'by name, the case does not count');
    assert.equal(accounts.userIdOf('nincs'), null);
    assert.equal(await accounts.verifyUserPassword(user.id, 'Annas-passw0rd'), true);
    assert.equal(await accounts.verifyUserPassword(user.id, 'rossz'), false);
    assert.equal(await accounts.verifyUserPassword(user.id, 5), false);
    assert.equal(await accounts.verifyUserPassword('nincs-ilyen', 'x'), false);
    await assert.rejects(accounts.adminSetPassword(user.id, 'rovid'), AuthError);
    await assert.rejects(accounts.adminSetPassword('nincs-ilyen', 'Hosszu-passw0rd'), /Nincs ilyen fiók/);
    await accounts.adminSetPassword(user.id, 'Uj-passw0rd-1');
    assert.equal(accounts.authenticate(token), null, 'the session ended');
    await assert.rejects(accounts.login('Anna', 'Annas-passw0rd'));
    assert.equal((await accounts.login('Anna', 'Uj-passw0rd-1')).user.id, user.id);
    // a generated password is one the server takes
    await accounts.adminSetPassword(user.id, generatePassword());
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createUser makes an account without a session, with an optional checked address; a refused one leaves nothing', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    const user = await accounts.createUser('Anna', 'Annas-passw0rd', { email: ' anna@pelda.hu ' });
    assert.equal(user.username, 'Anna');
    assert.equal(accounts.emailOf(user.id), 'anna@pelda.hu');
    assert.equal((await accounts.login('Anna', 'Annas-passw0rd')).user.id, user.id);
    await assert.rejects(accounts.createUser('Bela', 'Belas-passw0rd', { email: 'nem-cim' }), AuthError);
    await assert.rejects(accounts.createUser('Bela', 'Belas-passw0rd', { email: 5 }), /szöveg/);
    await assert.rejects(accounts.createUser('anna', 'Masik-passw0rd'), /már foglalt/);
    assert.equal(accounts.hasUser('Bela'), false, 'the refused address made no account');
    assert.equal((await accounts.createUser('Bela', 'Belas-passw0rd')).username, 'Bela');
    assert.equal(accounts.emailOf(accounts.userIdOf('Bela')!), '');
    // register is the same plus a session
    const reg = await accounts.register('Cili', 'Cilis-passw0rd');
    assert.equal(accounts.authenticate(reg.token)?.id, reg.user.id);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deleting an account removes the user and its sessions, frees the name, and leaves the others alone; it survives a restart', async () => {
  const dir = tmp();
  try {
    let accounts = new Accounts(dir);
    const a = await accounts.register('Anna', 'Annas-passw0rd');
    const b = await accounts.register('Bela', 'Belas-passw0rd');
    accounts.deleteUser(a.user.id);
    accounts.deleteUser(a.user.id); // twice: nothing happens
    assert.equal(accounts.authenticate(a.token), null);
    assert.equal(accounts.hasUser('Anna'), false);
    assert.equal(accounts.userCount(), 1);
    assert.equal(accounts.authenticate(b.token)?.id, b.user.id, 'the other session is untouched');
    await assert.rejects(accounts.login('Anna', 'Annas-passw0rd'));
    closeDb(dir);
    accounts = new Accounts(dir);
    assert.equal(accounts.userCount(), 1);
    assert.equal(accounts.hasUser('Anna'), false, 'gone after a restart too');
    const again = await accounts.register('Anna', 'Annas-masik-passw0rd'); // the name is free again
    assert.notEqual(again.user.id, a.user.id);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
