import { CARRIED, FURNITURE, carriedLight, type ClientMsg, type RoomView, type TokenView } from '@rpg/shared';
import { NumInput } from './Panels';

/** The light the creature carries (it goes with the token), and how far it sees without any. */
export function LightPanel({ view, send, token }: { view: RoomView; send: (m: ClientMsg) => void; token: TokenView | null }) {
  const isDm = view.you.role === 'dm';
  if (!token || !(isDm || token.ownerId === view.you.playerId)) return null;
  const { ambient } = view.battle;
  const patch = (p: Extract<ClientMsg, { type: 'updateToken' }>['patch']) => send({ type: 'updateToken', id: token.id, patch: p });
  const choice = (kind: (typeof CARRIED)[number] | null, name: string, title: string) => (
    <button
      key={name}
      className={(token.carries ?? null) === kind ? 'primary' : ''}
      aria-pressed={(token.carries ?? null) === kind}
      title={title}
      onClick={() => patch({ carries: kind })}
    >
      {name}
    </button>
  );
  const own = token.darkvision !== undefined;
  return (
    <section className="panel light-panel">
      <h3>Fény: {token.name}</h3>
      <div className="btn-row" role="group" aria-label="Mit visz a kezében">
        {choice(null, 'Nincs', 'Nem visz fényt')}
        {CARRIED.map((kind) => choice(kind, FURNITURE.find((f) => f.id === kind)!.name, `${carriedLight(kind)} lábra világít`))}
      </div>
      <p className="muted small">
        {token.carries ? `${carriedLight(token.carries)} lábra világít, és vele megy.` : 'Nem visz fényt.'}
        {token.carries && token.hidden && ' Amíg rejtett, a fénye sem látszik.'}
        {!ambient && ' Nappal van a pályán, most nem számít.'}
      </p>
      {token.kind === 'pc' && (
        <p>
          Sötétlátás: <b>{token.darkvisionFt ? `${token.darkvisionFt} láb` : 'nincs'}</b>
          {own && <span className="muted small"> (a DM állította be)</span>}
        </p>
      )}
      {token.kind === 'pc' && isDm && (
        <div className="btn-row">
          <label className="inline small">
            Átírás (láb):
            <NumInput value={token.darkvisionFt ?? 0} min={0} max={300} width={64} onCommit={(n) => patch({ darkvision: n })} />
          </label>
          {own && <button onClick={() => patch({ darkvision: null })}>Vissza a lap szerintire</button>}
        </div>
      )}
    </section>
  );
}
