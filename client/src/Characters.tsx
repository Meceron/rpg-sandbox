import { useCallback, useEffect, useState } from 'react';
import { canJoinTable, type Catalog, type Character, type ClientMsg, type ItemDef, type RoomView } from '@rpg/shared';
import { api } from './api';
import { MoneyTransfer } from './MoneyTransfer';
import { sheetFor } from './rules';
import { Avatar, PartyCards } from './Portrait';

type Send = (m: ClientMsg) => void;

/**
 * The characters brought into this adventure. Players bring characters from their account library (same rulebook);
 * the sheet is the account's character, so edits here are shared with the player's other adventures.
 */
export function CharactersModal({ view, send, items, onClose }: { view: RoomView; send: Send; items: ItemDef[] | null; onClose: () => void }) {
  const isDm = view.you.role === 'dm';
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Character | null>(null);
  const [dirty, setDirty] = useState(false);
  const [library, setLibrary] = useState<Character[] | null>(null);

  useEffect(() => {
    api
      .catalog(view.rulesetId, view.worldId)
      .then(setCatalog)
      .catch(() => setCatalog({ races: [], classes: [], monsters: [], items: [], spells: [] }));
  }, [view.rulesetId, view.worldId]);

  // The player's own characters that could still be brought along.
  const loadLibrary = useCallback(() => {
    if (!isDm)
      api
        .myCharacters()
        .then(setLibrary)
        .catch(() => setLibrary([]));
  }, [isDm]);
  useEffect(loadLibrary, [loadLibrary, view.characters.length]);

  const pick = (id: string) => {
    const c = view.characters.find((x) => x.id === id);
    if (!c) return;
    setSelected(id);
    setDraft(structuredClone(c));
    setDirty(false);
  };

  // Open the first sheet by default.
  useEffect(() => {
    if (selected === null && view.characters.length) pick(view.characters[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.characters.length]);

  // Pull in server-side changes (DM edits, loot) while there are no unsaved edits.
  useEffect(() => {
    if (!dirty && selected) {
      const c = view.characters.find((x) => x.id === selected);
      if (c) setDraft(structuredClone(c));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.characters]);

  // money moves from outside the sheet too (a transfer, loot): the purse follows the server even while other fields are being edited, so saving
  // them does not put the old coins back
  const live = view.characters.find((x) => x.id === selected);
  const serverCoins = JSON.stringify(live?.coins ?? {});
  const serverHistory = JSON.stringify(live?.history ?? []);
  const serverXp = live?.xp;
  useEffect(() => {
    setDraft((d) =>
      d && d.id === selected
        ? { ...d, coins: JSON.parse(serverCoins) as Character['coins'], xp: serverXp ?? d.xp, history: JSON.parse(serverHistory) as Character['history'] }
        : d,
    );
  }, [serverCoins, serverHistory, serverXp, selected]);

  const tokenOf = (id: string) => view.battle.tokens.find((t) => t.characterId === id);
  const bringable = (library ?? []).filter((c) => canJoinTable(c, view.rulesetId, view.worldId) && !view.characters.some((x) => x.id === c.id));
  const otherBook = (library ?? []).filter((c) => !canJoinTable(c, view.rulesetId, view.worldId));

  const save = () => {
    if (!draft) return;
    send({ type: 'saveCharacter', character: draft });
    setDirty(false);
  };
  const spawn = () => {
    if (!draft) return;
    send({ type: 'saveCharacter', character: draft });
    send({ type: 'spawnCharacter', id: draft.id });
    setDirty(false);
  };

  const owner = (c: Character) => view.players.find((p) => p.id === c.ownerId)?.name;

  const Sheet = sheetFor(draft?.rulesetId ?? view.rulesetId); // the sheet of the system the character was made for
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>📜 Karakterek a kalandban</h2>
          <button onClick={onClose}>✕ Bezár</button>
        </div>
        <div className="modal-body">
          <nav className="char-list">
            {view.characters.map((c) => {
              const race = catalog?.races.find((r) => r.id === c.raceId)?.name;
              const cls = catalog?.classes.find((k) => k.id === c.classId)?.name;
              return (
                <button key={c.id} className={`char-item ${selected === c.id ? 'sel' : ''}`} onClick={() => pick(c.id)}>
                  <b>
                    <Avatar file={c.portrait} name={c.name} size={22} /> {c.name}
                  </b>
                  <span className="muted small">
                    {[race, cls].filter(Boolean).join(' ') || 'nincs faj/osztály'} · {c.level}. szint
                    {tokenOf(c.id) ? ' · 🎯' : ''}
                    {isDm && owner(c) ? ` · ${owner(c)}` : ''}
                  </span>
                </button>
              );
            })}
            {!view.characters.length && (
              <p className="muted small">{isDm ? 'A játékosok még nem hoztak karaktert.' : 'Még nem hoztál karaktert a kalandba.'}</p>
            )}

            {view.party.some((m) => !view.characters.some((c) => c.id === m.characterId)) && (
              <>
                <h4>A csapat többi tagja</h4>
                <PartyCards party={view.party} exceptId={null} onPick={() => {}} />
              </>
            )}

            {!isDm && (
              <>
                <h4>Behozható karaktereid</h4>
                {library === null && <p className="muted small">Betöltés…</p>}
                {bringable.map((c) => (
                  <button key={c.id} className="char-item" onClick={() => send({ type: 'attachCharacter', characterId: c.id })}>
                    <b>+ {c.name}</b>
                    <span className="muted small">{c.level}. szint · behozom a kalandba</span>
                  </button>
                ))}
                {library !== null && !bringable.length && (
                  <p className="muted small">
                    {otherBook.length ? 'A többi karaktered másik szabálykönyvhöz készült. ' : ''}
                    Új karaktert a főoldalon, a „Karaktereim” részen hozhatsz létre ehhez a kalandhoz illő szabálykönyvvel.
                  </p>
                )}
              </>
            )}
          </nav>

          <div className="char-editor">
            {!draft || !catalog ? (
              <p className="muted">{view.characters.length ? 'Válassz egy karaktert.' : 'Itt jelennek meg a kalandba hozott karakterek.'}</p>
            ) : (
              <>
                <Sheet
                  dm={isDm}
                  draft={draft}
                  catalog={catalog}
                  items={items}
                  onChange={(p) => {
                    setDraft((d) => (d ? { ...d, ...p } : d));
                    setDirty(true);
                  }}
                  onPortrait={isDm ? undefined : (f) => setDraft((d) => (d ? (f ? { ...d, portrait: f } : (({ portrait: _p, ...rest }) => rest)(d)) : d))}
                />
                {view.characters.some((c) => c.id === draft.id) && (
                  <MoneyTransfer
                    character={view.characters.find((c) => c.id === draft.id)!}
                    others={view.party.map((m) => ({ id: m.characterId, name: m.name }))}
                    isDm={isDm}
                    send={send}
                  />
                )}
                <div className="btn-row sticky">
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
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
