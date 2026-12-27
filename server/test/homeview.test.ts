import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCharacter } from '@rpg/shared';
import { heroNames, roomSummary } from '../src/homeView';
import { addPlayer, catalogOf, createRoom, getCharacterBook, handleMessage } from '../src/rooms';

test('the home page’s lines: role, the user’s own heroes only, and a hero’s race and class by name', () => {
  const room = createRoom('HOME1', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-home-1');
  const other = addPlayer(room, 'Thrall', 'u-home-2');
  const c = sanitizeCharacter(
    { name: 'Lyra', raceId: 'elf', classId: 'wizard', level: 3 },
    catalogOf('dnd5e-wow'),
    { id: 'home-lyra', ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => 'h1',
  );
  getCharacterBook().put(c);
  handleMessage(room, { role: 'player', playerId: p.id }, { type: 'attachCharacter', characterId: c.id });

  const mine = roomSummary(room, p.id, 'Tirion');
  assert.deepEqual(mine, { code: 'HOME1', name: 'Teszt', rulesetId: 'dnd5e-wow', role: 'player', owner: 'Tirion', players: 2, heroes: ['home-lyra'] });
  assert.deepEqual(roomSummary(room, other.id, 'Tirion').heroes, [], 'nobody is told of the heroes of the others here');
  assert.equal(roomSummary(room, 'u-dm', 'Tirion').role, 'dm');

  const cat = catalogOf('dnd5e-wow');
  assert.deepEqual(heroNames(c), {
    id: 'home-lyra',
    race: cat.races.find((r) => r.id === 'elf')!.name,
    className: cat.classes.find((k) => k.id === 'wizard')!.name,
  });
});
