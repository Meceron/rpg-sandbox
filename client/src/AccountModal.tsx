import { useEffect, useState } from 'react';
import { api } from './api';

/** "👤 Fiókom": the account's own data. For now the e-mail address (information: nothing is sent to it yet). */
export function AccountModal({ username, onClose }: { username: string; onClose: () => void }) {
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
        </div>
      </div>
    </div>
  );
}
