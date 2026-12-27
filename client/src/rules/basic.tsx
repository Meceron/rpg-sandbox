// The character sheet and wizard of a rule system that has none of its own: a name, notes and the picture. The system's
// own data (character.ext) is edited as JSON, so a new system can be tried before it gets a proper sheet.
import { useState } from 'react';
import { api } from '../api';
import { PortraitEditor } from '../Portrait';
import type { SheetProps, WizardProps } from '.';

export function BasicSheet({ draft, onChange, onPortrait, actions, purse }: SheetProps) {
  const [text, setText] = useState(() => JSON.stringify(draft.ext ?? {}, null, 2));
  const [bad, setBad] = useState(false);
  const edit = (v: string) => {
    setText(v);
    try {
      const parsed = JSON.parse(v || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      setBad(false);
      onChange({ ext: parsed });
    } catch {
      setBad(true);
    }
  };
  return (
    <>
      {onPortrait && <PortraitEditor character={draft} onPortrait={onPortrait} />}
      <label>
        Név
        <input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <label>
        Jegyzetek
        <textarea rows={6} value={draft.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </label>
      <label>
        A rendszer saját adatai (JSON)
        <textarea rows={8} value={text} spellCheck={false} onChange={(e) => edit(e.target.value)} />
      </label>
      {bad && <p className="error small">Ez nem érvényes JSON objektum, a változás még nem mentődik.</p>}
      <p className="muted small">Ennek a szabályrendszernek még nincs saját karakterlapja: a név és a jegyzet mellett az adatai JSON-ban szerkeszthetők.</p>
      {purse}
      {actions && <div className="btn-row sticky">{actions}</div>}
    </>
  );
}

export function BasicWizard({ rulesetId, worldId, onCreated, onCancel }: WizardProps) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      onCreated(await api.createCharacter(rulesetId, { name }, worldId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="form narrow-form">
      <label>
        A karakter neve
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      {error && <p className="error small">{error}</p>}
      <div className="btn-row">
        <button className="primary" disabled={busy || !name.trim()} onClick={() => void create()}>
          Létrehozás
        </button>
        <button onClick={onCancel}>Mégse</button>
      </div>
    </div>
  );
}
