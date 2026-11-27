import { useEffect, useState } from 'react';
import { api, forgetSession, loadSessions, saveSession, type Session } from './api';

export function Landing({ initialCode, onEnter }: { initialCode: string; onEnter: (s: Session) => void }) {
  const [rulesets, setRulesets] = useState<{ id: string; name: string; description: string }[]>([]);
  const [ruleset, setRuleset] = useState('dnd5e-wow');
  const [roomName, setRoomName] = useState('');
  const [code, setCode] = useState(initialCode);
  const [playerName, setPlayerName] = useState(() => localStorage.getItem('rpg:playerName') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(loadSessions());

  useEffect(() => {
    api.rulesets().then(setRulesets).catch(() => setError('A szerver nem érhető el.'));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    run(async () => {
      const r = await api.createRoom(roomName, ruleset);
      const s: Session = { code: r.code, role: 'dm', token: r.dmToken, name: 'DM' };
      saveSession(s);
      onEnter(s);
    });

  const join = () =>
    run(async () => {
      const c = code.trim().toUpperCase();
      if (!c) throw new Error('Add meg a szoba kódját.');
      await api.roomInfo(c);
      const prev = loadSessions()[c];
      const r = await api.join(c, playerName, prev?.role === 'player' ? prev.token : undefined);
      localStorage.setItem('rpg:playerName', playerName);
      const s: Session = { code: c, role: 'player', token: r.playerToken, name: playerName };
      saveSession(s);
      onEnter(s);
    });

  const resume = Object.values(saved);

  return (
    <div className="landing">
      <h1>⬡ Hexa RPG</h1>
      <p className="muted">Harci térkép és kalandmodulok a baráti asztalhoz – a beszélgetés marad Discordon.</p>

      <div className="cards">
        <section className="panel">
          <h2>Új szoba (DM)</h2>
          <label>
            Kaland neve
            <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="Pl. Elwynn erdő" />
          </label>
          <label>
            Szabályrendszer
            <select value={ruleset} onChange={(e) => setRuleset(e.target.value)}>
              {rulesets.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">{rulesets.find((r) => r.id === ruleset)?.description}</p>
          <button className="primary" disabled={busy} onClick={create}>
            Szoba létrehozása
          </button>
        </section>

        <section className="panel">
          <h2>Csatlakozás játékosként</h2>
          <label>
            Szoba kódja
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={8} />
          </label>
          <label>
            A karaktered neve
            <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && join()} />
          </label>
          <button className="primary" disabled={busy || !playerName.trim()} onClick={join}>
            Belépés
          </button>
        </section>
      </div>

      {error && <p className="error">{error}</p>}

      {resume.length > 0 && (
        <section className="panel">
          <h3>Korábbi szobáid</h3>
          <ul className="list">
            {resume.map((s) => (
              <li key={s.code} className="init-row">
                <b>{s.code}</b>
                <span className="muted grow">{s.role === 'dm' ? 'DM' : (s.name ?? 'játékos')}</span>
                <button onClick={() => onEnter(s)}>Folytatás</button>
                <button
                  className="danger"
                  onClick={() => {
                    forgetSession(s.code);
                    setSaved(loadSessions());
                  }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
