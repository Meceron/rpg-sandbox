import { useCallback, useEffect, useRef, useState } from 'react';
import { PACK_LIMITS, modules, registerModules, type PackInfo, type PackKind } from '@rpg/shared';
import { api } from './api';
import { IconPackPanel } from './IconPackPanel';
import { ThemePackPanel } from './ThemePackPanel';

const COUNT_LABEL: Record<string, string> = {
  maps: 'térkép',
  pins: 'pin',
  races: 'faj',
  classes: 'osztály',
  monsters: 'szörny',
  items: 'tárgy',
  spells: 'varázslat',
  backgrounds: 'háttér',
  feats: 'feat',
};

type Section = PackKind | 'theme' | 'icons';
const SECTIONS: [Section, string][] = [
  ['lexicon', '📚 Szabálykönyvek'],
  ['world', '🌍 Világok'],
  ['theme', '🎨 Témák'],
  ['icons', '🖼 Ikonok'],
];
const FILES: Record<PackKind, string> = {
  lexicon: 'pack.json és catalog.json (fajok, osztályok, szörnyek, tárgyak, varázslatok, hátterek, feat-ek)',
  world: 'pack.json, atlas.json és images/ (a térképek)',
};

/** The "📦 Csomagok" tab of the world editor: rulebooks, worlds and theme pictures installed from .zip files (data only, never code). */
export function PacksTab({ onChanged }: { onChanged: () => void }) {
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<Section>('lexicon');
  // the several-file upload: one line a file (installed / updated / refused, with the reason)
  const [results, setResults] = useState<{ file: string; ok: boolean; text: string }[]>([]);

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

  /**
   * One zip or several: they go up one after another (the server installs one at a time); a pack installed before is updated. A refused
   * file does not stop the rest; every file gets its line.
   */
  const installMany = (files: File[]) =>
    run(async () => {
      setResults([]);
      const done: { file: string; ok: boolean; text: string }[] = [];
      let last: PackKind | null = null;
      for (const file of files) {
        try {
          const p = await api.installPack(file, true);
          last = p.kind;
          done.push({
            file: file.name,
            ok: true,
            text: `${p.updated ? 'Frissítve' : 'Telepítve'}: ${p.name}${p.version ? ` v${p.version}` : ''} (${summary(p)})`,
          });
        } catch (e) {
          done.push({ file: file.name, ok: false, text: (e as Error).message });
        }
        setResults([...done]);
      }
      if (last) {
        await refresh();
        setSection(last); // a zip of the other kind was chosen: show it where it landed
      }
      const good = done.filter((d) => d.ok).length;
      if (files.length > 1) return `${good} / ${files.length} csomag rendben.`;
      if (!good) throw new Error(done[0]?.text ?? 'Hiba');
      setResults([]);
      return `${done[0].text}.`;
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
      <div className="btn-row" role="tablist" style={{ marginBottom: 12 }}>
        {SECTIONS.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={section === id}
            className={section === id ? 'primary' : ''}
            onClick={() => {
              setSection(id);
              setResults([]);
              setInfo('');
              setError('');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {section === 'theme' ? (
        <ThemePackPanel />
      ) : section === 'icons' ? (
        <IconPackPanel />
      ) : (
        <>
          <div className="panel" style={{ marginBottom: 12 }}>
            <h3>📦 Csomag telepítése</h3>
            <p className="muted small">
              {section === 'world' ? 'Egy világ-csomag' : 'Egy szabálykönyv-csomag'} egy <code>.zip</code> fájl: {FILES[section]}. Csak adat lehet benne, kód
              soha; a szerver minden mezőt és képet ellenőriz. Legfeljebb {PACK_LIMITS.zipBytes / 1024 / 1024} MB (kicsomagolva{' '}
              {PACK_LIMITS.totalBytes / 1024 / 1024} MB). A formátum a <code>docs/PACKS.md</code>-ben van.
            </p>
            <p className="muted small">
              Csak olyan csomagot telepíts, aminek a képeit és szövegeit használhatod és a játékosaid elé tehetsz; a harmadik fél művei jogvédettek lehetnek.
            </p>
            <input
              ref={input}
              type="file"
              accept=".zip,application/zip"
              multiple
              aria-label="Csomagok (.zip, több is)"
              disabled={busy}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                if (files.length) void installMany(files);
              }}
            />
            <p className="muted small">Több zip is kijelölhető egyszerre; ami már telepítve van, az frissül (a meglévő kalandok és térképek megmaradnak).</p>
            {busy && <p className="muted small">Dolgozom… (nagy csomagnál ez egy kis ideig tart)</p>}
            {info && <p className="small">✅ {info}</p>}
            {error && <p className="error small">{error}</p>}
            {results.length > 0 && (
              <ul className="small pack-results">
                {results.map((r, i) => (
                  <li key={i} className={r.ok ? '' : 'error'}>
                    {r.ok ? '✅' : '❌'} <b>{r.file}</b>: {r.text}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel" style={{ marginBottom: 12 }}>
            <h3>Telepített csomagok</h3>
            {packs === null && <p className="muted small">Betöltés…</p>}
            {packs && !packs.some((p) => p.kind === section) && <p className="muted small">Még nincs telepített csomag.</p>}
            <ul className="list">
              {packs
                ?.filter((p) => p.kind === section)
                .map((p) => (
                  <li key={`${p.kind}:${p.id}`} className="init-row" style={{ flexWrap: 'wrap' }}>
                    <span className="grow">
                      <b>{p.name}</b>{' '}
                      <span className="muted small">
                        {p.id}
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

          {section === 'world' && (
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
          )}
        </>
      )}
    </div>
  );
}

const summary = (p: PackInfo): string =>
  Object.entries(p.counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${COUNT_LABEL[k] ?? k}`)
    .join(', ') || 'üres';
