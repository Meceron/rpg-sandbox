import { useCallback, useEffect, useState } from 'react';
import { chooseWorld, getRuleset, modules, systemLine, type Character } from '@rpg/shared';
import { api, clearAuth, forgetLegacy, legacyDmRooms, setAuth, Unauthorized, type AuthState, type RoomSummary } from './api';
import { CharacterLibraryModal } from './CharacterLibrary';
import { Icon } from './icons';
import { ThemePicker } from './ThemePicker';
import { TopBar } from './TopBar';
import { WorldEditorModal } from './WorldEditor';
import { AccountModal } from './AccountModal';
import { BuildFooter } from './BuildFooter';

interface RulesetInfo {
  id: string;
  name: string;
  description: string;
}

/** The logged-in user's home: their adventures, the ones they joined, an invite-key box and their character library. */
export function Home({ auth, onOpenRoom, onLoggedOut }: { auth: AuthState; onOpenRoom: (code: string) => void; onLoggedOut: () => void }) {
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [rulesets, setRulesets] = useState<RulesetInfo[]>([]);
  const [error, setError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [roles, setRoles] = useState<string[]>(auth.user.roles ?? []);

  // new adventure form
  const [advName, setAdvName] = useState('');
  const [wantedRuleset, setAdvRuleset] = useState(''); // used when the world has no books of its own
  const [wantedWorld, setAdvWorld] = useState(''); // '' = the default choice
  const { world: advWorld, ruleset: advRuleset, composed, rulesets: fitting } = chooseWorld(wantedWorld, wantedRuleset);
  // invite box
  const [inviteCode, setInviteCode] = useState('');
  const [invite, setInvite] = useState<{ code: string; name: string; rulesetId: string; owner: string | null } | null>(null);
  const [legacy, setLegacy] = useState(legacyDmRooms());
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState<{ code: string; name: string; notes: string[] } | null>(null);

  const handle = useCallback(
    (e: unknown) => {
      if (e instanceof Unauthorized) {
        clearAuth();
        onLoggedOut();
      } else setError((e as Error).message);
    },
    [onLoggedOut],
  );

  const refresh = useCallback(() => {
    api.myRooms().then(setRooms).catch(handle);
    api.myCharacters().then(setCharacters).catch(handle);
  }, [handle]);

  // roles can be granted after the login: ask the server who we are now
  useEffect(() => {
    api
      .me()
      .then((u) => {
        setRoles(u.roles ?? []);
        setAuth({ token: auth.token, user: u });
      })
      .catch(() => undefined);
  }, [auth.token]);

  useEffect(() => {
    refresh();
    api
      .rulesets()
      .then(setRulesets)
      .catch(() => undefined);
  }, [refresh]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  };

  const createAdventure = () =>
    run(async () => {
      const r = await api.createRoom(advName, advRuleset, advWorld || undefined);
      onOpenRoom(r.code);
    });

  const lookup = () =>
    run(async () => {
      const code = inviteCode.trim().toUpperCase();
      if (!code) throw new Error('Add meg a meghívó kulcsot.');
      setInvite(await api.roomInfo(code));
    });

  const logout = async () => {
    await api.logout().catch(() => undefined);
    clearAuth();
    onLoggedOut();
  };

  const mine = (rooms ?? []).filter((r) => r.role === 'dm');
  const joined = (rooms ?? []).filter((r) => r.role === 'player');
  const rulesetName = (id: string) => rulesets.find((r) => r.id === id)?.name ?? getRuleset(id).name;
  // the world the character was made in (when it has one of its own), then the full name of its rulebook
  const bookOf = (c: Character) => {
    const world = c.worldId && c.worldId !== 'sandbox' ? modules.get('world', c.worldId)?.name : '';
    return (world ? world + ' · ' : '') + rulesetName(c.rulesetId);
  };
  const copyLink = (code: string) => navigator.clipboard?.writeText(`${location.origin}/#${code}`);

  const removeRoom = async (r: RoomSummary) => {
    const who = r.players ? `\n${r.players} játékos is csatlakozott hozzá; nekik is eltűnik.` : '';
    if (
      !confirm(
        `Biztosan törlöd a(z) „${r.name}” (${r.code}) kalandot?\nA pálya, a térképek, a jegyzetek és a napló végleg elvesznek; a karakterek megmaradnak a gazdájuknál.${who}`,
      )
    )
      return;
    try {
      await api.deleteRoom(r.code);
      setRooms((list) => (list ? list.filter((x) => x.code !== r.code) : list));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const leave = async (r: RoomSummary) => {
    if (
      !confirm(`Kilépsz a(z) „${r.name}” (${r.code}) kalandból?
A karaktereid és a tokenjeid lekerülnek a pályáról; a karaktereid megmaradnak a fiókodban, és a meghívó kulccsal bármikor visszatérhetsz.`)
    )
      return;
    try {
      await api.leaveRoom(r.code);
      setRooms((list) => (list ? list.filter((x) => x.code !== r.code) : list));
    } catch (e) {
      handle(e);
    }
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setError('');
    setImported(null);
    try {
      setImported(await api.importRoom(file));
      refresh();
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  };

  const roomRow = (r: RoomSummary) => (
    <li key={r.code} className="init-row room-row" onClick={() => onOpenRoom(r.code)}>
      {/* the name has a line of its own: beside the other parts of the row it shrank to nothing */}
      <span className="room-title">
        <b>{r.name}</b>
        <span className="muted small">
          {rulesetName(r.rulesetId)} · {r.role === 'dm' ? `${r.players} játékos` : `DM: ${r.owner}`}
        </span>
      </span>
      <span className="chip code">{r.code}</span>
      {r.role === 'dm' && (
        <button
          title="Meghívó link másolása"
          onClick={(e) => {
            e.stopPropagation();
            copyLink(r.code);
          }}
        >
          🔗
        </button>
      )}
      {r.role === 'dm' && (
        <button
          title="Kaland kivitele fájlba (.zip): a jelenetek, térképek, képek, pinek és az útinapló; a játékosok és a pálya nem"
          onClick={(e) => {
            e.stopPropagation();
            api.exportRoom(r.code).catch(handle);
          }}
        >
          ⬇
        </button>
      )}
      {r.role === 'player' && (
        <button
          title="Kilépés a kalandból"
          onClick={(e) => {
            e.stopPropagation();
            void leave(r);
          }}
        >
          🚪
        </button>
      )}
      {r.role === 'dm' && (
        <button
          className="danger"
          title="Kaland törlése (végleges)"
          onClick={(e) => {
            e.stopPropagation();
            void removeRoom(r);
          }}
        >
          🗑
        </button>
      )}
    </li>
  );

  return (
    <>
      <TopBar
        title={<h1>⬡ Hexa RPG</h1>}
        right={
          <>
            {roles.includes('admin') && (
              <button onClick={() => location.assign('/admin/users')} title="Felhasználók létrehozása és törlése, szerepek, jelszó-visszaállítás, mentés">
                <Icon name="key" /> Felhasználók
              </button>
            )}
            {roles.includes('worldEditor') && (
              <button onClick={() => setEditorOpen(true)} title="Globális térképek, tárgyak és bestiary szerkesztése">
                <Icon name="map" /> Világszerkesztő
              </button>
            )}
            <ThemePicker />
            <button title="Ezzel a fiókkal vagy bejelentkezve: a fiókod adatai (e-mail cím)" onClick={() => setAccountOpen(true)}>
              <Icon name="play" /> {auth.user.username}
            </button>
            <button onClick={logout}>Kilépés</button>
          </>
        }
      />
      <div className="landing">
        {error && <p className="error">{error}</p>}

        <div className="cards">
          <section className="panel">
            <h2>Kalandjaim (DM)</h2>
            {rooms === null ? (
              <p className="muted">Betöltés…</p>
            ) : !mine.length ? (
              <p className="muted small">Még nem vezetsz kalandot.</p>
            ) : (
              <ul className="list">{mine.map(roomRow)}</ul>
            )}
            <h4>Új kaland</h4>
            <label>
              Neve
              <input
                value={advName}
                onChange={(e) => setAdvName(e.target.value)}
                placeholder="Pl. Elwynn erdő"
                onKeyDown={(e) => e.key === 'Enter' && createAdventure()}
              />
            </label>
            <label>
              Világ
              <select value={advWorld} onChange={(e) => setAdvWorld(e.target.value)}>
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
                  <select value={advRuleset} onChange={(e) => setAdvRuleset(e.target.value)}>
                    {rulesets
                      .filter((r) => fitting.includes(r.id))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </label>
                <p className="muted small">{rulesets.find((r) => r.id === advRuleset)?.description}</p>
              </>
            )}
            <button className="primary" disabled={busy} onClick={createAdventure}>
              Kaland létrehozása
            </button>
            <h4>Kaland betöltése fájlból</h4>
            <p className="muted small">Egy kivitt kaland (.zip) új kalandként töltődik be, te leszel a DM-je. A játékosok és a pálya nem jönnek át.</p>
            <input
              type="file"
              accept=".zip,application/zip"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importFile(f);
              }}
            />
            {imported && (
              <div className="invite-card">
                <b>✅ Betöltve: {imported.name}</b>
                {imported.notes.map((n, i) => (
                  <span key={i} className="muted small">
                    ⚠ {n}
                  </span>
                ))}
                <button className="primary" onClick={() => onOpenRoom(imported.code)}>
                  Megnyitás
                </button>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Játszott kalandok</h2>
            {rooms === null ? (
              <p className="muted">Betöltés…</p>
            ) : !joined.length ? (
              <p className="muted small">Még nem csatlakoztál más kalandjához.</p>
            ) : (
              <ul className="list">{joined.map(roomRow)}</ul>
            )}
            <h4>Csatlakozás meghívó kulccsal</h4>
            <label>
              A DM-től kapott kulcs
              <input
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value.toUpperCase());
                  setInvite(null);
                }}
                placeholder="ABC123"
                maxLength={8}
                onKeyDown={(e) => e.key === 'Enter' && lookup()}
              />
            </label>
            {!invite ? (
              <button disabled={busy || !inviteCode.trim()} onClick={lookup}>
                Keresés
              </button>
            ) : (
              <div className="invite-card">
                <b>{invite.name}</b>
                <span className="muted small">
                  DM: {invite.owner ?? 'vendég'} · {rulesetName(invite.rulesetId)}
                </span>
                <button className="primary" onClick={() => onOpenRoom(invite.code)}>
                  Csatlakozás
                </button>
              </div>
            )}
          </section>
        </div>

        <section className="panel">
          <div className="home-head">
            <h2>Karaktereim</h2>
            <span className="grow" />
            <button className="primary" onClick={() => setLibraryOpen(true)}>
              📜 Karakterek kezelése
            </button>
          </div>
          {characters === null ? (
            <p className="muted">Betöltés…</p>
          ) : !characters.length ? (
            <p className="muted small">
              Még nincs karaktered. A „Karakterek kezelése” gombbal hozhatsz létre egyet, amellyel bármelyik (azonos szabálykönyvű) kalandhoz csatlakozhatsz.
            </p>
          ) : (
            <ul className="list">
              {characters.map((c) => (
                <li key={c.id} className="init-row" onClick={() => setLibraryOpen(true)}>
                  <b className="grow ellipsis">{c.name}</b>
                  <span className="muted small">
                    {systemLine(c) ?? `${c.level}. szint`} · {bookOf(c)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {legacy.length > 0 && (
          <section className="panel">
            <h3>Régi (vendég) szobáid átvétele</h3>
            <p className="muted small">Ezeket a böngésződben még megvan a titkos DM kulcs. Átvétel után a kaland a fiókodhoz tartozik.</p>
            <ul className="list">
              {legacy.map((l) => (
                <li key={l.code} className="init-row">
                  <span className="chip code">{l.code}</span>
                  <span className="grow" />
                  <button
                    className="primary"
                    onClick={() =>
                      run(async () => {
                        await api.claim(l.code, l.dmToken).catch((e: Error) => {
                          // somebody (maybe you, on another device) already took it: just forget the stale key
                          if (!/már van gazdája|Nincs ilyen/.test(e.message)) throw e;
                        });
                        forgetLegacy(l.code);
                        setLegacy(legacyDmRooms());
                        refresh();
                      })
                    }
                  >
                    Átvétel
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {accountOpen && <AccountModal username={auth.user.username} onClose={() => setAccountOpen(false)} onDeleted={onLoggedOut} />}
        {editorOpen && <WorldEditorModal onClose={() => setEditorOpen(false)} onLoggedOut={onLoggedOut} />}
        {libraryOpen && (
          <CharacterLibraryModal
            characters={characters ?? []}
            rulesets={rulesets}
            onChanged={refresh}
            onClose={() => {
              setLibraryOpen(false);
              refresh();
            }}
          />
        )}
        <BuildFooter />
      </div>
    </>
  );
}
