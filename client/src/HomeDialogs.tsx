// What the home page opens: the form of a new adventure and the menu of the account.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { chooseWorld, modules } from '@rpg/shared';
import { Icon } from './icons';

export interface RulesetInfo {
  id: string;
  name: string;
  description: string;
}

/** A new adventure: its name, the world, and the rulebook when the world does not bring its own. */
export function NewAdventureDialog({
  rulesets,
  busy,
  error,
  onCreate,
  onClose,
}: {
  rulesets: RulesetInfo[];
  busy: boolean;
  error: string;
  onCreate: (name: string, rulesetId: string, worldId: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [wantedRuleset, setRuleset] = useState(''); // used when the world has no books of its own
  const [wantedWorld, setWorld] = useState(''); // '' = the default choice
  const { world, ruleset, composed, rulesets: fitting } = chooseWorld(wantedWorld, wantedRuleset);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal home-dialog"
        role="dialog"
        aria-label="Új kaland"
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onCreate(name, ruleset, world);
        }}
      >
        <div className="modal-head">
          <h2>Új kaland</h2>
          <button type="button" aria-label="Bezár" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="home-dialog-body">
          {error && <p className="error">{error}</p>}
          <label>
            Neve
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Pl. Elwynn erdő" autoFocus />
          </label>
          <label>
            Világ
            <select value={world} onChange={(e) => setWorld(e.target.value)}>
              {modules.list('world').map((w) => (
                <option key={w.id} value={w.id} title={w.description}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          {composed ? (
            <p className="muted small">A világ saját könyvekből áll, szabálykönyvet nem kell választani.</p>
          ) : (
            <>
              <label>
                Szabálykönyv
                <select value={ruleset} onChange={(e) => setRuleset(e.target.value)}>
                  {rulesets
                    .filter((r) => fitting.includes(r.id))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </label>
              <p className="muted small">{rulesets.find((r) => r.id === ruleset)?.description}</p>
            </>
          )}
          <button className="primary" disabled={busy}>
            Kaland létrehozása
          </button>
        </div>
      </form>
    </div>
  );
}

/** The button with the account's name; its menu opens upwards and closes on a click beside it, on Escape, or once something is chosen. */
export function AccountMenu({ username, children }: { username: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="top-menu account-menu" ref={box}>
      <button aria-expanded={open} title={username} onClick={() => setOpen(!open)}>
        <Icon name="menu" /> <span className="ellipsis">{username} fiókja</span>
      </button>
      {open && (
        <div className="top-menu-list" onClick={(e) => (e.target as HTMLElement).closest('button') && setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
