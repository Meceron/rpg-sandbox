import { COVER_MARKS, COVER_NAMES, cleanCover, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';

type Send = (m: ClientMsg) => void;

/**
 * The tactical states of a creature: the cover the DM marks by hand (the map's walls and creatures give theirs by themselves, at each
 * attack).
 */
export function TacticsPanel({ view, send, token }: { view: RoomView; send: Send; token: TokenView }) {
  const isDm = view.you.role === 'dm';
  const rule = (action: string, payload: Record<string, unknown>) => send({ type: 'rule', action, payload: { id: token.id, ...payload } });
  const rows = [];
  if (isDm)
    rows.push(
      <label key="cover" title="A térkép falai és a lények maguktól adnak fedezéket; ez a kézzel jelölt (alacsony fal, bútor, lőrés)">
        🧱 Fedezék:{' '}
        <select className="small" value={token.cover ?? ''} onChange={(e) => rule('cover', { cover: cleanCover(e.target.value) ?? null })}>
          <option value="">csak a térképé</option>
          {COVER_MARKS.map((c) => (
            <option key={c} value={c}>
              {COVER_NAMES[c]}
            </option>
          ))}
        </select>
      </label>,
    );
  else if (token.cover) rows.push(<span key="cover">🧱 {COVER_NAMES[token.cover]}</span>);
  if (!rows.length) return null;
  return <div className="tactics small">{rows}</div>;
}
