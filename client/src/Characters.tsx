import { useCallback, useEffect, useRef, useState } from 'react';
import {
  canJoinTable,
  mergeBase,
  mergeSheet,
  raceLabel,
  systemLine,
  type Catalog,
  type Character,
  type ClientMsg,
  type ItemDef,
  type RoomView,
} from '@rpg/shared';
import { api } from './api';
import { MoneyTransfer } from './MoneyTransfer';
import { sheetFor } from './rules';
import { Avatar, PartyCards } from './Portrait';
import { SheetHead } from './SheetHead';

type Send = (m: ClientMsg) => void;

/**
 * The characters brought into this adventure. Players bring characters from their account library (same rulebook);
 * the sheet is the account's character, so edits here are shared with the player's other adventures.
 */
export function CharactersModal({
  view,
  send,
  items,
  open,
  onClose,
}: {
  view: RoomView;
  send: Send;
  items: ItemDef[] | null;
  /** The sheet to show first (a double click on a token). */
  open?: string | null;
  onClose: () => void;
}) {
  const isDm = view.you.role === 'dm';
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Character | null>(null);
  const base = useRef<Character | null>(null); // the server's sheet the draft's edits are measured against
  const [dirty, setDirty] = useState(false);
  const [library, setLibrary] = useState<Character[] | null>(null);

  useEffect(() => {
    api
      .catalog(view.rulesetId, view.worldId)
      .then(setCatalog)
      .catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [], spells: [] }));
  }, [view.rulesetId, view.worldId]);

  // The account's own characters that could still be brought along (a DM's are support / story NPCs of the party).
  const loadLibrary = useCallback(() => {
    api
      .myCharacters()
      .then(setLibrary)
      .catch(() => setLibrary([]));
  }, []);
  useEffect(loadLibrary, [loadLibrary, view.characters.length]);

  const pick = (id: string) => {
    const c = view.characters.find((x) => x.id === id);
    if (!c) return;
    setSelected(id);
    setDraft(structuredClone(c));
    base.current = c;
    setDirty(false);
  };

  // Open the asked sheet, else the first one.
  useEffect(() => {
    if (open && view.characters.some((c) => c.id === open) && open !== selected) pick(open);
    else if (selected === null && view.characters.length) pick(view.characters[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the asked sheet or the list changes, a pick by hand stays
  }, [view.characters.length, open]);

  // Pull in server-side changes (DM edits, loot, a sale). With unsaved edits the draft takes over what happened to equipment, purse and XP,
  // so what is on screen is what saving will give.
  useEffect(() => {
    const live = view.characters.find((x) => x.id === selected);
    if (!live) return;
    const from = base.current;
    base.current = live;
    if (!dirty) setDraft(structuredClone(live));
    else if (from?.id === live.id) setDraft((d) => (d && d.id === live.id ? { ...mergeSheet(from, d, live), history: live.history } : d));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- merged once per new server version of the sheet, not on every edit
  }, [view.characters]);

  const tokenOf = (id: string) => view.battle.tokens.find((t) => t.characterId === id);
  const bringable = (library ?? []).filter((c) => canJoinTable(c, view.rulesetId, view.worldId) && !view.characters.some((x) => x.id === c.id));
  const otherBook = (library ?? []).filter((c) => !canJoinTable(c, view.rulesetId, view.worldId));

  const store = (c = draft) => {
    if (!c) return;
    send({ type: 'saveCharacter', character: c, ...(base.current?.id === c.id ? { base: mergeBase(base.current) } : {}) });
    base.current = c; // a second save before the answer must not apply the same change again
    setDirty(false);
  };
  const save = () => store();
  /** A finished level-up: the change with the other unsaved edits, saved at once. */
  const commit = (p: Partial<Character>) => {
    if (!draft) return;
    const next = { ...draft, ...p };
    setDraft(next);
    store(next);
  };
  const spawn = () => {
    if (!draft) return;
    store();
    send({ type: 'spawnCharacter', id: draft.id });
  };

  const npcOf = (id: string) => !!view.party.find((m) => m.characterId === id)?.npc;
  const owner = (c: Character) => (npcOf(c.id) ? 'DM-karakter' : view.players.find((p) => p.id === c.ownerId)?.name);

  const Sheet = sheetFor(draft?.rulesetId ?? view.rulesetId); // the sheet of the system the character was made for
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal sheet-modal">
        <SheetHead character={draft} catalog={catalog} title="Karakterek a kalandban" onClose={onClose} />
        <div className="modal-body">
          <nav className="char-list">
            {view.characters.map((c) => {
              const race = catalog ? raceLabel(c, catalog) : undefined;
              const cls = catalog?.classes.find((k) => k.id === c.classId)?.name;
              return (
                <button key={c.id} className={`char-item ${selected === c.id ? 'sel' : ''}`} onClick={() => pick(c.id)}>
                  <b>
                    <Avatar file={c.portrait} name={c.name} size={22} /> {c.name}
                  </b>
                  <span className="muted small">
                    {systemLine(c) ?? `${[race, cls].filter(Boolean).join(' ') || 'nincs faj/osztály'} · ${c.level}. szint`}
                    {tokenOf(c.id) ? ' · 🎯' : ''}
                    {isDm && owner(c) ? ` · ${owner(c)}` : ''}
                  </span>
                </button>
              );
            })}
            {!view.characters.length && (
              <p className="muted small">
                {isDm ? 'A játékosok még nem hoztak karaktert (te a saját karaktereidet hozhatod segéd-NPC-nek).' : 'Még nem hoztál karaktert a kalandba.'}
              </p>
            )}

            {view.party.some((m) => !view.characters.some((c) => c.id === m.characterId)) && (
              <>
                <h4>A csapat többi tagja</h4>
                <PartyCards party={view.party.filter((m) => !view.characters.some((c) => c.id === m.characterId))} exceptId={null} onPick={() => {}} />
              </>
            )}

            <>
              <h4>{isDm ? 'Behozható karaktereid (segéd-NPC)' : 'Behozható karaktereid'}</h4>
              {library === null && <p className="muted small">Betöltés…</p>}
              {bringable.map((c) => (
                <button key={c.id} className="char-item" onClick={() => send({ type: 'attachCharacter', characterId: c.id })}>
                  <b>+ {c.name}</b>
                  <span className="muted small">
                    {systemLine(c) ?? `${c.level}. szint`} · {isDm ? 'DM-karakterként behozom a csapatba' : 'behozom a kalandba'}
                  </span>
                </button>
              ))}
              {library !== null && !bringable.length && (
                <p className="muted small">
                  {otherBook.length ? 'A többi karaktered másik szabálykönyvhöz készült. ' : ''}
                  Új karaktert a főoldalon, a „Karaktereim” részen hozhatsz létre ehhez a kalandhoz illő szabálykönyvvel
                  {isDm ? ' (a DM-karakter ugyanígy készül)' : ''}.
                </p>
              )}
            </>
          </nav>

          <div className="char-editor">
            {!draft || !catalog ? (
              <p className="muted">{view.characters.length ? 'Válassz egy karaktert.' : 'Itt jelennek meg a kalandba hozott karakterek.'}</p>
            ) : (
              <>
                <Sheet
                  dm={isDm}
                  view={view}
                  onCommit={commit}
                  draft={draft}
                  saved={view.characters.find((c) => c.id === draft.id)}
                  catalog={catalog}
                  items={items}
                  onChange={(p) => {
                    setDraft((d) => (d ? { ...d, ...p } : d));
                    setDirty(true);
                  }}
                  onPortrait={isDm ? undefined : (f) => setDraft((d) => d && { ...d, portrait: f ?? undefined })}
                  onFigure={isDm ? undefined : (f) => setDraft((d) => d && { ...d, figure: f ?? undefined })}
                  purse={
                    view.characters.some((c) => c.id === draft.id) && (
                      <MoneyTransfer
                        character={view.characters.find((c) => c.id === draft.id)!}
                        others={view.party.map((m) => ({ id: m.characterId, name: m.name }))}
                        isDm={isDm}
                        send={send}
                      />
                    )
                  }
                  actions={
                    <>
                      <button className="primary" disabled={!dirty} onClick={save}>
                        {dirty ? 'Mentés' : 'Mentve ✔'}
                      </button>
                      <button onClick={spawn}>{tokenOf(draft.id) ? '🎯 Token frissítése' : '🎯 Token a pályára'}</button>
                      <button
                        className="danger"
                        onClick={() =>
                          confirm(`Kiveszed a kalandból: ${draft.name}? (a karakter megmarad a fiókban, a tokenje lekerül a pályáról)`) &&
                          (send({ type: 'detachCharacter', characterId: draft.id }), setSelected(null), setDraft(null))
                        }
                      >
                        Kivétel a kalandból
                      </button>
                    </>
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
