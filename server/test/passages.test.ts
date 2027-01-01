import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, offsetToAxial, sanitizeAdventure, terrainAt, type ClientMsg, type Passage } from '@rpg/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exportAdventure, mergeAdventure, readAdventureFile } from '../src/adventure-io';
import { addMap, addPlayer, createRoom, handleMessage, UserError, type Actor, type Room } from '../src/rooms';
import { joinRoom, splitRoom } from '../src/roomparts';
import { buildView } from '../src/roomView';
import { SceneTables } from '../src/scenetable';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row: number) => offsetToAxial(col, row);

/** Two scenes, a village (on the table, with two bandits, a chest and a door) and a cave (one spider, smaller), joined at a cave entrance. */
function world() {
  const room: Room = createRoom('PASS01', 'Teszt', 'dnd5e-wow', 'u-dm');
  const say = (msg: ClientMsg, who: Actor = dm) => handleMessage(room, who, msg);
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  const lay = (name: string, cols: number, rows: number) => {
    const map = addMap(room, name, `${name}.webp`);
    say({ type: 'setBattleBackground', mapId: map.id, opacity: 1, cols, rows });
    say({ type: 'clearTerrain' });
  };
  const foe = (name: string, col: number, row: number) => say({ type: 'addToken', token: { name, kind: 'npc', hp: 10, maxHp: 10, ...at(col, row) } });

  lay('barlang', 14, 10);
  say({ type: 'paint', cells: [{ ...at(1, 1), terrain: 'wall' }] });
  foe('Pók', 12, 8);
  say({ type: 'saveSceneBattle' });
  room.battle.tokens = [];

  lay('falu', 20, 16);
  say({ type: 'paint', cells: [{ ...at(5, 5), terrain: 'door' }] });
  say({ type: 'setEntrance', cell: at(2, 2) });
  foe('Bandita', 15, 12);
  foe('Vezér', 16, 12);
  say({ type: 'saveChest', chest: { ...at(8, 8), name: 'Láda' } } as ClientMsg);
  say({ type: 'saveSceneBattle' });
  const [cave, village] = room.adventure.scenes;
  say({ type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...at(3, 3) } });
  say({ type: 'addToken', token: { name: 'Jaina', kind: 'pc', ownerId: p.id, ...at(4, 3) } });
  const passage: Omit<Passage, 'id'> = {
    kind: 'cave',
    name: 'Sötét nyílás',
    ends: [
      { sceneId: village.id, ...at(18, 2) },
      { sceneId: cave.id, ...at(3, 5) },
    ],
  };
  const join = () => {
    say({ type: 'savePassage', passage });
    return room.adventure.passages!.at(-1)!.id;
  };
  const tokens = (kind: 'pc' | 'npc') =>
    room.battle.tokens
      .filter((t) => t.kind === kind)
      .map((t) => t.name)
      .sort();
  const named = (name: string) => room.battle.tokens.find((t) => t.name === name)!;
  return { room, say, player, cave, village, passage, join, tokens, named };
}

test('the party goes through together, stands beside the other end, and comes back to the place as it was left', () => {
  const { room, say, village, cave, join, tokens, named } = world();
  const id = join();
  say({ type: 'setFog', reveal: 'all' });
  say({ type: 'removeToken', id: named('Bandita').id }); // beaten
  say({ type: 'updateToken', id: named('Vezér').id, patch: { hp: 3 } });
  say({ type: 'toggleDoor', ...at(5, 5) });
  say({ type: 'removeChest', id: room.battle.chests![0].id } as ClientMsg);
  const explored = room.battle.fog!.explored;
  say({ type: 'usePassage', id });

  assert.deepEqual([room.battle.cols, room.battle.rows], [14, 10]);
  assert.equal(room.adventure.currentSceneId, cave.id);
  assert.deepEqual(tokens('npc'), ['Pók']);
  assert.deepEqual(tokens('pc'), ['Arthas', 'Jaina']);
  const end = at(3, 5);
  for (const t of room.battle.tokens.filter((x) => x.kind === 'pc')) {
    const away = Math.max(Math.abs(t.q - end.q), Math.abs(t.r - end.r), Math.abs(t.q + t.r - end.q - end.r));
    assert.equal(away, 1, 'beside the passage, not on it');
  }
  say({ type: 'moveToken', id: named('Pók').id, ...at(10, 5) });

  say({ type: 'usePassage', id });
  assert.equal(room.adventure.currentSceneId, village.id);
  assert.deepEqual(tokens('npc'), ['Vezér'], 'the beaten one stays beaten');
  assert.equal(named('Vezér').hp, 3);
  const door = at(5, 5);
  assert.equal(terrainAt(room.battle.terrain, door.q, door.r), 'opendoor');
  assert.equal(room.battle.chests?.length ?? 0, 0);
  assert.deepEqual(room.battle.fog!.explored, explored);

  say({ type: 'usePassage', id });
  assert.equal(hexKey(named('Pók').q, named('Pók').r), hexKey(at(10, 5).q, at(10, 5).r));
  assert.deepEqual(tokens('pc'), ['Arthas', 'Jaina']);
});

test('a place entered through a passage is explored from there, not from where the scene would start', () => {
  const { room, say, cave, join } = world();
  const id = join();
  cave.battle!.party = at(12, 2);
  cave.battle!.visionFt = 10;
  cave.battle!.fog = true;
  say({ type: 'usePassage', id });
  const seen = (col: number, row: number) => room.battle.fog!.explored[row]?.[col] === '1';
  assert.ok(seen(3, 5));
  assert.ok(!seen(12, 2));
});

test('starting a scene is from the beginning; a map the DM changed since counts instead of what is remembered', () => {
  const { room, say, village, join, tokens, named } = world();
  const id = join();
  say({ type: 'removeToken', id: named('Bandita').id });
  say({ type: 'usePassage', id });
  say({ type: 'startSceneBattle', sceneId: village.id });
  assert.deepEqual(tokens('npc'), ['Bandita', 'Vezér']);

  say({ type: 'removeToken', id: named('Bandita').id });
  say({ type: 'usePassage', id });
  const tables = new SceneTables(
    () => room,
    () => true,
  );
  const table = tables.open(room, village.id);
  tables.handle(table, dm, { type: 'addToken', token: { name: 'Őr', kind: 'npc', hp: 5, ...at(10, 10) } });
  say({ type: 'usePassage', id });
  assert.deepEqual(tokens('npc'), ['Bandita', 'Vezér', 'Őr']);
  tables.close(table);
});

test('a place left by starting another scene is remembered too', () => {
  const { say, cave, join, tokens, named } = world();
  const id = join();
  say({ type: 'removeToken', id: named('Bandita').id });
  say({ type: 'startSceneBattle', sceneId: cave.id });
  say({ type: 'usePassage', id });
  assert.deepEqual(tokens('npc'), ['Vezér']);
});

test('who follows a hero comes along; nobody goes in a fight; the DM only', () => {
  const { room, say, player, join, tokens, named } = world();
  const id = join();
  say({ type: 'updateToken', id: named('Bandita').id, patch: { follows: named('Arthas').id } });
  assert.throws(() => say({ type: 'usePassage', id }, player), UserError);
  say({ type: 'rollInitiative', ids: room.battle.tokens.map((t) => t.id) });
  say({ type: 'startCombat' });
  assert.throws(() => say({ type: 'usePassage', id }), /Harc közben/);
  say({ type: 'endCombat' });
  say({ type: 'usePassage', id });
  assert.deepEqual(tokens('npc'), ['Bandita', 'Pók']);
  say({ type: 'usePassage', id });
  assert.deepEqual(tokens('npc'), ['Bandita', 'Vezér'], 'once, not twice');
});

test('what does not join two places is refused', () => {
  const { room, say, player, village, cave, passage, join } = world();
  const ends = (a: object, b: object) => ({ type: 'savePassage', passage: { ...passage, ends: [a, b] } }) as unknown as ClientMsg;
  assert.throws(() => say({ type: 'savePassage', passage }, player), UserError);
  assert.throws(() => say(ends({ sceneId: cave.id, ...at(2, 2) }, { sceneId: cave.id, ...at(4, 4) })), /két különböző/);
  assert.throws(() => say(ends({ sceneId: cave.id, ...at(1, 1) }, { sceneId: village.id, ...at(4, 4) })), /Falra/);
  assert.throws(() => say(ends({ sceneId: cave.id, ...at(15, 2) }, { sceneId: village.id, ...at(4, 4) })), /kívül/);
  assert.throws(() => say(ends({ sceneId: 'nincs', ...at(2, 2) }, { sceneId: village.id, ...at(4, 4) })), /van pályája/);
  const id = join();
  assert.throws(join, /már van/);
  say({ type: 'savePassage', passage: { ...passage, id, name: 'Új név' } });
  assert.deepEqual(
    room.adventure.passages!.map((p) => [p.id, p.name]),
    [[id, 'Új név']],
  );
  say({ type: 'removePassage', id });
  assert.deepEqual(room.adventure.passages, []);
});

test('the players see an explored passage without where it leads, a secret one not until they went through', () => {
  const { room, say, player, passage, join } = world();
  const id = join();
  const seen = (who: Actor) => buildView(room, who, new Set()).battle.passages;
  assert.deepEqual(seen(player), [], 'not explored yet');
  assert.equal(seen(dm)[0].to, 'barlang');
  say({ type: 'setFog', reveal: 'all' });
  assert.deepEqual(seen(player), [{ id, ...at(18, 2), kind: 'cave', name: 'Sötét nyílás' }]);
  say({ type: 'savePassage', passage: { ...passage, id, secret: true } });
  assert.deepEqual(seen(player), []);
  assert.equal(seen(dm)[0].secret, true);
  say({ type: 'usePassage', id });
  assert.equal(seen(player).length, 1);
  assert.equal('scene' in buildView(room, player, new Set()).battle, false);
});

test('the adventure window keeps the passages, a deleted scene takes its own along; places and passages are stored', () => {
  const { room, say, village, join } = world();
  const id = join();
  say({ type: 'usePassage', id });
  assert.deepEqual(Object.keys(room.places!), [village.id]);
  const back = joinRoom(splitRoom(room));
  assert.deepEqual(JSON.parse(JSON.stringify(back)), JSON.parse(JSON.stringify(room)));
  const { passages: _, ...sent } = structuredClone(room.adventure);
  say({ type: 'saveAdventure', adventure: sent });
  assert.equal(room.adventure.passages!.length, 1);
  say({ type: 'saveAdventure', adventure: { ...sent, scenes: sent.scenes.filter((s) => s.id !== village.id) } });
  assert.equal(room.adventure.passages, undefined);
  assert.deepEqual(room.places, {});
});

test('a game started before passages existed: the table is recognized by its map', () => {
  const { room, say, village, join, tokens } = world();
  const id = join();
  delete room.battle.scene;
  room.adventure.currentSceneId = village.id;
  say({ type: 'usePassage', id });
  assert.deepEqual(tokens('npc'), ['Pók']);
});

test('a passage whose far scene lost its map leaves the table as it is', () => {
  const { room, say, cave, join } = world();
  const id = join();
  say({ type: 'dropSceneBattle', sceneId: cave.id });
  const before = structuredClone(room.battle);
  assert.throws(() => say({ type: 'usePassage', id }), /nincs pályája/);
  assert.deepEqual(room.battle, before);
});

test('the passages travel with the adventure file and join the new scenes when it is added to another adventure', () => {
  const { room, join } = world();
  join();
  const copy = sanitizeAdventure(JSON.parse(JSON.stringify(room.adventure)), () => 'uj');
  assert.deepEqual(copy.passages, room.adventure.passages);
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-pass-'));
  try {
    for (const s of room.adventure.scenes) s.battle!.mapId = ''; // (bare grids: there are no picture files here)
    room.world.maps = [];
    const target = createRoom('PASS02', 'Cél', 'dnd5e-wow', 'u-dm');
    mergeAdventure(target, readAdventureFile(exportAdventure(room, dir)), dir, 'PASSTMP1');
    const ids = target.adventure.scenes.map((s) => s.id);
    assert.equal(target.adventure.passages!.length, 1);
    assert.ok(target.adventure.passages![0].ends.every((e) => ids.includes(e.sceneId)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
