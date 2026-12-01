import { useCallback, useEffect, useState } from 'react';
import { api, type AdminUsers } from './api';

const ROLE_LABEL: Record<string, string> = {
  worldEditor: '🌍 Világszerkesztő',
  admin: '👑 Admin',
};
const ROLE_HINT: Record<string, string> = {
  worldEditor: 'Csomagokat telepít, a világot, a tárgyakat és a bestiaryt szerkeszti.',
  admin: 'Mindent tud, amit a világszerkesztő, és szerepet ad másoknak.',
};

/** The "👥 Felhasználók" tab of the world editor (admins only): who has which role. The DM right is not a role: everybody is a DM in their own adventure. */
export function UsersTab({ me }: { me: string }) {
  const [data, setData] = useState<AdminUsers | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  const load = useCallback(
    () =>
      api
        .adminUsers()
        .then(setData)
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => void load(), [load]);

  const toggle = async (username: string, role: string, on: boolean) => {
    setBusy(true);
    setError('');
    try {
      setData(await api.adminSetRole(username, role, on));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** A new password for somebody who lost theirs: shown once. */
  const [reset, setReset] = useState<{ username: string; password: string } | null>(null);
  const resetPassword = async (username: string) => {
    if (!window.confirm(`Új jelszót állítasz be neki: ${username}? A régi nem működik tovább, és minden bejelentkezése véget ér.`)) return;
    setBusy(true);
    setError('');
    try {
      setReset({ username, ...(await api.adminResetPassword(username)) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Delete somebody's account for good (an account that runs adventures only together with them, and only when the admin says so). */
  const remove = async (username: string, adventures: number) => {
    const what = adventures
      ? `${username} fiókja, a karakterei ÉS a(z) ${adventures} kalandja, amelynek a DM-je, végleg törlődik. Nem lehet visszacsinálni.`
      : `${username} fiókja és a karakterei végleg törlődnek. Nem lehet visszacsinálni.`;
    if (!window.confirm(what + ' Folytatod?')) return;
    setBusy(true);
    setError('');
    try {
      setData(await api.adminDeleteUser(username, adventures > 0));
      setReset(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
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

  const users = (data?.users ?? []).filter((u) => u.username.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="panel users-tab">
      <h3>👥 Felhasználók és szerepek</h3>
      <p className="muted small">
        {(data?.roles ?? Object.keys(ROLE_LABEL)).map((r) => `${ROLE_LABEL[r] ?? r}: ${ROLE_HINT[r] ?? ''}`).join('  ·  ')} Az admin egyben világszerkesztő is.
        A szerepek azonnal érvényesek, a felhasználónak újra be kell töltenie az oldalt.
      </p>
      {error && <p className="error small">{error}</p>}
      {reset && (
        <p className="notice">
          🔑 <b>{reset.username}</b> új jelszava: <code>{reset.password}</code> — most látod utoljára, add át neki (a régi jelszava és a munkamenetei
          megszűntek).{' '}
          <button className="btn-mini" onClick={() => setReset(null)}>
            Elrejt
          </button>
        </p>
      )}
      <div className="btn-row">
        <button
          disabled={backing}
          onClick={() => void backup()}
          title="Az adatbázis (fiókok, karakterek, kalandok, atlaszok, szerepek) egy fájlban; a képek nincsenek benne"
        >
          💾 {backing ? 'Készül…' : 'Adatbázis-mentés letöltése'}
        </button>
        <span className="muted small">
          A mentést tartsd a szerveren kívül. Visszaállítás: a szerver leállítva a fájlt az adatmappa rpg.db fájljára másolod.
        </span>
      </div>
      <input placeholder="Keresés névre…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {!data && !error && <p className="muted">Betöltés…</p>}
      <table className="users-table">
        <thead>
          <tr>
            <th>Név</th>
            <th>E-mail</th>
            <th>Kalandok</th>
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
              {(data?.roles ?? []).map((r) => (
                <td key={r}>
                  <input
                    type="checkbox"
                    checked={u.roles.includes(r)}
                    disabled={busy}
                    onChange={(e) => void toggle(u.username, r, e.target.checked)}
                    title={ROLE_HINT[r]}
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
                      onClick={() => void resetPassword(u.username)}
                    >
                      🔑
                    </button>
                    <button className="btn-mini danger" disabled={busy} title="A fiók végleges törlése" onClick={() => void remove(u.username, u.adventures)}>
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
    </div>
  );
}
