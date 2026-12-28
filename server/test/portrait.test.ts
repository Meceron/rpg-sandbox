import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portraitUrl, sanitizeCharacter, type Character } from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCharacterBook, handleMessage, refreshCharacterTokens, type Actor as RoomActor } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: RoomActor = { role: 'dm', playerId: null };
let seq = 0;

function makeCharacter(ownerId: string, partial: object = {}, portrait?: string): Character {
  const c = sanitizeCharacter(partial, catalogOf('dnd5e-wow'), { id: `pc${++seq}`, ownerId, rulesetId: 'dnd5e-wow', portrait }, () => `e${++seq}`);
  getCharacterBook().put(c);
  return c;
}

test('sanitizeCharacter: the portrait comes from the stored character, never from the client', () => {
  const cat = catalogOf('dnd5e-wow');
  const base = { id: 'x1', ownerId: 'u1', rulesetId: 'dnd5e-wow' };
  assert.equal(
    sanitizeCharacter({ name: 'A', portrait: '0123456789abcdef.png' }, cat, base, () => 'e').portrait,
    undefined,
    'a sheet save cannot set a picture',
  );
  assert.equal(
    sanitizeCharacter({ name: 'A', portrait: 'evil.png' }, cat, { ...base, portrait: '0123456789abcdef.png' }, () => 'e').portrait,
    '0123456789abcdef.png',
    'and cannot change the stored one',
  );
  // the figure of the sheet goes by the same rule, beside the portrait
  const pictured = sanitizeCharacter(
    { name: 'A', figure: 'evil.png' },
    cat,
    { ...base, portrait: '0123456789abcdef.png', figure: 'fedcba9876543210.webp' },
    () => 'e',
  );
  assert.deepEqual([pictured.portrait, pictured.figure], ['0123456789abcdef.png', 'fedcba9876543210.webp']);
  assert.equal(sanitizeCharacter({ name: 'A', figure: '0123456789abcdef.png' }, cat, base, () => 'e').figure, undefined);
  assert.equal(portraitUrl('a b.png', 't&k'), '/api/portraits/a%20b.png?k=t%26k');
});

test('a sheet saved in the adventure keeps both pictures, and the token never wears the figure', () => {
  const room = createRoom('POR002', 'Teszt', 'dnd5e-wow', 'u-dm');
  const a = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const actor: RoomActor = { role: 'player', playerId: a.id };
  const hero = makeCharacter(a.id, { name: 'Lyra', raceId: 'elf', classId: 'wizard' }, '0123456789abcdef.webp');
  getCharacterBook().put({ ...hero, figure: 'fedcba9876543210.webp' });
  handleMessage(room, actor, { type: 'attachCharacter', characterId: hero.id });
  handleMessage(room, actor, { type: 'spawnCharacter', id: hero.id });
  handleMessage(room, actor, { type: 'saveCharacter', character: { ...hero, notes: 'új', figure: 'aaaaaaaaaaaaaaaa.png' } });
  const kept = getCharacterBook().get(hero.id)!;
  assert.deepEqual([kept.notes, kept.portrait, kept.figure], ['új', '0123456789abcdef.webp', 'fedcba9876543210.webp']);
  assert.equal(room.battle.tokens.find((t) => t.characterId === hero.id)!.portrait, '0123456789abcdef.webp');
});

test("portraits: the token takes the character's picture, the whole party sees the public card", () => {
  const room = createRoom('POR001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const a = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const b = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const actorA: RoomActor = { role: 'player', playerId: a.id };
  const actorB: RoomActor = { role: 'player', playerId: b.id };
  const hero = makeCharacter(a.id, { name: 'Lyra', raceId: 'elf', classId: 'wizard', level: 3 }, '0123456789abcdef.webp');
  const mate = makeCharacter(b.id, { name: 'Gor', raceId: 'orc', classId: 'fighter', level: 2 });
  handleMessage(room, actorA, { type: 'attachCharacter', characterId: hero.id });
  handleMessage(room, actorB, { type: 'attachCharacter', characterId: mate.id });
  handleMessage(room, actorA, { type: 'spawnCharacter', id: hero.id });
  handleMessage(room, actorB, { type: 'spawnCharacter', id: mate.id });

  const tok = (name: string) => room.battle.tokens.find((t) => t.name === name)!;
  assert.equal(tok('Lyra').portrait, '0123456789abcdef.webp', 'the token wears the picture');
  assert.equal(tok('Gor').portrait, undefined, 'a character without a picture keeps the initials');
  // every player (not only the owner) gets the token's picture in the view
  assert.equal(buildView(room, actorB, new Set()).battle.tokens.find((t) => t.name === 'Lyra')!.portrait, '0123456789abcdef.webp');

  // the party cards: everybody sees every hero (the sheets themselves stay private)
  const cards = buildView(room, actorB, new Set()).party;
  assert.deepEqual(
    cards.map((c) => [c.name, c.playerName, c.className, c.level, c.portrait ?? null]),
    [
      ['Lyra', 'Arthas', 'Varázsló', 3, '0123456789abcdef.webp'],
      ['Gor', 'Thrall', 'Harcos', 2, null],
    ].map((r) => r) as never,
  );
  assert.equal(buildView(room, actorB, new Set()).characters.length, 1, 'a player still only gets their own sheet');
  assert.equal(cards[0].tokenId, tok('Lyra').id);

  // a new picture (the upload route puts the character and refreshes the tokens), and removing it
  getCharacterBook().put({ ...hero, portrait: 'fedcba9876543210.png' });
  refreshCharacterTokens(room, getCharacterBook().get(hero.id)!);
  assert.equal(tok('Lyra').portrait, 'fedcba9876543210.png');
  const { portrait: _gone, ...bare } = getCharacterBook().get(hero.id)!;
  getCharacterBook().put(bare);
  refreshCharacterTokens(room, getCharacterBook().get(hero.id)!);
  assert.equal(tok('Lyra').portrait, undefined, 'removing the picture takes it off the token');
  assert.equal(buildView(room, dm, new Set()).party[0].portrait, undefined);
});

import { detectImage } from '../src/images';
import { portraitFor } from '../src/seed/portraits';

test('generated badges: a real PNG under the upload limit, the same for the same hero, different for different classes', () => {
  const a = portraitFor('Lyra Napfény', 'elf', 'mage');
  assert.equal(detectImage(a)?.ext, 'png');
  assert.ok(a.length > 5_000 && a.length < 1024 * 1024, `size ${a.length}`);
  assert.ok(a.equals(portraitFor('Lyra Napfény', 'elf', 'mage')), 'deterministic');
  for (const cls of ['mage', 'warrior', 'paladin', 'priest', 'rogue', 'shaman', 'unknown'])
    assert.equal(detectImage(portraitFor('X', 'human', cls))?.ext, 'png', cls);
  assert.ok(!a.equals(portraitFor('Lyra Napfény', 'elf', 'warrior')), 'the class changes the picture');
});
