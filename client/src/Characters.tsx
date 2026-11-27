import { useEffect, useMemo, useState } from 'react';
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  type Ability,
  type Catalog,
  type Character,
  type ClientMsg,
  type EquipmentItem,
  type ItemDef,
  type RoomView,
  deriveStats,
  emptyCharacter,
  fmtMod,
  levelForXp,
} from '@rpg/shared';
import { api } from './api';
import { ItemDetail, ItemPickerModal } from './Items';

type Send = (m: ClientMsg) => void;

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

function Num({ value, onChange, min, max, width = 56 }: { value: number; onChange: (n: number) => void; min?: number; max?: number; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n)) onChange(Math.round(n));
    else setText(String(value));
  };
  return (
    <input
      className="num"
      style={{ width }}
      type="number"
      value={text}
      min={min}
      max={max}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function CharactersModal({ view, send, items, onClose }: { view: RoomView; send: Send; items: ItemDef[] | null; onClose: () => void }) {
  const isDm = view.you.role === 'dm';
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selected, setSelected] = useState<string | null>(null); // character id, '' = new draft
  const [draft, setDraft] = useState<Character | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState<string | null>(null);

  useEffect(() => {
    api.catalog().then(setCatalog).catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [] }));
  }, []);

  // Open the first sheet by default.
  useEffect(() => {
    if (selected === null && view.characters.length) pick(view.characters[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.characters.length]);

  // Pull in server-side changes (e.g. DM edits) while the player has no unsaved edits.
  useEffect(() => {
    if (!dirty && selected) {
      const c = view.characters.find((x) => x.id === selected);
      if (c) setDraft(structuredClone(c));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.characters]);

  const pick = (id: string) => {
    const c = view.characters.find((x) => x.id === id);
    if (!c) return;
    setSelected(id);
    setDraft(structuredClone(c));
    setDirty(false);
  };

  const newDraft = () => {
    setSelected('');
    setDraft(emptyCharacter('', isDm ? null : view.you.playerId));
    setDirty(true);
  };

  const patch = (p: Partial<Character>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setDirty(true);
  };

  const d = useMemo(() => (draft && catalog ? deriveStats(draft, catalog) : null), [draft, catalog]);
  const tokenOf = (id: string) => view.battle.tokens.find((t) => t.characterId === id);

  const save = () => {
    if (!draft) return;
    send({ type: 'saveCharacter', character: draft.id ? draft : { ...draft, id: undefined } });
    setDirty(false);
    if (!draft.id) setSelected(null); // the new sheet shows up in the list, the effect above opens it
  };

  const spawn = () => {
    if (!draft?.id) return;
    send({ type: 'saveCharacter', character: draft });
    send({ type: 'spawnCharacter', id: draft.id });
    setDirty(false);
  };

  const setEquip = (id: string, p: Partial<EquipmentItem>) =>
    patch({ equipment: draft!.equipment.map((e) => (e.id === id ? { ...e, ...p } : e)) });

  const toggle = (list: 'skillProf' | 'expertise', id: string) => {
    const cur = draft![list];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (list === 'skillProf') patch({ skillProf: next, expertise: draft!.expertise.filter((e) => next.includes(e)) });
    else patch({ expertise: next });
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>📜 Karakterlapok</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <button className="primary" onClick={newDraft}>
              + Új karakter
            </button>
            {view.characters.map((c) => {
              const race = catalog?.races.find((r) => r.id === c.raceId)?.name;
              const cls = catalog?.classes.find((k) => k.id === c.classId)?.name;
              return (
                <button key={c.id} className={`char-item ${selected === c.id ? 'sel' : ''}`} onClick={() => pick(c.id)}>
                  <b>{c.name}</b>
                  <span className="muted small">
                    {[race, cls].filter(Boolean).join(' ') || 'nincs faj/osztály'} · {c.level}. szint
                    {tokenOf(c.id) ? ' · 🎯' : ''}
                    {isDm && c.ownerId ? ` · ${view.players.find((p) => p.id === c.ownerId)?.name ?? ''}` : ''}
                  </span>
                </button>
              );
            })}
            {!view.characters.length && <p className="muted small">Még nincs karakter.</p>}
          </nav>

          {!draft || !catalog || !d ? (
            <div className="char-editor muted">Válassz egy karaktert, vagy hozz létre újat.</div>
          ) : (
            <div className="char-editor">
              <div className="grid-head">
                <label>
                  Név
                  <input value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
                </label>
                <label>
                  Faj
                  <select value={draft.raceId} onChange={(e) => patch({ raceId: e.target.value })}>
                    <option value="">–</option>
                    {catalog.races.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                        {r.source !== 'builtin' ? ` (${r.source})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Osztály
                  <select value={draft.classId} onChange={(e) => patch({ classId: e.target.value })}>
                    <option value="">–</option>
                    {catalog.classes.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.name}
                        {k.source !== 'builtin' ? ` (${k.source})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Szint
                  <span className="row">
                    <Num width={48} value={draft.level} min={1} max={20} onChange={(n) => patch({ level: n })} />
                    <button title="Szintlépés" onClick={() => patch({ level: Math.min(20, draft.level + 1) })}>
                      +1
                    </button>
                  </span>
                </label>
                <label>
                  XP
                  <span className="row">
                    <Num width={80} value={draft.xp} min={0} onChange={(n) => patch({ xp: n })} />
                    {levelForXp(draft.xp) !== draft.level && (
                      <button title="Szint beállítása az XP alapján" onClick={() => patch({ level: levelForXp(draft.xp) })}>
                        → {levelForXp(draft.xp)}. szint
                      </button>
                    )}
                  </span>
                </label>
                {isDm && (
                  <label>
                    Játékos
                    <select value={draft.ownerId ?? ''} onChange={(e) => patch({ ownerId: e.target.value || null })}>
                      <option value="">– senki –</option>
                      {view.players.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <h4>Képességek</h4>
              <div className="abilities">
                {ABILITIES.map((a: Ability) => (
                  <div key={a} className="ability">
                    <span className="muted small">{ABILITY_NAMES[a]}</span>
                    <b className="big">{fmtMod(d.mods[a])}</b>
                    <Num width={52} value={draft.abilities[a]} min={1} max={30} onChange={(n) => patch({ abilities: { ...draft.abilities, [a]: n } })} />
                    <span className="muted small">
                      {d.scores[a]}
                      {d.scores[a] !== draft.abilities[a] ? ` (faj ${fmtMod(d.scores[a] - draft.abilities[a])})` : ''}
                    </span>
                    <span className={`small ${d.saves[a].prof ? 'gold' : 'muted'}`}>
                      Mentő {fmtMod(d.saves[a].total)}
                      {d.saves[a].prof ? ' ●' : ''}
                    </span>
                  </div>
                ))}
              </div>
              <div className="btn-row">
                <button
                  onClick={() => {
                    const abilities = { ...draft.abilities };
                    ABILITIES.forEach((a, i) => (abilities[a] = STANDARD_ARRAY[i]));
                    patch({ abilities });
                  }}
                >
                  Standard tömb (15 14 13 12 10 8)
                </button>
                <span className="muted small">sorrend: Erő, Ügy, Áll, Int, Böl, Kar</span>
              </div>

              <h4>Harci értékek</h4>
              <div className="stats">
                <div className="stat">
                  <span className="muted small">Max HP</span>
                  <b className="big">{d.maxHp}</b>
                  <span className="row small">
                    bónusz <Num width={44} value={draft.hpBonus} onChange={(n) => patch({ hpBonus: n })} />
                  </span>
                </div>
                <div className="stat">
                  <span className="muted small">AC</span>
                  <b className="big">{d.ac}</b>
                  <span className="row small">
                    bónusz <Num width={44} value={draft.acBonus} onChange={(n) => patch({ acBonus: n })} />
                  </span>
                </div>
                <div className="stat">
                  <span className="muted small">Sebesség</span>
                  <b className="big">{d.speed}</b>
                  <span className="row small">
                    bónusz <Num width={44} value={draft.speedBonus} onChange={(n) => patch({ speedBonus: n })} />
                  </span>
                </div>
                <div className="stat">
                  <span className="muted small">Kezdeményezés</span>
                  <b className="big">{fmtMod(d.initiative)}</b>
                </div>
                <div className="stat">
                  <span className="muted small">Jártasság</span>
                  <b className="big">{fmtMod(d.proficiency)}</b>
                </div>
                <div className="stat">
                  <span className="muted small">Passzív észlelés</span>
                  <b className="big">{d.passivePerception}</b>
                </div>
                {d.spellSaveDc !== undefined && (
                  <div className="stat">
                    <span className="muted small">Varázs DC / támadás</span>
                    <b className="big">
                      {d.spellSaveDc} / {fmtMod(d.spellAttack!)}
                    </b>
                  </div>
                )}
              </div>

              <h4>
                Képzettségek{' '}
                {d.cls && (
                  <span className="muted small">
                    ({d.cls.name}: válassz {d.cls.skillCount}-et{d.cls.skillOptions.length ? ' a kiemeltek közül' : ''}; kiválasztva: {draft.skillProf.length})
                  </span>
                )}
              </h4>
              <div className="skills">
                {d.skills.map((s) => (
                  <div key={s.id} className={`skill ${s.prof ? 'on' : ''} ${d.cls?.skillOptions.includes(s.id) ? 'hint' : ''}`}>
                    <input type="checkbox" checked={s.prof} onChange={() => toggle('skillProf', s.id)} title="Jártas" />
                    <input type="checkbox" checked={s.expert} disabled={!s.prof} onChange={() => toggle('expertise', s.id)} title="Szakértő" />
                    <span className="grow">{s.name}</span>
                    <span className="muted small">{ABILITY_NAMES[s.ability].slice(0, 3)}</span>
                    <b className="skill-total">{fmtMod(s.total)}</b>
                  </div>
                ))}
              </div>
              <p className="muted small">Bal pipa: jártas, jobb pipa: szakértő (dupla jártasság). A halványan keretezettek az osztály lehetséges választásai.</p>

              <h4>Felszerelés</h4>
              <div className="equip">
                {draft.equipment.map((e) => (
                  <div key={e.id} className="equip-row">
                    <input className="grow" value={e.name} onChange={(ev) => setEquip(e.id, { name: ev.target.value })} />
                    <Num width={44} value={e.qty} min={0} onChange={(n) => setEquip(e.id, { qty: n })} />
                    <select value={e.kind} onChange={(ev) => setEquip(e.id, { kind: ev.target.value as EquipmentItem['kind'], ac: ev.target.value === 'shield' ? 2 : ev.target.value === 'armor' ? 11 : 0 })}>
                      <option value="item">Tárgy</option>
                      <option value="armor">Páncél</option>
                      <option value="shield">Pajzs</option>
                    </select>
                    {e.kind !== 'item' && (
                      <>
                        <span className="muted small">{e.kind === 'armor' ? 'AC' : '+AC'}</span>
                        <Num width={44} value={e.ac} min={0} onChange={(n) => setEquip(e.id, { ac: n })} />
                      </>
                    )}
                    {e.kind === 'armor' && (
                      <select value={e.dexCap === null ? '' : String(e.dexCap)} onChange={(ev) => setEquip(e.id, { dexCap: ev.target.value === '' ? null : Number(ev.target.value) })} title="Ügyesség korlát">
                        <option value="">Ügy: korlátlan</option>
                        <option value="2">Ügy: max +2</option>
                        <option value="0">Ügy: nincs</option>
                      </select>
                    )}
                    {e.kind !== 'item' && (
                      <label className="inline">
                        <input type="checkbox" checked={e.equipped} onChange={(ev) => setEquip(e.id, { equipped: ev.target.checked })} /> viselve
                      </label>
                    )}
                    {e.itemId && items?.some((i) => i.id === e.itemId) && (
                      <button className="info-btn" title="Részletek" onClick={() => setDetailOpen(detailOpen === e.id ? null : e.id)}>
                        ⓘ
                      </button>
                    )}
                    <button className="danger" onClick={() => patch({ equipment: draft.equipment.filter((x) => x.id !== e.id) })}>
                      ✕
                    </button>
                    {detailOpen === e.id && e.itemId && items?.find((i) => i.id === e.itemId) && (
                      <div className="equip-detail">
                        <ItemDetail item={items.find((i) => i.id === e.itemId)!} />
                      </div>
                    )}
                  </div>
                ))}
                <button
                  onClick={() =>
                    patch({
                      equipment: [...draft.equipment, { id: Math.random().toString(36).slice(2, 8), name: 'Új tárgy', qty: 1, kind: 'item', equipped: false, ac: 0, dexCap: null }],
                    })
                  }
                >
                  + Tárgy
                </button>
                <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
              </div>

              <h4>Képességek, tulajdonságok</h4>
              {d.features.length ? (
                <ul className="features">
                  {d.features.map((f, i) => (
                    <li key={i}>
                      <b>{f.name}</b> <span className="muted small">{f.source}{f.level ? ` · ${f.level}. szint` : ''}</span>
                      {f.text && <div className="small">{f.text}</div>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">Válassz fajt és osztályt, és itt megjelennek a tulajdonságaik.</p>
              )}

              <h4>Jegyzetek</h4>
              <textarea rows={4} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Előtörténet, célok, kapcsolatok…" />

              <div className="btn-row sticky">
                <button className="primary" disabled={!dirty} onClick={save}>
                  {draft.id ? (dirty ? 'Mentés' : 'Mentve ✔') : 'Létrehozás'}
                </button>
                {draft.id && (
                  <button onClick={spawn}>{tokenOf(draft.id) ? '🎯 Token frissítése' : '🎯 Token a pályára'}</button>
                )}
                {draft.id && (
                  <button className="danger" onClick={() => confirm(`Törlöd: ${draft.name}?`) && (send({ type: 'deleteCharacter', id: draft.id }), setSelected(null), setDraft(null))}>
                    Törlés
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {pickerOpen && draft && (
        <ItemPickerModal
          items={items}
          title="Tárgy a felszerelésbe"
          onClose={() => setPickerOpen(false)}
          onPick={(i) =>
            patch({
              equipment: [...draft.equipment, { id: Math.random().toString(36).slice(2, 8), name: i.name, qty: 1, kind: i.kind, equipped: false, ac: i.ac ?? 0, dexCap: i.dexCap, itemId: i.id }],
            })
          }
        />
      )}
    </div>
  );
}
