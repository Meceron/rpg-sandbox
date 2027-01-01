// The furniture of the battle map: the DM's messages, and the pictures of their own the DM uploads for it.
import { randomBytes } from 'node:crypto';
import { FURNITURE_LIMITS, inBounds, isStairs, sanitizeFurniture, stairsEnd, type ClientMsg, type FurnitureImage } from '@rpg/shared';
import { type Actor, type Room, UserError, heroCells } from './room-core';
import { keepingPlaces } from './passages';
import { discover } from './rooms';

const newId = () => randomBytes(4).toString('hex');

/** Called by the upload route: a picture that is already stored joins the adventure's own set. */
export function addFurnitureImage(room: Room, file: string, name: string): FurnitureImage {
  const list = (room.furnitureImages ??= []);
  if (list.length >= FURNITURE_LIMITS.images) throw new UserError(`Legfeljebb ${FURNITURE_LIMITS.images} saját tárgykép lehet egy kalandban.`);
  const image = { file, name: name.replace(/\s+/g, ' ').trim().slice(0, 40) || 'Saját tárgy' };
  list.push(image);
  return image;
}

export function furnitureMessage(room: Room, actor: Actor, msg: ClientMsg): boolean {
  const b = room.battle;
  switch (msg.type) {
    case 'saveFurniture': {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      const list = (b.furniture ??= []);
      const old = list.findIndex((x) => x.id === msg.item?.id);
      // a change of a piece: what the message leaves out stays (but moved to another cell it stands in the middle of that)
      const was = list[old];
      const moved = was && ((msg.item.q ?? was.q) !== was.q || (msg.item.r ?? was.r) !== was.r);
      const item = sanitizeFurniture(was ? { ...was, ...(moved ? { dx: 0 } : {}), ...msg.item } : { ...msg.item, id: undefined }, newId);
      if (!item) throw new UserError('Ismeretlen tárgy.');
      // stairs the DM puts down join the last ones that lead nowhere yet
      if (!was && isStairs(item.kind)) item.link = list.filter((f) => isStairs(f.kind) && f.link && !stairsEnd(list, f)).at(-1)?.link ?? `s-${newId()}`;
      if (!inBounds(b.cols, b.rows, item.q, item.r)) throw new UserError('A pályán kívül van.');
      if (item.image && !room.furnitureImages?.some((i) => i.file === item.image)) throw new UserError('Nincs ilyen saját kép.');
      if (old >= 0) list[old] = item;
      else if (list.length >= FURNITURE_LIMITS.items) throw new UserError('Nincs hely több tárgynak.');
      else list.push(item);
      if (b.ambient) discover(room, heroCells(room)); // a lamp was lit or moved
      return true;
    }
    case 'removeFurniture':
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      b.furniture = (b.furniture ?? []).filter((x) => x.id !== msg.id);
      return true;
    case 'clearFurniture':
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      delete b.furniture;
      return true;
    case 'swapFurniture': {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      if (!Array.isArray(msg.drop) || !Array.isArray(msg.add)) throw new UserError('Érvénytelen berendezés.');
      const drop = new Set(msg.drop);
      const kept = (b.furniture ?? []).filter((x) => !drop.has(x.id));
      const free = Math.max(0, FURNITURE_LIMITS.items - kept.length);
      const fresh = msg.add.slice(0, free).flatMap((x) => {
        const item = sanitizeFurniture({ ...x, id: undefined }, newId);
        return item && !item.image && inBounds(b.cols, b.rows, item.q, item.r) ? [item] : [];
      });
      if (kept.length + fresh.length) b.furniture = [...kept, ...fresh];
      else delete b.furniture;
      if (b.ambient) discover(room, heroCells(room));
      return true;
    }
    case 'removeFurnitureImage': {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      room.furnitureImages = (room.furnitureImages ?? []).filter((x) => x.file !== msg.file);
      // the things drawn with it go too, on the table and in the saved scenes
      if (b.furniture) b.furniture = b.furniture.filter((x) => x.image !== msg.file);
      keepingPlaces(room, () => {
        for (const s of room.adventure.scenes) if (s.battle?.furniture) s.battle.furniture = s.battle.furniture.filter((x) => x.image !== msg.file);
      });
      return true;
    }
    default:
      return false;
  }
}
