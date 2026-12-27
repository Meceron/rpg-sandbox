import { useCallback, useEffect, useState } from 'react';
import { api, type AdminUsers } from './api';
import { BuildFooter } from './BuildFooter';
import { Icon } from './icons';
import { TopBar } from './TopBar';

const ROLE_LABEL: Record<string, string> = {
  worldEditor: '🌍 Világszerkesztő',
  admin: '👑 Admin',
};
const ROLE_HINT: Record<string, string> = {
  worldEditor: 'Csomagokat telepít, a világot, a tárgyakat és a bestiaryt szerkeszti.',
  admin: 'Mindent tud, amit a világszerkesztő, és szerepet ad másoknak, fiókokat hoz létre és töröl.',
};

/** What a new password looks like to the person who has to pass it on: shown once, in a green box. */
function Secret({ who, password, why, onHide }: { who: string; password: string; why: string; onHide: () => void }) {
  return (
    <p className="notice" role="status">
      🔑 <b>{who}</b> {why}: <code>{password}</code> — most látod utoljára, add át neki.{' '}
      <button className="btn-mini" onClick={onHide}>
        Elrejt
      </button>
    </p>
  );
}

/**
 * The user management page (admins only, /admin/users): every account with its roles, e-mail address, adventures and characters; making
 * an account (with a given or a generated password), a new password for somebody who lost theirs, deleting an account, and the database
 * backup. The DM right is not a role: everybody is a DM in their own adventure.
 */
export function UsersPage({ me, onBack }: { me: string; onBack: () => void }) {
  const [data, setData] = useState<AdminUsers | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  /** A generated password to hand over (a new account's or a reset one's): shown once. */
  const [secret, setSecret] = useState<{ who: string; password: string; why: string } | null>(null);

  const load = useCallback(
    () =>
      api
        .adminUsers()
        .then(setData)
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => void load(), [load]);

  /** Run an admin call: the busy flag, the error line, the list it answers with. */
  const run = async (fn: () => Promise<AdminUsers | void>) => {
    setBusy(true);
    setError('');
    try {
      const next = await fn();
      if (next) setData(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (username: string, role: string, on: boolean) => run(() => api.adminSetRole(username, role, on));

  const resetPassword = (username: string) => {
    if (!window.confirm(`Új jelszót állítasz be neki: ${username}? A régi nem működik tovább, és minden bejelentkezése véget ér.`)) return;
    void run(async () => {
      const r = await api.adminResetPassword(username);
      setSecret({ who: username, password: r.password, why: 'új jelszava' });
    });
  };

  const remove = (username: string, adventures: number) => {
    const what = adventures
      ? `${username} fiókja, a karakterei ÉS a(z) ${adventures} kalandja, amelynek a DM-je, végleg törlődik. Nem lehet visszacsinálni.`
      : `${username} fiókja és a karakterei végleg törlődnek. Nem lehet visszacsinálni.`;
    if (!window.confirm(what + ' Folytatod?')) return;
    void run(async () => {
      const next = await api.adminDeleteUser(username, adventures > 0);
      setSecret(null);
      return next;
    });
  };

  const [backing, setBacking] = useState(false);
  const backup = async () => {
    setBacking(true);
    setError('');
    try {
      await api.adminBackup();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBacking(false);
    }
  };

  const users = (data?.users ?? []).filter((u) => `${u.username} ${u.email}`.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <>
      <TopBar
        title={<h1>Felhasználók</h1>}
        right={
          <button onClick={onBack}>
            <Icon name="door" /> Vissza a főoldalra
          </button>
        }
      />
      <div className="landing users-page">
        {error && <p className="error">{error}</p>}
        {secret && <Secret {...secret} onHide={() => setSecret(null)} />}

        <CreateUser
          roles={data?.roles ?? []}
          busy={busy}
          onCreate={(body) =>
            run(async () => {
              const r = await api.adminCreateUser(body);
              setSecret(r.created.password ? { who: r.created.username, password: r.created.password, why: 'jelszava' } : null);
              return r;
            })
          }
        />

        <section className="panel">
          <h2>Fiókok{data ? ` (${data.users.length})` : ''}</h2>
          <p className="muted small">
            {(data?.roles ?? Object.keys(ROLE_LABEL)).map((r) => `${ROLE_LABEL[r] ?? r}: ${ROLE_HINT[r] ?? ''}`).join('  ·  ')} Az admin egyben világszerkesztő
            is. A szerepek azonnal érvényesek, a felhasználónak újra be kell töltenie az oldalt.
          </p>
          <div className="btn-row">
            <input placeholder="Keresés névre vagy e-mailre…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <button
              disabled={backing}
              onClick={() => void backup()}
              title="Az adatbázis (fiókok, karakterek, kalandok, atlaszok, szerepek, karakterképek) egy fájlban; a térképképek nincsenek benne"
            >
              💾 {backing ? 'Készül…' : 'Adatbázis-mentés letöltése'}
            </button>
          </div>
          <p className="muted small">A mentést tartsd a szerveren kívül. Visszaállítás: a szerver leállítva a fájlt az adatmappa hexa.db helyére másolod.</p>
          {!data && !error && <p className="muted">Betöltés…</p>}
          <table className="users-table">
            <thead>
              <tr>
                <th>Név</th>
                <th>E-mail</th>
                <th>Kalandok</th>
                <th>Karakterek</th>
                {(data?.roles ?? []).map((r) => (
                  <th key={r}>{ROLE_LABEL[r] ?? r}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.username}
                    {u.username.toLowerCase() === me.toLowerCase() ? ' (te)' : ''}
                  </td>
                  <td className="muted small">{u.email || '–'}</td>
                  <td className="muted small">{u.adventures || '–'}</td>
                  <td className="muted small">{u.characters || '–'}</td>
                  {(data?.roles ?? []).map((r) => (
                    <td key={r}>
                      <input
                        type="checkbox"
                        checked={u.roles.includes(r)}
                        disabled={busy}
                        onChange={(e) => void toggle(u.username, r, e.target.checked)}
                        title={ROLE_HINT[r]}
                        aria-label={`${u.username}: ${ROLE_LABEL[r] ?? r}`}
                      />
                    </td>
                  ))}
                  <td className="user-actions">
                    {u.username.toLowerCase() !== me.toLowerCase() && (
                      <>
                        <button
                          className="btn-mini"
                          disabled={busy}
                          title="Új jelszót generál (egyszer látod), és kilépteti"
                          onClick={() => resetPassword(u.username)}
                        >
                          🔑
                        </button>
                        <button className="btn-mini danger" disabled={busy} title="A fiók végleges törlése" onClick={() => remove(u.username, u.adventures)}>
                          🗑
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !users.length && <p className="muted">Nincs találat.</p>}
        </section>
        <BuildFooter />
      </div>
    </>
  );
}

/** The "new user" form: a name, a given password or a generated one, an optional e-mail address and the roles to start with. */
function CreateUser({
  roles,
  busy,
  onCreate,
}: {
  roles: string[];
  busy: boolean;
  onCreate: (body: { username: string; password?: string; email?: string; roles: string[] }) => Promise<void>;
}) {
  const [username, setUsername] = useState('');
  const [generate, setGenerate] = useState(true);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const problem = !/^[\p{L}\p{N}_.-]{3,24}$/u.test(username.trim())
    ? 'A név 3–24 karakter (betű, szám, pont, kötőjel, alsóvonás).'
    : !generate && password.length < 8
      ? 'A jelszó legalább 8 karakter.'
      : '';

  const create = async () => {
    await onCreate({ username: username.trim(), ...(generate ? {} : { password }), ...(email.trim() ? { email: email.trim() } : {}), roles: chosen });
    setUsername('');
    setPassword('');
    setEmail('');
    setChosen([]);
  };

  return (
    <section className="panel">
      <h2>Új felhasználó</h2>
      <div className="user-create">
        <label>
          Felhasználónév
          <input value={username} maxLength={24} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
        </label>
        <label>
          E-mail cím (nem kötelező)
          <input type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        <label className="inline">
          <input type="checkbox" checked={generate} onChange={(e) => setGenerate(e.target.checked)} /> a jelszót a szerver generálja (egyszer látod)
        </label>
        {!generate && (
          <label>
            Jelszó (legalább 8 karakter)
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
        )}
        <div className="btn-row">
          {roles.map((r) => (
            <label key={r} className="inline" title={ROLE_HINT[r]}>
              <input
                type="checkbox"
                checked={chosen.includes(r)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, r] : chosen.filter((x) => x !== r))}
              />{' '}
              {ROLE_LABEL[r] ?? r}
            </label>
          ))}
        </div>
        <div className="btn-row">
          <button className="primary" disabled={busy || !!problem} title={problem} onClick={() => void create()}>
            Fiók létrehozása
          </button>
          {problem && username.length > 0 && <span className="muted small">{problem}</span>}
        </div>
      </div>
    </section>
  );
}
