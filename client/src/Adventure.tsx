import { useEffect, useState } from 'react';
import {
  type Adventure,
  type ClientMsg,
  type ItemDef,
  type LootItem,
  type MonsterDef,
  type RoomView,
  type Scene,
  emptyScene,
} from '@rpg/shared';
import { NumInput } from './Panels';
import { ItemDetail, ItemPickerModal } from './Items';

type Send = (m: ClientMsg) => void;
const rid = () => Math.random().toString(36).slice(2, 8);

// ---------- journal (everybody) ----------

export function JournalPanel({ view, send }: { view: RoomView; send: Send }) {
  const isDm = view.you.role === 'dm';
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const entries = [...view.journal].reverse();
  if (!entries.length && !isDm) return null;
  return (
    <section className="panel">
      <h3>📜 Útinapló</h3>
      {!entries.length && <p className="muted small">Még nincs bejegyzés. Amit megosztasz a játékosokkal, itt jelenik meg.</p>}
      <div className="journal">
        {entries.map((e) => (
          <article key={e.id} className="journal-entry">
            <header>
              <b>{e.title}</b>
              {isDm && (
                <button className="danger btn-mini" title="Törlés" onClick={() => send({ type: 'deleteJournal', id: e.id })}>
                  ✕
                </button>
              )}
            </header>
            <p>{e.text}</p>
          </article>
        ))}
      </div>
      {isDm && (
        <details className="dm-edit">
          <summary>Új bejegyzés (kézbesítés a játékosoknak)</summary>
          <div className="form">
            <input placeholder="Cím" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea rows={3} placeholder="Szöveg…" value={text} onChange={(e) => setText(e.target.value)} className="area" />
            <button
              className="primary"
              disabled={!title.trim() && !text.trim()}
              onClick={() => {
                send({ type: 'shareJournal', title, text });
                setTitle('');
                setText('');
              }}
            >
              Megosztás
            </button>
          </div>
        </details>
      )}
    </section>
  );
}

// ---------- adventure editor (DM) ----------

export function AdventureModal({ view, send, monsters, items, onClose }: { view: RoomView; send: Send; monsters: MonsterDef[] | null; items: ItemDef[] | null; onClose: () => void }) {
  const server = view.adventure!;
  const [draft, setDraft] = useState<Adventure>(() => structuredClone(server));
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<string>('backstory'); // 'backstory' | scene id
  const [awardTo, setAwardTo] = useState<Record<string, string>>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState<string | null>(null);

  // Pull in server-side changes (hint revealed, loot awarded) while there are no unsaved edits.
  useEffect(() => {
    if (!dirty) setDraft(structuredClone(server));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server]);

  const edit = (fn: (a: Adventure) => void) => {
    setDraft((d) => {
      const next = structuredClone(d);
      fn(next);
      return next;
    });
    setDirty(true);
  };
  const editScene = (id: string, fn: (s: Scene) => void) => edit((a) => fn(a.scenes.find((s) => s.id === id)!));

  const save = () => {
    send({ type: 'saveAdventure', adventure: draft });
    setDirty(false);
  };

  const scene = draft.scenes.find((s) => s.id === sel) ?? null;
  const needSave = dirty ? 'Előbb mentsd a változásokat' : undefined;
  const sortedMonsters = [...(monsters ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const chars = view.characters;

  const addScene = () => {
    const id = rid();
    edit((a) => a.scenes.push(emptyScene(id)));
    setSel(id);
  };
  const moveScene = (id: string, dir: -1 | 1) =>
    edit((a) => {
      const i = a.scenes.findIndex((s) => s.id === id);
      const j = i + dir;
      if (j < 0 || j >= a.scenes.length) return;
      [a.scenes[i], a.scenes[j]] = [a.scenes[j], a.scenes[i]];
    });
  const removeScene = (id: string) => {
    if (!confirm('Törlöd ezt a jelenetet?')) return;
    edit((a) => {
      a.scenes = a.scenes.filter((s) => s.id !== id);
      if (a.currentSceneId === id) a.currentSceneId = null;
    });
    setSel('backstory');
  };

  const lootRow = (s: Scene, l: LootItem) => {
    const owner = chars.find((c) => c.id === l.awardedTo);
    const upd = (p: Partial<LootItem>) => editScene(s.id, (x) => Object.assign(x.loot.find((y) => y.id === l.id)!, p));
    return (
      <div key={l.id} className="equip-row">
        <input className="grow" value={l.name} onChange={(e) => upd({ name: e.target.value })} disabled={!!l.awardedTo} />
        <NumInput width={44} value={l.qty} min={1} onCommit={(n) => upd({ qty: Math.max(1, n) })} />
        <select value={l.kind} disabled={!!l.awardedTo} onChange={(e) => upd({ kind: e.target.value as LootItem['kind'], ac: e.target.value === 'shield' ? 2 : e.target.value === 'armor' ? 11 : 0 })}>
          <option value="item">Tárgy</option>
          <option value="armor">Páncél</option>
          <option value="shield">Pajzs</option>
        </select>
        {l.kind !== 'item' && (
          <>
            <span className="muted small">{l.kind === 'armor' ? 'AC' : '+AC'}</span>
            <NumInput width={44} value={l.ac} min={0} onCommit={(n) => upd({ ac: n })} />
          </>
        )}
        {l.kind === 'armor' && (
          <select value={l.dexCap === null ? '' : String(l.dexCap)} onChange={(e) => upd({ dexCap: e.target.value === '' ? null : Number(e.target.value) })}>
            <option value="">Ügy: korlátlan</option>
            <option value="2">Ügy: max +2</option>
            <option value="0">Ügy: nincs</option>
          </select>
        )}
        <input className="note" placeholder="megjegyzés" value={l.note} onChange={(e) => upd({ note: e.target.value })} />
        {l.awardedTo ? (
          <span className="chip on">→ {owner?.name ?? 'karakter'}</span>
        ) : (
          <>
            <select value={awardTo[l.id] ?? ''} onChange={(e) => setAwardTo((m) => ({ ...m, [l.id]: e.target.value }))}>
              <option value="">kinek?</option>
              {chars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              disabled={dirty || !awardTo[l.id]}
              title={needSave ?? 'Odaadás a karakternek'}
              onClick={() => send({ type: 'awardLoot', sceneId: s.id, lootId: l.id, characterId: awardTo[l.id] })}
            >
              💰 Odaadom
            </button>
          </>
        )}
        {l.itemId && items?.some((i) => i.id === l.itemId) && (
          <button className="info-btn" title="Részletek" onClick={() => setDetailOpen(detailOpen === l.id ? null : l.id)}>
            ⓘ
          </button>
        )}
        <button className="danger" onClick={() => editScene(s.id, (x) => (x.loot = x.loot.filter((y) => y.id !== l.id)))}>
          ✕
        </button>
        {detailOpen === l.id && l.itemId && items?.find((i) => i.id === l.itemId) && (
          <div className="equip-detail">
            <ItemDetail item={items.find((i) => i.id === l.itemId)!} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>📖 Kaland{draft.title ? `: ${draft.title}` : ''}</h2>
          <span className="row">
            <button className="primary" disabled={!dirty} onClick={save}>
              {dirty ? 'Mentés' : 'Mentve ✔'}
            </button>
            <button onClick={onClose}>✕ Bezár</button>
          </span>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            <button className={`char-item ${sel === 'backstory' ? 'sel' : ''}`} onClick={() => setSel('backstory')}>
              <b>Előtörténet</b>
              <span className="muted small">cím, háttér</span>
            </button>
            {draft.scenes.map((s, i) => (
              <button key={s.id} className={`char-item ${sel === s.id ? 'sel' : ''} ${s.done ? 'done' : ''}`} onClick={() => setSel(s.id)}>
                <b>
                  {draft.currentSceneId === s.id ? '▶ ' : ''}
                  {i + 1}. {s.title}
                </b>
                <span className="muted small">
                  {s.done ? '✔ kész · ' : ''}
                  {s.hints.length} nyom · {s.encounters.length} ellenfél · {s.loot.length} loot
                </span>
              </button>
            ))}
            <button className="primary" onClick={addScene}>
              + Új jelenet
            </button>
          </nav>

          <div className="char-editor">
            {sel === 'backstory' || !scene ? (
              <>
                <label>
                  A kaland címe
                  <input value={draft.title} onChange={(e) => edit((a) => (a.title = e.target.value))} />
                </label>
                <h4>Előtörténet</h4>
                <textarea className="area" rows={14} value={draft.backstory} onChange={(e) => edit((a) => (a.backstory = e.target.value))} placeholder="A világ, a háttér, ami a játékosok előtt még titok…" />
                <div className="btn-row">
                  <button
                    disabled={dirty || !draft.backstory.trim()}
                    title={needSave ?? 'Bekerül az útinaplóba'}
                    onClick={() => send({ type: 'shareJournal', title: draft.title ? `${draft.title} – előtörténet` : 'Előtörténet', text: draft.backstory })}
                  >
                    📜 Megosztás a játékosokkal
                  </button>
                  <span className="muted small">Csak a megosztott szöveg kerül a játékosok elé.</span>
                </div>
              </>
            ) : (
              <>
                <div className="grid-head">
                  <label>
                    Jelenet címe
                    <input value={scene.title} onChange={(e) => editScene(scene.id, (s) => (s.title = e.target.value))} />
                  </label>
                  <label className="inline">
                    <input type="checkbox" checked={scene.done} onChange={(e) => editScene(scene.id, (s) => (s.done = e.target.checked))} /> kész
                  </label>
                  <span className="row">
                    <button className={draft.currentSceneId === scene.id ? 'primary' : ''} onClick={() => edit((a) => (a.currentSceneId = a.currentSceneId === scene.id ? null : scene.id))}>
                      {draft.currentSceneId === scene.id ? '▶ Aktív jelenet' : 'Legyen aktív'}
                    </button>
                    <button title="Feljebb" onClick={() => moveScene(scene.id, -1)}>
                      ↑
                    </button>
                    <button title="Lejjebb" onClick={() => moveScene(scene.id, 1)}>
                      ↓
                    </button>
                    <button className="danger" onClick={() => removeScene(scene.id)}>
                      Törlés
                    </button>
                  </span>
                </div>

                <h4>Történet (DM jegyzet)</h4>
                <textarea className="area" rows={6} value={scene.story} onChange={(e) => editScene(scene.id, (s) => (s.story = e.target.value))} placeholder="Mi történik, mit tehetnek a játékosok, hogyan reagál a világ…" />

                <h4>Felolvasandó szöveg</h4>
                <textarea className="area" rows={4} value={scene.readAloud} onChange={(e) => editScene(scene.id, (s) => (s.readAloud = e.target.value))} placeholder="Amit hangosan felolvasol…" />
                <div className="btn-row">
                  <button disabled={dirty || !scene.readAloud.trim()} title={needSave ?? 'Bekerül az útinaplóba'} onClick={() => send({ type: 'shareJournal', title: scene.title, text: scene.readAloud })}>
                    📜 Megosztás
                  </button>
                </div>

                <h4>Nyomok (hintek)</h4>
                <div className="equip">
                  {scene.hints.map((h) => (
                    <div key={h.id} className="equip-row">
                      <input className="grow" value={h.text} onChange={(e) => editScene(scene.id, (s) => (s.hints.find((x) => x.id === h.id)!.text = e.target.value))} />
                      {h.revealed ? (
                        <span className="chip on">✔ megosztva</span>
                      ) : (
                        <button disabled={dirty || !h.text.trim()} title={needSave ?? 'Bekerül az útinaplóba'} onClick={() => send({ type: 'shareJournal', title: `Nyom – ${scene.title}`, text: h.text, hintId: h.id })}>
                          📜 Megosztás
                        </button>
                      )}
                      <button className="danger" onClick={() => editScene(scene.id, (s) => (s.hints = s.hints.filter((x) => x.id !== h.id)))}>
                        ✕
                      </button>
                    </div>
                  ))}
                  <button onClick={() => editScene(scene.id, (s) => s.hints.push({ id: rid(), text: 'Új nyom', revealed: false }))}>+ Nyom</button>
                </div>

                <h4>Ellenfelek</h4>
                <div className="equip">
                  {scene.encounters.map((e, i) => {
                    const known = sortedMonsters.some((m) => m.id === e.monsterId);
                    return (
                      <div key={i} className="equip-row">
                        <select value={e.monsterId} onChange={(ev) => editScene(scene.id, (s) => (s.encounters[i].monsterId = ev.target.value))}>
                          {!known && <option value={e.monsterId}>(hiányzik) {e.monsterId}</option>}
                          {sortedMonsters.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} (CR {m.cr})
                            </option>
                          ))}
                        </select>
                        <NumInput width={44} value={e.count} min={1} max={20} onCommit={(n) => editScene(scene.id, (s) => (s.encounters[i].count = Math.min(20, Math.max(1, n))))} />
                        <label className="inline">
                          <input type="checkbox" checked={e.hidden} onChange={(ev) => editScene(scene.id, (s) => (s.encounters[i].hidden = ev.target.checked))} /> rejtett
                        </label>
                        <button className="danger" onClick={() => editScene(scene.id, (s) => s.encounters.splice(i, 1))}>
                          ✕
                        </button>
                      </div>
                    );
                  })}
                  <div className="btn-row">
                    <button disabled={!sortedMonsters.length} title={sortedMonsters.length ? '' : 'A bestiary üres'} onClick={() => editScene(scene.id, (s) => s.encounters.push({ monsterId: sortedMonsters[0].id, count: 1, hidden: false }))}>
                      + Ellenfél
                    </button>
                    <button className="primary" disabled={dirty || !scene.encounters.length} title={needSave ?? 'Mind a pályára'} onClick={() => send({ type: 'spawnEncounter', sceneId: scene.id })}>
                      ⚔ Ellenfelek a pályára
                    </button>
                  </div>
                </div>

                <h4>Zsákmány (loot)</h4>
                <div className="equip">
                  {scene.loot.map((l) => lootRow(scene, l))}
                  <button onClick={() => editScene(scene.id, (s) => s.loot.push({ id: rid(), name: 'Új tárgy', qty: 1, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null }))}>+ Zsákmány</button>
                  <button onClick={() => setPickerOpen(true)}>🎒 Katalógusból</button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {pickerOpen && scene && (
        <ItemPickerModal
          items={items}
          title="Zsákmány a katalógusból"
          onClose={() => setPickerOpen(false)}
          onPick={(i) =>
            editScene(scene.id, (s) =>
              s.loot.push({ id: rid(), name: i.name, qty: 1, kind: i.kind, ac: i.ac ?? 0, dexCap: i.dexCap, itemId: i.id, note: i.rarity ? i.rarity : '', awardedTo: null }),
            )
          }
        />
      )}
    </div>
  );
}
