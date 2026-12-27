import { expect, test } from 'vitest';
import type { RoomSummary } from '../src/api';
import { firstChoice, keepChoice, lookOf, pickHero, pickRoom } from '../src/homeChoice';

const room = (code: string, role: 'dm' | 'player', heroes: string[]): RoomSummary => ({
  code,
  name: code,
  rulesetId: 'dnd5e',
  role,
  owner: 'x',
  players: 1,
  heroes,
});
const rooms = [room('DM1', 'dm', ['npc']), room('P1', 'player', ['lyra']), room('P2', 'player', ['lyra', 'mirel'])];
const ids = ['lyra', 'mirel', 'npc', 'free'];

test('at first the adventure opened last stands there with the hero in it, else the first one', () => {
  expect(firstChoice(rooms, ids, 'P1')).toEqual({ room: 'P1', hero: 'lyra' });
  expect(firstChoice(rooms, ids, 'GONE')).toEqual({ room: 'DM1', hero: null });
  expect(firstChoice([], ids, null)).toEqual({ room: null, hero: 'lyra' });
  expect(firstChoice([], [], null)).toEqual({ room: null, hero: null });
});

test('an adventure brings the player’s hero, a DM’s own extras are not who the DM is', () => {
  expect(pickRoom(rooms[2], ids)).toEqual({ room: 'P2', hero: 'lyra' });
  expect(pickRoom(rooms[0], ids)).toEqual({ room: 'DM1', hero: null });
});

test('a hero keeps the picked adventure when they are in it, else brings theirs, or none', () => {
  expect(pickHero('lyra', rooms, { room: 'P2', hero: 'mirel' })).toEqual({ room: 'P2', hero: 'lyra' });
  expect(pickHero('mirel', rooms, { room: 'P1', hero: 'lyra' })).toEqual({ room: 'P2', hero: 'mirel' });
  expect(pickHero('free', rooms, { room: 'P1', hero: 'lyra' })).toEqual({ room: null, hero: 'free' });
});

test('the choice survives a refresh, and moves on when what was picked is gone', () => {
  expect(keepChoice({ room: 'P2', hero: 'mirel' }, rooms, ids, null)).toEqual({ room: 'P2', hero: 'mirel' });
  expect(keepChoice({ room: null, hero: 'free' }, rooms, ids, null)).toEqual({ room: null, hero: 'free' });
  expect(keepChoice({ room: 'P2', hero: 'mirel' }, rooms, ['lyra'], null)).toEqual({ room: 'P2', hero: 'lyra' });
  expect(keepChoice({ room: 'P2', hero: 'mirel' }, rooms.slice(0, 2), ids, null)).toEqual({ room: null, hero: 'mirel' });
  expect(keepChoice({ room: 'P9', hero: null }, rooms, ids, 'P1')).toEqual({ room: 'P1', hero: 'lyra' });
});

test('the figure follows the class in both languages, an unknown one is a traveller', () => {
  expect(lookOf('Mágus').kind).toBe('robe');
  expect(lookOf('Paladin')).toMatchObject({ kind: 'mail' });
  expect(lookOf('Rogue').kind).toBe('leather');
  expect(lookOf('')).toEqual(lookOf('Csillaghajós'));
});
