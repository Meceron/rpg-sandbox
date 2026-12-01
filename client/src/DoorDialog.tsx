import { useState } from 'react';
import { parseTerrainRows, terrainAt, type ClientMsg, type DoorLock, type RoomView, type Terrain } from '@rpg/shared';

/**
 * The lock of a door. The DM (Alt + right click on a door) sets how hard the lock is to pick and the name of its key, or takes the lock
 * off; a player (right click on a locked door that has a lock) opens it with the key, by picking it or by breaking it. The result comes
 * back in the log.
 */
export function DoorDialog({
  view,
  send,
  cell,
  onClose,
}: {
  view: RoomView;
  send: (m: ClientMsg) => void;
  cell: { q: number; r: number };
  onClose: () => void;
}) {
  const isDm = view.you.role === 'dm';
  const b = view.battle;
  const terrain = terrainAt(parseTerrainRows(b.terrainRows, b.cols, b.rows), cell.q, cell.r);
  const lock = b.locks[`${cell.q},${cell.r}`];
  const act = (m: ClientMsg) => {
    send(m);
    onClose();
  };
  const open = (method: 'key' | 'pick' | 'force') => act({ type: 'openLock', q: cell.q, r: cell.r, method });

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 420 }}>
        <div className="modal-head">
          <h2>{terrain === 'lockeddoor' ? '🔒 Zárt ajtó' : '🚪 Ajtó'}</h2>
          <button onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: 16 }}>
          {isDm ? (
            <LockForm terrain={terrain} lock={lock} onSet={(l) => act({ type: 'setDoorLock', q: cell.q, r: cell.r, lock: l })} />
          ) : (
            <>
              <p className="muted small">Ez az ajtó zárva van. A hősödnek az ajtó mellett kell állnia.</p>
              <div className="btn-row">
                <button onClick={() => open('key')}>🔑 Kulcs használata</button>
                <button onClick={() => open('pick')} title="Ügyesség (Zsebmetszés) próba a zár nehézsége ellen">
                  🗝 Zár feltörése
                </button>
                <button onClick={() => open('force')} title="Erő (Atlétika) próba, öt ponttal nehezebb; mindenki hallja">
                  🔨 Betörés
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * What the DM sets on a door: how hard the lock is to pick and the name of its key (or none), or the lock taken off (the door stays bolted).
 * Used in the room (the message goes to the server) and in the world editor (the map's saved layout).
 */
export function LockForm({ terrain, lock, onSet }: { terrain: Terrain; lock: Partial<DoorLock> | undefined; onSet: (lock: DoorLock | null) => void }) {
  const [dc, setDc] = useState(lock?.dc ?? 15);
  const [key, setKey] = useState(lock?.key ?? '');
  return (
    <>
      <p className="muted small">
        {terrain === 'lockeddoor'
          ? lock
            ? `Zárral zárva (nehézség ${lock.dc}${lock.key ? `, kulcs: ${lock.key}` : ', kulcs nincs'}).`
            : 'Reteszelve: csak te nyithatod (Shift + jobb klikk). A hősök nem tudják feltörni.'
          : 'Nincs zárva.'}
      </p>
      <label>
        Nehézség (DC, 5–30)
        <input type="number" min={5} max={30} value={dc} onChange={(e) => setDc(Number(e.target.value))} />
      </label>
      <label>
        Kulcs neve (üresen: nincs kulcs, csak feltörni lehet)
        <input value={key} maxLength={40} onChange={(e) => setKey(e.target.value)} placeholder="pl. Vaskulcs" />
        <span className="muted small">A hős a karakterlapja felszerelés-listájában ilyen nevű tárgyat kell hordjon.</span>
      </label>
      <div className="btn-row">
        <button className="primary" onClick={() => onSet({ dc, ...(key.trim() ? { key: key.trim() } : {}) })}>
          🔒 {lock ? 'Zár módosítása' : 'Zár ráhelyezése'}
        </button>
        {lock && <button onClick={() => onSet(null)}>Zár levétele (retesz marad)</button>}
      </div>
    </>
  );
}

/** The lock dialog of the world editor: the same form in its own window. */
export function LockDialog({
  terrain,
  lock,
  onSet,
  onClose,
}: {
  terrain: Terrain;
  lock: Partial<DoorLock> | undefined;
  onSet: (lock: DoorLock | null) => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 420 }}>
        <div className="modal-head">
          <h2>{terrain === 'lockeddoor' ? '🔒 Zárt ajtó' : '🚪 Ajtó'}</h2>
          <button onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: 16 }}>
          <LockForm
            terrain={terrain}
            lock={lock}
            onSet={(l) => {
              onSet(l);
              onClose();
            }}
          />
        </div>
      </div>
    </div>
  );
}
