// Locks on doors. A locked door (terrain "lockeddoor") is either a BOLT (retesz: no lock entry, only the DM draws it back) or has a
// LOCK (zár: an entry in battle.locks with a difficulty and, optionally, the name of the key). A hero next to a locked door with a lock can
//   key    use the key (an item of their character with the lock's key name),
//   pick   pick it: a d20 + Sleight of Hand against the lock's DC,
//   force  break it down: a d20 + Athletics against the lock's DC + 5 (and everybody hears it).
// Opening a lock turns the door into an ordinary closed door (walking through it opens it) and the lock is gone.
import { deriveStats, distance, hexKey, inBounds, terrainAt, type ClientMsg, type DoorLock, type Token } from '@rpg/shared';
import { type Actor, type Room, UserError, addLog, catalogOf, cleanStr, clampInt, getCharacterBook, publicName } from './room-core';

type Msg<T extends ClientMsg['type']> = Extract<ClientMsg, { type: T }>;

let rng: () => number = Math.random;
/** Replace the dice of the lock checks (tests). */
export const setLockRng = (f: () => number) => (rng = f);

/** Forget the locks of cells that are no longer locked doors (the DM painted over them). */
export function tidyLocks(b: Room['battle']): void {
  if (!b.locks) return;
  for (const k of Object.keys(b.locks)) {
    const [q, r] = k.split(',').map(Number);
    if (terrainAt(b.terrain, q, r) !== 'lockeddoor') delete b.locks[k];
  }
  if (!Object.keys(b.locks).length) delete b.locks;
}

const cellOf = (msg: { q: unknown; r: unknown }, b: Room['battle']): { q: number; r: number; key: string } => {
  const q = Math.round(Number(msg.q));
  const r = Math.round(Number(msg.r));
  if (!inBounds(b.cols, b.rows, q, r)) throw new UserError('A pályán kívül van.');
  return { q, r, key: hexKey(q, r) };
};

/** DM: put a lock on a door (it becomes locked), change it, or take the lock off (the door stays bolted). */
export function setDoorLock(room: Room, msg: Msg<'setDoorLock'>): void {
  const b = room.battle;
  const cell = cellOf(msg, b);
  const here = terrainAt(b.terrain, cell.q, cell.r);
  if (here !== 'door' && here !== 'opendoor' && here !== 'lockeddoor') throw new UserError('Itt nincs ajtó.');
  if (msg.lock === null || msg.lock === undefined) {
    if (b.locks) delete b.locks[cell.key];
    tidyLocks(b);
    return;
  }
  const lock: DoorLock = { dc: clampInt(msg.lock.dc, 5, 30, 15) };
  const key = cleanStr(msg.lock.key, 40);
  if (key) lock.key = key;
  b.terrain[cell.key] = 'lockeddoor';
  (b.locks ??= {})[cell.key] = lock;
}

const bonusOf = (room: Room, token: Token, skill: 'sleight-of-hand' | 'athletics'): number => {
  const c = token.characterId ? getCharacterBook().get(token.characterId) : undefined;
  if (c) {
    const total = deriveStats(c, catalogOf(room.rulesetId, room.worldId)).skills.find((s) => s.id === skill)?.total;
    if (typeof total === 'number') return total;
  }
  return skill === 'sleight-of-hand' ? token.initBonus : 0; // a token without a sheet: its initiative bonus is its Dexterity modifier
};

const hasKey = (token: Token, name: string): boolean => {
  const c = token.characterId ? getCharacterBook().get(token.characterId) : undefined;
  const want = name.trim().toLowerCase();
  return !!c?.equipment.some((e) => e.name.trim().toLowerCase() === want && e.qty > 0);
};

/** A hero tries to open a lock (see the top of the file). The DM may do it for any token (`tokenId`); a player for their own hero next to the door. */
export function openLock(room: Room, actor: Actor, msg: Msg<'openLock'>): void {
  const b = room.battle;
  const cell = cellOf(msg, b);
  if (terrainAt(b.terrain, cell.q, cell.r) !== 'lockeddoor') throw new UserError('Ez az ajtó nincs bezárva.');
  const lock = b.locks?.[cell.key];
  if (!lock) throw new UserError('Ez az ajtó reteszelt: a zárat nem lehet feltörni, csak a DM nyithatja.');

  const near = (t: Token) => !t.dead && distance({ q: t.q, r: t.r }, cell) <= 1;
  let token: Token | undefined;
  if (actor.role === 'dm') {
    token = b.tokens.find((t) => t.id === msg.tokenId);
    if (!token) throw new UserError('Add meg, melyik token próbálkozik.');
  } else {
    const mine = b.tokens.filter((t) => t.kind === 'pc' && t.ownerId === actor.playerId && near(t));
    token = msg.tokenId ? mine.find((t) => t.id === msg.tokenId) : mine[0];
    if (!token) throw new UserError('A hősödnek az ajtó mellett kell állnia.');
  }
  const who = publicName(token);

  const open = (how: string) => {
    b.terrain[cell.key] = 'door';
    delete b.locks![cell.key];
    tidyLocks(b);
    addLog(room, how);
  };

  if (msg.method === 'key') {
    if (!lock.key) throw new UserError('Ehhez a zárhoz nincs kulcs: fel kell törni.');
    if (!hasKey(token, lock.key)) throw new UserError(actor.role === 'dm' ? `${who}-nál nincs meg a kulcs (${lock.key}).` : 'Nincs nálad a megfelelő kulcs.');
    open(`🔑 ${who} kinyitotta a zárat a kulccsal.`);
    return;
  }
  if (msg.method !== 'pick' && msg.method !== 'force') throw new UserError('Ismeretlen mód.');

  const force = msg.method === 'force';
  const dc = lock.dc + (force ? 5 : 0);
  const roll = 1 + Math.floor(rng() * 20);
  const bonus = bonusOf(room, token, force ? 'athletics' : 'sleight-of-hand');
  const total = roll + bonus;
  const sum = `${roll}${bonus >= 0 ? '+' : '−'}${Math.abs(bonus)} = ${total}`;
  if (total >= dc) {
    open(force ? `🔨 ${who} nagy robajjal betörte a zárat (${sum}).` : `🗝 ${who} feltörte a zárat (${sum}).`);
  } else {
    addLog(room, force ? `🔨 ${who} nekifeszül az ajtónak, de nem enged (${sum}).` : `🗝 ${who} nem boldogul a zárral (${sum}).`);
    addLog(room, `🔒 A zár nehézsége ${dc}, ${who} dobása ${total}.`, true);
  }
}
