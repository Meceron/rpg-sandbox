import { useEffect, useState } from 'react';
import { modules, registerModules, type LexiconKind, type LexiconRef } from '@rpg/shared';
import { api, type WorldBooks } from './api';
import { clearSpellCache } from './Spells';

const KINDS: [LexiconKind, string][] = [
  ['races', 'faj'],
  ['classes', 'osztály'],
  ['monsters', 'szörny'],
  ['items', 'tárgy'],
  ['spells', 'varázslat'],
  ['backgrounds', 'háttér'],
  ['feats', 'feat'],
  ['languages', 'nyelv'],
];

type Book = WorldBooks['lexicons'][number];

/** "9 faj · 12 osztály · 361 varázslat": what the book holds now. */
export const bookContents = (b: Pick<Book, 'counts'>): string =>
  KINDS.filter(([k]) => b.counts[k])
    .map(([k, label]) => `${b.counts[k]} ${label}`)
    .join(' · ') || 'még üres';

/** The list with one entry moved up or down (the order decides which book wins a name two of them have). */
export function moved(list: LexiconRef[], index: number, by: -1 | 1): LexiconRef[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

/** One kind of a chosen book switched off or on; `only` is absent when every kind it holds is taken. */
export function toggledKind(ref: LexiconRef, provides: LexiconKind[], kind: LexiconKind): LexiconRef {
  const now = ref.only ?? provides;
  const next = now.includes(kind) ? now.filter((k) => k !== kind) : [...now, kind];
  if (!next.length) return ref; // a book of which nothing is taken is not a book of the world: untick the book instead
  return provides.every((k) => next.includes(k)) ? { id: ref.id } : { id: ref.id, only: provides.filter((k) => next.includes(k)) };
}

/** Szabályok: which books the chosen world is made of (several, together). */
export function WorldRulesTab({ worldId, onChanged }: { worldId: string; onChanged: () => void }) {
  const [data, setData] = useState<WorldBooks | null>(null);
  const [books, setBooks] = useState<LexiconRef[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const show = (d: WorldBooks) => {
    setData(d);
    setBooks(d.worlds.find((w) => w.id === worldId)?.books ?? []);
    setDirty(false);
  };

  useEffect(() => {
    setData(null);
    setMessage('');
    setError('');
    api
      .worldBooks()
      .then(show)
      .catch((e: Error) => setError(e.message));
  }, [worldId]); // eslint-disable-line react-hooks/exhaustive-deps -- loaded again only for another world

  const world = data?.worlds.find((w) => w.id === worldId);
  if (!data)
    return (
      <div className="modal-body world-rules" style={{ display: 'block', overflow: 'auto', padding: 16 }}>
        {error ? <p className="error">{error}</p> : <p className="muted">Betöltés…</p>}
      </div>
    );
  if (!world) return <p className="muted">Ez a világ már nincs a szerveren.</p>;

  // saved at once, and without touching an unsaved book list
  const setSubclasses = async (allowed: boolean) => {
    setBusy(true);
    setError('');
    try {
      setData(await api.saveWorldSubclasses(worldId, allowed));
      setMessage(allowed ? 'Az alosztályok engedélyezve ebben a világban.' : 'Az alosztályok kikapcsolva ebben a világban.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // a world only for systems described as data has nothing to do with the subclasses of D&D
  const subclassed = !world.rules.length || world.rules.some((r) => !modules.get('rules', r)?.system);
  const byId = new Map(data.lexicons.map((l) => [l.id, l]));
  // only the books written for a rule system this world can be played with
  const fits = (l: Book) => !world.rules.length || !l.rules.length || l.rules.some((r) => world.rules.includes(r));
  const others = data.lexicons.filter((l) => fits(l) && !books.some((b) => b.id === l.id));
  const change = (next: LexiconRef[]) => {
    setBooks(next);
    setDirty(true);
    setMessage('');
  };

  const save = async (next: LexiconRef[]) => {
    setBusy(true);
    setError('');
    try {
      const d = await api.saveWorldBooks(worldId, next);
      registerModules(await api.modules()); // the character and adventure forms read the same registry
      clearSpellCache();
      show(d);
      setMessage(next.length ? 'Elmentve: a világ asztalai és új karakterei ezekből a könyvekből játszanak.' : 'A világ visszaállt az alaphelyzetbe.');
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-body world-rules" style={{ display: 'block', overflow: 'auto', padding: 16 }}>
      <h3>{world.name}: szabálykönyvek</h3>
      <p className="muted small">
        Pipáld be, mely könyvekből álljon össze ez a világ. A világ asztalai és karakterei <b>pontosan ezeket</b> látják (a szabálykönyv-választó saját listája
        helyett). Ha két könyvben azonos nevű bejegyzés van (pl. mindkét PHB-ben a Fireball), a <b>listában lejjebb álló</b> könyvé marad. Üres lista: a világ
        úgy játszik, mint eddig.
      </p>

      {subclassed && (
        <>
          <h4>Beállítások</h4>
          <label className="inline">
            <input type="checkbox" checked={world.subclasses} disabled={busy} onChange={(e) => void setSubclasses(e.target.checked)} /> Alosztályok engedélyezve
          </label>
          <p className="muted small">Kikapcsolva a lap és a szintlépés nem kínál alosztályt, és a képességeik sem számítanak. A korábbi választás megmarad.</p>
        </>
      )}

      <h4>A világ könyvei ({books.length})</h4>
      {!books.length && <p className="muted small">Nincs saját lista: a szabálykönyv és a telepített csomagok adják a tartalmat.</p>}
      <ul className="list">
        {books.map((ref, i) => {
          const b = byId.get(ref.id);
          return (
            <li key={ref.id}>
              <label className="inline">
                <input type="checkbox" checked onChange={() => change(books.filter((x) => x.id !== ref.id))} /> <b>{b?.name ?? ref.id}</b>{' '}
                <span className="muted small">{b ? `${b.source} · ${bookContents(b)}` : 'nincs telepítve'}</span>
              </label>
              <span className="btn-row">
                <button className="btn-mini" title="Feljebb (a lejjebb álló nyer)" disabled={i === 0} onClick={() => change(moved(books, i, -1))}>
                  ↑
                </button>
                <button className="btn-mini" title="Lejjebb (a lejjebb álló nyer)" disabled={i === books.length - 1} onClick={() => change(moved(books, i, 1))}>
                  ↓
                </button>
              </span>
              {b && b.provides.length > 1 && (
                <span className="btn-row small">
                  {KINDS.filter(([k]) => b.provides.includes(k)).map(([k, label]) => (
                    <label key={k} className="inline">
                      <input
                        type="checkbox"
                        checked={!ref.only || ref.only.includes(k)}
                        onChange={() => change(books.map((x) => (x.id === ref.id ? toggledKind(x, b.provides, k) : x)))}
                      />{' '}
                      {label}
                    </label>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <h4>További könyvek</h4>
      {!others.length && <p className="muted small">Nincs több ehhez a világhoz illő könyv. Csomagot a Csomagok fülön telepíthetsz.</p>}
      <ul className="list">
        {others.map((b) => (
          <li key={b.id}>
            <label className="inline">
              <input type="checkbox" checked={false} onChange={() => change([...books, { id: b.id }])} /> {b.name}{' '}
              <span className="muted small">
                {b.source} · {bookContents(b)}
              </span>
            </label>
          </li>
        ))}
      </ul>

      {error && <p className="error">{error}</p>}
      {message && <p className="notice">{message}</p>}
      <div className="btn-row">
        <button className="primary" disabled={busy || !dirty} onClick={() => void save(books)}>
          Mentés
        </button>
        <button disabled={busy || !world.custom} onClick={() => void save([])} title="A saját lista törlése: a világ úgy játszik, mint eddig">
          Alaphelyzet
        </button>
      </div>
    </div>
  );
}
