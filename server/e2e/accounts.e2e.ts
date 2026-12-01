// Account operations on a real server: the person changes their password / e-mail and deletes their account; the admin resets a password,
// deletes an account (with its adventures, when asked) and downloads a backup. Everything that must be refused is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, restartServer, startServer, type TestServer } from './harness';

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
  let server = await startServer(undefined, { bare: true, env: { ADMIN_USERNAME: ADMIN, ADMIN_PASSWORD } });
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

    await t.test(
      'a character picture is stored in the database: upload, serve with an image key, replace, restart, delete; it goes with the character and with the account',
      async () => {
        const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
        const eva = await register(server, 'Eva', 'Evas-passw0rd');
        const upload = async (c: Client, id: string, body: Buffer) => {
          const r = await fetch(`${server.base}/api/characters/${id}/portrait`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}` }, body });
          return { status: r.status, data: (await r.json().catch(() => ({}))) as Json };
        };
        const picture = async (c: Client, file: string) => {
          const key = (await c.http<{ key: string }>('/api/auth/image-key', {})).data.key;
          return fetch(`${server.base}/api/portraits/${file}?k=${encodeURIComponent(key)}`);
        };
        const hero = (await eva.http('/api/characters', { character: { name: 'Képes Hős' } })).data as Json;

        // refused: junk, a script, somebody else's character
        assert.equal((await upload(eva, hero.id, Buffer.from('nem kep, csak szoveg'))).status, 400);
        assert.equal((await upload(eva, hero.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'))).status, 400);
        const stranger = await register(server, 'Fanni', 'Fannis-passw0rd');
        assert.equal((await upload(stranger, hero.id, PNG)).status, 404);

        const first = (await upload(eva, hero.id, PNG)).data.portrait as string;
        assert.match(first, /^[a-f0-9]{16}\.png$/);
        const served = await picture(stranger, first); // any signed-in player's key shows it (it is on the table for everybody)
        assert.equal(served.status, 200);
        assert.equal(served.headers.get('content-type'), 'image/png');
        assert.ok(Buffer.from(await served.arrayBuffer()).equals(PNG), 'byte for byte');
        assert.equal((await fetch(`${server.base}/api/portraits/${first}`)).status, 401, 'no key, no picture');

        // a new picture replaces the old one (which is gone)
        const second = (await upload(eva, hero.id, PNG)).data.portrait as string;
        assert.notEqual(second, first);
        assert.equal((await picture(eva, first)).status, 404, 'the replaced picture is deleted');
        assert.equal((await picture(eva, second)).status, 200);

        // it survives a restart of the server (it is in the database, not in a folder)
        server = await restartServer(server, { env: { ADMIN_USERNAME: ADMIN, ADMIN_PASSWORD } });
        assert.equal((await picture(eva, second)).status, 200);

        // deleting the picture, then the character, then the account
        assert.equal((await eva.http(`/api/characters/${hero.id}/portrait`, undefined, 'DELETE')).status, 200);
        assert.equal((await picture(eva, second)).status, 404);
        const again = (await upload(eva, hero.id, PNG)).data.portrait as string;
        assert.equal((await eva.http(`/api/characters/${hero.id}`, undefined, 'DELETE')).status, 200);
        assert.equal((await picture(eva, again)).status, 404, 'a deleted character takes its picture');
        const hero2 = (await eva.http('/api/characters', { character: { name: 'Második' } })).data as Json;
        const last = (await upload(eva, hero2.id, PNG)).data.portrait as string;
        assert.equal((await picture(admin, last)).status, 200);
        assert.equal((await del(eva, '/api/auth/account', { password: 'Evas-passw0rd', confirm: 'Eva' })).status, 200);
        assert.equal((await picture(admin, last)).status, 404, 'and so does a deleted account');
      },
    );

    await t.test('the admin creates accounts: a given or a generated password, an optional e-mail and roles; each refusal leaves nothing behind', async () => {
      const plain = await register(server, 'Gabi', 'Gabis-passw0rd');
      assert.equal((await plain.http('/api/admin/users', { username: 'Hanna' })).status, 403, 'a player cannot');
      assert.equal(
        (await fetch(`${server.base}/api/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status,
        401,
      );
      const count = async () => ((await admin.http('/api/admin/users')).data.users as Json[]).length;
      const before = await count();

      // a given password, an address and a role
      const given = await admin.http('/api/admin/users', { username: 'Hanna', password: 'Hannas-passw0rd', email: ' hanna@pelda.hu ', roles: ['worldEditor'] });
      assert.equal(given.status, 200, JSON.stringify(given.data));
      assert.deepEqual(given.data.created, { username: 'Hanna' }, 'no password is sent back for one the admin chose');
      const row = (given.data.users as Json[]).find((u) => u.username === 'Hanna');
      assert.deepEqual([row.email, row.roles, row.adventures, row.characters], ['hanna@pelda.hu', ['worldEditor'], 0, 0]);
      const hanna = await Client.login(server.base, 'Hanna', 'Hannas-passw0rd');
      assert.deepEqual((await hanna.http('/api/auth/me')).data.roles, ['worldEditor']);
      assert.equal((await hanna.http('/api/auth/profile')).data.email, 'hanna@pelda.hu');

      // a generated password, shown once, and an admin role
      const made = await admin.http('/api/admin/users', { username: 'Ibolya', roles: ['admin'] });
      assert.equal(made.status, 200);
      assert.match(made.data.created.password, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
      const ibolya = await Client.login(server.base, 'Ibolya', made.data.created.password);
      assert.deepEqual([...(await ibolya.http('/api/auth/me')).data.roles].sort(), ['admin', 'worldEditor']);
      assert.equal((await ibolya.http('/api/admin/users')).status, 200, 'the new admin is one');

      // refused: a taken name (the case does not count), a bad name, a short password, a bad address, a bad role
      const after = await count();
      assert.equal(after, before + 2);
      assert.equal((await admin.http('/api/admin/users', { username: 'hanna', password: 'Masik-passw0rd' })).status, 409);
      assert.equal((await admin.http('/api/admin/users', { username: 'x', password: 'Masik-passw0rd' })).status, 400);
      assert.equal((await admin.http('/api/admin/users', { username: 'Jolan', password: 'rovid' })).status, 400);
      assert.equal((await admin.http('/api/admin/users', { username: 'Jolan', password: 'Jolans-passw0rd', email: 'nem-cim' })).status, 400);
      assert.equal((await admin.http('/api/admin/users', { username: 'Jolan', password: 'Jolans-passw0rd', roles: ['owner'] })).status, 400);
      assert.equal((await admin.http('/api/admin/users', { password: 'Jolans-passw0rd' })).status, 400, 'no name');
      assert.equal(await count(), after, 'nothing was made by the refused ones');
      // ... so the name is still free
      assert.equal((await admin.http('/api/admin/users', { username: 'Jolan', password: 'Jolans-passw0rd' })).status, 200);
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

test('the sign-up limit: over it the player is told why and for how long, and an admin can still make accounts', async () => {
  const server = await startServer(undefined, { bare: true, env: { ADMIN_USERNAME: ADMIN, ADMIN_PASSWORD, SIGNUP_BURST: '2' } });
  try {
    const signUp = (name: string) =>
      fetch(`${server.base}/api/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: name, password: 'Passw0rd-for-e2e' }),
      });
    assert.equal((await signUp('Egy_Jatekos')).status, 200);
    assert.equal((await signUp('Ket_Jatekos')).status, 200);
    const third = await signUp('Har_Jatekos');
    assert.equal(third.status, 429);
    const wait = Number(third.headers.get('retry-after'));
    assert.ok(wait >= 1500 && wait <= 3600, `the real wait is told (${wait} s): 2 an hour = 30 minutes a piece`);
    const message = ((await third.json()) as { error: string }).error;
    assert.match(message, /túl sok új fiók/);
    assert.match(message, /óránként legfeljebb 2/);
    assert.match(message, /kb\. \d+ perc/);
    assert.match(message, /kérd meg az admint/);
    assert.ok(server.logs.join('').includes('[limit] új fiók korlátozva'), 'the log names the address the server saw and TRUST_PROXY');
    // the admin is not held by it, and the refused name was not made
    const admin = await Client.login(server.base, ADMIN, ADMIN_PASSWORD);
    assert.equal((await admin.http('/api/admin/users', { username: 'Har_Jatekos', password: 'Passw0rd-for-e2e' })).status, 200);
    assert.equal((await Client.login(server.base, 'Har_Jatekos', 'Passw0rd-for-e2e')).name, 'Har_Jatekos');
  } finally {
    await server.stop();
  }
});
