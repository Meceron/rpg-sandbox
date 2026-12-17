// Chests of the battle map and the need / greed rolls for what is in them.
import { randomBytes, randomInt } from 'node:crypto';
import {
  CHEST_LIMITS,
  addCoins,
  coinText,
  coinValue,
  inBounds,
  lootWinner,
  sanitizeChest,
  splitCoins,
  terrainAt,
  type Character,
  type ClientMsg,
  type LootItem,
  type LootRoll,
} from '@rpg/shared';
import { type Actor, type Room, UserError, addLog, getCharacterBook, isDmCharacter } from './room-core';

let rng = () => randomInt(1, 101);
/** Tests only. */
export const setLootRng = (f: (() => number) | null) => (rng = f ?? (() => randomInt(1, 101)));

const newId = () => randomBytes(4).toString('hex');

/** The party's heroes the coins and the loot rolls are shared among (a DM character is not one of them: the DM gives it its share by hand). */
const heroesOf = (room: Room): Character[] =>
  [...new Set(Object.values(room.attached).flat())].map((id) => getCharacterBook().get(id)).filter((c): c is Character => !!c && !isDmCharacter(room, c));

/** Put a found item on a hero's equipment (the same item stacks). False: the list is full. */
export function giveItem(c: Character, item: LootItem): boolean {
  const same = c.equipment.find((e) => e.name === item.name && e.kind === item.kind && e.ac === item.ac);
  if (same) same.qty = Math.min(9999, same.qty + item.qty);
  else if (c.equipment.length >= 80) return false;
  else
    c.equipment.push({
      id: newId(),
      name: item.name,
      qty: item.qty,
      kind: item.kind,
      equipped: false,
      ac: item.ac,
      dexCap: item.dexCap,
      ...(item.itemId ? { itemId: item.itemId } : {}),
    });
  return true;
}

const find = (room: Room, id: unknown) => {
  const chest = room.battle.chests?.find((x) => x.id === id);
  if (!chest) throw new UserError('Nincs ilyen láda.');
  return chest;
};

const ensureDm = (actor: Actor) => {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM teheti meg.');
};

function resolve(room: Room, roll: LootRoll): void {
  const book = getCharacterBook();
  const here = new Set(heroesOf(room).map((c) => c.id));
  const asked = roll.eligible.filter((e) => here.has(e.characterId));
  const answers = asked.flatMap((e) => (roll.choices[e.characterId] ? [{ characterId: e.characterId, ...roll.choices[e.characterId] }] : []));
  const nameOf = (id: string) => roll.eligible.find((e) => e.characterId === id)?.name ?? '?';
  const label = roll.item.qty > 1 ? `${roll.item.qty}× ${roll.item.name}` : roll.item.name;
  room.lootRolls = (room.lootRolls ?? []).filter((r) => r.id !== roll.id);
  const rolled = answers.filter((a) => a.choice !== 'pass');
  if (rolled.length) addLog(room, `🎲 ${label}: ${rolled.map((a) => `${nameOf(a.characterId)} ${a.choice} ${a.roll}`).join(', ')}`);
  const winner = lootWinner(rolled, () => rng());
  const hero = winner && book.get(winner.characterId);
  if (!hero) return addLog(room, `📦 ${label}: senki sem kérte.`);
  const next = structuredClone(hero);
  if (!giveItem(next, roll.item)) return addLog(room, `📦 ${label}: ${hero.name} felszerelés-listája tele van, a DM adhatja oda újra.`);
  book.put(next);
  addLog(room, `🏆 ${next.name} nyerte: ${label} (${winner.choice} ${winner.roll})`);
}

const settled = (room: Room, roll: LootRoll) => {
  const here = new Set(heroesOf(room).map((c) => c.id));
  return roll.eligible.every((e) => !here.has(e.characterId) || roll.choices[e.characterId]);
};

export function chestMessage(room: Room, actor: Actor, msg: ClientMsg): boolean {
  const b = room.battle;
  switch (msg.type) {
    case 'saveChest': {
      ensureDm(actor);
      const chest = sanitizeChest(msg.chest, newId);
      if (!chest || !inBounds(b.cols, b.rows, chest.q, chest.r)) throw new UserError('A pályán kívül van.');
      if (terrainAt(b.terrain, chest.q, chest.r) === 'wall') throw new UserError('Falra nem lehet ládát tenni.');
      const list = (b.chests ??= []);
      const old = list.findIndex((x) => x.id === chest.id);
      if (old >= 0) {
        if (list[old].opened) throw new UserError('Ez a láda már nyitva van.');
        list[old] = { ...chest, revealed: list[old].revealed, opened: false };
      } else if (list.length >= CHEST_LIMITS.chests) throw new UserError('Nincs hely több ládának.');
      else list.push({ ...chest, revealed: false, opened: false });
      return true;
    }
    case 'removeChest':
      ensureDm(actor);
      b.chests = (b.chests ?? []).filter((x) => x.id !== msg.id);
      return true;
    case 'revealChest': {
      ensureDm(actor);
      const chest = find(room, msg.id);
      chest.revealed = !!msg.revealed;
      if (chest.revealed) addLog(room, `📦 A csapat rátalált: ${chest.name}.`);
      return true;
    }
    case 'openChest': {
      ensureDm(actor);
      const chest = find(room, msg.id);
      if (chest.opened) throw new UserError('Ez a láda már nyitva van.');
      const heroes = heroesOf(room);
      if (!heroes.length) throw new UserError('Nincs karakter a kalandban.');
      chest.opened = true;
      chest.revealed = true;
      addLog(room, `🗝 Kinyílt: ${chest.name}.`);
      if (coinValue(chest.coins)) {
        const { each, rest } = splitCoins(chest.coins, heroes.length);
        for (const h of heroes) getCharacterBook().put({ ...h, coins: addCoins(h.coins, each) });
        addLog(room, `💰 ${coinText(chest.coins)} a csapatnak, fejenként ${coinText(each)}${coinValue(rest) ? ` (maradt ${coinText(rest)})` : ''}`);
      }
      const eligible = heroes.map((h) => ({ characterId: h.id, name: h.name }));
      for (const item of chest.items) (room.lootRolls ??= []).push({ id: newId(), item: structuredClone(item), eligible, choices: {} });
      return true;
    }
    case 'lootChoice': {
      const roll = room.lootRolls?.find((r) => r.id === msg.rollId);
      if (!roll) throw new UserError('Ez a sorsolás már lezárult.');
      const c = getCharacterBook().get(String(msg.characterId));
      if (!c || !roll.eligible.some((e) => e.characterId === c.id)) throw new UserError('Ez a karakter nem vesz részt a sorsolásban.');
      if (actor.role !== 'dm' && c.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
      if (roll.choices[c.id]) throw new UserError('Erre a tárgyra már válaszoltál.');
      if (!['need', 'greed', 'pass'].includes(msg.choice)) throw new UserError('Need, greed vagy passz.');
      roll.choices[c.id] = { choice: msg.choice, roll: msg.choice === 'pass' ? 0 : rng() };
      if (settled(room, roll)) resolve(room, roll);
      return true;
    }
    case 'closeLootRoll': {
      ensureDm(actor);
      const roll = room.lootRolls?.find((r) => r.id === msg.rollId);
      if (!roll) throw new UserError('Ez a sorsolás már lezárult.');
      resolve(room, roll);
      return true;
    }
    default:
      return false;
  }
}
