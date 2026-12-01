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

  const users = (data?.users ?? []).filter((u) => u.username.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="panel users-tab">
      <h3>👥 Felhasználók és szerepek</h3>
      <p className="muted small">
        {(data?.roles ?? Object.keys(ROLE_LABEL)).map((r) => `${ROLE_LABEL[r] ?? r}: ${ROLE_HINT[r] ?? ''}`).join('  ·  ')} Az admin egyben világszerkesztő is.
        A szerepek azonnal érvényesek, a felhasználónak újra be kell töltenie az oldalt.
      </p>
      {error && <p className="error small">{error}</p>}
      <input placeholder="Keresés névre…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {!data && !error && <p className="muted">Betöltés…</p>}
      <table className="users-table">
        <thead>
          <tr>
            <th>Név</th>
            <th>E-mail</th>
            {(data?.roles ?? []).map((r) => (
              <th key={r}>{ROLE_LABEL[r] ?? r}</th>
            ))}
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
            </tr>
          ))}
        </tbody>
      </table>
      {data && !users.length && <p className="muted">Nincs találat.</p>}
    </div>
  );
}
