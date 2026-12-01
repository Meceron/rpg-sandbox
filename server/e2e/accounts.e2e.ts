// Account operations on a real server: the person changes their password / e-mail and deletes their account; the admin resets a password,
// deletes an account (with its adventures, when asked) and downloads a backup. Everything that must be refused is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, startServer, type TestServer } from './harness';

const ADMIN = 'Hexa_Admin';
const ADMIN_PASSWORD = 'Admin-passw0rd-for-e2e';
type Json = any;

async function register(server: TestServer, name: string, password: string): Promise<Client> {
  const r = await fetch(`${server.base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: name, password }),
  });
  assert.equal(r.status, 200, `${name} regisztrációja: ${await r.text()}`);
  return Client.login(server.base, name, password);
}

const del = (c: Client, url: string, body: object) => c.http(url, body, 'DELETE');

test('accounts: email, password change, deletion, the admin’s reset, delete and backup', async (t) => {
  const server = await startServer(undefined, { bare: true, env: { ADMIN_USERNAME: ADMIN, ADMIN_PASSWORD } });
  try {
    const admin = await Client.login(server.base, ADMIN, ADMIN_PASSWORD);
    let anna = await register(server, 'Anna', 'Annas-passw0rd');
    const bela = await register(server, 'Bela', 'Belas-passw0rd');

    await t.test('the e-mail address: set, read back, refused when junk, removed; the admin sees it, others do not', async () => {
      assert.deepEqual((await anna.http('/api/auth/profile')).data, { email: '' });
      assert.equal((await anna.http('/api/auth/email', { email: ' anna@pelda.hu ' }, 'PUT')).data.email, 'anna@pelda.hu');
      assert.equal((await anna.http('/api/auth/email', { email: 'nem-cim' }, 'PUT')).status, 400);
      assert.equal((await anna.http('/api/auth/email', { email: 7 }, 'PUT')).status, 400);
      assert.equal((await anna.http('/api/auth/profile')).data.email, 'anna@pelda.hu', 'a refused value changed nothing');
      assert.equal((await bela.http('/api/auth/profile')).data.email, '', 'each has their own');
      const users = (await admin.http('/api/admin/users')).data.users as Json[];
      assert.equal(users.find((u) => u.username === 'Anna').email, 'anna@pelda.hu');
      assert.equal((await anna.http('/api/auth/me')).data.email, undefined, 'the public user carries no address');
      assert.equal((await bela.http('/api/admin/users')).status, 403);
      assert.equal((await fetch(`${server.base}/api/auth/profile`)).status, 401);
      assert.equal((await anna.http('/api/auth/email', { email: '' }, 'PUT')).data.email, '');
    });

    await t.test('changing the password: the old one is needed; the other sessions end, this one stays', async () => {
      const other = await Client.login(server.base, 'Anna', 'Annas-passw0rd'); // a second session of the same account
      assert.equal((await anna.http('/api/auth/password', { oldPassword: 'rossz-jelszo', newPassword: 'Uj-passw0rd-1' })).status, 401);
      assert.equal((await anna.http('/api/auth/password', { oldPassword: 'Annas-passw0rd', newPassword: 'rovid' })).status, 400);
      assert.equal((await anna.http('/api/auth/password', { oldPassword: 'Annas-passw0rd', newPassword: 'Uj-passw0rd-1' })).status, 200);
      assert.equal((await anna.http('/api/auth/me')).status, 200, 'this session stays');
      assert.equal((await other.http('/api/auth/me')).status, 401, 'the other one ended');
      await assert.rejects(Client.login(server.base, 'Anna', 'Annas-passw0rd'));
      anna = await Client.login(server.base, 'Anna', 'Uj-passw0rd-1');
    });

    await t.test('the admin resets a password: a new one comes back once, the old sessions and password are dead; only an admin may', async () => {
      assert.equal((await bela.http('/api/admin/users/Anna/password', {})).status, 403);
      assert.equal((await admin.http('/api/admin/users/Nincs_Ilyen/password', {})).status, 404);
      const r = await admin.http('/api/admin/users/anna/password', {}); // the case does not count
      assert.equal(r.status, 200);
      const fresh = r.data.password as string;
      assert.match(fresh, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
      assert.equal((await anna.http('/api/auth/me')).status, 401, 'her session ended');
      await assert.rejects(Client.login(server.base, 'Anna', 'Uj-passw0rd-1'));
      anna = await Client.login(server.base, 'Anna', fresh);
      assert.equal((await anna.http('/api/auth/me')).status, 200);
    });

    await t.test('deleting an account: it needs the password and the name; an account that runs an adventure is refused until that is deleted', async () => {
      const room = (await anna.http<{ code: string }>('/api/rooms', { name: 'Anna kalandja', rulesetId: 'dnd5e' })).data.code;
      assert.equal((await del(anna, '/api/auth/account', { password: 'rossz', confirm: 'Anna' })).status, 401, 'wrong password');
      assert.equal((await del(anna, '/api/auth/account', { password: 'x', confirm: 'Bela' })).status, 400, 'wrong name');
      const known = (await resetAnna()).password; // a session and a password we know (the reset ended the old ones)
      const blocked = await del(anna, '/api/auth/account', { password: known, confirm: 'anna' });
      assert.equal(blocked.status, 409, JSON.stringify(blocked.data));
      assert.match(blocked.data.error, /1 kaland DM-je/);
      assert.equal((await anna.http(`/api/rooms/${room}`, undefined, 'DELETE')).status, 200);

      async function resetAnna() {
        const r = await admin.http('/api/admin/users/Anna/password', {});
        anna = await Client.login(server.base, 'Anna', r.data.password);
        return r.data as { password: string };
      }
      // her own password is known again: now the delete goes through
      const pw = (await resetAnna()).password;
      const gone = await del(anna, '/api/auth/account', { password: pw, confirm: ' ANNA ' });
      assert.equal(gone.status, 200, JSON.stringify(gone.data));
      assert.equal((await anna.http('/api/auth/me')).status, 401, 'the session is gone');
      await assert.rejects(Client.login(server.base, 'Anna', pw));
      assert.ok(!((await admin.http('/api/admin/users')).data.users as Json[]).some((u) => u.username === 'Anna'));
      // the name is free again
      await register(server, 'Anna', 'Annas-masodik-passw0rd');
    });

    await t.test('the admin deletes an account: with an adventure only when asked, its characters and seats go, nothing else is touched', async () => {
      const room = (await bela.http<{ code: string }>('/api/rooms', { name: 'Béla kalandja', rulesetId: 'dnd5e' })).data.code;
      const cara = await register(server, 'Cara', 'Caras-passw0rd');
      // Cara plays in Béla's adventure
      assert.equal((await cara.http(`/api/rooms/${room}/join`, {})).status, 200);
      assert.equal((await del(bela, '/api/admin/users/Bela', {})).status, 403, 'a player cannot');
      const refused = await del(admin, '/api/admin/users/Bela', {});
      assert.equal(refused.status, 409);
      assert.match(refused.data.error, /1 kaland DM-je/);
      const users = (await admin.http('/api/admin/users')).data.users as Json[];
      assert.equal(users.find((u) => u.username === 'Bela').adventures, 1);
      const done = await del(admin, '/api/admin/users/bela', { withAdventures: true });
      assert.equal(done.status, 200, JSON.stringify(done.data));
      assert.ok(!(done.data.users as Json[]).some((u) => u.username === 'Bela'));
      assert.equal((await cara.http(`/api/rooms/${room}`)).status, 404, 'the adventure went with its DM');
      assert.equal((await bela.http('/api/auth/me')).status, 401);
      assert.equal((await cara.http('/api/auth/me')).status, 200, 'the other account is untouched');
    });

    await t.test('the last admin cannot be deleted, not even by themself; a second admin makes it possible', async () => {
      assert.equal((await del(admin, '/api/auth/account', { password: ADMIN_PASSWORD, confirm: ADMIN })).status, 409);
      const cara = await Client.login(server.base, 'Cara', 'Caras-passw0rd');
      assert.equal((await admin.http('/api/admin/roles', { username: 'Cara', role: 'admin', on: true }, 'PUT')).status, 200);
      assert.equal((await del(cara, '/api/auth/account', { password: 'Caras-passw0rd', confirm: 'Cara' })).status, 200, 'two admins: one may go');
      assert.equal((await del(admin, '/api/auth/account', { password: ADMIN_PASSWORD, confirm: ADMIN })).status, 409, 'and then the last one stays');
    });

    await t.test('the backup: a SQLite file for an admin, nothing for anybody else', async () => {
      const user = await register(server, 'Dani', 'Danis-passw0rd');
      assert.equal((await user.http('/api/admin/backup')).status, 403);
      assert.equal((await fetch(`${server.base}/api/admin/backup`)).status, 401);
      const res = await fetch(`${server.base}/api/admin/backup`, { headers: { Authorization: `Bearer ${admin.token}` } });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-disposition') ?? '', /hexarpg-\d{4}-\d{2}-\d{2}-\d{4}\.sqlite/);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'a real database file');
      assert.ok(bytes.length > 4096);
      assert.ok(bytes.includes(Buffer.from('Dani')), 'it holds the accounts');
    });

    await t.test('the server logged no error', () => {
      const bad = server.logs.filter((l) =>
        /handler error|Save failed|Szerverhiba|Unhandled|TypeError|ReferenceError|SqliteError|backup download failed/i.test(l),
      );
      assert.deepEqual(bad, []);
    });
  } finally {
    await server.stop();
  }
});
