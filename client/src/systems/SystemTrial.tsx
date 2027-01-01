// The trial beside the rules editor: the sheet as the players will see it, two creatures made with it, and how an action goes between them.
import { useState } from 'react';
import { cleanSheet, tryAction, type SystemDef, type SystemSheet } from '@rpg/shared';
import { NumInput } from '../Panels';
import { SheetFields } from '../rules/generic';

const percent = (n: number) => `${n > 0 && n < 0.01 ? '<1' : Math.round(n * 100)}%`;
const decimal = (n: number) => (Math.round(n * 10) / 10).toLocaleString('hu');

export interface Sheets {
  attacker: SystemSheet;
  target: SystemSheet;
}

export function SystemTrial({ def, sheets, onSheets, stale }: { def: SystemDef; sheets: Sheets; onSheets: (s: Sheets) => void; stale: boolean }) {
  const [who, setWho] = useState<keyof Sheets>('attacker');
  const [actionId, setActionId] = useState('');
  const [itemId, setItemId] = useState('');
  const [mod, setMod] = useState(0);
  const attacker = cleanSheet(def, sheets.attacker);
  const target = cleanSheet(def, sheets.target);
  const action = def.actions.find((a) => a.id === actionId) ?? def.actions[0];
  const items = action?.list ? attacker.items[action.list] : [];
  const item = items.find((i) => i.id === itemId) ?? items[0];
  const missing = !!action?.list && !item;
  const held = Object.values(target.items).flat()[0];
  const result = action && !missing ? tryAction(def, action, { sheet: attacker, item }, { sheet: target, item: held }, mod) : null;
  return (
    <aside className="sysed-trial" aria-label="Próba">
      <h3>Próba</h3>
      <p className="muted small">
        {stale ? 'Az utolsó hibátlan változatot mutatja, amíg a hibákat ki nem javítod.' : 'Két lény ezekkel a szabályokkal. Ami itt van, nem mentődik.'}
      </p>
      {action ? (
        <>
          <div className="sysed-line">
            {def.actions.length > 1 && (
              <label>
                Akció
                <select value={action.id} onChange={(e) => setActionId(e.target.value)}>
                  {def.actions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {items.length > 1 && (
              <label>
                Mivel
                <select value={item?.id} onChange={(e) => setItemId(e.target.value)}>
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Helyzeti módosító
              <NumInput value={mod} min={-200} max={200} width={70} onCommit={setMod} />
            </label>
          </div>
          {missing && <p className="muted small">A támadónak nincs semmije ebből a listából: {def.lists.find((l) => l.id === action.list)?.name}.</p>}
          {result && (
            <>
              <h4>{action.name}: milyen gyakran mi történik?</h4>
              <ul className="trial-shares">
                {result.shares.map((s, i) => (
                  <li key={i}>
                    <span>{s.name}</span>
                    <span className="trial-bar">
                      <span className={s.hit ? 'hit' : ''} style={{ width: `${s.share * 100}%` }} />
                    </span>
                    <b>{percent(s.share)}</b>
                  </li>
                ))}
              </ul>
              <p className="small">
                Egy próbálkozás átlagos vesztesége:{' '}
                <b>{result.losses.map((l) => `${decimal(l.amount)} ${def.tracks.find((t) => t.id === l.track)?.short ?? ''}`).join(', ') || 'semmi'}</b>
              </p>
            </>
          )}
        </>
      ) : (
        <p className="muted small">Még nincs akció, amit ki lehetne próbálni.</p>
      )}
      <div className="btn-row sub-tabs" role="tablist" aria-label="Kinek a lapja">
        {(
          [
            ['attacker', 'Támadó lapja'],
            ['target', 'Célpont lapja'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={who === id} className={who === id ? 'primary' : ''} onClick={() => setWho(id)}>
            {label}
          </button>
        ))}
      </div>
      <SheetFields def={def} sheet={who === 'attacker' ? attacker : target} onChange={(s) => onSheets({ ...sheets, [who]: s })} />
    </aside>
  );
}
