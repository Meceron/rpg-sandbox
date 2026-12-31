// A scene of an adventure being built: the DM's own screen on a table apart from the adventure's (see server/src/scenetable.ts). What is
// put on the map is in the scene at once; the players see nothing of it until the scene is started.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClientMsg, RoomView, Scene } from '@rpg/shared';
import { api } from './api';
import { Icon } from './icons';
import type { Begin } from './sceneBegin';
import { RoomScreen } from './RoomScreen';
import { TopBar } from './TopBar';

/** A scene on its table. */
export interface Building {
  /** The code of the table. */
  code: string;
  sceneId: string;
  begin?: Begin;
}

export function SceneBuilder({
  adventure,
  building,
  token,
  username,
  onDone,
  onLogout,
}: {
  /** The code of the adventure. */
  adventure: string;
  building: Building;
  token: string;
  username: string;
  onDone: () => void;
  onLogout: () => void;
}) {
  const { sceneId } = building;
  const [code, setCode] = useState(building.code);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(!!building.begin);
  const first = useRef(building.begin); // done once, also when the table is opened again

  const begin = useCallback(
    (send: (m: ClientMsg) => void) => {
      const job = first.current;
      first.current = undefined;
      if (!job) return;
      job(send, { code: building.code, token })
        .then(setNote)
        .catch((e: Error) => setError(`${e.message} A Jelenet fülön, a Kép és rács panelen próbálhatod újra.`))
        .finally(() => setBusy(false));
    },
    [building.code, token],
  );
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(''), 8000);
    return () => clearTimeout(t);
  }, [note]);

  return (
    <div className="scene-builder">
      <TopBar
        left={
          <button onClick={onDone} disabled={busy} title="Vissza a kalandhoz; a jelenet úgy marad, ahogy most van">
            <Icon name="door" /> Kész, vissza a kalandhoz
          </button>
        }
        title={
          <h1 className="ellipsis" title={title}>
            {title || 'Jelenet'}
          </h1>
        }
        right={<span className="muted small">Minden változás magától mentődik. A játékosok ezt nem látják.</span>}
      />
      <div className="map-desk scene-desk">
        <RoomScreen
          key={code}
          session={{ code, token }}
          username={username}
          onLeave={onDone}
          onLogout={onLogout}
          editor={{
            kind: 'scene',
            info: (view, send) => <SceneTexts view={view} send={send} />,
            reopen: () =>
              void api
                .openScene(adventure, { sceneId })
                .then((r) => setCode(r.code))
                .catch(() => undefined),
            onPicture: () => undefined,
            onOpen: (view, send) => {
              begin(send);
              setTitle(sceneOf(view)?.title ?? '');
            },
          }}
        />
        {(busy || note || error) && (
          <p className={`builder-note ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>
            {busy ? 'Készül a pálya…' : error || note}
            {error && <button onClick={() => setError('')}>✕</button>}
          </p>
        )}
      </div>
    </div>
  );
}

const sceneOf = (view: RoomView): Scene | undefined => view.adventure?.scenes.find((s) => s.id === view.scene?.id);

/** What the scene is about, beside its map. */
function SceneTexts({ view, send }: { view: RoomView; send: (m: ClientMsg) => void }) {
  const scene = sceneOf(view);
  if (!scene) return null;
  const save = (k: 'title' | 'story' | 'readAloud', value: string) =>
    value !== scene[k] && send({ type: 'updateScene', sceneId: scene.id, patch: { [k]: value } });
  return (
    <section className="panel scene-texts">
      <h3>A jelenet szövegei</h3>
      <label>
        A jelenet neve
        <SavedText value={scene.title} max={80} onSave={(v) => v.trim() && save('title', v)} />
      </label>
      <label>
        Történet (DM jegyzet)
        <SavedText rows={8} value={scene.story} max={8000} placeholder="Mi történik, mit tehetnek a játékosok…" onSave={(v) => save('story', v)} />
      </label>
      <label>
        Felolvasandó szöveg
        <SavedText rows={6} value={scene.readAloud} max={4000} placeholder="Amit hangosan felolvasol…" onSave={(v) => save('readAloud', v)} />
      </label>
      <p className="muted small">A nyomokat és a külön odaadható zsákmányt a Kaland ablakban írhatod a jelenethez.</p>
    </section>
  );
}

/** A text that saves itself a moment after the last key, when it is left, and when the panel goes away. */
function SavedText({
  value,
  rows,
  max,
  placeholder,
  onSave,
}: {
  value: string;
  rows?: number;
  max: number;
  placeholder?: string;
  onSave: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const latest = useRef({ text, saved: value, onSave });
  useEffect(() => {
    latest.current = { ...latest.current, text, onSave };
  });
  const flush = useCallback(() => {
    const l = latest.current;
    if (l.text === l.saved) return;
    l.saved = l.text;
    l.onSave(l.text);
  }, []);
  useEffect(() => {
    const t = setTimeout(flush, 600);
    return () => clearTimeout(t);
  }, [text, flush]);
  useLayoutEffect(() => flush, [flush]); // (its cleanup comes before the table's connection is closed)
  const props = { value: text, maxLength: max, placeholder, onBlur: flush };
  return rows ? (
    <textarea className="area" rows={rows} {...props} onChange={(e) => setText(e.target.value)} />
  ) : (
    <input {...props} onChange={(e) => setText(e.target.value)} />
  );
}
