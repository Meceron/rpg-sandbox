import { useEffect, useState } from 'react';
import { api, clearAuth, getAuth, Unauthorized, type AuthState } from './api';
import { AuthScreen } from './AuthScreen';
import { Home } from './Home';
import { useImageKeys } from './imageKey';
import { RoomScreen } from './RoomScreen';
import { SceneBuilder, type Building } from './SceneBuilder';
import { UsersPage } from './UsersPage';

const readHash = () => decodeURIComponent(location.hash.replace(/^#/, '')).toUpperCase();

export function App() {
  const [auth, setAuthState] = useState<AuthState | null>(getAuth());
  const [code, setCode] = useState(readHash());

  useEffect(() => {
    const onHash = () => setCode(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const keysReady = useImageKeys(!!auth); // the first image key arrives before any screen that shows pictures
  const loggedOut = () => setAuthState(null);
  const [start, setStart] = useState<{ code: string; at: string } | null>(null); // a new adventure's outline opens with its window
  const open = (c: string, at?: string) => {
    setStart(at ? { code: c, at } : null);
    location.hash = c;
    setCode(c);
  };
  const leave = () => {
    history.replaceState(null, '', location.pathname);
    setCode('');
    setStart(null);
  };

  if (!auth)
    return (
      <AuthScreen
        onAuth={setAuthState}
        note={code ? `Meghívót kaptál a(z) ${code} kalandhoz: jelentkezz be, vagy hozz létre egy fiókot, és csatlakozol.` : undefined}
      />
    );
  if (!keysReady) return <div className="landing muted">Betöltés…</div>;
  // the user management page (admins; the server refuses everybody else)
  if (location.pathname.replace(/\/+$/, '') === '/admin/users') return <UsersPage me={auth.user.username} onBack={() => location.assign('/')} />;
  if (code)
    return <RoomGate key={code + auth.token} code={code} auth={auth} start={start?.code === code ? start.at : null} onLeave={leave} onLoggedOut={loggedOut} />;
  return <Home auth={auth} onOpenRoom={open} onLoggedOut={loggedOut} />;
}

/** Opening an adventure by its invite key admits the user (idempotent) and then connects. */
function RoomGate({
  code,
  auth,
  start,
  onLeave,
  onLoggedOut,
}: {
  code: string;
  auth: AuthState;
  start: string | null;
  onLeave: () => void;
  onLoggedOut: () => void;
}) {
  const [state, setState] = useState<'joining' | 'ready' | { error: string }>('joining');
  const [building, setBuilding] = useState<Building | null>(null); // a scene is on its own table instead of the adventure
  const [built, setBuilt] = useState<string | null>(start); // the scene we come back from: the adventure's window opens at it

  useEffect(() => {
    api
      .join(code)
      .then(() => setState('ready'))
      .catch((e) => {
        if (e instanceof Unauthorized) {
          clearAuth();
          onLoggedOut();
        } else setState({ error: (e as Error).message });
      });
  }, [code, onLoggedOut]);

  if (state === 'joining') return <div className="landing muted">Csatlakozás…</div>;
  if (typeof state === 'object')
    return (
      <div className="landing">
        <p className="error">{state.error}</p>
        <button onClick={onLeave}>Vissza a főoldalra</button>
      </div>
    );
  const logout = async () => {
    await api.logout().catch(() => undefined);
    clearAuth();
    onLoggedOut();
  };
  if (building)
    return (
      <SceneBuilder
        key={building.code}
        adventure={code}
        building={building}
        token={auth.token}
        username={auth.user.username}
        onDone={() => {
          setBuilt(building.sceneId);
          setBuilding(null);
        }}
        onLogout={logout}
      />
    );
  return (
    <RoomScreen
      session={{ code, token: auth.token }}
      username={auth.user.username}
      onLeave={onLeave}
      onLogout={logout}
      onBuild={setBuilding}
      startScene={built}
    />
  );
}
