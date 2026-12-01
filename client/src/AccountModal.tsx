import { useEffect, useState } from 'react';
import { api, clearAuth } from './api';

/** "👤 Fiókom": the account's own data: the e-mail address (information for now), the password, and the deletion of the account. */
export function AccountModal({ username, onClose, onDeleted }: { username: string; onClose: () => void; onDeleted: () => void }) {
  const [saved, setSaved] = useState<string | null>(null); // what the server has (null = not loaded yet)
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .profile()
      .then((p) => {
        setSaved(p.email);
        setEmail(p.email);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const save = async () => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const r = await api.setEmail(email.trim());
      setSaved(r.email);
      setEmail(r.email);
      setNote(r.email ? 'Elmentve.' : 'Az e-mail cím törölve.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 440 }}>
        <div className="modal-head">
          <h2>👤 {username}</h2>
          <button onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: 16 }}>
          <label>
            E-mail cím
            <input
              type="email"
              value={email}
              maxLength={254}
              placeholder="nev@pelda.hu"
              disabled={saved === null && !error}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void save()}
            />
          </label>
          <p className="muted small">
            Egyelőre csak eltároljuk (értesítést még nem küldünk rá, és nem ellenőrizzük). A Google-belépés később hitelesített címet hoz; ez a mező azt váltja
            majd ki. Csak te és az admin látja.
          </p>
          <div className="btn-row">
            <button className="primary" disabled={busy || saved === null || email.trim() === saved} onClick={() => void save()}>
              Mentés
            </button>
            {note && <span className="muted small">{note}</span>}
          </div>
          {error && <p className="error small">{error}</p>}
          <PasswordForm />
          <DeleteForm username={username} onDeleted={onDeleted} />
        </div>
      </div>
    </div>
  );
}

/** Change the password: the old one again. Other sessions of the account end; this one stays. */
function PasswordForm() {
  const [oldPw, setOld] = useState('');
  const [newPw, setNew] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = newPw.length < 8 ? 'Az új jelszó legalább 8 karakter legyen.' : newPw !== again ? 'A két új jelszó nem egyezik.' : '';

  const change = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.changePassword(oldPw, newPw);
      setOld('');
      setNew('');
      setAgain('');
      setMsg({ ok: true, text: 'A jelszó megváltozott; a többi eszközön újra be kell lépni.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="account-section">
      <legend>🔑 Jelszó változtatása</legend>
      <label>
        Régi jelszó
        <input type="password" autoComplete="current-password" value={oldPw} onChange={(e) => setOld(e.target.value)} />
      </label>
      <label>
        Új jelszó (legalább 8 karakter)
        <input type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNew(e.target.value)} />
      </label>
      <label>
        Új jelszó még egyszer
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </label>
      <div className="btn-row">
        <button disabled={busy || !oldPw || !!problem} title={problem} onClick={() => void change()}>
          Jelszó megváltoztatása
        </button>
        {msg && <span className={msg.ok ? 'muted small' : 'error small'}>{msg.text}</span>}
      </div>
    </fieldset>
  );
}

/** Delete the account for good: the password and the name typed in. An account that runs adventures has to delete those first. */
function DeleteForm({ username, onDeleted }: { username: string; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!window.confirm('Végleg törlöd a fiókod és a karaktereid? Ezt nem lehet visszacsinálni.')) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount(password, confirmName);
      clearAuth();
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <fieldset className="account-section danger">
      <legend>🗑 Fiók törlése</legend>
      {!open ? (
        <button onClick={() => setOpen(true)}>Fiók törlése…</button>
      ) : (
        <>
          <p className="muted small">
            A fiók és a karaktereid **végleg** törlődnek, és kilépsz a kalandokból, amelyekben játszol. Ha kalandot vezetsz (DM), előbb töröld azokat.
          </p>
          <label>
            Jelszavad
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label>
            Írd be a felhasználóneved ({username})
            <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
          </label>
          <div className="btn-row">
            <button
              className="danger"
              disabled={busy || !password || confirmName.trim().toLowerCase() !== username.toLowerCase()}
              onClick={() => void remove()}
            >
              Végleg törlöm a fiókom
            </button>
            <button onClick={() => setOpen(false)}>Mégse</button>
          </div>
          {error && <p className="error small">{error}</p>}
        </>
      )}
    </fieldset>
  );
}
