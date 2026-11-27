import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, type Adventure } from '@rpg/shared';
import { actorFor, addMap, addPlayer, buildView, createRoom, getCatalog, handleMessage, setCatalog, UserError, type Actor } from '../src/rooms';

const dm: Actor = { role: 'dm', playerId: null };

function setup() {
  const room = createRoom('TEST01', 'Teszt', 'dnd5e-wow');
  const p = addPlayer(room, 'Arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  const pc = room.battle.tokens[0];
  return { room, p, player, pc };
}

test('player joining creates an owned PC token', () => {
  const { room, p, pc } = setup();
  assert.equal(room.battle.tokens.length, 1);
  assert.equal(pc.ownerId, p.id);
  assert.equal(pc.kind, 'pc');
});

test('players can only move their own token, DM anything', () => {
  const { room, player, pc } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 20 } });
  const gnoll = room.battle.tokens[1];
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: gnoll.id, q: 5, r: 5 }), UserError);
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r });
  handleMessage(room, dm, { type: 'moveToken', id: gnoll.id, q: 8, r: 5 });
  assert.equal(gnoll.q, 8);
});

test('cannot stack tokens or leave the grid', () => {
  const { room, pc } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'A', kind: 'npc' } });
  const a = room.battle.tokens[1];
  assert.throws(() => handleMessage(room, dm, { type: 'moveToken', id: a.id, q: pc.q, r: pc.r }), /foglalt/);
  assert.throws(() => handleMessage(room, dm, { type: 'moveToken', id: a.id, q: -50, r: 0 }), /pályán kívül/);
});

test('combat: movement budget is enforced on the active turn only', () => {
  const { room, player, pc } = setup();
  pc.speed = 15; // 3 hexes
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gnoll', kind: 'npc', hp: 10, initBonus: 0 } });
  pc.initiative = 15;
  room.battle.tokens[1].initiative = 5;
  handleMessage(room, dm, { type: 'startCombat' });
  assert.equal(room.battle.combat.turnTokenId, pc.id);
  // 3 hexes ok
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 3, r: pc.r });
  assert.equal(pc.movementUsed, 3);
  // budget spent
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r }), /mozgás/);
  // next turn resets movement, then it is the gnoll's turn so the player is blocked
  handleMessage(room, dm, { type: 'nextTurn' });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q - 1, r: pc.r }), /köröd/);
  handleMessage(room, dm, { type: 'nextTurn' });
  assert.equal(room.battle.combat.round, 2);
  assert.equal(pc.movementUsed, 0);
});

test('walls block players, difficult terrain costs double', () => {
  const { room, player, pc } = setup();
  pc.speed = 10; // 2 hexes
  handleMessage(room, dm, { type: 'paint', cells: [{ q: pc.q + 1, r: pc.r, terrain: 'wall' }] });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r }), /Falba/);
  handleMessage(room, dm, { type: 'paint', cells: [{ q: pc.q, r: pc.r + 1, terrain: 'difficult' }] });
  pc.initiative = 10;
  handleMessage(room, dm, { type: 'startCombat' });
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q, r: pc.r + 1 });
  assert.equal(pc.movementUsed, 2);
});

test('players only see non-hidden tokens and no NPC stats', () => {
  const { room, p } = setup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Orc', kind: 'npc', hp: 30, ac: 13 } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Ambusher', kind: 'npc', hidden: true } });
  const view = buildView(room, { role: 'player', playerId: p.id }, new Set());
  assert.deepEqual(view.battle.tokens.map((t) => t.name), ['Arthas', 'Orc']);
  const orc = view.battle.tokens[1];
  assert.equal(orc.hp, undefined);
  assert.equal(orc.ac, undefined);
  const dmView = buildView(room, dm, new Set());
  assert.equal(dmView.battle.tokens.length, 3);
  assert.equal(dmView.battle.tokens[1].hp, 30);
  assert.equal(JSON.stringify(view).includes('Ambusher'), false);
});

test('players can edit own hp but not conditions or others', () => {
  const { room, player, pc } = setup();
  handleMessage(room, player, { type: 'updateToken', id: pc.id, patch: { hp: 3, conditions: ['prone'], name: 'Hacked' } });
  assert.equal(pc.hp, 3);
  assert.deepEqual(pc.conditions, []);
  assert.equal(pc.name, 'Arthas');
  handleMessage(room, dm, { type: 'updateToken', id: pc.id, patch: { conditions: ['prone', 'bogus'] } });
  assert.deepEqual(pc.conditions, ['prone']);
});

test('DM-only actions are rejected for players', () => {
  const { room, player } = setup();
  for (const msg of [{ type: 'startCombat' }, { type: 'clearTerrain' }, { type: 'resizeGrid', cols: 10, rows: 10 }] as const)
    assert.throws(() => handleMessage(room, player, msg), UserError);
});

test('characters: player saves own sheet, spawn adopts the starter token and syncs stats', () => {
  const { room, p, player, pc } = setup();
  const other = addPlayer(room, 'Thrall');
  const otherActor: Actor = { role: 'player', playerId: other.id };

  handleMessage(room, player, {
    type: 'saveCharacter',
    character: { name: 'Arthas', raceId: 'human', classId: 'fighter', level: 1, ownerId: other.id, abilities: { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 10 } },
  });
  const [sheet] = Object.values(room.characters);
  assert.equal(sheet.ownerId, p.id, 'a player cannot assign the sheet to somebody else');

  assert.throws(() => handleMessage(room, otherActor, { type: 'saveCharacter', character: { id: sheet.id, name: 'Stolen' } }), UserError);
  assert.throws(() => handleMessage(room, otherActor, { type: 'spawnCharacter', id: sheet.id }), UserError);

  const tokensBefore = room.battle.tokens.length;
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  assert.equal(room.battle.tokens.length, tokensBefore, 'starter token adopted, not duplicated');
  assert.equal(pc.characterId, sheet.id);
  assert.equal(pc.maxHp, 10 + 2); // d10 + con mod (14 + 1 human = 15 -> +2)
});

test('characters: edits sync to the linked token, current HP is kept; delete unlinks', () => {
  const { room, player, pc } = setup();
  handleMessage(room, player, { type: 'saveCharacter', character: { name: 'Jaina', classId: 'wizard', raceId: 'elf', level: 1, abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 } } });
  const sheet = Object.values(room.characters)[0];
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const maxAtL1 = pc.maxHp;
  pc.hp = 2;
  handleMessage(room, player, { type: 'saveCharacter', character: { ...sheet, level: 5 } });
  assert.ok(pc.maxHp > maxAtL1);
  assert.equal(pc.hp, 2);
  assert.equal(pc.name, 'Jaina');
  handleMessage(room, dm, { type: 'deleteCharacter', id: sheet.id });
  assert.equal(room.characters[sheet.id], undefined);
  assert.equal(pc.characterId, null);
  assert.ok(room.battle.tokens.includes(pc), 'the token stays on the map');
});

test('characters: players only receive their own sheets', () => {
  const { room, p, player } = setup();
  const other = addPlayer(room, 'Thrall');
  handleMessage(room, player, { type: 'saveCharacter', character: { name: 'Mine' } });
  handleMessage(room, dm, { type: 'saveCharacter', character: { name: 'Theirs', ownerId: other.id } });
  assert.deepEqual(buildView(room, player, new Set()).characters.map((c) => c.name), ['Mine']);
  assert.equal(buildView(room, dm, new Set()).characters.length, 2);
  assert.equal(buildView(room, { role: 'player', playerId: other.id }, new Set()).characters[0].name, 'Theirs');
  void p;
});

// ---------- bestiary ----------

const GOBLIN = {
  id: 'goblin', name: 'Goblin', source: 'test', size: 'S', type: 'humanoid', cr: '1/4', crNum: 0.25, ac: 15, hp: 7, hpFormula: '2d6',
  speed: 30, speedText: '30 ft.', abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, initBonus: 2,
  saves: [], skills: [], senses: [], languages: [], resist: [], immune: [], vulnerable: [], conditionImmune: [],
  traits: [], actions: [], bonus: [], reactions: [], legendary: [],
};

test('bestiary: DM spawns numbered monster tokens with stats from the entry', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, player } = setup();
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'goblin' });
    const first = room.battle.tokens.find((t) => t.monsterId === 'goblin')!;
    assert.equal(first.name, 'Goblin');
    assert.deepEqual([first.hp, first.maxHp, first.ac, first.speed, first.initBonus, first.kind], [7, 7, 15, 30, 2, 'npc']);

    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'goblin', count: 2, hidden: true });
    const goblins = room.battle.tokens.filter((t) => t.monsterId === 'goblin');
    assert.deepEqual(goblins.map((t) => t.name), ['Goblin 1', 'Goblin 2', 'Goblin 3']); // earlier lone token renumbered
    assert.deepEqual(goblins.map((t) => t.hidden), [false, true, true]);
    assert.equal(new Set(goblins.map((t) => `${t.q},${t.r}`)).size, 3, 'no stacking');

    assert.throws(() => handleMessage(room, player, { type: 'spawnMonster', monsterId: 'goblin' }), UserError);
    assert.throws(() => handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'nope' }), /bestiary/);
  } finally {
    setCatalog(prev);
  }
});

test('bestiary: rolled HP stays within the formula range; players never see monsterId', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, p } = setup();
    for (let i = 0; i < 20; i++) handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'goblin', rollHp: true });
    for (const t of room.battle.tokens.filter((x) => x.monsterId)) {
      assert.ok(t.maxHp >= 2 && t.maxHp <= 12 && t.hp === t.maxHp, `2d6 out of range: ${t.maxHp}`);
    }
    const playerView = JSON.stringify(buildView(room, { role: 'player', playerId: p.id }, new Set()));
    assert.equal(playerView.includes('monsterId'), false);
    assert.equal(playerView.includes('"goblin"'), false);
    assert.ok(JSON.stringify(buildView(room, dm, new Set())).includes('"monsterId":"goblin"'));
  } finally {
    setCatalog(prev);
  }
});

// ---------- adventure module ----------

const adventure = (): Adventure => ({
  title: 'Elwynn',
  backstory: 'Titkos előtörténet',
  currentSceneId: 's1',
  scenes: [
    {
      id: 's1', title: 'Az erdő széle', story: 'DM jegyzet', readAloud: 'Sűrű köd van.',
      hints: [{ id: 'h1', text: 'A kapitány nem mond igazat', revealed: false }],
      encounters: [{ monsterId: 'goblin', count: 2, hidden: true }],
      loot: [{ id: 'l1', name: 'Láncing', qty: 1, kind: 'armor', ac: 16, dexCap: 2, note: '', awardedTo: null }],
      done: false,
    },
  ],
});

test('adventure: only the DM edits and sees it; journal entries are for everybody', () => {
  const { room, p, player } = setup();
  assert.throws(() => handleMessage(room, player, { type: 'saveAdventure', adventure: adventure() as never }), UserError);
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });

  const playerView = buildView(room, { role: 'player', playerId: p.id }, new Set());
  assert.equal(playerView.adventure, null);
  assert.equal(JSON.stringify(playerView).includes('Titkos előtörténet'), false);
  assert.equal(buildView(room, dm, new Set()).adventure!.scenes[0].title, 'Az erdő széle');

  handleMessage(room, dm, { type: 'shareJournal', title: 'Előtörténet', text: 'Régen…' });
  assert.deepEqual(buildView(room, { role: 'player', playerId: p.id }, new Set()).journal.map((j) => j.title), ['Előtörténet']);
  assert.throws(() => handleMessage(room, player, { type: 'shareJournal', title: 'x', text: 'y' }), UserError);
});

test('adventure: sharing a hint marks it revealed; empty entries rejected; delete works', () => {
  const { room } = setup();
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });
  handleMessage(room, dm, { type: 'shareJournal', title: 'Nyom', text: 'A kapitány nem mond igazat', hintId: 'h1' });
  assert.equal(room.adventure.scenes[0].hints[0].revealed, true);
  assert.throws(() => handleMessage(room, dm, { type: 'shareJournal', title: ' ', text: '  ' }), /Üres/);
  handleMessage(room, dm, { type: 'deleteJournal', id: room.journal[0].id });
  assert.equal(room.journal.length, 0);
});

test('adventure: scene encounter spawns all its monsters', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, player } = setup();
    handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });
    assert.throws(() => handleMessage(room, player, { type: 'spawnEncounter', sceneId: 's1' }), UserError);
    assert.throws(() => handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 'nope' }), /jelenet/);
    handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' });
    const gobs = room.battle.tokens.filter((t) => t.monsterId === 'goblin');
    assert.deepEqual(gobs.map((t) => [t.name, t.hidden]), [['Goblin 1', true], ['Goblin 2', true]]);

    // a scene that references a monster missing from the bestiary fails before spawning anything
    const bad = adventure();
    bad.scenes[0].encounters = [{ monsterId: 'goblin', count: 1, hidden: false }, { monsterId: 'lich-king', count: 1, hidden: false }];
    handleMessage(room, dm, { type: 'saveAdventure', adventure: bad as never });
    const before = room.battle.tokens.length;
    assert.throws(() => handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' }), /lich-king/);
    assert.equal(room.battle.tokens.length, before);
  } finally {
    setCatalog(prev);
  }
});

test('adventure: awarding loot adds it to the character sheet once', () => {
  const { room, player } = setup();
  handleMessage(room, player, { type: 'saveCharacter', character: { name: 'Arthas', raceId: 'human', classId: 'fighter' } });
  const sheet = Object.values(room.characters)[0];
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });

  assert.throws(() => handleMessage(room, player, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: 'nobody' }), /karakter/);
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id });

  const item = room.characters[sheet.id].equipment[0];
  assert.deepEqual([item.name, item.kind, item.ac, item.dexCap, item.equipped], ['Láncing', 'armor', 16, 2, false]);
  assert.equal(room.adventure.scenes[0].loot[0].awardedTo, sheet.id);
  assert.throws(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id }), /már odaadtad/);
  assert.ok(room.log.some((l) => l.text.includes('megkapta') && !l.dmOnly));
});

test('adventure: stackable loot merges into an existing item', () => {
  const { room, player } = setup();
  handleMessage(room, player, { type: 'saveCharacter', character: { name: 'Arthas', equipment: [{ id: 'e1', name: 'Fáklya', qty: 2, kind: 'item' }] } as never });
  const sheet = Object.values(room.characters)[0];
  const adv = adventure();
  adv.scenes[0].loot = [{ id: 'l2', name: 'Fáklya', qty: 3, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null }];
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l2', characterId: sheet.id });
  assert.equal(room.characters[sheet.id].equipment.length, 1);
  assert.equal(room.characters[sheet.id].equipment[0].qty, 5);
});

// ---------- world map ----------

test('world: players never see unshared maps, unrevealed pins or DM-only pin fields', () => {
  const { room, p, player } = setup();
  const map = addMap(room, 'Azeroth', 'abc123.png');
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.25, y: 0.75, kind: 'castle' });
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.5, y: 0.5 });
  const [open, hidden] = map.pins;
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: open.id, patch: { title: 'Stormwind', note: 'TITOK: a király áruló', publicNote: 'A nagy város', revealed: true } });
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: hidden.id, patch: { title: 'Rejtett barlang', note: 'kincs' } });

  const playerView = () => buildView(room, { role: 'player', playerId: p.id }, new Set()).world;
  assert.deepEqual(playerView().maps, [], 'unshared map is invisible');

  handleMessage(room, dm, { type: 'updateMap', id: map.id, patch: { shared: true } });
  const seen = playerView().maps[0];
  assert.deepEqual(seen.pins.map((x) => x.title), ['Stormwind'], 'unrevealed pin is not sent');
  assert.deepEqual(Object.keys(seen.pins[0]).sort(), ['id', 'kind', 'publicNote', 'title', 'x', 'y']);
  const raw = JSON.stringify(playerView());
  assert.equal(raw.includes('TITOK'), false);
  assert.equal(raw.includes('Rejtett barlang'), false);

  const dmWorld = buildView(room, dm, new Set()).world;
  assert.equal(dmWorld.maps[0].pins.length, 2);
  assert.equal(dmWorld.maps[0].pins[0].note, 'TITOK: a király áruló');

  for (const msg of [
    { type: 'addPin', mapId: map.id, x: 0, y: 0 },
    { type: 'updateMap', id: map.id, patch: { shared: false } },
    { type: 'deleteMap', id: map.id },
    { type: 'focusMap', mapId: map.id },
  ] as const) assert.throws(() => handleMessage(room, player, msg), UserError);
});

test('world: pin edits are validated (clamp, kind, scene link, limits)', () => {
  const { room } = setup();
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });
  const map = addMap(room, 'Régió', 'f.png');
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 5, y: -3, kind: 'bogus' });
  const pin = map.pins[0];
  assert.deepEqual([pin.x, pin.y, pin.kind], [1, 0, 'place']);
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: pin.id, patch: { x: 0.333, kind: 'dungeon', sceneId: 's1' } });
  assert.deepEqual([pin.x, pin.kind, pin.sceneId], [0.333, 'dungeon', 's1']);
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: pin.id, patch: { sceneId: 'nope' } });
  assert.equal(pin.sceneId, null, 'link to a missing scene is dropped');
  assert.throws(() => handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: 'x', patch: {} }), /pin/);
  for (let i = 1; i < 80; i++) handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.1, y: 0.1 });
  assert.throws(() => handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.1, y: 0.1 }), /pin-hely/);
  handleMessage(room, dm, { type: 'deletePin', mapId: map.id, pinId: pin.id });
  assert.equal(map.pins.length, 79);
});

test('world: focusing shares the map, announces it, and is cleared by unshare/delete; map limit', () => {
  const { room, p } = setup();
  const map = addMap(room, 'Azeroth', 'a.png');
  const noImage = addMap(room, 'Üres', 'b.png');
  noImage.file = null;
  assert.throws(() => handleMessage(room, dm, { type: 'focusMap', mapId: noImage.id }), /kép/);

  handleMessage(room, dm, { type: 'focusMap', mapId: map.id });
  assert.equal(map.shared, true);
  const view = buildView(room, { role: 'player', playerId: p.id }, new Set());
  assert.equal(view.world.focusMapId, map.id);
  assert.ok(room.log.some((l) => l.text.includes('megmutatta') && !l.dmOnly));

  handleMessage(room, dm, { type: 'updateMap', id: map.id, patch: { shared: false } });
  assert.equal(room.world.focusMapId, null);
  handleMessage(room, dm, { type: 'focusMap', mapId: map.id });
  handleMessage(room, dm, { type: 'deleteMap', id: map.id });
  assert.equal(room.world.focusMapId, null);
  assert.ok(!room.world.maps.some((m) => m.id === map.id));

  while (room.world.maps.length < 12) addMap(room, 'x', 'f.png');
  assert.throws(() => addMap(room, 'x', 'f.png'), /12/);
});

test('items: itemId travels from loot to the character equipment and survives sanitizing', () => {
  const { room, player } = setup();
  handleMessage(room, player, { type: 'saveCharacter', character: { name: 'Arthas' } });
  const sheet = Object.values(room.characters)[0];
  const adv = adventure();
  adv.scenes[0].loot = [{ id: 'l9', name: 'Hosszúkard', qty: 1, kind: 'item', ac: 0, dexCap: null, itemId: 'longsword-xphb', note: '', awardedTo: null }];
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
  assert.equal(room.adventure.scenes[0].loot[0].itemId, 'longsword-xphb');
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l9', characterId: sheet.id });
  assert.equal(room.characters[sheet.id].equipment[0].itemId, 'longsword-xphb');
  // a later save of the sheet keeps the link; junk itemIds are dropped
  handleMessage(room, player, { type: 'saveCharacter', character: { ...room.characters[sheet.id], equipment: [...room.characters[sheet.id].equipment, { id: 'x', name: 'Y', qty: 1, kind: 'item', itemId: 42 }] } as never });
  const eq = room.characters[sheet.id].equipment;
  assert.equal(eq[0].itemId, 'longsword-xphb');
  assert.equal(eq[1].itemId, undefined);
});

// ---------- accounts: ownership and membership ----------

test('actorFor: owner is the DM, members are players, strangers get nothing', () => {
  const room = createRoom('OWN123', 'Saját', 'dnd5e-wow', 'user-owner');
  addPlayer(room, 'Jaina', { userId: 'user-jaina' });
  assert.deepEqual(actorFor(room, 'whatever', 'user-owner'), { role: 'dm', playerId: null });
  assert.deepEqual(actorFor(room, 'whatever', 'user-jaina'), { role: 'player', playerId: 'user-jaina' });
  assert.equal(actorFor(room, 'whatever', 'user-stranger'), null);
  assert.equal(actorFor(room, '', null), null);
  // the legacy secret tokens do not work for a room that has an owner account... unless presented without an account
  assert.deepEqual(actorFor(room, room.dmToken, null), { role: 'dm', playerId: null });
});

test('account players keep their user id, have no token and get no starter token; joining twice is idempotent', () => {
  const room = createRoom('OWN124', 'Saját', 'dnd5e-wow', 'user-owner');
  const p = addPlayer(room, 'Jaina', { userId: 'user-jaina' });
  assert.equal(p.id, 'user-jaina');
  assert.equal(p.token, '');
  assert.equal(room.battle.tokens.length, 0);
  assert.equal(addPlayer(room, 'Other name', { userId: 'user-jaina' }), p);
  assert.equal(Object.keys(room.players).length, 1);
  // an empty token must never authenticate as an account player
  assert.equal(actorFor(room, '', null), null);
});

test('legacy anonymous players still work: secret token + starter token', () => {
  const room = createRoom('OLD123', 'Régi', 'dnd5e-wow');
  assert.equal(room.ownerUserId, null);
  const p = addPlayer(room, 'Vendég');
  assert.ok(p.token.length > 10);
  assert.equal(room.battle.tokens.length, 1);
  assert.deepEqual(actorFor(room, p.token, null), { role: 'player', playerId: p.id });
});
