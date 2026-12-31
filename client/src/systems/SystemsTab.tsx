// The rule systems in the world editor: the ones made here (they can be edited), the ones that came with the program, and a new one.
import { useCallback, useEffect, useState } from 'react';
import { isRuleSystem, modules, registerModules, type RulesModule, type SavedSystem } from '@rpg/shared';
import { api } from '../api';
import { SystemEditor, dropDraft, hasDraft } from './SystemEditor';

const usedIn = ({ adventures, characters, worlds }: SavedSystem['uses']): string =>
  [adventures && `${adventures} kaland`, characters && `${characters} karakter`, worlds.length && `${worlds.length} világ`].filter(Boolean).join(', ');

export function SystemsTab({ onChanged, onNewWorld }: { onChanged: () => void; onNewWorld: (rules: string) => void }) {
  const [systems, setSystems] = useState<SavedSystem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [loads, setLoads] = useState(0); // a draft was thrown away: the editor starts again
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');

  const load = useCallback(
    () =>
      api
        .systems()
        .then(setSystems)
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => void load(), [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      registerModules(await api.modules()); // the forms of adventures, characters and worlds read the same list
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    run(async () => {
      const made = await api.createSystem({ name, description: '', ...(from ? { from } : {}) });
      setName('');
      setSystems((l) => [...(l ?? []), made]);
      setOpen(made.module.id);
    });
  const remove = (s: SavedSystem) => {
    if (!confirm(`Törlöd ezt a szabályrendszert: ${s.module.name}? Ezt nem lehet visszavonni.`)) return;
    void run(async () => {
      await api.deleteSystem(s.module.id);
      dropDraft(s.module.id);
    });
  };

  if (!systems) return <div className="sysed-list">{error ? <p className="error">{error}</p> : <p className="muted">Betöltés…</p>}</div>;
  const chosen = systems.find((s) => s.module.id === open);
  if (chosen)
    return (
      <SystemEditor
        key={`${chosen.module.id}:${loads}`}
        saved={chosen}
        onSaved={(s) => {
          setSystems((l) => l!.map((x) => (x.module.id === s.module.id ? s : x)));
          onChanged();
        }}
        onReload={() => void load().then(() => setLoads((n) => n + 1))}
        onBack={() => {
          setOpen(null);
          void load();
        }}
        onNewWorld={() => onNewWorld(chosen.module.id)}
      />
    );

  const own = new Set(systems.map((s) => s.module.id));
  const shipped = (modules.list('rules') as RulesModule[]).filter((r) => !own.has(r.id));
  const bases = [...systems.map((s) => s.module), ...shipped.filter(isRuleSystem)];
  return (
    <div className="sysed-list">
      <h3>Saját szabályrendszerek</h3>
      <p className="muted small">
        Itt kód nélkül írhatod le egy játék szabályait: mi van a karakterlapon, mi miből számolódik, és mi történik egy támadásnál. A kész rendszert új
        kalandnál és új világnál is választhatod.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!systems.length && <p>Még nincs saját rendszered. Adj nevet az elsőnek lent.</p>}
      <ul className="sysed-systems">
        {systems.map((s) => {
          const used = usedIn(s.uses);
          return (
            <li key={s.module.id}>
              <div className="grow">
                <b>{s.module.name}</b>
                {hasDraft(s.module.id) && <span className="chip warn small">mentetlen módosítások</span>}
                <p className="muted small">
                  {s.module.description || 'Nincs leírása.'} {used ? `Használja: ${used}.` : 'Még senki nem használja.'}
                </p>
              </div>
              <button className="primary" onClick={() => setOpen(s.module.id)}>
                Szerkesztés
              </button>
              <button
                className="danger"
                disabled={busy || !!used}
                title={used ? `Előbb azt kell törölni, ami használja: ${used}` : 'Végleges törlés'}
                aria-label={`${s.module.name} törlése`}
                onClick={() => remove(s)}
              >
                Törlés
              </button>
            </li>
          );
        })}
      </ul>

      <h3>Új rendszer</h3>
      <form
        className="sysed-line"
        aria-label="Új szabályrendszer"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="grow">
          A rendszer neve
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Miből induljon?
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">egyszerű minta (d20, életerő, fegyver)</option>
            {bases.map((r) => (
              <option key={r.id} value={r.id}>
                másolat: {r.name}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" type="submit" disabled={busy || !name.trim()}>
          Létrehozás
        </button>
      </form>

      <h3>A programmal érkezett rendszerek</h3>
      <ul className="sysed-systems">
        {shipped.map((r) => (
          <li key={r.id}>
            <div className="grow">
              <b>{r.name}</b>
              <p className="muted small">
                {isRuleSystem(r) ? 'Itt nem módosítható, de másolatot készíthetsz belőle.' : 'A szabályai programkódban vannak, itt nem szerkeszthetők.'}
              </p>
            </div>
            {isRuleSystem(r) && (
              <button
                onClick={() => {
                  setFrom(r.id);
                  setName(`${r.name} másként`.slice(0, 80));
                }}
              >
                Másolat készítése
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
