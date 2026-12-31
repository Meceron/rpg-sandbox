// The visual rules editor of one system: its pages at the left, the chosen page in the middle, the trial at the right. The work is kept in
// this browser until it is saved; a save is in force at once at every table that plays the system.
import { useEffect, useMemo, useReducer, useState } from 'react';
import { cleanSheet, registerModules, systemProblems, type RuleSystem, type SavedSystem, type SystemPage } from '@rpg/shared';
import { api } from '../api';
import { Icon } from '../icons';
import { BenchContext } from './FormulaField';
import { PAGES } from './SystemPages';
import { SystemTrial, type Sheets } from './SystemTrial';

interface Draft {
  rev: number;
  module: RuleSystem;
}
const draftKey = (id: string) => `rpg:system-draft:${id}`;

function readDraft(id: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null;
    return d?.module?.system && Array.isArray(d.module.system.fields) && typeof d.rev === 'number' ? d : null;
  } catch {
    return null;
  }
}
export const hasDraft = (id: string): boolean => readDraft(id) !== null;
export const dropDraft = (id: string): void => localStorage.removeItem(draftKey(id));

interface Work {
  past: RuleSystem[];
  now: RuleSystem;
  at: number;
  /** The box the last change was typed in. */
  box: Element | null;
}
type Step = { type: 'change'; to: (m: RuleSystem) => RuleSystem; at: number; box: Element | null } | { type: 'undo' } | { type: 'load'; module: RuleSystem };
/** What is typed into one box without a pause is one step for the undo. */
const TOGETHER_MS = 700;
export function work(w: Work, s: Step): Work {
  if (s.type === 'load') return { past: [], now: s.module, at: 0, box: null };
  if (s.type === 'undo') return w.past.length ? { past: w.past.slice(0, -1), now: w.past[w.past.length - 1], at: 0, box: null } : w;
  const past = s.box && s.box === w.box && s.at - w.at < TOGETHER_MS ? w.past : [...w.past, w.now].slice(-100);
  return { past, now: s.to(w.now), at: s.at, box: s.box };
}

const NO_SHEET = { values: {}, items: {} };

export function SystemEditor({
  saved,
  onSaved,
  onReload,
  onBack,
  onNewWorld,
}: {
  saved: SavedSystem;
  onSaved: (s: SavedSystem) => void;
  /** Throw the draft away and ask the server again. */
  onReload: () => void;
  onBack: () => void;
  onNewWorld: () => void;
}) {
  const { id } = saved.module;
  const [start] = useState<Draft>(() => readDraft(id) ?? { rev: saved.rev, module: saved.module });
  const [{ now: m, past }, step] = useReducer(work, { past: [], now: start.module, at: 0, box: null });
  const [rev, setRev] = useState(start.rev);
  const [page, setPage] = useState<SystemPage>('basics');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dirty = useMemo(() => JSON.stringify(m) !== JSON.stringify(saved.module), [m, saved.module]);
  const problems = useMemo(() => systemProblems(m), [m]);
  // the trial can only run on a description without faults: until it is mended, the last such one
  const [sound, setSound] = useState(saved.module.system);
  if (!problems.length && sound !== m.system) setSound(m.system);
  const [sheets, setSheets] = useState<Sheets>({ attacker: { ...NO_SHEET }, target: { ...NO_SHEET } });

  useEffect(() => {
    try {
      if (dirty) localStorage.setItem(draftKey(id), JSON.stringify({ rev, module: m } satisfies Draft));
      else dropDraft(id);
    } catch {
      // no room in the browser's store: the work is only on the page
    }
  }, [dirty, id, m, rev]);

  const change = (to: (m: RuleSystem) => RuleSystem) => {
    setMessage('');
    const box = document.activeElement?.matches('input, textarea') ? document.activeElement : null;
    step({ type: 'change', to, at: Date.now(), box });
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const done = await api.saveSystem(id, rev, m);
      registerModules(await api.modules());
      setRev(done.rev);
      step({ type: 'load', module: done.module });
      onSaved(done);
      setMessage(done.uses.adventures ? 'Elmentve. A kalandokban már ezek a szabályok élnek.' : 'Elmentve. Új kalandnál a Szabálykönyv listában választhatod.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const drop = () => {
    if (!confirm('Eldobod a mentetlen módosításokat?')) return;
    dropDraft(id);
    onReload();
  };

  const { Page } = PAGES.find((p) => p.id === page)!;
  const bench = useMemo(
    () => ({ def: m.system, attacker: cleanSheet(sound, sheets.attacker), target: cleanSheet(sound, sheets.target) }),
    [m.system, sound, sheets],
  );
  const { adventures } = saved.uses;
  return (
    <div className="sysed">
      <nav className="sysed-nav" aria-label="A szabályrendszer részei">
        <button type="button" onClick={onBack}>
          ← Rendszerek
        </button>
        <h2>{m.name || '…'}</h2>
        {PAGES.map((p) => {
          const n = problems.filter((x) => x.page === p.id).length;
          return (
            <button key={p.id} type="button" aria-pressed={page === p.id} className={`sysed-page ${page === p.id ? 'on' : ''}`} onClick={() => setPage(p.id)}>
              {p.name}
              {n > 0 && (
                <span className="sysed-count" title={`${n} hiba`}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
        <div className="sysed-save">
          {adventures > 0 && <p className="muted small">{adventures} kalandban játsszák: a mentés ott azonnal érvényes.</p>}
          <button type="button" className="primary" disabled={busy || !dirty || problems.length > 0} onClick={() => void save()}>
            <Icon name="save" /> Mentés
          </button>
          <button type="button" disabled={!past.length} onClick={() => step({ type: 'undo' })}>
            ↶ Visszavonás
          </button>
          {dirty && (
            <button type="button" onClick={drop}>
              Módosítások eldobása
            </button>
          )}
          <button
            type="button"
            disabled={dirty}
            title={dirty ? 'Előbb mentsd el a rendszert' : 'Új, üres világ, amit ezzel a rendszerrel játszanak'}
            onClick={onNewWorld}
          >
            <Icon name="map" /> Világ ehhez
          </button>
          {error && (
            <p className="error small" role="alert">
              {error}
            </p>
          )}
          <p className="small" role="status">
            {message || (dirty ? 'Mentetlen módosítások (ebben a böngészőben megmaradnak).' : '')}
          </p>
        </div>
      </nav>
      <BenchContext.Provider value={bench}>
        <main className="sysed-main">
          {problems.length > 0 && (
            <div className="sysed-problems" role="alert">
              <b>Mentés előtt javítsd ki:</b>
              <ul>
                {problems.slice(0, 8).map((p, i) => (
                  <li key={i}>
                    <button type="button" className="btn-link" onClick={() => setPage(p.page)}>
                      {p.text}
                    </button>
                  </li>
                ))}
                {problems.length > 8 && <li className="muted">és még {problems.length - 8}</li>}
              </ul>
            </div>
          )}
          <Page m={m} setModule={(p) => change((x) => ({ ...x, ...p }))} setDef={(p) => change((x) => ({ ...x, system: { ...x.system, ...p } }))} />
        </main>
      </BenchContext.Provider>
      <SystemTrial def={sound} sheets={sheets} onSheets={setSheets} stale={problems.length > 0} />
    </div>
  );
}
