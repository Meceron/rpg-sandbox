import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Accounts } from '../src/accounts';
import { ensureAdmin } from '../src/admin';
import { closeDb } from '../src/db';
import { Roles } from '../src/roles';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'rpg-admin-'));
const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const log = console.log;
  const err = console.error;
  console.log = () => undefined;
  console.error = () => undefined;
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = err;
  }
};

test('the admin role implies the world editor role, and is listed apart from it', () => {
  const dir = tmp();
  try {
    const roles = new Roles(dir);
    assert.deepEqual(roles.rolesOf('Eszter'), []);
    // granted by the CLI / the admin screen
    roles['db'].prepare('INSERT INTO roles (role, username_lower) VALUES (?, ?)').run('admin', 'eszter');
    assert.deepEqual(roles.rolesOf('ESZTER'), ['worldEditor', 'admin'], 'an admin is a world editor too');
    assert.deepEqual(roles.granted('eszter'), ['admin'], 'but only the admin role was given');
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureAdmin: nothing asked for means nothing done; a name without a password makes no account', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, {})), null);
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: '  ' })), null);
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: 'Boss' })), null, 'no password: not made');
    assert.equal(accounts.hasUser('Boss'), false);
    assert.equal(accounts.userCount(), 0);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureAdmin: the account is made with that password and gets the admin role; again changes nothing', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    const roles = new Roles(dir);
    accounts.rolesOf = (n) => roles.rolesOf(n);
    const env = { ADMIN_USERNAME: 'Boss', ADMIN_PASSWORD: 'Strong-passw0rd' };
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, env)), 'Boss');
    assert.equal(accounts.hasUser('boss'), true, 'case does not count');
    assert.deepEqual(roles.rolesOf('Boss'), ['worldEditor', 'admin']);
    const login = await accounts.login('Boss', 'Strong-passw0rd');
    assert.deepEqual([...login.user.roles].sort(), ['admin', 'worldEditor']);
    assert.equal(accounts.listUsers().length, 1, 'a session of the setup is not left behind as a second account');

    // a second start with ANOTHER password: the account exists, its password is not touched
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: 'Boss', ADMIN_PASSWORD: 'Other-passw0rd' })), 'Boss');
    await assert.rejects(accounts.login('Boss', 'Other-passw0rd'));
    await accounts.login('Boss', 'Strong-passw0rd');
    assert.equal(accounts.userCount(), 1);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureAdmin: an existing ordinary account is promoted without a password; bad names and short passwords are refused, not fatal', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    const roles = new Roles(dir);
    await accounts.register('Anna', 'Annas-passw0rd');
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: 'anna' })), 'anna');
    assert.deepEqual(roles.granted('Anna'), ['admin']);
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: 'x', ADMIN_PASSWORD: 'Strong-passw0rd' })), null, 'a name that is too short');
    assert.equal(await quiet(() => ensureAdmin(accounts, dir, { ADMIN_USERNAME: 'Newbie', ADMIN_PASSWORD: 'short' })), null, 'a password that is too short');
    assert.equal(accounts.hasUser('Newbie'), false);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
