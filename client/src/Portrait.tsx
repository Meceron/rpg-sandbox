import { useRef, useState } from 'react';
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
  // a browser that cannot write WebP answers with a PNG; both keep the transparent parts (a JPEG would turn them black)
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.88));
  if (!blob) throw new Error('A képet nem sikerült feldolgozni.');
  return blob;
}

/** The picture of the character on its sheet: upload or remove it; it is also the token's face and every adventurer sees it. */
export function PortraitEditor({ character, onPortrait }: { character: Character; onPortrait: (file: string | null) => void }) {
  const imageKey = useImageKey();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const blob = await squarePortrait(file);
      const res = await fetch(`/api/characters/${encodeURIComponent(character.id)}/portrait`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken()}` },
        body: blob,
      });
      const data = (await res.json().catch(() => ({}))) as { portrait?: string; error?: string };
      if (!res.ok || !data.portrait) throw new Error(data.error ?? `Hiba (${res.status})`);
      onPortrait(data.portrait);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(character.id)}/portrait`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken()}` },
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Hiba (${res.status})`);
      onPortrait(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="portrait-editor">
      <button className="portrait-pick" disabled={busy} title="Kép feltöltése a karakternek (ez lesz a tokenje is)" onClick={() => input.current?.click()}>
        {character.portrait ? (
          <img src={portraitUrl(character.portrait, imageKey)} alt={character.name} draggable={false} />
        ) : (
          <span className="portrait-empty">📷</span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void upload(f);
        }}
      />
      <div className="portrait-actions">
        <button disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Feltöltés…' : character.portrait ? 'Kép cseréje' : '📷 Kép feltöltése'}
        </button>
        {character.portrait && (
          <button className="danger" disabled={busy} onClick={() => void remove()}>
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
