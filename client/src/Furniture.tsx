import { memo, useEffect, useRef, useState } from 'react';
import {
  FURNITURE,
  FURNITURE_EFFECTS,
  FURNITURE_LIMITS,
  furnitureById,
  furnitureImageUrl,
  furnitureLight,
  SQRT3,
  STAIRS_COST,
  hexToPixel,
  isStairs,
  stairsAt,
  stairsEnd,
  pixelToHex,
  type ClientMsg,
  type Furniture,
  type FurnitureDef,
  type FurnitureEffect,
  type RoomView,
  type TokenView,
} from '@rpg/shared';
import { type Session, uploadFurnitureImage } from './api';
import { FurnitureIcon, FurnitureShape } from './FurnitureIcon';
import { useImageKey } from './imageKey';
import { MAP_CELL, showOnMap } from './mapView';

/** What the DM is doing with the furniture: null = nothing (the map works as always); `place` = the next clicks put one down. */
export interface Furnishing {
  place: { kind: string; image?: string } | null;
  selectedId: string | null;
}

/** The new piece as it will look (the ghost under the pointer), before the server has it. */
export function draftOf(place: NonNullable<Furnishing['place']>): Pick<Furniture, 'kind' | 'image' | 'rot' | 'size'> {
  return { ...place, rot: 0, size: furnitureById(place.kind)?.size ?? 1 };
}

/** The middle of a piece's drawing (map units). */
export function pieceCentre(f: Pick<Furniture, 'q' | 'r' | 'dx'>, cell: number): { x: number; y: number } {
  const p = hexToPixel(f.q, f.r, cell);
  return { x: p.x + (f.dx ?? 0) * SQRT3 * cell, y: p.y };
}

/** The piece under a point of the map (map units): in its cell or on its drawing. The smallest wins, so a chair on a rug can be grabbed. */
export function pieceAt(list: Furniture[], x: number, y: number, cell: number): Furniture | null {
  let best: Furniture | null = null;
  const at = pixelToHex(x, y, cell);
  for (const f of list) {
    const p = pieceCentre(f, cell);
    const over = (f.q === at.q && f.r === at.r) || Math.hypot(x - p.x, y - p.y) <= f.size * cell * 0.8;
    if (over && (!best || f.size <= best.size)) best = f;
  }
  return best;
}

/** One piece on the map. `cell` is the size of a hex (its corner radius); a piece of size 1 is about as wide as the hex. */
export const FurniturePiece = memo(function FurniturePiece({
  kind,
  url,
  q,
  r,
  dx,
  rot,
  size,
  cell,
  selected,
  ghost,
  out,
}: {
  kind: string;
  /** The picture of a custom piece. */
  url?: string;
  q: number;
  r: number;
  dx?: number;
  rot: number;
  size: number;
  cell: number;
  selected?: boolean;
  ghost?: boolean;
  /** A fire or lamp that was put out: drawn without its flame. */
  out?: boolean;
}) {
  const p = pieceCentre({ q, r, dx }, cell);
  const scale = (size * cell * 1.7) / 100;
  return (
    <g
      transform={`translate(${p.x} ${p.y}) rotate(${rot}) scale(${scale})`}
      className={`furniture ${out ? 'out' : ''}`}
      data-kind={kind}
      opacity={ghost ? 0.6 : 1}
    >
      {url ? <image href={url} x={-50} y={-50} width={100} height={100} /> : <FurnitureShape kind={kind} />}
      {selected && <rect x={-54} y={-54} width={108} height={108} rx={6} className="furniture-selected" vectorEffect="non-scaling-stroke" />}
    </g>
  );
});

/** Shrink a picture to what a piece needs (transparent parts stay); a small one goes up as it is. */
async function shrink(file: File, max = 512): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Ezt a képet nem sikerült megnyitni. PNG, JPG, GIF vagy WebP kép kell.');
  });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size <= FURNITURE_LIMITS.imageBytes) {
    bmp.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * k));
  canvas.height = Math.max(1, Math.round(bmp.height * k));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.9));
  if (!blob) throw new Error('A képet nem sikerült feldolgozni.');
  return blob;
}

/** Bring a cell into the middle of the map. */
const showCell = (at: { q: number; r: number }): void => {
  const p = hexToPixel(at.q, at.r, MAP_CELL);
  showOnMap(p.x, p.y);
};

/** The way to the other floor, offered while the token stands on stairs (to a player in a fight: in their turn). */
export function StairsButton({ view, send, token }: { view: RoomView; send: (m: ClientMsg) => void; token: TokenView | null }) {
  const stairs = token ? stairsAt(view.battle.furniture, token) : undefined;
  const { active, turnTokenId } = view.battle.combat;
  const dm = view.you.role === 'dm';
  // (a player may not have seen the other end yet, but a pair always has a link)
  if (!token || !stairs?.link || (dm ? !stairsEnd(view.battle.furniture, stairs) : token.ownerId !== view.you.playerId)) return null;
  if (active && !dm && turnTokenId !== token.id && turnTokenId !== token.summon?.by) return null;
  const feet = STAIRS_COST * (view.battle.feetPerHex ?? 5);
  return (
    <button
      className="stairs-button"
      title={active && !dm ? `${feet} láb mozgásba kerül` : undefined}
      onClick={() => send({ type: 'useStairs', id: token.id })}
    >
      <FurnitureIcon kind={stairs.kind} size={28} /> {stairs.kind === 'stairsdown' ? 'Le a lépcsőn' : 'Fel a lépcsőn'}
      {active && !dm && <small>{feet} láb</small>}
    </button>
  );
}

const GROUPS: FurnitureDef['group'][] = ['Lakás', 'Műhely', 'Egyéb', 'Fények'];

/** How far a lamp can shine, in feet: what the DM picks from (a value from elsewhere, like a VTT file, joins the list). */
const REACHES = [10, 20, 30, 40, 60, 80, 120];

export const furnitureName = (view: RoomView, f: { kind: string; image?: string }): string =>
  furnitureById(f.kind)?.name ?? view.furnitureImages.find((i) => i.file === f.image)?.name ?? 'Saját tárgy';

/** The piece the DM has selected: turn it, resize it, what it does to its cell, take it away. */
export function FurnitureEdit({ view, send, piece, onRemoved }: { view: RoomView; send: (m: ClientMsg) => void; piece: Furniture; onRemoved: () => void }) {
  const imageKey = useImageKey();
  const change = (patch: Partial<Furniture>) => send({ type: 'saveFurniture', item: { id: piece.id, ...patch } });
  const reach = furnitureLight({ ...piece, out: false });
  const end = stairsEnd(view.battle.furniture, piece);
  return (
    <div className="furniture-edit" role="group" aria-label="A kijelölt tárgy">
      <span className="unit-portrait square">
        {piece.image ? <img src={furnitureImageUrl(view.code, piece.image, imageKey)} alt="" /> : <FurnitureIcon kind={piece.kind} />}
      </span>
      <div className="unit-main">
        <h2>{furnitureName(view, piece)}</h2>
        <label className="inline">
          Hatása a mezőre{' '}
          <select value={piece.effect} onChange={(e) => change({ effect: e.target.value as FurnitureEffect })}>
            {(Object.keys(FURNITURE_EFFECTS) as FurnitureEffect[]).map((k) => (
              <option key={k} value={k}>
                {FURNITURE_EFFECTS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="inline">
          Fénye{' '}
          <select value={reach} onChange={(e) => change({ light: Number(e.target.value) })}>
            {[...new Set([0, ...REACHES, reach])]
              .sort((a, b) => a - b)
              .map((ft) => (
                <option key={ft} value={ft}>
                  {ft ? `${ft} láb` : 'Nem világít'}
                </option>
              ))}
          </select>
          {reach > 0 && (
            <button type="button" onClick={() => change({ out: !piece.out })}>
              {piece.out ? 'Meggyújtás' : 'Eloltás'}
            </button>
          )}
        </label>
        {isStairs(piece.kind) && (
          <p className="muted small">
            {end ? (
              <>
                Össze van kötve egy másik lépcsővel.{' '}
                <button type="button" onClick={() => showCell(end)}>
                  Mutasd a másik végét
                </button>
              </>
            ) : (
              'Még nem vezet sehová: tegyél le egy másik lépcsőt, és a kettő összetartozik.'
            )}
          </p>
        )}
        <div className="btn-row">
          <button title="Forgatás balra (Shift + R)" onClick={() => change({ rot: piece.rot - 30 })}>
            ↺
          </button>
          <button title="Forgatás jobbra (R)" onClick={() => change({ rot: piece.rot + 30 })}>
            ↻ Forgatás
          </button>
          <button title="Kisebb" disabled={piece.size <= FURNITURE_LIMITS.minSize} onClick={() => change({ size: piece.size - 0.25 })}>
            −
          </button>
          <button title="Nagyobb" disabled={piece.size >= FURNITURE_LIMITS.maxSize} onClick={() => change({ size: piece.size + 0.25 })}>
            +
          </button>
          <button
            className="danger"
            title="Törlés (Delete)"
            onClick={() => {
              send({ type: 'removeFurniture', id: piece.id });
              onRemoved();
            }}
          >
            ✕ Törlés
          </button>
        </div>
      </div>
    </div>
  );
}

/** The DM's furniture: pick a piece, click on the map. It is open while the DM arranges (Escape with nothing in hand ends that). */
export function FurnitureTools({
  view,
  send,
  session,
  state,
  setState,
}: {
  view: RoomView;
  send: (m: ClientMsg) => void;
  session: Session;
  state: Furnishing | null;
  setState: (s: Furnishing | null) => void;
}) {
  const imageKey = useImageKey();
  const input = useRef<HTMLInputElement>(null);
  const [group, setGroup] = useState<FurnitureDef['group'] | 'Saját'>('Lakás');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = view.battle.furniture;
  const selected = list.find((f) => f.id === state?.selectedId) ?? null;
  const turn = (by: number) => selected && send({ type: 'saveFurniture', item: { id: selected.id, rot: selected.rot + by } });
  const remove = () => {
    if (!selected) return;
    send({ type: 'removeFurniture', id: selected.id });
    setState({ place: null, selectedId: null });
  };

  // R turns, Delete removes, Escape lets go (not while typing, nor behind a window)
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    onKey.current = (e) => {
      if (!state || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.modal-back')) return;
      if (e.key === 'Escape') setState(state.place || state.selectedId ? { place: null, selectedId: null } : null);
      else if (e.key.toLowerCase() === 'r') turn(e.shiftKey ? -30 : 30);
      else if (e.key === 'Delete') remove();
    };
  });
  // one listener for good: the map's own key handler may redraw this box in the middle of the same key press, and a listener that is
  // swapped just then never hears the key
  useEffect(() => {
    const key = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const pick = (place: NonNullable<Furnishing['place']>) => {
    const same = state?.place?.kind === place.kind && state.place.image === place.image;
    setState({ place: same ? null : place, selectedId: null });
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const image = await uploadFurnitureImage(session, await shrink(file), file.name.replace(/\.\w+$/, ''));
      setState({ place: { kind: 'custom', image: image.file }, selectedId: null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section className="panel furniture-tools">
      <div className="chips">
        {[...GROUPS, 'Saját' as const].map((g) => (
          <button key={g} className={`chip ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>
            {g}
          </button>
        ))}
        {list.length > 0 && (
          <button className="chip" onClick={() => confirm(`Mind a ${list.length} tárgyat leveszed a pályáról?`) && send({ type: 'clearFurniture' })}>
            Minden tárgy levétele ({list.length})
          </button>
        )}
      </div>
      <div className="furniture-grid">
        {group !== 'Saját' &&
          FURNITURE.filter((f) => f.group === group).map((f) => (
            <button
              key={f.id}
              className={state?.place?.kind === f.id ? 'primary' : ''}
              title={FURNITURE_EFFECTS[f.effect]}
              onClick={() => pick({ kind: f.id })}
            >
              <FurnitureIcon kind={f.id} />
              <span>{f.name}</span>
            </button>
          ))}
        {group === 'Saját' &&
          view.furnitureImages.map((i) => (
            <div key={i.file} className="furniture-own">
              <button className={state?.place?.image === i.file ? 'primary' : ''} onClick={() => pick({ kind: 'custom', image: i.file })}>
                <img src={furnitureImageUrl(view.code, i.file, imageKey)} alt="" width={34} height={34} />
                <span>{i.name}</span>
              </button>
              <button
                className="danger"
                title={`${i.name} törlése`}
                aria-label={`${i.name} törlése`}
                onClick={() => {
                  if (!confirm(`Törlöd a képet: ${i.name}? Minden ilyen tárgy eltűnik a pályáról és a mentett jelenetekből.`)) return;
                  send({ type: 'removeFurnitureImage', file: i.file });
                  if (state?.place?.image === i.file) setState({ place: null, selectedId: null });
                }}
              >
                ✕
              </button>
            </div>
          ))}
      </div>
      {group === 'Saját' && (
        <>
          <p className="muted small">
            Felülnézeti, átlátszó hátterű kép (PNG vagy WebP) a legjobb. Legfeljebb {FURNITURE_LIMITS.images} kép fér egy kalandba, a nagyokat a böngésző
            lekicsinyíti.
          </p>
          <input
            ref={input}
            type="file"
            accept="image/png,image/webp,image/jpeg,image/gif"
            hidden
            aria-label="Saját tárgykép"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <div className="btn-row">
            <button disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'Feltöltés…' : '+ Saját kép'}
            </button>
          </div>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
