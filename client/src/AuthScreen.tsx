import { useState } from 'react';
import { api, setAuth, type AuthState } from './api';
import { ThemePicker } from './ThemePicker';
import { BuildFooter } from './BuildFooter';
import { TopBar } from './TopBar';

/** Login / registration. `note` explains why the user is here (e.g. they followed an invite link). */
export function AuthScreen({ onAuth, note }: { onAuth: (a: AuthState) => void; note?: string }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState(localStorage.getItem('rpg:lastUser') ?? '');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    if (mode === 'register' && password !== password2) return setError('A két jelszó nem egyezik.');
    setBusy(true);
    try {
      const auth = mode === 'login' ? await api.login(username, password) : await api.register(username, password);
      localStorage.setItem('rpg:lastUser', auth.user.username);
      setAuth(auth);
      onAuth(auth);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar title={<h1>⬡ Hexa RPG</h1>} right={<ThemePicker />} />
      <div className="landing narrow">
        <p className="muted">Harci térkép, karakterek és kalandok a baráti asztalhoz – a beszélgetés marad Discordon.</p>
        {note && <p className="notice">{note}</p>}

        <section className="panel">
          <div className="tabs">
            <button className={mode === 'login' ? 'primary' : ''} onClick={() => setMode('login')}>
              Belépés
            </button>
            <button className={mode === 'register' ? 'primary' : ''} onClick={() => setMode('register')}>
              Regisztráció
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label>
              Felhasználónév
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
            </label>
            <label>
              Jelszó
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </label>
            {mode === 'register' && (
              <>
                <label>
                  Jelszó újra
                  <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" />
                </label>
                <p className="muted small">
                  Felhasználónév: 3–24 karakter (betű, szám, pont, kötőjel, alsóvonás). Jelszó: legalább 8 karakter. Elfelejtett jelszót a szerver adminja tud
                  visszaállítani (az e-mail címedet később a fiókodnál adhatod meg).
                </p>
              </>
            )}
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy || !username.trim() || !password}>
              {mode === 'login' ? 'Belépés' : 'Fiók létrehozása'}
            </button>
          </form>
        </section>
        <BuildFooter />
      </div>
    </>
  );
}
