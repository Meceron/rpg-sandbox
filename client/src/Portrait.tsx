import { useRef, useState, type ReactNode } from 'react';
import { portraitUrl, type Character, type PartyMember } from '@rpg/shared';
import { getAuth } from './api';
import { useImageKey } from './imageKey';

const authToken = (): string => getAuth()?.token ?? '';

/** A character's picture as a small round avatar (the initials when there is none). */
export function Avatar({ file, name, size = 36 }: { file?: string; name: string; size?: number }) {
  const imageKey = useImageKey();
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return file ? (
    <img className="avatar" src={portraitUrl(file, imageKey)} alt={name} width={size} height={size} style={{ width: size, height: size }} draggable={false} />
  ) : (
    <span className="avatar avatar-empty" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {initials}
    </span>
  );
}

/** A canvas as a file: a browser that cannot write WebP answers with a PNG; both keep the transparent parts (a JPEG would turn them black). */
async function imageBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.88));
  if (!blob) throw new Error('A képet nem sikerült feldolgozni.');
  return blob;
}

/** Crop the middle square of a picture and shrink it (the server stores what the browser sends: a few tens of KB, not a phone photo). */
async function squarePortrait(file: File, size = 384): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  return imageBlob(canvas);
}

/** Shrink a picture to fit the middle of the sheet, whole and in its own shape. */
async function wholePicture(file: File, maxWidth = 700, maxHeight = 1000): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bmp.width, maxHeight / bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return imageBlob(canvas);
}

/** Uploading and removing one of the hero's pictures. It is stored at once, not with the sheet's save button. */
function useHeroPicture(id: string, kind: 'portrait' | 'figure', shrink: (file: File) => Promise<Blob>, onChange: (file: string | null) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ask = async (method: 'POST' | 'DELETE', body?: Blob) => {
    const res = await fetch(`/api/characters/${encodeURIComponent(id)}/${kind}`, { method, headers: { Authorization: `Bearer ${authToken()}` }, body });
    const data = (await res.json().catch(() => ({}))) as { portrait?: string; figure?: string; error?: string };
    if (!res.ok) throw new Error(data.error ?? `Hiba (${res.status})`);
    return data[kind] ?? null;
  };
  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setError('');
    try {
      onChange(await job());
    } catch (e) {
      // the browser's own words for a file it cannot open as a picture are English
      setError(e instanceof DOMException ? 'Ezt a fájlt nem lehet képként megnyitni.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = (
    <input
      ref={input}
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void run(async () => ask('POST', await shrink(f)));
      }}
    />
  );
  return { busy, error, field, pick: () => input.current?.click(), remove: () => void run(() => ask('DELETE')) };
}

/** The hero in the middle of the sheet: their own picture, or the drawing of the class; the owner may change it. */
export function HeroFigure({
  character,
  drawing,
  onFigure,
}: {
  character: Character;
  /** What stands there without a picture. */
  drawing: ReactNode;
  /** Absent when the viewer may not change it. */
  onFigure?: (file: string | null) => void;
}) {
  const imageKey = useImageKey();
  const { busy, error, field, pick, remove } = useHeroPicture(character.id, 'figure', wholePicture, (f) => onFigure?.(f));
  return (
    <div className="hero-figure">
      {character.figure ? <img src={portraitUrl(character.figure, imageKey)} alt={character.name} draggable={false} /> : drawing}
      {onFigure && (
        <div className="hero-figure-tools">
          {field}
          <button disabled={busy} title="Saját kép a hősnek ide, a lap közepére (a token képe a Szerkesztés lapon van)" onClick={pick}>
            {busy ? 'Feltöltés…' : character.figure ? 'Kép cseréje' : '📷 Saját kép'}
          </button>
          {character.figure && (
            <button className="danger" disabled={busy} title="Vissza az osztály rajzához" onClick={remove}>
              Kép törlése
            </button>
          )}
        </div>
      )}
      {error && (
        <span className="error small" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** The picture of the character on its sheet: upload or remove it; it is also the token's face and every adventurer sees it. */
export function PortraitEditor({ character, onPortrait }: { character: Character; onPortrait: (file: string | null) => void }) {
  const imageKey = useImageKey();
  const { busy, error, field, pick, remove } = useHeroPicture(character.id, 'portrait', squarePortrait, onPortrait);

  return (
    <div className="portrait-editor">
      <button className="portrait-pick" disabled={busy} title="Kép feltöltése a karakternek (ez lesz a tokenje is)" onClick={pick}>
        {character.portrait ? (
          <img src={portraitUrl(character.portrait, imageKey)} alt={character.name} draggable={false} />
        ) : (
          <span className="portrait-empty">📷</span>
        )}
      </button>
      {field}
      <div className="portrait-actions">
        <button disabled={busy} onClick={pick}>
          {busy ? 'Feltöltés…' : character.portrait ? 'Kép cseréje' : '📷 Kép feltöltése'}
        </button>
        {character.portrait && (
          <button className="danger" disabled={busy} onClick={remove}>
            Kép törlése
          </button>
        )}
        <span className="muted small">A képből a token lesz a pályán (a neved alatta), és a többi kalandor is látja.</span>
        {error && <span className="error small">{error}</span>}
      </div>
    </div>
  );
}

/** The party as small cards: picture, name, race and class, level (what every adventurer may know of the others). */
export function PartyCards({ party, exceptId, onPick }: { party: PartyMember[]; exceptId?: string | null; onPick?: (m: PartyMember) => void }) {
  const list = party.filter((m) => m.characterId !== exceptId);
  if (!list.length) return null;
  return (
    <div className="party-cards">
      {list.map((m) => (
        <button
          key={m.characterId}
          className={`party-mini${m.npc ? ' npc' : ''}`}
          onClick={() => onPick?.(m)}
          title={m.npc ? `${m.name} – DM-karakter (segéd-NPC)` : `${m.name} – ${m.playerName}`}
        >
          <Avatar file={m.portrait} name={m.name} size={44} />
          <span className="party-mini-text">
            <b>{m.name}</b>
            <span className="muted small">
              {[m.race, m.className].filter(Boolean).join(' ') || 'karakterlap nélkül'} · {m.level}. szint
            </span>
            <span className="muted small">{m.npc ? '🎭 DM-karakter' : m.playerName}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
