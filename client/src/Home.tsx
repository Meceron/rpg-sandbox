// The home page, a character select: the adventures at the left, the heroes at the right, and between them the one who sets out.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getRuleset, modules, portraitUrl, systemLine, type Character } from '@rpg/shared';
import { api, clearAuth, forgetLegacy, legacyDmRooms, setAuth, Unauthorized, type AuthState, type RoomSummary } from './api';
import { AccountModal } from './AccountModal';
import { BuildFooter } from './BuildFooter';
import { CharacterLibraryModal } from './CharacterLibrary';
import { AccountMenu, NewAdventureDialog, type RulesetInfo } from './HomeDialogs';
import { CampFire, Figure, HomeScene } from './HomeScene';
import { makeOutline, type Outline } from './outline';
import { keepChoice, lookOf, pickHero, pickRoom, type HomeChoice } from './homeChoice';
import { Icon } from './icons';
import { useImageKey } from './imageKey';
import { Avatar } from './Portrait';
import { ThemePicker } from './ThemePicker';
import { WorldEditor } from './WorldEditor';

/** The adventure opened last: it stands on the page when one comes back. */
const LAST = 'rpg:last-room';
const lastRoom = (): string | null => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};

export function Home({ auth, onOpenRoom, onLoggedOut }: { auth: AuthState; onOpenRoom: (code: string, at?: string) => void; onLoggedOut: () => void }) {
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [names, setNames] = useState<Record<string, { race: string; className: string }>>({});
  const [rulesets, setRulesets] = useState<RulesetInfo[]>([]);
  const [picked, setPicked] = useState<HomeChoice>({ room: null, hero: null });
  const [error, setError] = useState('');
  const [library, setLibrary] = useState<{ id?: string; create?: boolean } | null>(null);
  const [dialog, setDialog] = useState<'adventure' | 'editor' | 'account' | null>(null);
  const [progress, setProgress] = useState(''); // what a new adventure's outline is doing now
  const [made, setMade] = useState<{ code: string; problems: string[] } | null>(null); // it is there, but something is missing from it
  const [roles, setRoles] = useState<string[]>(auth.user.roles ?? []);
  const [inviteCode, setInviteCode] = useState('');
  const [legacy, setLegacy] = useState(legacyDmRooms());
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imported, setImported] = useState<{ code: string; name: string; notes: string[] } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const imageKey = useImageKey();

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
    api
      .heroNames()
      .then((l) => setNames(Object.fromEntries(l.map((n) => [n.id, n]))))
      .catch(() => undefined);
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

  const open = (code: string, at?: string) => {
    try {
      localStorage.setItem(LAST, code);
    } catch {
      /* only the next first choice is lost */
    }
    onOpenRoom(code, at);
  };

  const createAdventure = (name: string, rulesetId: string, worldId: string, outline: Outline) =>
    run(async () => {
      const { code } = await api.createRoom(name, rulesetId, worldId || undefined);
      if (!outline.places.length && !outline.backstory.trim()) return open(code);
      const problems = await makeOutline({ code, token: auth.token, title: name, rulesetId, worldId: worldId || undefined }, outline, setProgress).catch(
        (e: Error) => [`A vázlat nem készült el: ${e.message}`],
      );
      setProgress('');
      if (problems.length) setMade({ code, problems });
      else open(code, 'backstory');
    });

  /** The key is looked up first, so a mistyped one is told here. */
  const join = () => run(async () => open((await api.roomInfo(inviteCode.trim())).code));

  const logout = async () => {
    await api.logout().catch(() => undefined);
    clearAuth();
    onLoggedOut();
  };

  const rulesetName = (id: string) => rulesets.find((r) => r.id === id)?.name ?? getRuleset(id).name;
  // the world the character was made in (when it has one of its own), then the full name of its rulebook
  const bookOf = (c: Character) => {
    const world = c.worldId && c.worldId !== 'sandbox' ? modules.get('world', c.worldId)?.name : '';
    return (world ? world + ', ' : '') + rulesetName(c.rulesetId);
  };
  const aboutHero = (c: Character) =>
    systemLine(c) ?? [[names[c.id]?.race, names[c.id]?.className].filter(Boolean).join(' '), `${c.level}. szint`].filter(Boolean).join(', ');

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
      const got = await api.importRoom(file);
      setImported(got);
      setPicked({ room: got.code, hero: null });
      refresh();
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  };

  const list = rooms ?? [];
  const heroes = characters ?? [];
  const loaded = rooms !== null && characters !== null;
  // (the lists change under the choice: something is deleted, made or loaded)
  const choice = loaded
    ? keepChoice(
        picked,
        list,
        heroes.map((c) => c.id),
        lastRoom(),
      )
    : picked;
  const room = list.find((r) => r.code === choice.room) ?? null;
  const hero = heroes.find((c) => c.id === choice.hero) ?? null;
  const whereIs = (c: Character) => {
    const at = list.find((r) => r.heroes.includes(c.id));
    return at ? (at.place ?? at.name) : 'Nincs kalandban';
  };

  const roomRow = (r: RoomSummary) => {
    const on = room?.code === r.code;
    return (
      <li key={r.code} className={`home-row room-row ${on ? 'on' : ''}`}>
        <button
          className="home-pick"
          aria-pressed={on}
          onClick={() =>
            setPicked(
              pickRoom(
                r,
                heroes.map((c) => c.id),
              ),
            )
          }
          onDoubleClick={() => open(r.code)}
        >
          <b>{r.name}</b>
          <span>{rulesetName(r.rulesetId)}</span>
          <span>{r.role === 'dm' ? `Te vagy a DM, ${r.players} játékossal` : `DM: ${r.owner}, ${r.players} játékos`}</span>
        </button>
        {on && (
          <div className="home-row-tools">
            {r.role === 'dm' ? (
              <>
                <button
                  title="A meghívó link másolása; a játékosok a kulccsal is csatlakozhatnak"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${location.origin}/#${r.code}`);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  <Icon name="link" size={18} /> {copied ? 'Másolva' : `Meghívó: ${r.code}`}
                </button>
                <button
                  title="Kaland kivitele fájlba (.zip): a jelenetek, térképek, képek, pinek és az útinapló; a játékosok és a pálya nem"
                  onClick={() => api.exportRoom(r.code).catch(handle)}
                >
                  <Icon name="save" size={18} /> Mentés
                </button>
                <button className="danger" title="Kaland törlése (végleges)" aria-label="Kaland törlése" onClick={() => void removeRoom(r)}>
                  <Icon name="trash" size={18} />
                </button>
              </>
            ) : (
              <button onClick={() => void leave(r)}>
                <Icon name="door" size={18} /> Kilépek a kalandból
              </button>
            )}
          </div>
        )}
      </li>
    );
  };

  const heroRow = (c: Character) => (
    <li key={c.id} className={`home-row hero-row ${hero?.id === c.id ? 'on' : ''}`}>
      <button
        className="home-pick"
        aria-pressed={hero?.id === c.id}
        title={bookOf(c)}
        onClick={() => setPicked(pickHero(c.id, list, choice))}
        onDoubleClick={() => setLibrary({ id: c.id })}
      >
        <Avatar file={c.portrait} name={c.name} size={52} />
        <span className="hero-text">
          <b>{c.name}</b>
          <span>{aboutHero(c)}</span>
          <span>{whereIs(c)}</span>
        </span>
      </button>
    </li>
  );

  // who stands at the fire, and what is said of them
  const look = hero
    ? lookOf(names[hero.id]?.className || systemLine(hero) || '')
    : room?.role === 'dm'
      ? { kind: 'teller' as const, color: '#7a2a1c' }
      : lookOf('');
  const title = hero?.name ?? room?.name ?? `Üdv, ${auth.user.username}!`;
  const lines = hero
    ? [
        aboutHero(hero),
        room ? [room.name, room.place].filter(Boolean).join(', ') : 'Nincs kalandban: csatlakozz egyhez a DM kulcsával, vagy válassz egyet balról.',
      ]
    : room
      ? room.role === 'dm'
        ? ['Te vagy a DM', room.place ?? '']
        : ['Még nincs karaktered ebben a kalandban: bent hozhatod be.']
      : ['Készíts egy karaktert, és csatlakozz a DM-től kapott kulccsal, vagy indíts saját kalandot.'];

  if (dialog === 'editor') return <WorldEditor auth={auth} onClose={() => (setDialog(null), refresh())} onLoggedOut={onLoggedOut} />;
  return (
    <div className="home">
      <HomeScene />
      <div className="home-side">
        <h1>Hexa RPG</h1>
        <section className="panel home-frame">
          <h2>Kalandok</h2>
          {rooms === null ? (
            <p className="muted">Betöltés…</p>
          ) : !list.length ? (
            <p className="muted">Még nincs kalandod.</p>
          ) : (
            <ul className="home-list">{list.map(roomRow)}</ul>
          )}
          <button onClick={() => setDialog('adventure')}>
            <Icon name="plus" size={18} /> Új kaland
          </button>
          <button
            disabled={busy}
            title="Egy kivitt kaland (.zip) új kalandként töltődik be, te leszel a DM-je. A játékosok és a pálya nem jönnek át."
            onClick={() => file.current?.click()}
          >
            Kaland betöltése fájlból
          </button>
          <input
            ref={file}
            type="file"
            hidden
            accept=".zip,application/zip"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importFile(f);
            }}
          />
          {imported && (
            <div className="invite-card" role="status">
              <b>Betöltve: {imported.name}</b>
              {imported.notes.map((n, i) => (
                <span key={i} className="muted small">
                  ⚠ {n}
                </span>
              ))}
            </div>
          )}
        </section>

        <form
          className="panel home-frame"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label>
            A DM-től kapott kulcs
            <span className="home-key">
              <input value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="pl. QB595EWB" maxLength={8} />
              <button disabled={busy || !inviteCode.trim()}>Csatlakozom</button>
            </span>
          </label>
        </form>

        {legacy.length > 0 && (
          <section className="panel home-frame">
            <h2>Régi (vendég) szobáid átvétele</h2>
            <p className="muted small">Ezeket a böngésződben még megvan a titkos DM kulcs. Átvétel után a kaland a fiókodhoz tartozik.</p>
            <ul className="home-list">
              {legacy.map((l) => (
                <li key={l.code} className="home-legacy">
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
        {roles.includes('worldEditor') && (
          <button className="home-editor" onClick={() => setDialog('editor')} title="Globális térképek, tárgyak és bestiary szerkesztése">
            <Icon name="map" size={18} /> Világszerkesztő
          </button>
        )}
      </div>

      <main className="home-stage" aria-label="Kiválasztva">
        {error && (
          <p className="error home-error" role="alert">
            {error}
          </p>
        )}
        {loaded && (
          <>
            <div className="home-camp">
              {hero?.portrait ? (
                <img className="home-portrait" src={portraitUrl(hero.portrait, imageKey)} alt="" draggable={false} />
              ) : (
                <Figure kind={look.kind} color={look.color} />
              )}
              <CampFire />
            </div>
            <div className="home-who">
              <h2>{title}</h2>
              {lines.filter(Boolean).map((l) => (
                <p key={l}>{l}</p>
              ))}
            </div>
            {room && (
              <button className="primary home-enter" onClick={() => open(room.code)}>
                Belépés a kalandba
              </button>
            )}
          </>
        )}
        <BuildFooter />
      </main>

      <section className="panel home-frame home-heroes">
        <h2>Karaktereim</h2>
        {characters === null ? (
          <p className="muted">Betöltés…</p>
        ) : !heroes.length ? (
          <p className="muted">Még nincs karaktered. Készíts egyet, és vele bármelyik azonos szabálykönyvű kalandhoz csatlakozhatsz.</p>
        ) : (
          <ul className="home-list">{heroes.map(heroRow)}</ul>
        )}
        <div className="home-buttons">
          <button onClick={() => setLibrary({ create: true })}>
            <Icon name="plus" size={18} /> Új karakter
          </button>
          <button disabled={!heroes.length} onClick={() => setLibrary({ id: hero?.id })}>
            <Icon name="scroll" size={18} /> Karakterlap
          </button>
          <AccountMenu username={auth.user.username}>
            <button onClick={() => setDialog('account')}>
              <Icon name="play" /> Fiók adatai
            </button>
            {roles.includes('admin') && (
              <button onClick={() => location.assign('/admin/users')} title="Felhasználók létrehozása és törlése, szerepek, jelszó-visszaállítás, mentés">
                <Icon name="key" /> Felhasználók
              </button>
            )}
            <ThemePicker />
            <button onClick={logout}>
              <Icon name="door" /> Kilépés
            </button>
          </AccountMenu>
        </div>
      </section>

      {dialog === 'adventure' && (
        <NewAdventureDialog
          rulesets={rulesets}
          busy={busy}
          progress={progress}
          error={error}
          made={made}
          onOpen={(code) => open(code, 'backstory')}
          onCreate={(...a) => void createAdventure(...a)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'account' && <AccountModal username={auth.user.username} onClose={() => setDialog(null)} onDeleted={onLoggedOut} />}
      {library && (
        <CharacterLibraryModal
          characters={heroes}
          rulesets={rulesets}
          startId={library.id}
          startNew={library.create}
          onChanged={refresh}
          onClose={(id) => {
            setLibrary(null);
            if (id) setPicked(pickHero(id, list, choice));
            refresh();
          }}
        />
      )}
    </div>
  );
}
