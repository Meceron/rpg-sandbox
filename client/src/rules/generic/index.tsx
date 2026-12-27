// The user interface of every rule system described as data (the generic engine): the sheet, the action panel and the tracks are drawn
// from the system's own description, so a new system needs no panel of its own.
import { useEffect, useRef, useState } from 'react';
import {
  GENERIC_ENGINE,
  cleanSheet,
  getRuleset,
  heldItem,
  readDice,
  sheetNumbers,
  tokenTracks,
  trackMax,
  type RoomView,
  type SystemDef,
  type SystemItem,
  type SystemSheet,
  type SystemTokenExt,
  type TokenView,
} from '@rpg/shared';
import { registerRulesUi, type RulesPanelProps, type SheetProps, type TokenExtraProps } from '..';
import { closeTable, showBubble, throwDiceOnTable } from '../../diceTable';
import { NumInput } from '../../Panels';
import { PortraitEditor } from '../../Portrait';
import { diceOf, thrownFor } from './dice';

const round = (n: number): number => Math.round(n * 100) / 100;

/** The fields, the counted values and the lists of a creature, all from the description. */
export function SheetFields({ def, sheet, onChange }: { def: SystemDef; sheet: SystemSheet; onChange: (s: SystemSheet) => void }) {
  const numbers = sheetNumbers(def, sheet, heldItem(def, sheet));
  const setValue = (id: string, v: number | string) => onChange({ ...sheet, values: { ...sheet.values, [id]: v } });
  const setItems = (list: string, items: SystemItem[]) => onChange({ ...sheet, items: { ...sheet.items, [list]: items } });
  const first = heldItem(def, sheet);
  return (
    <>
      {[...new Set(def.fields.map((f) => f.group))].map((group) => (
        <fieldset key={group} className="sys-group">
          <legend>{group}</legend>
          <div className="sys-grid">
            {def.fields
              .filter((f) => f.group === group)
              .map((f) => (
                <label key={f.id}>
                  {f.name}
                  {f.type === 'text' ? (
                    <input value={sheet.values[f.id]} maxLength={60} onChange={(e) => setValue(f.id, e.target.value)} />
                  ) : (
                    <NumInput
                      value={Number(sheet.values[f.id])}
                      min={f.min}
                      max={f.max}
                      width={72}
                      onCommit={(n) => setValue(f.id, Math.min(f.max, Math.max(f.min, n)))}
                    />
                  )}
                </label>
              ))}
          </div>
        </fieldset>
      ))}
      <fieldset className="sys-group">
        <legend>Számolt értékek{first ? ` (${first.name})` : ''}</legend>
        <div className="sys-stats">
          {def.derived.map((d) => (
            <span key={d.id} className="chip" title={d.formula}>
              {d.name} <b>{round(numbers[d.id])}</b>
            </span>
          ))}
          {def.tracks.map((t) => (
            <span key={t.id} className="chip" title={`${t.name}: ${t.max}`}>
              {t.short} <b>{trackMax(t, numbers)}</b>
            </span>
          ))}
        </div>
      </fieldset>
      {def.lists.map((list) => {
        const items = sheet.items[list.id] ?? [];
        const patch = (id: string, p: Partial<SystemItem>) =>
          setItems(
            list.id,
            items.map((i) => (i.id === id ? ({ ...i, ...p } as SystemItem) : i)),
          );
        return (
          <fieldset key={list.id} className="sys-group">
            <legend>{list.name}</legend>
            {!!items.length && (
              <div className="sys-table">
                <table>
                  <thead>
                    <tr>
                      <th>Név</th>
                      {list.columns.map((c) => (
                        <th key={c.id}>{c.name}</th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.id}>
                        <td>
                          <input aria-label={`${list.name}: név`} value={i.name} maxLength={40} onChange={(e) => patch(i.id, { name: e.target.value })} />
                        </td>
                        {list.columns.map((c) => (
                          <td key={c.id}>
                            {c.type === 'dice' ? (
                              <DiceInput label={`${i.name}: ${c.name}`} value={String(i[c.id])} onCommit={(v) => patch(i.id, { [c.id]: v })} />
                            ) : (
                              <NumInput value={Number(i[c.id])} width={56} onCommit={(n) => patch(i.id, { [c.id]: n })} />
                            )}
                          </td>
                        ))}
                        <td>
                          <button
                            className="btn-mini danger"
                            title={`${i.name} törlése`}
                            onClick={() =>
                              setItems(
                                list.id,
                                items.filter((x) => x.id !== i.id),
                              )
                            }
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <button
              disabled={items.length >= 20}
              onClick={() =>
                setItems(list.id, [
                  ...items,
                  { id: Math.random().toString(36).slice(2, 10), name: 'Új', ...Object.fromEntries(list.columns.map((c) => [c.id, c.default])) } as SystemItem,
                ])
              }
            >
              + Új sor
            </button>
          </fieldset>
        );
      })}
    </>
  );
}

/** Dice typed as text ("1d6+2", "2k10"): taken over when it can be thrown, otherwise the old one comes back. */
function DiceInput({ value, onCommit, label }: { value: string; onCommit: (v: string) => void; label: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      aria-label={label}
      value={text}
      style={{ width: 72 }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (readDice(text) ? text !== value && onCommit(text) : setText(value))}
    />
  );
}

function SystemCharacterSheet({ draft, onChange, onPortrait, actions, purse }: SheetProps) {
  const def = getRuleset(draft.rulesetId).system;
  if (!def)
    return (
      <>
        <p className="error">Ennek a karakternek a szabályrendszere nincs a szerveren.</p>
        {actions && <div className="btn-row sticky">{actions}</div>}
      </>
    );
  return (
    <>
      {onPortrait && <PortraitEditor character={draft} onPortrait={onPortrait} />}
      <label>
        Név
        <input value={draft.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <SheetFields def={def} sheet={cleanSheet(def, draft.ext)} onChange={(s) => onChange({ ext: { ...s } })} />
      <label>
        Jegyzetek
        <textarea rows={4} value={draft.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </label>
      {purse}
      {actions && <div className="btn-row sticky">{actions}</div>}
    </>
  );
}

/** The other tracks of the selected token (the main one is the hp row of the panel); the DM sets them. */
function Tracks({ view, send, token }: TokenExtraProps) {
  const def = getRuleset(view.rulesetId).system;
  if (!def) return null;
  const isDm = view.you.role === 'dm';
  return (
    <div className="sys-tracks">
      {tokenTracks(def, token)
        .filter((s) => !s.track.main && s.max > 0)
        .map(({ track, value, max }) => (
          <div key={track.id} className="hp-row" title={track.name}>
            <span className="muted">{track.short}</span>
            {isDm ? (
              <NumInput
                value={value}
                min={0}
                max={max}
                onCommit={(n) => send({ type: 'rule', action: 'setTrack', payload: { id: token.id, track: track.id, value: n } })}
              />
            ) : (
              <b>{value}</b>
            )}
            <span>/ {max}</span>
            <div className="hpbar grow">
              <span style={{ width: `${(100 * value) / max}%`, background: track.color }} />
            </div>
          </div>
        ))}
    </div>
  );
}

/** The same in the party list, in a line. */
function TrackLine({ view, token }: { view: RoomView; token: TokenView }) {
  const def = getRuleset(view.rulesetId).system;
  if (!def) return null;
  return (
    <div className="small muted">
      {tokenTracks(def, token)
        .filter((s) => !s.track.main && s.max > 0)
        .map((s) => `${s.track.short} ${s.value}/${s.max}`)
        .join(' · ')}
    </div>
  );
}

function ActionPanel({ view, send, token, targeting }: RulesPanelProps) {
  const def = getRuleset(view.rulesetId).system;
  const isDm = view.you.role === 'dm';
  const [actionId, setActionId] = useState('');
  const [itemId, setItemId] = useState('');
  const [mod, setMod] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef<number | null>(null);

  // the result comes back as the notification entry: show it on the dice table
  useEffect(() => {
    if (pending.current === null) return;
    const mine = view.rolls.find((r) => r.id > pending.current! && (isDm ? r.playerId === null : r.playerId === view.you.playerId));
    if (!mine) return;
    pending.current = null;
    showBubble(mine.purpose, mine.text, 8000);
  }, [view.rolls, isDm, view.you.playerId]);

  if (!def || !token || (!isDm && token.ownerId !== view.you.playerId)) return null;
  const ext = (token.ext ?? {}) as SystemTokenExt;
  const sheet = cleanSheet(def, ext.sheet);
  const action = def.actions.find((a) => a.id === actionId) ?? def.actions[0];
  const items = action?.list ? sheet.items[action.list] : [];
  const item = items.find((i) => i.id === itemId) ?? items.find((i) => i.id === ext.held) ?? items[0];
  const numbers = sheetNumbers(def, sheet, item ?? heldItem(def, sheet, ext.held));
  const target = view.battle.tokens.find((t) => t.id === targeting.id && !t.dead && t.id !== token.id) ?? null;
  const targets = view.battle.tokens.filter((t) => !t.dead && t.id !== token.id);
  const block = token.dead ? 'Meghalt.' : token.down ? 'Eszméletlen.' : action?.list && !item ? 'Nincs fegyvere.' : !target ? 'Válassz célpontot.' : '';

  const act = async () => {
    if (!action || !target || block || busy) return;
    setBusy(true);
    try {
      const roll = readDice(action.dice)!;
      const damage = readDice(action.damage?.startsWith('item.') ? item?.[action.damage.slice(5)] : action.damage);
      const { groups } = await throwDiceOnTable(diceOf(roll, damage));
      pending.current = view.rolls.at(-1)?.id ?? 0;
      send({
        type: 'rule',
        action: 'act',
        payload: { action: action.id, attackerId: token.id, targetId: target.id, itemId: item?.id, mod, dice: thrownFor(groups, roll, damage) },
      });
      window.setTimeout(() => {
        // refused (out of range, not their turn): the message tells why, the table closes
        if (pending.current === null) return;
        pending.current = null;
        closeTable();
      }, 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel sys-actions">
      <h3>⚔ Harc</h3>
      <div className="sys-stats">
        {def.derived.map((d) => (
          <span key={d.id} className="chip small" title={d.formula}>
            {d.name} <b>{round(numbers[d.id])}</b>
          </span>
        ))}
      </div>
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
      {!!items.length && (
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
      <div className="btn-row">
        <select aria-label="Célpont" className="grow" value={target?.id ?? ''} onChange={(e) => targeting.setId(e.target.value || null)}>
          <option value="">– célpont –</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className={targeting.picking ? 'primary' : ''} title="Kattints a célpontra a térképen" onClick={() => targeting.setPicking(!targeting.picking)}>
          🎯
        </button>
      </div>
      <label className="inline small" title="Amit a helyzet ad vagy elvesz a dobásból (hátulról, félhomályban ...)">
        Helyzeti módosító <NumInput value={mod} width={56} min={-200} max={200} onCommit={setMod} />
      </label>
      {action && (
        <div className="btn-row">
          <button className="primary" disabled={!!block || busy} title={block || `${action.dice} + ${action.label}`} onClick={() => void act()}>
            {busy ? 'Gurul…' : `⚔ ${action.name}`}
          </button>
          {block && <span className="muted small">{block}</span>}
        </div>
      )}
      {isDm && !token.characterId && <TokenSheet key={token.id} def={def} token={token} sheet={sheet} send={send} />}
    </section>
  );
}

/** The DM's: the numbers of a creature without a character sheet. */
function TokenSheet({ def, token, sheet, send }: { def: SystemDef; token: TokenView; sheet: SystemSheet; send: RulesPanelProps['send'] }) {
  const [draft, setDraft] = useState(sheet);
  return (
    <details className="dm-edit">
      <summary>DM: {token.name} értékei</summary>
      <SheetFields def={def} sheet={draft} onChange={setDraft} />
      <button className="primary" onClick={() => send({ type: 'rule', action: 'setSheet', payload: { id: token.id, sheet: draft } })}>
        Értékek mentése
      </button>
    </details>
  );
}

registerRulesUi({
  engine: GENERIC_ENGINE,
  sidebar: [ActionPanel],
  commands: [{ name: 'Harc', icon: 'sword', plate: 'steel' }],
  tokenExtras: [Tracks],
  TokenEffects: TrackLine,
  CharacterSheet: SystemCharacterSheet,
});
