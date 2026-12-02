import { useCallback, useEffect, useRef, useState } from 'react';
import { PACK_LIMITS, modules, registerModules, type PackInfo, type PackKind } from '@rpg/shared';
import { api } from './api';
import { ThemePackPanel } from './ThemePackPanel';

const KIND_LABEL: Record<PackKind, string> = { world: '🌍 Világ', lexicon: '📚 Lexikon' };
const COUNT_LABEL: Record<string, string> = {
  maps: 'térkép',
  pins: 'pin',
  races: 'faj',
  classes: 'osztály',
  monsters: 'szörny',
  items: 'tárgy',
  spells: 'varázslat',
};

/** The "📦 Csomagok" tab of the world editor: worlds and lexicons installed from .zip files (data only, never code). */
export function PacksTab({ onChanged }: { onChanged: () => void }) {
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      api
        .packs()
        .then((r) => setPacks(r.packs))
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => void load(), [load]);

  /** After the server's modules changed: the client's copy (presets, worlds) follows. */
  const refresh = async () => {
    registerModules(await api.modules());
    await load();
    onChanged();
  };

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const msg = await fn();
      if (msg) setInfo(msg);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const install = (file: File) =>
    run(async () => {
      const p = await api.installPack(file);
      await refresh();
      return `Telepítve: ${p.name} (${summary(p)}).`;
    });

  const update = (p: PackInfo, file: File) =>
    run(async () => {
      const u = await api.updatePack(p.kind, p.id, file);
      await refresh();
      return `Frissítve: ${u.name} (${summary(u)}).`;
    });

  const remove = (p: PackInfo) => {
    const what =
      p.kind === 'world' ? 'A világ térképei és képei is törlődnek.' : 'A bejegyzései eltűnnek a katalógusból (a pályára már letett tokenek maradnak).';
    if (!confirm(`Eltávolítod a(z) „${p.name}” csomagot? ${what} Ezt nem lehet visszavonni.`)) return;
    void run(async () => {
      await api.deletePack(p.kind, p.id);
      await refresh();
      return `Eltávolítva: ${p.name}.`;
    });
  };

  const repoWorlds = modules.list('world').filter((w) => !packs?.some((p) => p.kind === 'world' && p.id === w.id));

  return (
    <div className="modal-body" style={{ display: 'block', overflow: 'auto', padding: 16 }}>
      <ThemePackPanel />
      <div className="panel" style={{ marginBottom: 12 }}>
        <h3>📦 Csomag telepítése</h3>
        <p className="muted small">
          Egy csomag egy <code>.zip</code> fájl: világ (<code>pack.json</code>, <code>atlas.json</code>, <code>images/</code>) vagy lexikon (
          <code>pack.json</code>, <code>catalog.json</code> szörnyekkel, tárgyakkal, varázslatokkal). Csak adat lehet benne, kód soha; a szerver minden mezőt és
          képet ellenőriz. Legfeljebb {PACK_LIMITS.zipBytes / 1024 / 1024} MB (kicsomagolva {PACK_LIMITS.totalBytes / 1024 / 1024} MB). A formátum a{' '}
          <code>docs/PACKS.md</code>-ben van.
        </p>
        <p className="muted small">
          Csak olyan csomagot telepíts, aminek a képeit és szövegeit használhatod és a játékosaid elé tehetsz; a harmadik fél művei jogvédettek lehetnek.
        </p>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void install(f);
            e.target.value = '';
          }}
        />
        {busy && <p className="muted small">Dolgozom… (nagy csomagnál ez egy kis ideig tart)</p>}
        {info && <p className="small">✅ {info}</p>}
        {error && <p className="error small">{error}</p>}
      </div>

      <div className="panel" style={{ marginBottom: 12 }}>
        <h3>Telepített csomagok</h3>
        {packs === null && <p className="muted small">Betöltés…</p>}
        {packs?.length === 0 && <p className="muted small">Még nincs telepített csomag.</p>}
        <ul className="list">
          {packs?.map((p) => (
            <li key={`${p.kind}:${p.id}`} className="init-row" style={{ flexWrap: 'wrap' }}>
              <span className="grow">
                <b>{p.name}</b>{' '}
                <span className="muted small">
                  {KIND_LABEL[p.kind]} · {p.id}
                  {p.version ? ` · v${p.version}` : ''}
                </span>
                <br />
                <span className="muted small">
                  {summary(p)}
                  {p.author ? ` · ${p.author}` : ''}
                  {p.license ? ` · ${p.license}` : ''}
                  {p.installedBy ? ` · telepítette: ${p.installedBy}` : ''}
                  {p.updatedAt ? ` · frissítve: ${new Date(p.updatedAt).toLocaleDateString('hu-HU')}` : ''}
                </span>
                {p.description && (
                  <span className="small" style={{ display: 'block' }}>
                    {p.description}
                  </span>
                )}
              </span>
              <label className="btn" title="Egy újabb verzió betöltése ugyanezzel a kulccsal: a világ térképei és a kalandok megmaradnak">
                ⬆ Frissítés
                <input
                  type="file"
                  accept=".zip,application/zip"
                  hidden
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void update(p, f);
                  }}
                />
              </label>
              <button disabled={busy} onClick={() => run(() => api.downloadPack(p.kind, p.id))} title="Letöltés .zip fájlként">
                ⬇ Kivitel
              </button>
              <button disabled={busy} className="danger" onClick={() => remove(p)}>
                🗑 Eltávolít
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="panel">
        <h3>Világok kivitele</h3>
        <p className="muted small">
          A repó világai is csomagolhatók (pl. másik szerverre). A képek harmadik fél művei lehetnek: ellenőrizd, mielőtt bárhol megosztod.
        </p>
        <ul className="list">
          {repoWorlds.map((w) => (
            <li key={w.id} className="init-row">
              <span className="grow">
                {w.name} <span className="muted small">{w.id}</span>
              </span>
              <button disabled={busy} onClick={() => run(() => api.downloadPack('world', w.id))}>
                ⬇ Kivitel
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const summary = (p: PackInfo): string =>
  Object.entries(p.counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${COUNT_LABEL[k] ?? k}`)
    .join(', ') || 'üres';
