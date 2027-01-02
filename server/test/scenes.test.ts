import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, mergeCatalogs, offsetToAxial, sanitizeAdventure, sanitizeSceneBattle, terrainToRows } from '@rpg/shared';
import { addMap, addPlayer, catalogOf, createRoom, getCatalog, handleMessage, setCatalog, UserError, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';
import { applySceneBattle, snapshotBattle } from '../src/scenes';

const dm: Actor = { role: 'dm', playerId: null };

const monster = (id: string) => ({
  id,
  name: id,
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 20,
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  initBonus: 1,
  saves: [],
  skills: [],
  senses: [],
  languages: [],
  resist: [],
  immune: [],
  vulnerable: [],
  conditionImmune: [],
  traits: [],
  actions: [],
  bonus: [],
  reactions: [],
  legendary: [],
});

/** A table with a picture, a painted wall and a door, two gnolls (one hidden) and a hero. */
function table() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [monster('gnoll')] }));
  const room: Room = createRoom('SCN001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  room.battle.cols = 16;
  room.battle.rows = 12;
  const map = addMap(room, 'Fogadó', 'inn.webp');
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.8, feetPerHex: 10, frame: { x: -0.5, y: 0, w: 30, h: 20 } });
  handleMessage(room, dm, {
    type: 'paint',
    cells: [
      { ...offsetToAxial(5, 5), terrain: 'wall' },
      { ...offsetToAxial(6, 5), terrain: 'door' },
      { ...offsetToAxial(7, 5), terrain: 'water' },
    ],
  });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...offsetToAxial(2, 8) } });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'gnoll', count: 2, hidden: false });
  const [a, b] = room.battle.tokens.filter((t) => t.monsterId === 'gnoll');
  handleMessage(room, dm, { type: 'moveToken', id: a.id, ...offsetToAxial(10, 3) });
  handleMessage(room, dm, { type: 'moveToken', id: b.id, ...offsetToAxial(11, 3) });
  handleMessage(room, dm, { type: 'updateToken', id: b.id, patch: { hidden: true } });
  return { room, map, p, done: () => setCatalog(prev) };
}

test('a scene from the battle: the picture, the grid and scale, the painted terrain, the enemies (the hidden one too) and where the party stands', () => {
  const { room, map, done } = table();
  try {
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    assert.equal(room.adventure.scenes.length, 1);
    const scene = room.adventure.scenes[0];
    assert.equal(scene.title, 'Fogadó', 'named after the map');
    const s = scene.battle!;
    assert.equal(s.mapId, map.id);
    assert.deepEqual([s.cols, s.rows, s.feetPerHex, s.opacity], [16, 12, 10, 0.8]);
    assert.equal(s.tokens.length, 2);
    assert.equal(s.tokens.filter((t) => t.hidden).length, 1);
    assert.ok(s.tokens.every((t) => t.monsterId === 'gnoll' && t.hp === 20));
    assert.deepEqual(s.party, offsetToAxial(2, 8));
    assert.ok(s.terrain[5].includes('#+~'), 'wall, door and water in a row');
    assert.ok(
      s.terrain.every((row) => !row.endsWith('.')),
      'trailing floor is not stored',
    );
  } finally {
    done();
  }
});

test('starting a scene puts the table back: terrain, picture, enemies; the heroes move next to the party start; other enemies are gone', () => {
  const { room, map, p, done } = table();
  try {
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const sceneId = room.adventure.scenes[0].id;
    // the table moves on: other terrain, other grid, the enemies killed, a stray goblin, the hero elsewhere
    handleMessage(room, dm, { type: 'clearTerrain' });
    handleMessage(room, dm, { type: 'resizeGrid', cols: 30, rows: 20 });
    room.battle.tokens = room.battle.tokens.filter((t) => t.kind === 'pc');
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Goblin', kind: 'npc', hp: 5, ...offsetToAxial(20, 15) } });
    const hero = room.battle.tokens.find((t) => t.kind === 'pc')!;
    handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...offsetToAxial(25, 18) });
    handleMessage(room, dm, { type: 'startSceneBattle', sceneId });
    const b = room.battle;
    assert.deepEqual([b.cols, b.rows, b.feetPerHex], [16, 12, 10]);
    assert.equal(b.background?.mapId, map.id);
    assert.equal(b.background?.opacity, 0.8);
    assert.deepEqual(b.background?.frame, { x: -0.5, y: 0, w: 30, h: 20 });
    assert.equal(b.terrain[hexKey(offsetToAxial(5, 5).q, offsetToAxial(5, 5).r)], 'wall');
    assert.equal(b.terrain[hexKey(offsetToAxial(6, 5).q, offsetToAxial(6, 5).r)], 'door');
    const npcs = b.tokens.filter((t) => t.kind === 'npc');
    assert.deepEqual(npcs.map((t) => t.name).sort(), ['gnoll 1', 'gnoll 2']);
    assert.equal(npcs.length, 2, 'the goblin of the other place is gone');
    assert.equal(npcs.filter((t) => t.hidden).length, 1);
    assert.ok(npcs.some((t) => t.q === offsetToAxial(10, 3).q && t.r === offsetToAxial(10, 3).r));
    const h = b.tokens.find((t) => t.id === hero.id)!;
    assert.ok(Math.abs(h.q - offsetToAxial(2, 8).q) + Math.abs(h.r - offsetToAxial(2, 8).r) <= 2, 'the hero is next to the party start');
    assert.equal(room.adventure.currentSceneId, sceneId);
    assert.equal(b.combat.active, false);
    assert.ok(buildView(room, { role: 'player', playerId: p.id }, new Set()).battle.fog, 'the fog starts over');
  } finally {
    done();
  }
});

test('saving into an existing scene replaces its battle; the DM only; refused without a picture; a vanished picture or monster stops the start', () => {
  const { room, map, p, done } = table();
  try {
    const player: Actor = { role: 'player', playerId: p.id };
    assert.throws(() => handleMessage(room, player, { type: 'saveSceneBattle' }), UserError);
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const scene = room.adventure.scenes[0];
    room.battle.tokens = room.battle.tokens.filter((t) => t.kind === 'pc');
    handleMessage(room, dm, { type: 'saveSceneBattle', sceneId: scene.id });
    assert.equal(room.adventure.scenes.length, 1, 'no second scene');
    assert.equal(scene.battle!.tokens.length, 0, 'the new state replaced the old');
    assert.throws(() => handleMessage(room, dm, { type: 'saveSceneBattle', sceneId: 'nincs' }), /Nincs ilyen jelenet/);
    assert.throws(() => handleMessage(room, player, { type: 'startSceneBattle', sceneId: scene.id }), UserError);
    // a scene with a monster the bestiary no longer has
    scene.battle!.tokens.push({
      monsterId: 'eltunt',
      name: 'Szellem',
      hp: 1,
      maxHp: 1,
      ac: 1,
      speed: 1,
      initBonus: 0,
      color: '#ffffff',
      hidden: false,
      q: 3,
      r: 3,
    });
    assert.throws(() => handleMessage(room, dm, { type: 'startSceneBattle', sceneId: scene.id }), /Hiányzik a bestiaryból: eltunt/);
    scene.battle!.tokens.pop();
    // the picture was deleted from the adventure
    handleMessage(room, dm, { type: 'deleteMap', id: map.id });
    assert.throws(() => handleMessage(room, dm, { type: 'startSceneBattle', sceneId: scene.id }), /képe már nincs meg/);
    // a table without a picture cannot be saved
    const plain = createRoom('SCN002', 'Teszt', 'dnd5e-wow', 'u-dm');
    assert.throws(() => handleMessage(plain, dm, { type: 'saveSceneBattle' }), /háttérképet/);
    assert.throws(() => handleMessage(room, dm, { type: 'startSceneBattle', sceneId: 'nincs' }), /nincs elmentett pálya/);
  } finally {
    done();
  }
});

test('the adventure editor keeps the saved battle; bad data is cleaned: sizes, unknown terrain characters, too many tokens', () => {
  const { room, done } = table();
  try {
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const draft = structuredClone(room.adventure);
    draft.scenes[0].title = 'Átnevezve';
    handleMessage(room, dm, { type: 'saveAdventure', adventure: draft });
    assert.equal(room.adventure.scenes[0].title, 'Átnevezve');
    assert.equal(room.adventure.scenes[0].battle?.tokens.length, 2, 'saving the text did not lose the battle');
    assert.equal(
      catalogOf(room.rulesetId).monsters.some((m) => m.id === 'gnoll'),
      true,
    );
  } finally {
    done();
  }
  const dirty = sanitizeSceneBattle({
    mapId: 'abc',
    cols: 9999,
    rows: 6,
    terrain: ['#x?#', 5, 'toolong'.repeat(100)],
    tokens: Array.from({ length: 150 }, (_, i) => ({ name: `T${i}`, q: i, r: 0, hp: 5, color: 'piros' })),
    party: { q: 'x', r: 1 },
  })!;
  assert.equal(dirty.cols, 150, 'clamped to the grid limit');
  assert.equal(dirty.terrain.length, 6);
  assert.ok(dirty.terrain.every((row) => row.length <= 150 && /^[.#~,+']*$/.test(row)));
  assert.equal(dirty.terrain[0].slice(0, 4), '#..#', 'unknown characters are floor');
  assert.equal(dirty.tokens.length, 100);
  assert.equal(dirty.tokens[0].color, '#e0524d', 'a bad colour falls back');
  assert.equal(dirty.party, null);
  assert.equal(sanitizeSceneBattle({ mapId: 'a b', cols: 10, rows: 10 }), null, 'a bad map id');
  assert.equal(sanitizeSceneBattle(null), null);
  // a scene with garbage in `battle` loses it, the rest survives
  const adv = sanitizeAdventure({ title: 'X', scenes: [{ id: 's1', title: 'S', battle: { mapId: 5 } }] }, () => 'id');
  assert.equal(adv.scenes[0].battle, undefined);
  assert.equal(terrainToRows({}, 2, 2).length, 2);
});

test('the landscape of a generated picture stays with it: another look, a saved and started scene; another picture forgets it', () => {
  const { room, map, done } = table();
  try {
    handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, land: 'swamp' });
    handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.5 });
    assert.equal(room.battle.background?.land, 'swamp');
    handleMessage(room, dm, { type: 'saveSceneBattle' });
    const scene = room.adventure.scenes[0];
    assert.equal(scene.battle?.land, 'swamp');
    const other = addMap(room, 'Másik', 'masik.jpg');
    handleMessage(room, dm, { type: 'setBattleBackground', mapId: other.id });
    assert.equal(room.battle.background?.land, undefined);
    handleMessage(room, dm, { type: 'startSceneBattle', sceneId: scene.id });
    assert.equal(room.battle.background?.land, 'swamp');
  } finally {
    done();
  }
});

test('the landscape and the style of a generated picture stay with it, also in a scene', () => {
  const { room } = table();
  const map = addMap(room, 'Generált pálya', 'swamp.jpg');
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, land: 'swamp', town: true, style: 'realistic' });
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.5 });
  const look = (x: { land?: string; town?: boolean; style?: string } | null | undefined) => [x?.land, x?.town, x?.style];
  const kept = ['swamp', true, 'realistic'];
  assert.deepEqual(look(room.battle.background), kept);
  const scene = sanitizeSceneBattle(JSON.parse(JSON.stringify(snapshotBattle(room))))!;
  assert.deepEqual(look(scene), kept);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: null });
  applySceneBattle(room, scene);
  assert.deepEqual(look(room.battle.background), kept);
  // drawn again without the settlement
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, land: 'swamp', town: false });
  assert.deepEqual(look(room.battle.background), ['swamp', undefined, 'realistic']);
  // another picture has a look of its own, and a made-up style is none
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: room.world.maps[0].id, style: 'oil' as never });
  assert.equal(room.battle.background!.style, undefined);
  assert.equal(room.battle.background!.land, undefined);
});

test('the buildings of a generated picture stay with it and with its scene; a player learns only of those their heroes have seen', () => {
  const room: Room = createRoom('SCN009', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', 'u-arthas');
  const map = addMap(room, 'Generált', 'gen.jpg');
  const near = { kind: 'house', n: 1, col: 4, row: 2, w: 5, h: 5 };
  const far = { kind: 'inn', n: 2, col: 30, row: 20, w: 8, h: 8 };
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: 44, rows: 32, land: 'forest', built: [near, far, { kind: 'x y' } as never] });
  assert.deepEqual(room.battle.background?.built, [near, far]);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.7 }); // another look only
  assert.deepEqual(room.battle.background?.built, [near, far]);
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, ...offsetToAxial(2, 4) } });
  room.battle.fog = { visionFt: 30, explored: [] };
  const seen = (actor: Actor) => buildView(room, actor, new Set()).battle.background?.built;
  assert.deepEqual(seen(dm), [near, far]);
  assert.deepEqual(seen({ role: 'player', playerId: p.id }), [near]);

  const saved = snapshotBattle(room);
  assert.deepEqual(saved.built, [near, far]);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: null });
  applySceneBattle(room, saved);
  assert.deepEqual(room.battle.background?.built, [near, far]);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: addMap(room, 'Más', 'mas.jpg').id });
  assert.equal(room.battle.background?.built, undefined);
});
