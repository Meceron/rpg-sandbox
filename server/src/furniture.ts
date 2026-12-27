// The furniture of the battle map: the DM's messages, and the pictures of their own the DM uploads for it.
import { randomBytes } from 'node:crypto';
import { FURNITURE_LIMITS, inBounds, sanitizeFurniture, type ClientMsg, type FurnitureImage } from '@rpg/shared';
import { type Actor, type Room, UserError, heroCells } from './room-core';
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
      // a change of a piece: what the message leaves out stays
      const item = sanitizeFurniture(old >= 0 ? { ...list[old], ...msg.item } : { ...msg.item, id: undefined }, newId);
      if (!item) throw new UserError('Ismeretlen tárgy.');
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
    case 'removeFurnitureImage': {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
      room.furnitureImages = (room.furnitureImages ?? []).filter((x) => x.file !== msg.file);
      // the things drawn with it go too, on the table and in the saved scenes
      if (b.furniture) b.furniture = b.furniture.filter((x) => x.image !== msg.file);
      for (const s of room.adventure.scenes) if (s.battle?.furniture) s.battle.furniture = s.battle.furniture.filter((x) => x.image !== msg.file);
      return true;
    }
    default:
      return false;
  }
}
