import express from 'express';
import type { Ctx } from '../index';
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AuthError } from '../accounts';
import { openDb } from '../db';
import { generatePassword } from '../passwords';
import { ROLES, Role, setRole } from '../roles';

export function adminRoutes(app: express.Express, c: Ctx): void {
  const {
    DATA_DIR,
    MAX_ACCOUNTS,
    accounts,
    roles,
    store,
    characterBook,
    authFail,
    requireAdmin,
    listAdmins,
    accountBlock,
    removeAccount,
    dropConnections,
    flushAll,
  } = c;
  // ---------- the admin: roles, accounts, backup ----------

  /** What the admin screen shows: every account with its roles and how many adventures it runs. */
  const adminView = () => ({
    users: accounts.listUsers().map((u) => ({
      ...u,
      roles: roles.granted(u.username),
      adventures: store.all().filter((r) => r.ownerUserId === u.id).length,
      characters: characterBook.byOwner(u.id).length,
    })),
    roles: ROLES,
  });

  app.get('/api/admin/users', (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json(adminView());
  });

  // the admin makes an account for somebody (no sign-up form, no limit of the form): a name, a password (or a generated one, shown once), an
  // optional e-mail address and the roles to start with. Everything is checked before anything is made.
  app.post('/api/admin/users', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      if (accounts.userCount() >= MAX_ACCOUNTS) throw new AuthError('A fiókok száma elérte a határt (MAX_ACCOUNTS).', 403);
      const body = (req.body ?? {}) as { username?: unknown; password?: unknown; email?: unknown; roles?: unknown };
      const wanted = Array.isArray(body.roles) ? body.roles : [];
      if (wanted.some((r) => typeof r !== 'string' || !ROLES.includes(r as Role))) throw new AuthError('Ismeretlen szerep.');
      const generated = body.password === undefined || body.password === null || body.password === '';
      const password = generated ? generatePassword() : body.password;
      const user = await accounts.createUser(body.username as string, password as string, { email: body.email });
      for (const r of new Set(wanted as Role[])) setRole(DATA_DIR, user.username, r, true);
      console.log(`Fiók létrehozva: ${user.username} (${admin.username})`);
      res.json({ ...adminView(), created: { username: user.username, ...(generated ? { password } : {}) } });
    } catch (e) {
      authFail(res, e);
    }
  });

  app.put('/api/admin/roles', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { username, role, on } = (req.body ?? {}) as { username?: unknown; role?: unknown; on?: unknown };
    if (typeof username !== 'string' || !accounts.hasUser(username)) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
    if (typeof role !== 'string' || !ROLES.includes(role as Role)) return res.status(400).json({ error: 'Ismeretlen szerep.' });
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'Add meg, hogy adod vagy veszed a szerepet (on).' });
    if (!on && role === 'admin' && listAdmins().length <= 1 && roles.granted(username).includes('admin'))
      return res.status(409).json({ error: 'Az utolsó admint nem veheted le: utána senki nem adhatna szerepet.' });
    setRole(DATA_DIR, username, role as Role, on);
    console.log(`Szerep: ${username} ${on ? '+' : '-'}${role} (${admin.username})`);
    res.json(adminView());
  });

  // the admin sets a new (generated) password for somebody who lost theirs: it is shown once, every session of the account ends
  app.post('/api/admin/users/:username/password', async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const id = accounts.userIdOf(req.params.username);
    if (!id) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
    const password = generatePassword();
    try {
      await accounts.adminSetPassword(id, password);
    } catch (e) {
      return authFail(res, e);
    }
    dropConnections(id, 'A jelszavadat az admin visszaállította: lépj be újra.');
    console.log(`Jelszó visszaállítva: ${req.params.username} (${admin.username})`);
    res.json({ password });
  });

  // the admin removes an account (and, when asked, the adventures it runs)
  app.delete('/api/admin/users/:username', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const id = accounts.userIdOf(req.params.username);
    const user = id ? accounts.getUser(id) : null;
    if (!id || !user) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
    const block = accountBlock(id, user.username, req.body?.withAdventures === true);
    if (block) return res.status(409).json({ error: block });
    removeAccount(id, user.username);
    console.log(`Fiók törölve: ${user.username} (${admin.username})`);
    res.json(adminView());
  });

  // a snapshot of the database (accounts, characters, adventures, atlases, roles ...): the admin keeps it OFF the server. The pictures are
  // not in it (they come back from the zip packs and the uploads); a restore is copying the file over data/rpg.db with the server stopped.
  app.get('/api/admin/backup', (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const file = path.join(tmpdir(), `hexarpg-backup-${randomBytes(6).toString('hex')}.sqlite`);
    try {
      flushAll();
      openDb(DATA_DIR).exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const when = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
      console.log(`Adatbázis-mentés letöltve (${admin.username})`);
      res.download(file, `hexarpg-${when}.sqlite`, () => rmSync(file, { force: true }));
    } catch (e) {
      rmSync(file, { force: true });
      console.error('backup download failed', e);
      res.status(500).json({ error: 'A mentés nem sikerült.' });
    }
  });
}
