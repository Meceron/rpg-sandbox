import { useState } from 'react';
import { modules, registerModules } from '@rpg/shared';
import { api } from './api';

/** The world editor's "+ Új világ": a name, a description and the rule system it is for (`rules`: the one chosen beforehand). */
export function NewWorldDialog({ rules: wanted, onCreated, onClose }: { rules?: string; onCreated: (worldId: string) => void; onClose: () => void }) {
  const systems = modules.list('rules');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState(wanted ?? (systems.some((r) => r.id === 'dnd5e') ? 'dnd5e' : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const made = await api.createWorld({ name, description, rules: rules ? [rules] : [] });
      registerModules(await api.modules());
      onCreated(made.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-back top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal new-world"
        aria-label="Új világ"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <div className="modal-head">
          <h2>🌍 Új világ</h2>
          <button type="button" onClick={onClose}>
            ✕ Mégse
          </button>
        </div>
        <div className="map-editor">
          <label>
            A világ neve
            <input autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Leírás
            <textarea rows={3} maxLength={600} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label>
            Szabályrendszer
            <select value={rules} onChange={(e) => setRules(e.target.value)}>
              {systems.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
              <option value="">Bármelyik</option>
            </select>
          </label>
          <p className="muted small">Üres atlasszal indul. A könyveit a Könyvek, a térképeit a Térképek fülön adod hozzá; törölni a Csomagok fülön lehet.</p>
          {error && <p className="error">{error}</p>}
          <div className="btn-row">
            <button className="primary" type="submit" disabled={busy || !name.trim()}>
              Létrehozás
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
