import { useEffect, useRef, useState } from 'react';
import { api, type ThemePack } from './api';

/** 🎨 Téma-képek: the pictures of a theme from a zip (they are third party art, so no server has them by itself). */
export function ThemePackPanel() {
  const [packs, setPacks] = useState<ThemePack[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = () =>
    api
      .themePacks()
      .then(setPacks)
      .catch((e: Error) => setError(e.message));
  useEffect(() => void load(), []);
  const run = async (fn: () => Promise<string>) => {
    setError('');
    setMessage('');
    try {
      setMessage(await fn());
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="panel" style={{ marginBottom: 12 }}>
      <h3>🎨 Téma-képek</h3>
      <p className="muted small">
        Egy téma képei <code>.zip</code>-ből (pl. a „Warcraft portál” háttere és fa-textúrái). Csak kép lehet benne. A telepítés után a böngészőben egy erős
        frissítés kell.
      </p>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        aria-label="Téma-csomag"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void run(async () => `Telepítve: ${(await api.installThemePack(f)).files.length} kép.`);
        }}
      />
      {packs.map((p) => (
        <p key={p.theme} className="btn-row">
          <span>
            <b>{p.theme}</b> <span className="muted small">{p.files.length} kép</span>
          </span>
          <button className="btn-mini danger" onClick={() => void run(async () => (await api.removeThemePack(p.theme), 'A téma képei törölve.'))}>
            🗑
          </button>
        </p>
      ))}
      {error && <p className="error">{error}</p>}
      {message && <p className="notice">{message}</p>}
    </div>
  );
}
