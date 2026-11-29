import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Roles, listRoles, setRole } from '../src/roles';
import { closeDb } from '../src/db';
import { Accounts } from '../src/accounts';
import { atlasDescendants, atlasPath, atlasWouldLoop } from '@rpg/shared';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'rpg-roles-'));

test('roles: granting and revoking goes through the file, names are case-insensitive', () => {
  const dir = tmp();
  try {
    let t = 1000;
    const roles = new Roles(dir, () => t);
    assert.deepEqual(roles.rolesOf('Atlasz'), []);
    assert.deepEqual(setRole(dir, 'Atlasz', 'worldEditor', true), ['atlasz']);
    t += 2000; // the file is looked at once a second
    assert.deepEqual(roles.rolesOf('ATLASZ'), ['worldEditor']);
    assert.equal(roles.has('someone', 'worldEditor'), false);
    setRole(dir, 'Atlasz', 'worldEditor', false);
    t += 2000;
    assert.deepEqual(roles.rolesOf('atlasz'), []);
    assert.deepEqual(listRoles(dir), { worldEditor: [] });
    assert.throws(() => setRole(dir, 'x', 'admin' as never, true), /Ismeretlen szerep/);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('roles: an account shows its roles to the client', async () => {
  const dir = tmp();
  try {
    const accounts = new Accounts(dir);
    let clock = 5000;
    const roles = new Roles(dir, () => clock);
    accounts.rolesOf = (n) => roles.rolesOf(n);
    const { user } = await accounts.register('Szerkeszto', 'jelszo-12345');
    assert.deepEqual(user.roles, []);
    setRole(dir, 'szerkeszto', 'worldEditor', true);
    clock += 2000;
    const again = await accounts.login('szerkeszto', 'jelszo-12345');
    assert.deepEqual(again.user.roles, ['worldEditor']);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('atlas helpers: path, descendants and loops', () => {
  const maps = [
    { id: 'az', parentId: null },
    { id: 'ka', parentId: 'az' },
    { id: 'ba', parentId: 'ka' },
    { id: 'dm', parentId: 'ba' },
    { id: 'ek', parentId: 'az' },
  ];
  const atlas = { maps };
  assert.deepEqual(atlasPath(atlas, 'dm').map((m) => m.id), ['az', 'ka', 'ba', 'dm']);
  assert.deepEqual(atlasPath(atlas, 'nope'), []);
  assert.deepEqual(atlasDescendants(atlas, 'ka').sort(), ['ba', 'dm']);
  assert.equal(atlasWouldLoop(atlas, 'ka', 'dm'), true, 'a map cannot move under its own descendant');
  assert.equal(atlasWouldLoop(atlas, 'ka', 'ka'), true);
  assert.equal(atlasWouldLoop(atlas, 'dm', 'ek'), false);
  assert.equal(atlasWouldLoop(atlas, 'dm', null), false);
});
