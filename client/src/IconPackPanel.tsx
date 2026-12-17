import { useEffect, useRef, useState } from 'react';
import { api, type IconPackInfo } from './api';

/** 🖼 Ikonok: icon packs (small pictures a spell can use) installed from a zip. Each pack names its own licence. */
export function IconPackPanel() {
  const [packs, setPacks] = useState<IconPackInfo[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = () =>
    api
      .iconPacks()
      .then((r) => setPacks(r.packs))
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
      <h3>🖼 Ikoncsomagok</h3>
      <p className="muted small">
        Kis képek (varázslat- és képesség-ikonok) <code>.zip</code>-ből: <code>pack.json</code> (<code>format: 1</code>, <code>kind: &quot;icons&quot;</code>,{' '}
        <code>id</code>, <code>name</code>, <code>license</code>, nem kötelező: <code>author</code>, <code>source</code>) és <code>images/&lt;név&gt;.png</code>{' '}
        (kisbetű, szám, <code>-</code>, <code>_</code>). Csak kép lehet benne (PNG, JPG, GIF, WebP; SVG nem), legfeljebb 512 KB és 1024×1024 képpont
        darabonként. A csomag a saját licencét megnevezi; ugyanazzal az <code>id</code>-vel a régit felülírja. A telepített ikonokat a varázslat-szerkesztő
        ikon-választója kínálja. A World of Warcraft ikonjai nem csomagból jönnek: azokat név szerint a Wowhead szerveréről tölti be a böngésző.
      </p>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        aria-label="Ikoncsomag"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            void run(async () => {
              const p = await api.installIconPack(f);
              return `Telepítve: ${p.name} (${p.icons.length} ikon).`;
            });
        }}
      />
      {!packs.length && <p className="muted small">Még nincs telepített ikoncsomag.</p>}
      {packs.map((p) => (
        <div key={p.id} className="btn-row">
          <span>
            <b>{p.name}</b>{' '}
            <span className="muted small">
              {p.icons.length} ikon · {p.license}
              {p.author ? ` · ${p.author}` : ''}
            </span>
          </span>
          <button
            className="btn-mini danger"
            aria-label={`${p.name} törlése`}
            onClick={() =>
              confirm(`Törlöd az ikoncsomagot: ${p.name}? Az ikonjait használó varázslatok az automatikus ikont kapják.`) &&
              void run(async () => (await api.removeIconPack(p.id), 'Az ikoncsomag törölve.'))
            }
          >
            🗑
          </button>
        </div>
      ))}
      {error && <p className="error">{error}</p>}
      {message && <p className="notice">{message}</p>}
    </div>
  );
}
