import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  axialToOffset,
  distance,
  fractionToCell,
  hexKey,
  mergeCatalogs,
  offsetToAxial,
  parseTerrainRows,
  sanitizeCharacter,
  terrainToRows,
  type Adventure,
  type AtlasMap,
  type Character,
} from '@rpg/shared';
import {
  actorFor,
  addMap,
  addPlayer,
  atlasImageFile,
  canSeeAtlasImage,
  canSeeMapImage,
  setAtlas,
  setMapImage,
  catalogOf,
  createRoom,
  getCatalog,
  getCharacterBook,
  handleMessage,
  makeToken,
  setCatalog,
  UserError,
  type Actor,
  type Room,
} from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

let userSeq = 0;
/** Join an account user (every test user gets a fresh id, like a real account). */
const join = (room: Room, name: string) => addPlayer(room, name, `u-${name.toLowerCase()}-${++userSeq}`);

function setup() {
  const room = createRoom('TEST01', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = join(room, 'Arthas');
  const player: Actor = { role: 'player', playerId: p.id };
  // a hero token owned by the player (in the app it comes from a brought character; here the DM puts it down)
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id } });
  const pc = room.battle.tokens[0];
  return { room, p, player, pc };
}

test('a token can belong to a player of the adventure', () => {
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
  assert.deepEqual(
    view.battle.tokens.map((t) => t.name),
    ['Arthas', 'Orc'],
  );
  const orc = view.battle.tokens[1];
  assert.equal(orc.hp, undefined);
  assert.equal(orc.ac, undefined);
  const dmView = buildView(room, dm, new Set());
  assert.equal(dmView.battle.tokens.length, 3);
  assert.equal(dmView.battle.tokens[1].hp, 30);
  assert.equal(JSON.stringify(view).includes('Ambusher'), false);
});

test('players cannot type over hp, max hp, ac, conditions or name of their own token', () => {
  const { room, player, pc } = setup();
  const before = { hp: pc.hp, maxHp: pc.maxHp, ac: pc.ac };
  handleMessage(room, player, { type: 'updateToken', id: pc.id, patch: { hp: 3, maxHp: 9999, ac: 50, conditions: ['prone'], name: 'Hacked' } });
  assert.deepEqual({ hp: pc.hp, maxHp: pc.maxHp, ac: pc.ac }, before);
  assert.deepEqual(pc.conditions, []);
  assert.equal(pc.name, 'Arthas');
  handleMessage(room, dm, { type: 'updateToken', id: pc.id, patch: { hp: 3, conditions: ['prone', 'bogus'] } });
  assert.equal(pc.hp, 3);
  assert.deepEqual(pc.conditions, ['prone']);
});

test('DM-only actions are rejected for players', () => {
  const { room, player } = setup();
  for (const msg of [{ type: 'startCombat' }, { type: 'clearTerrain' }, { type: 'resizeGrid', cols: 10, rows: 10 }] as const)
    assert.throws(() => handleMessage(room, player, msg), UserError);
});

// Characters live in the account (the character book); an adventure only brings them along.
let charSeq = 0;
function makeCharacter(ownerId: string, partial: object = {}, rulesetId = 'dnd5e-wow'): Character {
  const c = sanitizeCharacter(partial, catalogOf(rulesetId), { id: `c${++charSeq}`, ownerId, rulesetId }, () => `e${++charSeq}`);
  getCharacterBook().put(c);
  return c;
}
const bring = (room: Room, who: Actor, c: Character) => handleMessage(room, who, { type: 'attachCharacter', characterId: c.id });

test('characters: attach/detach rules (owner only, same rulebook, limit)', () => {
  const { room, p, player } = setup();
  const other = join(room, 'Thrall');
  const otherActor: Actor = { role: 'player', playerId: other.id };
  const mine = makeCharacter(p.id, { name: 'Arthas' });

  assert.throws(() => bring(room, otherActor, mine), /nem a te/); // somebody else's character
  assert.throws(() => bring(room, dm, mine), UserError); // the DM does not bring characters
  assert.throws(() => bring(room, player, makeCharacter(p.id, { name: 'Shadowrunner' }, 'shadowrun')), /szabálykönyv/);
  bring(room, player, mine);
  bring(room, player, mine); // idempotent
  assert.deepEqual(room.attached[p.id], [mine.id]);

  bring(room, player, makeCharacter(p.id, { name: 'B' }));
  bring(room, player, makeCharacter(p.id, { name: 'C' }));
  assert.throws(() => bring(room, player, makeCharacter(p.id, { name: 'D' })), /3 karaktert/);

  assert.throws(() => handleMessage(room, otherActor, { type: 'detachCharacter', characterId: mine.id }), UserError);
  handleMessage(room, player, { type: 'detachCharacter', characterId: mine.id });
  assert.ok(!room.attached[p.id].includes(mine.id));
  assert.throws(() => handleMessage(room, player, { type: 'detachCharacter', characterId: mine.id }), /nincs a kalandban/);
});

test('characters: spawn adopts the starter token and syncs stats', () => {
  const { room, p, player, pc } = setup();
  const other = join(room, 'Thrall');
  const otherActor: Actor = { role: 'player', playerId: other.id };
  const sheet = makeCharacter(p.id, {
    name: 'Arthas',
    raceId: 'human',
    classId: 'fighter',
    level: 1,
    abilities: { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 10 },
  });

  assert.throws(() => handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id }), /nincs a kalandban/); // not brought yet
  bring(room, player, sheet);
  assert.throws(() => handleMessage(room, otherActor, { type: 'saveCharacter', character: { id: sheet.id, name: 'Stolen' } }), UserError);
  assert.throws(() => handleMessage(room, otherActor, { type: 'spawnCharacter', id: sheet.id }), UserError);

  const tokensBefore = room.battle.tokens.length;
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  assert.equal(room.battle.tokens.length, tokensBefore, 'starter token adopted, not duplicated');
  assert.equal(pc.characterId, sheet.id);
  assert.equal(pc.maxHp, 10 + 2); // d10 + con mod (14 + 1 human = 15 -> +2)
});

test('characters: edits sync to the token and are shared with the account; detach removes the token', () => {
  const { room, p, player, pc } = setup();
  const sheet = makeCharacter(p.id, {
    name: 'Jaina',
    classId: 'wizard',
    raceId: 'elf',
    level: 1,
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
  });
  bring(room, player, sheet);
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const maxAtL1 = pc.maxHp;
  pc.hp = 2;
  handleMessage(room, dm, { type: 'saveCharacter', character: { ...sheet, level: 5, ownerId: 'hacker', rulesetId: 'other' } });
  assert.ok(pc.maxHp > maxAtL1);
  assert.equal(pc.hp, 2, 'current HP is kept');
  assert.equal(pc.name, 'Jaina');
  const stored = getCharacterBook().get(sheet.id)!;
  assert.equal(stored.level, 5, 'the change is in the account library');
  assert.deepEqual([stored.ownerId, stored.rulesetId], [p.id, 'dnd5e-wow'], 'ownership and rulebook cannot be changed from a room');

  handleMessage(room, dm, { type: 'detachCharacter', characterId: sheet.id }); // the DM may remove any character
  assert.ok(!room.battle.tokens.includes(pc), 'the token leaves the map');
  assert.ok(getCharacterBook().get(sheet.id), 'the character itself stays in the account');
});

test('characters: the DM can edit brought characters but only they are in the room', () => {
  const { room, p, player } = setup();
  const sheet = makeCharacter(p.id, { name: 'Arthas' });
  const stranger = makeCharacter(p.id, { name: 'Elsewhere' });
  assert.throws(() => handleMessage(room, dm, { type: 'saveCharacter', character: { id: sheet.id, name: 'Edited' } }), /nincs a kalandban/);
  bring(room, player, sheet);
  handleMessage(room, dm, { type: 'saveCharacter', character: { id: sheet.id, name: 'Edited by DM' } });
  assert.equal(getCharacterBook().get(sheet.id)!.name, 'Edited by DM');
  assert.throws(() => handleMessage(room, dm, { type: 'saveCharacter', character: { id: stranger.id, name: 'x' } }), /nincs a kalandban/);
  assert.throws(() => handleMessage(room, player, { type: 'saveCharacter', character: { id: 'nonexistent', name: 'x' } }), /fiókodban/);
});

test('characters: players only receive their own brought sheets, the DM all of them', () => {
  const { room, p, player } = setup();
  const other = join(room, 'Thrall');
  const otherActor: Actor = { role: 'player', playerId: other.id };
  bring(room, player, makeCharacter(p.id, { name: 'Mine' }));
  makeCharacter(p.id, { name: 'Not brought' });
  bring(room, otherActor, makeCharacter(other.id, { name: 'Theirs' }));
  assert.deepEqual(
    buildView(room, player, new Set()).characters.map((c) => c.name),
    ['Mine'],
  );
  assert.deepEqual(
    buildView(room, dm, new Set())
      .characters.map((c) => c.name)
      .sort(),
    ['Mine', 'Theirs'],
  );
  assert.equal(buildView(room, otherActor, new Set()).characters[0].name, 'Theirs');
});

test('characters: removing a character from an adventure while it holds the turn passes the turn on', () => {
  const { room, p, player } = setup();
  const hero = makeCharacter(p.id, { name: 'Hero' });
  bring(room, player, hero);
  handleMessage(room, player, { type: 'spawnCharacter', id: hero.id });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Orc', kind: 'npc', hp: 5 } });
  const [heroToken, orc] = [room.battle.tokens.find((t) => t.characterId === hero.id)!, room.battle.tokens.find((t) => t.name === 'Orc')!];
  heroToken.initiative = 20;
  orc.initiative = 5;
  handleMessage(room, dm, { type: 'startCombat' });
  assert.equal(room.battle.combat.turnTokenId, heroToken.id);
  handleMessage(room, player, { type: 'detachCharacter', characterId: hero.id });
  assert.equal(room.battle.combat.turnTokenId, orc.id);
});

// ---------- bestiary ----------

const GOBLIN = {
  id: 'goblin',
  name: 'Goblin',
  source: 'WoW',
  size: 'S',
  type: 'humanoid',
  cr: '1/4',
  crNum: 0.25,
  ac: 15,
  hp: 7,
  hpFormula: '2d6',
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
  initBonus: 2,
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
    assert.deepEqual(
      goblins.map((t) => t.name),
      ['Goblin 1', 'Goblin 2', 'Goblin 3'],
    ); // earlier lone token renumbered
    assert.deepEqual(
      goblins.map((t) => t.hidden),
      [false, true, true],
    );
    assert.equal(new Set(goblins.map((t) => `${t.q},${t.r}`)).size, 3, 'no stacking');

    assert.throws(() => handleMessage(room, player, { type: 'spawnMonster', monsterId: 'goblin' }), UserError);
    assert.throws(() => handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'nope' }), /bestiary/);
  } finally {
    setCatalog(prev);
  }
});

test("bestiary: a monster token shows its entry's picture, also one added after it was placed", () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, p } = setup();
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'goblin' });
    const face = () => buildView(room, { role: 'player', playerId: p.id }, new Set()).battle.tokens.find((t) => t.name === 'Goblin')!.monsterImage;
    assert.equal(face(), undefined, 'no picture yet');
    setCatalog(mergeCatalogs(prev, { monsters: [{ ...GOBLIN, image: '0123456789abcdef.webp' }] }));
    assert.equal(face(), '0123456789abcdef.webp', 'players see how it looks');
    assert.equal(buildView(room, dm, new Set()).battle.tokens.find((t) => t.name === 'Goblin')!.monsterImage, '0123456789abcdef.webp');
    room.battle.tokens.find((t) => t.name === 'Goblin')!.portrait = 'own.png';
    assert.equal(face(), undefined, 'a portrait of its own wins');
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
      id: 's1',
      title: 'Az erdő széle',
      story: 'DM jegyzet',
      readAloud: 'Sűrű köd van.',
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
  assert.deepEqual(
    buildView(room, { role: 'player', playerId: p.id }, new Set()).journal.map((j) => j.title),
    ['Előtörténet'],
  );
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
    assert.deepEqual(
      gobs.map((t) => [t.name, t.hidden]),
      [
        ['Goblin 1', true],
        ['Goblin 2', true],
      ],
    );

    // a scene that references a monster missing from the bestiary fails before spawning anything
    const bad = adventure();
    bad.scenes[0].encounters = [
      { monsterId: 'goblin', count: 1, hidden: false },
      { monsterId: 'lich-king', count: 1, hidden: false },
    ];
    handleMessage(room, dm, { type: 'saveAdventure', adventure: bad as never });
    const before = room.battle.tokens.length;
    assert.throws(() => handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' }), /lich-king/);
    assert.equal(room.battle.tokens.length, before);
  } finally {
    setCatalog(prev);
  }
});

test('adventure: awarding loot adds it to the character sheet once', () => {
  const { room, p, player } = setup();
  const sheet = makeCharacter(p.id, { name: 'Arthas', raceId: 'human', classId: 'fighter' });
  const outsider = makeCharacter(p.id, { name: 'Not in this adventure' });
  bring(room, player, sheet);
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adventure() as never });

  assert.throws(() => handleMessage(room, player, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: 'nobody' }), /karakter/);
  assert.throws(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: outsider.id }), /karakter/);
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id });

  const item = getCharacterBook().get(sheet.id)!.equipment[0];
  assert.deepEqual([item.name, item.kind, item.ac, item.dexCap, item.equipped], ['Láncing', 'armor', 16, 2, false]);
  assert.equal(room.adventure.scenes[0].loot[0].awardedTo, sheet.id);
  assert.throws(() => handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l1', characterId: sheet.id }), /már odaadtad/);
  assert.ok(room.log.some((l) => l.text.includes('megkapta') && !l.dmOnly));
});

test('adventure: stackable loot merges into an existing item', () => {
  const { room, p, player } = setup();
  const sheet = makeCharacter(p.id, { name: 'Arthas', equipment: [{ id: 'e1', name: 'Fáklya', qty: 2, kind: 'item' }] });
  bring(room, player, sheet);
  const adv = adventure();
  adv.scenes[0].loot = [{ id: 'l2', name: 'Fáklya', qty: 3, kind: 'item', ac: 0, dexCap: null, note: '', awardedTo: null }];
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l2', characterId: sheet.id });
  assert.equal(getCharacterBook().get(sheet.id)!.equipment.length, 1);
  assert.equal(getCharacterBook().get(sheet.id)!.equipment[0].qty, 5);
});

// ---------- world map ----------

test('world: players never see unshared maps, unrevealed pins or DM-only pin fields', () => {
  const { room, p, player } = setup();
  const map = addMap(room, 'Azeroth', 'abc123.png');
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.25, y: 0.75, kind: 'castle' });
  handleMessage(room, dm, { type: 'addPin', mapId: map.id, x: 0.5, y: 0.5 });
  const [open, hidden] = map.pins;
  handleMessage(room, dm, {
    type: 'updatePin',
    mapId: map.id,
    pinId: open.id,
    patch: { title: 'Stormwind', note: 'TITOK: a király áruló', publicNote: 'A nagy város', revealed: true },
  });
  handleMessage(room, dm, { type: 'updatePin', mapId: map.id, pinId: hidden.id, patch: { title: 'Rejtett barlang', note: 'kincs' } });

  const playerView = () => buildView(room, { role: 'player', playerId: p.id }, new Set()).world;
  assert.deepEqual(playerView().maps, [], 'unshared map is invisible');

  handleMessage(room, dm, { type: 'updateMap', id: map.id, patch: { shared: true } });
  const seen = playerView().maps[0];
  assert.deepEqual(
    seen.pins.map((x) => x.title),
    ['Stormwind'],
    'unrevealed pin is not sent',
  );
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
  ] as const)
    assert.throws(() => handleMessage(room, player, msg), UserError);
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
  const { room, p, player } = setup();
  const sheet = makeCharacter(p.id, { name: 'Arthas' });
  bring(room, player, sheet);
  const adv = adventure();
  adv.scenes[0].loot = [{ id: 'l9', name: 'Hosszúkard', qty: 1, kind: 'item', ac: 0, dexCap: null, itemId: 'longsword-xphb', note: '', awardedTo: null }];
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
  assert.equal(room.adventure.scenes[0].loot[0].itemId, 'longsword-xphb');
  handleMessage(room, dm, { type: 'awardLoot', sceneId: 's1', lootId: 'l9', characterId: sheet.id });
  const stored = () => getCharacterBook().get(sheet.id)!;
  assert.equal(stored().equipment[0].itemId, 'longsword-xphb');
  // a later save of the sheet keeps the link; junk itemIds are dropped
  handleMessage(room, player, {
    type: 'saveCharacter',
    character: { ...stored(), equipment: [...stored().equipment, { id: 'x', name: 'Y', qty: 1, kind: 'item', itemId: 42 }] } as never,
  });
  const eq = stored().equipment;
  assert.equal(eq[0].itemId, 'longsword-xphb');
  assert.equal(eq[1].itemId, undefined);
});

// ---------- accounts: ownership and membership ----------

test('actorFor: owner is the DM, members are players, strangers and anonymous callers get nothing', () => {
  const room = createRoom('OWN123', 'Saját', 'dnd5e-wow', 'user-owner');
  addPlayer(room, 'Jaina', 'user-jaina');
  assert.deepEqual(actorFor(room, 'user-owner'), { role: 'dm', playerId: null });
  assert.deepEqual(actorFor(room, 'user-jaina'), { role: 'player', playerId: 'user-jaina' });
  assert.equal(actorFor(room, 'user-stranger'), null);
  assert.equal(actorFor(room, null), null);
});

test('players keep their user id and joining twice is idempotent; new rooms have no secret DM key', () => {
  const room = createRoom('OWN124', 'Saját', 'dnd5e-wow', 'user-owner');
  const p = addPlayer(room, 'Jaina', 'user-jaina');
  assert.equal(p.id, 'user-jaina');
  assert.equal(room.battle.tokens.length, 0, 'no starter token: the player brings a character');
  assert.equal(addPlayer(room, 'Other name', 'user-jaina'), p);
  assert.equal(Object.keys(room.players).length, 1);
  assert.equal(room.dmToken, undefined, 'ownership is the account, not a secret in the browser');
});

// ---------- rulebooks ----------

test('rulebooks: a room only offers the monsters of its own ruleset', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN, { ...GOBLIN, id: 'mm-orc', name: 'MM Orc', source: 'MM' }] }));
  try {
    const wow = setup().room; // dnd5e-wow: WoW + XPHB
    handleMessage(wow, dm, { type: 'spawnMonster', monsterId: 'goblin' });
    assert.throws(() => handleMessage(wow, dm, { type: 'spawnMonster', monsterId: 'mm-orc' }), /bestiary/);
    const base = createRoom('BASE01', 'Alap', 'dnd5e', 'owner');
    assert.throws(() => handleMessage(base, dm, { type: 'spawnMonster', monsterId: 'goblin' }), /bestiary/); // WoW monster in a plain 5e adventure
  } finally {
    setCatalog(prev);
  }
});

test('rulebooks: a character cannot use a race from another rulebook', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { races: [{ id: 'wow-orc', name: 'Orc', source: 'WoW', speed: 30, abilityBonus: {}, traits: [] }] }));
  try {
    const wowChar = makeCharacter('u1', { name: 'A', raceId: 'wow-orc' }, 'dnd5e-wow');
    const plainChar = makeCharacter('u1', { name: 'B', raceId: 'wow-orc' }, 'dnd5e');
    assert.equal(wowChar.raceId, 'wow-orc');
    assert.equal(plainChar.raceId, '', 'the race is not part of the plain 5e rulebooks');
  } finally {
    setCatalog(prev);
  }
});

// ---------- battle map on a picture ----------

const wallColumn = (col: number, rows: number) => Array.from({ length: rows }, (_, row) => ({ ...offsetToAxial(col, row), terrain: 'wall' as const }));

test('picture battle map: only the DM sets it, it needs an image, and it fits the grid and scale', () => {
  const { room, player, pc } = setup();
  const map = addMap(room, 'Halottbánya', 'abc.webp');
  const noImage = addMap(room, 'Üres', 'x.png');
  noImage.file = null;
  assert.throws(() => handleMessage(room, player, { type: 'setBattleBackground', mapId: map.id }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'setBattleBackground', mapId: noImage.id }), /kép/);
  assert.throws(() => handleMessage(room, dm, { type: 'setBattleBackground', mapId: 'nope' }), /kép/);

  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: 50, rows: 36, feetPerHex: 10, opacity: 7 });
  assert.deepEqual([room.battle.cols, room.battle.rows, room.battle.feetPerHex, room.battle.background], [50, 36, 10, { mapId: map.id, opacity: 1 }]);
  assert.equal(buildView(room, dm, new Set()).battle.backgroundImage, 'abc.webp');
  assert.equal(buildView(room, { role: 'player', playerId: pc.ownerId }, new Set()).battle.backgroundImage, 'abc.webp', 'players get the picture too');

  handleMessage(room, dm, { type: 'resizeGrid', cols: 9999, rows: 1 });
  assert.deepEqual([room.battle.cols, room.battle.rows], [150, 4], 'grid limits');
  // a picture with its own place under the grid keeps it when only the look changes, and loses it with a new grid
  const frame = { x: -0.88, y: -0.07, w: 34.6, h: 34.6 };
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: 20, rows: 24, frame });
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, opacity: 0.5 });
  assert.deepEqual(room.battle.background, { mapId: map.id, opacity: 0.5, frame });
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: 50, rows: 36 });
  assert.equal(room.battle.background?.frame, undefined);

  handleMessage(room, dm, { type: 'setBattleBackground', mapId: null });
  assert.equal(room.battle.background, null);
  assert.equal(buildView(room, dm, new Set()).battle.backgroundImage, null);
});

test('picture battle map: players can open the image of the map they are playing on, even when it is not shared', () => {
  const { room } = setup();
  const map = addMap(room, 'Titkos', 'secret.webp');
  assert.equal(map.shared, false);
  assert.equal(canSeeMapImage(room, map, 'dm'), true);
  assert.equal(canSeeMapImage(room, map, 'player'), false);
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id });
  assert.equal(canSeeMapImage(room, map, 'player'), true);
  const other = addMap(room, 'Másik', 'other.webp');
  assert.equal(canSeeMapImage(room, other, 'player'), false, 'only the battle map, not the others');
});

test('terrain rows: the DM replaces the whole terrain from text, with limits', () => {
  const { room, player } = setup();
  const rows = Array.from({ length: 14 }, (_, i) => (i === 3 ? '#'.repeat(20) : '.'.repeat(20)));
  assert.throws(() => handleMessage(room, player, { type: 'setTerrainRows', rows }), UserError);
  handleMessage(room, dm, { type: 'paint', cells: [{ q: 0, r: 0, terrain: 'water' }] });
  handleMessage(room, dm, { type: 'setTerrainRows', rows });
  assert.deepEqual(terrainToRows(room.battle.terrain, 20, 14), rows, 'replaced, the old water is gone');
  assert.throws(() => handleMessage(room, dm, { type: 'setTerrainRows', rows: Array(200).fill('.') }), /terep/);
  assert.throws(() => handleMessage(room, dm, { type: 'setTerrainRows', rows: ['x'.repeat(500)] }), /terep/);
});

test('terrain rows: a creature or a chest that a new wall would bury gets out to the nearest free cell, the others stay', () => {
  const { room, pc } = setup();
  const at = (col: number, row: number) => offsetToAxial(col, row);
  handleMessage(room, dm, { type: 'setTerrainRows', rows: [] });
  Object.assign(pc, at(5, 5));
  const other = makeToken(room, { name: 'Murloc', kind: 'npc', ...at(6, 5) });
  const far = makeToken(room, { name: 'Gnoll', kind: 'npc', ...at(15, 10) });
  room.battle.tokens.push(other, far);
  handleMessage(room, dm, { type: 'saveChest', chest: { ...at(5, 6), name: 'Láda' } });
  const wall = (row: number) => (row === 5 || row === 6 ? '.....##.............' : '....................');
  handleMessage(room, dm, { type: 'setTerrainRows', rows: Array.from({ length: 14 }, (_, i) => wall(i)) });
  const where = [pc, other, room.battle.chests![0]];
  for (const x of where) {
    assert.notEqual(room.battle.terrain[hexKey(x.q, x.r)], 'wall');
    assert.ok(distance(x, at(5, 5)) <= 3, 'not far from where it stood');
  }
  assert.notEqual(hexKey(pc.q, pc.r), hexKey(other.q, other.r));
  assert.deepEqual({ q: far.q, r: far.r }, at(15, 10));
});

test('walking: players need a path of passable cells; walls block even outside combat', () => {
  const { room, player, pc } = setup();
  const start = axialToOffset(pc.q, pc.r);
  handleMessage(room, dm, { type: 'paint', cells: wallColumn(start.col + 3, 14) }); // a solid wall
  const beyond = offsetToAxial(start.col + 8, start.row);
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: beyond.q, r: beyond.r }), /nem vezet út/);
  // open a doorway: now the far side is reachable through it, at any distance, outside combat
  handleMessage(room, dm, { type: 'paint', cells: [{ ...offsetToAxial(start.col + 3, start.row), terrain: 'floor' }] });
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: beyond.q, r: beyond.r });
  assert.deepEqual([pc.q, pc.r], [beyond.q, beyond.r]);
});

test('walking: in combat the budget uses the map scale (feet per hex)', () => {
  const { room, player, pc } = setup();
  pc.speed = 30;
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Orc', kind: 'npc', initiative: 1 } });
  pc.initiative = 20;
  handleMessage(room, dm, { type: 'startCombat' });
  const start = axialToOffset(pc.q, pc.r);
  const at = (n: number) => offsetToAxial(start.col + n, start.row);
  // 5 ft per hex (ruleset): 6 hexes; the 7th is too far
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: at(6).q, r: at(6).r });
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: at(7).q, r: at(7).r }), /mozgás/);
  handleMessage(room, dm, { type: 'nextTurn' });
  handleMessage(room, dm, { type: 'nextTurn' });
  // a 10 ft map: 3 hexes per turn
  const map = addMap(room, 'Skálázott', 's.webp');
  handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, feetPerHex: 10 });
  const from = axialToOffset(pc.q, pc.r);
  const to = (n: number) => offsetToAxial(from.col + n, from.row);
  assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: pc.id, q: to(4).q, r: to(4).r }), /mozgás/);
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: to(3).q, r: to(3).r });
  assert.equal(pc.movementUsed, 3);
});

test('gatherParty and scene encounters appear next to a point of the picture, never in walls', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, p, player } = setup();
    const second = makeCharacter(p.id, { name: 'Második' });
    bring(room, player, second);
    handleMessage(room, player, { type: 'spawnCharacter', id: second.id });
    const target = { x: 0.8, y: 0.3 };
    const center = fractionToCell(room.battle.cols, room.battle.rows, target.x, target.y);
    // a wall right at the target: nobody may be put into it
    handleMessage(room, dm, { type: 'paint', cells: [{ ...center, terrain: 'wall' }] });

    assert.throws(() => handleMessage(room, player, { type: 'gatherParty', ...target }), UserError);
    handleMessage(room, dm, { type: 'gatherParty', ...target });
    for (const t of room.battle.tokens.filter((x) => x.kind === 'pc')) {
      assert.ok(distance(t, center) <= 2, 'the party stands around the point');
      assert.notDeepEqual([t.q, t.r], [center.q, center.r]);
    }

    const adv = adventure();
    adv.scenes[0].encounters = [{ monsterId: 'goblin', count: 3, hidden: false }];
    adv.scenes[0].at = { x: 0.2, y: 0.8 };
    handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
    handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' });
    const spot = fractionToCell(room.battle.cols, room.battle.rows, 0.2, 0.8);
    const gobs = room.battle.tokens.filter((t) => t.monsterId === 'goblin');
    assert.equal(gobs.length, 3);
    for (const g of gobs) assert.ok(distance(g, spot) <= 2, 'the encounter starts where the scene says');
    assert.equal(new Set(gobs.map((g) => `${g.q},${g.r}`)).size, 3);
  } finally {
    setCatalog(prev);
  }
});

// ---------- fog of war ----------

/** A room whose battle map has a picture (so the fog is on by default) and a short sight range: 4 hexes at 5 ft per hex. */
function fogSetup() {
  const s = setup();
  const map = addMap(s.room, 'Ködös', 'fog.webp');
  handleMessage(s.room, dm, { type: 'setFog', visionFt: 20 }); // before the picture: a longer range would have discovered more
  handleMessage(s.room, dm, { type: 'setBattleBackground', mapId: map.id });
  const start = axialToOffset(s.pc.q, s.pc.r);
  /** The cell n columns to the right of the hero's start. */
  const at = (n: number) => offsetToAxial(start.col + n, start.row);
  const playerView = () => buildView(s.room, s.player, new Set());
  /** Fog state of a cell as the player sees it: '2' in sight, '1' seen before, '0' never seen. */
  const fogChar = (c: { q: number; r: number }) => {
    const o = axialToOffset(c.q, c.r);
    return playerView().battle.fog!.rows[o.row][o.col] ?? '0'; // trailing '0's are not sent
  };
  return { ...s, map, at, playerView, fogChar };
}

test('fog: on by default for a battle map with a picture, off for a plain grid; the DM can switch it', () => {
  const plain = setup();
  assert.equal(buildView(plain.room, plain.player, new Set()).battle.fog, null, 'no picture = no fog');
  const { room, player, playerView } = fogSetup();
  assert.equal(playerView().battle.fog?.enabled, true);
  assert.throws(() => handleMessage(room, player, { type: 'setFog', enabled: false }), UserError);
  handleMessage(room, dm, { type: 'setFog', enabled: false });
  assert.equal(playerView().battle.fog, null);
  handleMessage(room, dm, { type: 'setFog', enabled: true });
  assert.equal(playerView().battle.fog?.enabled, true);
  handleMessage(room, dm, { type: 'setFog', visionFt: 99999 });
  assert.equal(room.battle.fog!.visionFt, 300, 'the sight range is limited');
});

test('fog: players see only what is in sight; enemies outside it are not even sent', () => {
  const { room, at, playerView, fogChar } = fogSetup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Near', kind: 'npc', ...at(3) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Far', kind: 'npc', ...at(8) } });
  const names = playerView().battle.tokens.map((t) => t.name);
  assert.ok(names.includes('Arthas') && names.includes('Near'));
  assert.ok(!names.includes('Far'), 'the far enemy is hidden');
  assert.equal(fogChar(at(2)), '2', 'in sight now');
  assert.equal(fogChar(at(8)), '0', 'never seen');
  assert.ok(
    buildView(room, dm, new Set()).battle.tokens.some((t) => t.name === 'Far'),
    'the DM sees everything',
  );
});

test('fog: a wall blocks the view, and walls themselves are never revealed', () => {
  const { room, at, playerView, fogChar } = fogSetup();
  handleMessage(room, dm, { type: 'paint', cells: wallColumn(axialToOffset(at(2).q, at(2).r).col, 14) });
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' }); // forget what was seen before the wall existed
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Behind', kind: 'npc', ...at(3) } });
  assert.ok(!playerView().battle.tokens.some((t) => t.name === 'Behind'), 'the enemy behind the wall is not seen');
  assert.equal(fogChar(at(3)), '0');
  assert.equal(fogChar(at(2)), '0', 'the wall itself stays dark');
  assert.equal(fogChar(at(1)), '2');
  assert.ok(playerView().battle.terrainRows.join('').includes('#'), 'the walls next to what was seen are known to the client');
});

test('fog: discovered cells are remembered, but enemies are only shown while in sight', () => {
  const { room, at, playerView, fogChar } = fogSetup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Gob', kind: 'npc', ...at(3) } });
  assert.ok(playerView().battle.tokens.some((t) => t.name === 'Gob'));
  const pc = room.battle.tokens[0];
  handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(1, 0) }); // far away from where the goblin stands
  assert.equal(fogChar(at(2)), '1', 'seen before, not in sight now');
  assert.ok(!playerView().battle.tokens.some((t) => t.name === 'Gob'), 'the goblin is not shown from far away');
});

test('fog: walking reveals everything seen along the way', () => {
  const { room, player, pc, at, fogChar } = fogSetup();
  handleMessage(room, player, { type: 'moveToken', id: pc.id, ...at(12) });
  assert.equal(fogChar(at(6)), '1', 'a cell the hero passed is discovered, though the walk ended 6 hexes away from it');
  assert.equal(fogChar(at(12)), '2');
  assert.equal(fogChar(at(18)), '0', 'beyond the end of the walk nothing is known');
});

test('fog: undiscovered terrain is not sent; reveal all / forget all; a resized grid forgets', () => {
  const { room, at, playerView } = fogSetup();
  const farWall = at(15);
  const key = `${farWall.q},${farWall.r}`;
  handleMessage(room, dm, { type: 'paint', cells: [{ ...farWall, terrain: 'wall' }] });
  const wallIn = (v: { battle: { terrainRows: string[]; cols: number; rows: number } }) =>
    parseTerrainRows(v.battle.terrainRows, v.battle.cols, v.battle.rows)[key];
  assert.equal(wallIn(playerView()), undefined, 'an unexplored wall is not leaked');
  assert.equal(wallIn(buildView(room, dm, new Set())), 'wall');
  const count = (rows: string[], ch: string) =>
    ch === '0' ? 20 * 14 - rows.join('').length + rows.join('').split('0').length - 1 : rows.join('').split(ch).length - 1;
  handleMessage(room, dm, { type: 'setFog', reveal: 'all' });
  assert.equal(count(playerView().battle.fog!.rows, '0'), 1, 'everything but the one wall is discovered');
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' });
  assert.equal(count(playerView().battle.fog!.rows, '1'), 0, 'forgotten (what is in sight stays in sight)');
  handleMessage(room, dm, { type: 'setFog', reveal: 'all' });
  handleMessage(room, dm, { type: 'resizeGrid', cols: 24, rows: 16 });
  assert.equal(count(playerView().battle.fog!.rows, '1'), 0, 'a new grid starts unexplored');
});

// ---------- the atlas inside an adventure ----------

function fakeAtlas(): AtlasMap[] {
  const rows = (n: number) => Array.from({ length: n }, (_, r) => (r === 0 || r === n - 1 ? '#'.repeat(30) : '#' + '.'.repeat(28) + '#'));
  return [
    {
      id: 'az',
      name: 'Azeroth',
      parentId: null,
      kind: 'free',
      description: '',
      file: 'az.png',
      battle: null,
      pins: [{ id: 'p1', x: 0.5, y: 0.5, kind: 'dungeon', title: 'Halottbánya', note: 'Egy bánya.', linkMapId: 'dm' }],
    },
    { id: 'ka', name: 'Kalimdor', parentId: 'az', kind: 'free', description: '', file: 'ka.png', battle: null, pins: [] },
    {
      id: 'dm',
      name: 'Halottbánya',
      parentId: 'ka',
      kind: 'battle',
      description: '',
      file: 'dm.png',
      pins: [],
      battle: { cols: 30, rows: 20, feetPerHex: 10, terrain: rows(20), entrance: { x: 0.2, y: 0.5 } },
    },
    {
      id: 'wc',
      name: 'Üvöltő barlang',
      parentId: 'ka',
      kind: 'battle',
      description: '',
      file: 'wc.png',
      pins: [],
      battle: { cols: 30, rows: 20, feetPerHex: 5, terrain: rows(20), entrance: { x: 0.8, y: 0.5 } },
    },
    {
      id: 'nofile',
      name: 'Képtelen',
      parentId: 'ka',
      kind: 'battle',
      description: '',
      file: null,
      pins: [],
      battle: { cols: 30, rows: 20, feetPerHex: 5, terrain: [], entrance: { x: 0.5, y: 0.5 } },
    },
  ];
}

function atlasSetup() {
  const s = setup();
  setAtlas(fakeAtlas);
  const playerView = () => buildView(s.room, s.player, new Set());
  const dmView = () => buildView(s.room, dm, new Set());
  return { ...s, playerView, dmView };
}

test('atlas travel: only the DM travels; the way there becomes known; players only see visited maps', () => {
  const { room, player, playerView, dmView } = atlasSetup();
  assert.equal(playerView().atlas.location, null, 'no location yet');
  assert.throws(() => handleMessage(room, player, { type: 'travel', mapId: 'ka' }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'travel', mapId: 'nope' }), /Nincs ilyen térkép/);
  handleMessage(room, dm, { type: 'travel', mapId: 'ka' });
  const pv = playerView().atlas;
  assert.equal(pv.location?.name, 'Kalimdor');
  assert.deepEqual(
    pv.path.map((m) => m.id),
    ['az', 'ka'],
  );
  assert.deepEqual(pv.maps.map((m) => m.id).sort(), ['az', 'ka'], 'the maps on the way are known, others are not');
  assert.equal(dmView().atlas.maps.length, 5, 'the DM sees the whole atlas');
  assert.ok(
    room.log.some((l) => l.text.includes('Kalimdor')),
    'arrival is announced',
  );
  handleMessage(room, dm, { type: 'travel', mapId: null });
  assert.equal(playerView().atlas.location, null);
});

test('atlas: pin links are for the DM only', () => {
  const { room, playerView, dmView } = atlasSetup();
  handleMessage(room, dm, { type: 'travel', mapId: 'az' });
  assert.equal(dmView().atlas.location!.pins[0].linkMapId, 'dm');
  const pin = playerView().atlas.location!.pins[0];
  assert.equal(pin.title, 'Halottbánya');
  assert.equal('linkMapId' in pin, false, 'players do not learn where a pin leads');
});

test('atlas travel: a battle map becomes the hex battle with its own grid, terrain, scale and fog', () => {
  const { room, player, pc, playerView, dmView } = atlasSetup();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Régi ork', kind: 'npc' } });
  handleMessage(room, dm, { type: 'travel', mapId: 'dm' });
  const b = room.battle;
  assert.deepEqual([b.cols, b.rows, b.feetPerHex, b.background], [30, 20, 10, { mapId: 'dm', opacity: 1, atlas: true }]);
  assert.equal(b.terrain[Object.keys(b.terrain)[0]], 'wall', 'the terrain of the map is loaded');
  assert.equal(dmView().battle.terrainRows.length, 20, 'and goes out as rows');
  assert.ok(!b.tokens.some((t) => t.name === 'Régi ork'), 'enemies of the old place stay behind');
  const entrance = fractionToCell(30, 20, 0.2, 0.5);
  assert.ok(distance(entrance, pc) <= 2, 'the party arrives at the entrance');
  assert.equal(dmView().battle.backgroundImage, 'dm.png');
  assert.equal(playerView().battle.backgroundImage, 'dm.png');
  assert.equal(playerView().battle.fog?.enabled, true, 'fog of war is on in a dungeon');
  // the battle can be played right away
  handleMessage(room, player, { type: 'moveToken', id: pc.id, q: pc.q + 1, r: pc.r });
});

test('atlas travel: coming back to the same dungeon resumes it; "fresh" starts it over', () => {
  const { room, pc, playerView } = atlasSetup();
  handleMessage(room, dm, { type: 'travel', mapId: 'dm' });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Goblin', kind: 'npc', ...offsetToAxial(10, 10) } });
  handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(15, 10) });
  const explored = room.battle.fog!.explored.join('').split('1').length - 1;
  assert.ok(explored > 10, 'the party explored something');
  handleMessage(room, dm, { type: 'travel', mapId: 'ka' }); // out to the surface and back
  handleMessage(room, dm, { type: 'travel', mapId: 'dm' });
  assert.ok(
    room.battle.tokens.some((t) => t.name === 'Goblin'),
    'the enemies are still there',
  );
  assert.equal(room.battle.fog!.explored.join('').split('1').length - 1 >= explored, true, 'what was discovered is kept');
  assert.deepEqual([pc.q, pc.r], [offsetToAxial(15, 10).q, offsetToAxial(15, 10).r], 'and so is the position');
  handleMessage(room, dm, { type: 'travel', mapId: 'dm', fresh: true });
  assert.ok(!room.battle.tokens.some((t) => t.name === 'Goblin'));
  assert.ok(room.battle.fog!.explored.join('').split('1').length - 1 < explored, 'discovery starts over');
  // another dungeon: its own scale
  handleMessage(room, dm, { type: 'travel', mapId: 'wc' });
  assert.equal(room.battle.feetPerHex, 5);
  assert.equal(playerView().atlas.location?.name, 'Üvöltő barlang');
});

test('adventure: a scene linked to a global map keeps the link (unknown maps are dropped) and its encounter takes the party there', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [GOBLIN] }));
  try {
    const { room, pc } = atlasSetup();
    const adv = adventure();
    adv.scenes[0].atlasMapId = 'dm';
    (adv.scenes as any[]).push({ ...adv.scenes[0], id: 's2', atlasMapId: 'torolt' });
    handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
    assert.equal(room.adventure.scenes[0].atlasMapId, 'dm', 'the link is saved');
    assert.equal(room.adventure.scenes[1].atlasMapId, undefined, 'a map that is not in the atlas is dropped');

    assert.equal(room.battle.background?.atlas, undefined, 'the party is not in the dungeon yet');
    handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' });
    assert.deepEqual([room.battle.background?.mapId, room.atlas.locationId], ['dm', 'dm'], "the encounter took the party to the scene's map first");
    assert.equal(room.battle.cols, 30);
    assert.equal(room.battle.tokens.filter((t) => t.monsterId === 'goblin').length, 2, 'and the enemies stayed (they were spawned after the trip)');
    assert.ok(distance(fractionToCell(30, 20, 0.2, 0.5), pc) <= 2);

    // already there: nothing is reset, the enemies of the second call just join
    handleMessage(room, dm, { type: 'spawnEncounter', sceneId: 's1' });
    assert.equal(room.battle.tokens.filter((t) => t.monsterId === 'goblin').length, 4);
  } finally {
    setCatalog(prev);
  }
});

test('adventure: the pins of a linked map come along, read-only; the DM can only hide them from the players', () => {
  const { room, player, playerView, dmView } = atlasSetup();
  const adv = adventure();
  adv.scenes[0].atlasMapId = 'az';
  handleMessage(room, dm, { type: 'saveAdventure', adventure: adv as never });
  assert.deepEqual(
    dmView().atlas.scenePins?.az.map((p) => [p.id, p.title, p.hidden]),
    [['p1', 'Halottbánya', undefined]],
    "the pins of the scene's map are in the DM view",
  );
  assert.equal(playerView().atlas.scenePins, undefined, 'players do not get the scene list');

  handleMessage(room, dm, { type: 'travel', mapId: 'az' });
  assert.equal(playerView().atlas.location!.pins.length, 1);
  assert.throws(() => handleMessage(room, player, { type: 'setPinHidden', mapId: 'az', pinId: 'p1', hidden: true }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'setPinHidden', mapId: 'az', pinId: 'nope', hidden: true }), /pin/);
  handleMessage(room, dm, { type: 'setPinHidden', mapId: 'az', pinId: 'p1', hidden: true });
  assert.equal(playerView().atlas.location!.pins.length, 0, 'a hidden pin is not sent to the players');
  assert.equal(dmView().atlas.location!.pins[0].hidden, true, 'the DM still sees it, marked as hidden');
  assert.equal(dmView().atlas.scenePins!.az[0].hidden, true);
  handleMessage(room, dm, { type: 'setPinHidden', mapId: 'az', pinId: 'p1', hidden: false });
  assert.equal(playerView().atlas.location!.pins.length, 1);
  assert.equal(fakeAtlas()[0].pins[0].title, 'Halottbánya', 'the atlas pin itself is untouched');
});

test('world map window: an atlas map is imported with its pins, read-only; the pins can only be hidden', () => {
  const { room, player, playerView, dmView } = atlasSetup();
  assert.throws(() => handleMessage(room, player, { type: 'importAtlasMaps', atlasIds: ['az'] }), UserError);
  assert.throws(() => handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: [] }), /kijelölt/);
  assert.throws(() => handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['nope'] }), /atlasz/);
  assert.throws(() => handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['nofile'] }), /kép/);

  handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['az', 'ka', 'az'] });
  assert.equal(room.world.maps.length, 2, 'two maps (the duplicate id counts once)');
  handleMessage(room, dm, { type: 'importAtlasMaps', atlasIds: ['az'] });
  assert.equal(room.world.maps.length, 2, 'importing the same map again changes nothing');

  const az = dmView().world.maps.find((m) => m.atlasId === 'az')!;
  assert.deepEqual([az.name, az.image, az.shared, az.atlasKind], ['Azeroth', 'az.png', false, 'free'], 'name and picture come from the atlas');
  assert.deepEqual(
    az.pins.map((p) => [p.title, p.publicNote, p.revealed]),
    [['Halottbánya', 'Egy bánya.', true]],
    'the pins come along, visible',
  );
  assert.equal(playerView().world.maps.length, 0, 'not shared yet: the players see nothing');
  handleMessage(room, dm, { type: 'updateMap', id: az.id, patch: { shared: true } });
  const pv = playerView().world.maps[0];
  assert.deepEqual(
    pv.pins.map((p) => p.title),
    ['Halottbánya'],
  );
  assert.equal('note' in pv.pins[0], false, 'no DM fields for the players');

  // read-only: no adding, moving, editing or deleting the atlas pins, no new picture
  assert.throws(() => handleMessage(room, dm, { type: 'addPin', mapId: az.id, x: 0.1, y: 0.1 }), /nem módosíthatók/);
  assert.throws(() => handleMessage(room, dm, { type: 'updatePin', mapId: az.id, pinId: 'p1', patch: { x: 0.9 } }), /nem módosíthatók/);
  assert.throws(() => handleMessage(room, dm, { type: 'deletePin', mapId: az.id, pinId: 'p1' }), /nem módosíthatók/);
  assert.throws(() => setMapImage(room, az.id, 'x.png'), /atlasz/);
  // hiding works (the same switch as in the adventure), the DM still sees the pin
  handleMessage(room, dm, { type: 'setPinHidden', mapId: 'az', pinId: 'p1', hidden: true });
  assert.equal(playerView().world.maps[0].pins.length, 0);
  assert.equal(dmView().world.maps.find((m) => m.atlasId === 'az')!.pins[0].revealed, false);
  // showing it to the table works for an imported map, and deleting only drops the entry
  handleMessage(room, dm, { type: 'focusMap', mapId: az.id });
  assert.equal(playerView().world.focusMapId, az.id);
  handleMessage(room, dm, { type: 'deleteMap', id: az.id });
  assert.equal(room.world.maps.length, 1);
  assert.equal(atlasImageFile(room, 'az'), 'az.png', 'the atlas picture is untouched');
});

test('atlas travel: a battle map needs a picture and a grid', () => {
  const { room } = atlasSetup();
  assert.throws(() => handleMessage(room, dm, { type: 'travel', mapId: 'nofile' }), /kép/);
});

test('atlas images: players only open maps the party is on or has been to', () => {
  const { room } = atlasSetup();
  assert.equal(canSeeAtlasImage(room, 'dm', 'dm'), true);
  assert.equal(canSeeAtlasImage(room, 'dm', 'player'), false, 'a dungeon the party has not entered is a secret');
  assert.equal(canSeeAtlasImage(room, 'nope', 'dm'), false);
  handleMessage(room, dm, { type: 'travel', mapId: 'dm' });
  assert.equal(canSeeAtlasImage(room, 'dm', 'player'), true);
  assert.equal(canSeeAtlasImage(room, 'ka', 'player'), true, 'the way there was visited');
  assert.equal(canSeeAtlasImage(room, 'wc', 'player'), false, 'a neighbouring dungeon is still hidden');
});

test('party marker: any member moves it on a free map they know, nowhere else', () => {
  const { room, player, dmView } = atlasSetup();
  handleMessage(room, dm, { type: 'travel', mapId: 'ka' });
  handleMessage(room, player, { type: 'moveMarker', mapId: 'ka', x: 0.3, y: 0.7 });
  assert.deepEqual(dmView().atlas.marks.ka, { x: 0.3, y: 0.7 });
  handleMessage(room, player, { type: 'moveMarker', mapId: 'az', x: 9, y: -1 });
  assert.deepEqual(dmView().atlas.marks.az, { x: 1, y: 0 }, 'clamped');
  assert.throws(() => handleMessage(room, player, { type: 'moveMarker', mapId: 'dm', x: 0.5, y: 0.5 }), UserError, 'no marker on a battle map');
  assert.throws(() => handleMessage(room, player, { type: 'moveMarker', mapId: 'nope', x: 0.5, y: 0.5 }), UserError);
  setAtlas(() => [...fakeAtlas(), { id: 'far', name: 'Messze', parentId: null, kind: 'free', description: '', file: 'f.png', pins: [], battle: null }]);
  assert.throws(() => handleMessage(room, player, { type: 'moveMarker', mapId: 'far', x: 0.5, y: 0.5 }), UserError, 'not a place the party knows');
  handleMessage(room, dm, { type: 'moveMarker', mapId: 'far', x: 0.5, y: 0.5 });
});

test('a 150 x 150 battle map: the limit holds, the terrain goes out as compact rows', () => {
  const { room } = setup();
  handleMessage(room, dm, { type: 'resizeGrid', cols: 150, rows: 150 });
  assert.deepEqual([room.battle.cols, room.battle.rows], [150, 150]);
  handleMessage(room, dm, { type: 'resizeGrid', cols: 151, rows: 999 });
  assert.deepEqual([room.battle.cols, room.battle.rows], [150, 150], 'one more is too many');
  const rows = Array.from({ length: 150 }, (_, r) => (r % 2 ? '#'.repeat(150) : '.'.repeat(150)));
  handleMessage(room, dm, { type: 'setTerrainRows', rows });
  const view = buildView(room, dm, new Set());
  assert.equal(view.battle.terrainRows.length, 150);
  assert.equal(view.battle.terrainRows[0], '', 'an all-floor row is empty on the wire');
  assert.equal(view.battle.terrainRows[1], '#'.repeat(150));
  assert.deepEqual(parseTerrainRows(view.battle.terrainRows, 150, 150), parseTerrainRows(rows, 150, 150), 'and reads back the same');
  assert.ok(JSON.stringify(view).length < 40_000, `the whole state of a half-wall 150 x 150 map is small (${JSON.stringify(view).length} bytes)`);
  assert.ok(!('terrain' in view.battle), 'the per-cell object is not sent');
});

test('3D dice: a throw is checked, logged and announced; secret throws are for the DM and the roller only', () => {
  const { room, player } = setup();
  const view = (a: Actor) => buildView(room, a, new Set());
  const other = addPlayer(room, 'Harmadik', 'u-third');
  const otherActor: Actor = { role: 'player', playerId: other.id };

  handleMessage(room, player, { type: 'diceRoll', purpose: 'Lopakodás', dice: [{ sides: 20, values: [17] }], mod: 5 });
  assert.deepEqual(
    view(dm).rolls.map((r) => [r.id, r.who, r.purpose, r.total, r.secret]),
    [[1, room.players[player.playerId!].name, 'Lopakodás', 22, false]],
    'the DM is told, with the purpose and the result',
  );
  assert.ok(
    room.log.some((l) => l.text.includes('Lopakodás') && l.text.includes('→ 22')),
    'and it is in the log',
  );
  assert.equal(view(otherActor).rolls.length, 1, 'public throws are seen by the table');

  handleMessage(room, player, { type: 'diceRoll', purpose: 'Titok', dice: [{ sides: 6, values: [2, 5] }], mod: 0, secret: true });
  assert.equal(view(dm).rolls.length, 2);
  assert.equal(view(player).rolls.length, 2, 'the roller sees their own secret throw');
  assert.equal(view(otherActor).rolls.length, 1, 'others do not');
  assert.ok(room.log.find((l) => l.text.includes('Titok'))?.dmOnly, 'the log line is DM only');
  assert.ok(!view(otherActor).log.some((l) => l.text.includes('Titok')));

  handleMessage(room, dm, { type: 'diceRoll', purpose: '', dice: [{ sides: 20, values: [4, 15] }], mod: 0, keep: 'kh' });
  const last = view(dm).rolls.at(-1)!;
  assert.deepEqual([last.who, last.playerId, last.total, last.id], ['DM', null, 15, 3]);

  // refused: an impossible die value, a die that does not exist
  assert.throws(() => handleMessage(room, player, { type: 'diceRoll', purpose: '', dice: [{ sides: 6, values: [9] }], mod: 0 }), /kockaérték/);
  assert.throws(() => handleMessage(room, player, { type: 'diceRoll', purpose: '', dice: [{ sides: 13, values: [1] }], mod: 0 }), /kockával/);
  assert.equal(room.rolls.length, 3, 'nothing was recorded');
  // the buffer keeps the latest 30
  for (let i = 0; i < 35; i++) handleMessage(room, player, { type: 'diceRoll', purpose: String(i), dice: [{ sides: 4, values: [1] }], mod: 0 });
  assert.equal(room.rolls.length, 30);
  assert.equal(room.rolls.at(-1)!.id, 38);
});

// ---------- facing: the field of view of the heroes ----------

/** A fogged room with the hero in the middle of the grid (the default one is 20 x 14) looking east: `rel(dq, dr)` is the cell dq / dr away from it. */
function facingSetup() {
  const s = fogSetup();
  const base = offsetToAxial(10, 7);
  handleMessage(s.room, dm, { type: 'moveToken', id: s.pc.id, ...base });
  handleMessage(s.room, dm, { type: 'faceToken', id: s.pc.id, facing: 0 });
  const rel = (dq: number, dr = 0) => ({ q: base.q + dq, r: base.r + dr });
  return { ...s, rel };
}

test('facing: a 180° field of view shows only the way the hero looks, and turning changes the view', () => {
  const { room, player, pc, rel, playerView, fogChar } = facingSetup();
  assert.equal(playerView().battle.fog!.arc, 360, 'by default the heroes see all around');
  handleMessage(room, dm, { type: 'setFog', arc: 180 });
  handleMessage(room, dm, { type: 'setFog', reveal: 'none' }); // forget what was seen all around
  assert.equal(playerView().battle.fog!.arc, 180);
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Ahead', kind: 'npc', ...rel(3) } });
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Behind', kind: 'npc', ...rel(-3) } });
  let names = playerView().battle.tokens.map((t) => t.name);
  assert.ok(names.includes('Ahead') && !names.includes('Behind'), 'the hero looks east: the enemy behind is not seen');
  assert.equal(fogChar(rel(2)), '2');
  assert.equal(fogChar(rel(-2)), '0', 'what is behind was never seen');
  // turn around (west)
  handleMessage(room, player, { type: 'faceToken', id: pc.id, facing: 3 });
  names = playerView().battle.tokens.map((t) => t.name);
  assert.ok(names.includes('Behind') && !names.includes('Ahead'), 'now the other one is');
  assert.equal(fogChar(rel(-2)), '2');
  assert.equal(fogChar(rel(2)), '1', 'what was seen stays remembered');
  assert.equal(playerView().battle.tokens.find((t) => t.id === pc.id)!.facing, 3, 'the arrow of the client reads the facing from the token');
});

test('facing: 120° is narrower than 180°, and 360° (or anything else) means all around', () => {
  const { room, rel, playerView } = facingSetup();
  /** The cell straight "down" from the hero on the screen: 90° off the east-looking hero, inside a 180° view and outside a 120° one. */
  const side = rel(-1, 2);
  const seesSide = () => {
    handleMessage(room, dm, { type: 'setFog', reveal: 'none' });
    handleMessage(room, dm, { type: 'addToken', token: { name: 'Side', kind: 'npc', ...side } });
    const seen = playerView().battle.tokens.some((t) => t.name === 'Side');
    handleMessage(room, dm, { type: 'removeToken', id: room.battle.tokens.find((t) => t.name === 'Side')!.id });
    return seen;
  };
  handleMessage(room, dm, { type: 'setFog', arc: 180 });
  assert.equal(room.battle.fog!.arc, 180);
  assert.equal(seesSide(), true, 'the edge of a 180° view is inside');
  handleMessage(room, dm, { type: 'setFog', arc: 120 });
  assert.equal(seesSide(), false, 'but not of a 120° one');
  handleMessage(room, dm, { type: 'setFog', arc: 90 }); // not one of the three: all around
  assert.equal(room.battle.fog!.arc, undefined);
  assert.equal(playerView().battle.fog!.arc, 360);
  assert.equal(seesSide(), true);
});

test('facing: walking turns the hero the way it walks; the owner or the DM may turn it, nobody else', () => {
  const { room, player, pc, rel } = facingSetup();
  const stranger: Actor = { role: 'player', playerId: join(room, 'Jaina').id };
  handleMessage(room, player, { type: 'moveToken', id: pc.id, ...rel(-1) });
  assert.equal(pc.facing, 3, 'one step west: looks west');
  handleMessage(room, player, { type: 'moveToken', id: pc.id, ...rel(0) });
  assert.equal(pc.facing, 0, 'and back east');
  handleMessage(room, player, { type: 'moveToken', id: pc.id, ...rel(2) });
  assert.equal(pc.facing, 0, 'a walk of several steps ends facing the last step');
  assert.throws(() => handleMessage(room, stranger, { type: 'faceToken', id: pc.id, facing: 2 }), /nem a te/);
  handleMessage(room, dm, { type: 'faceToken', id: pc.id, facing: 2 });
  assert.equal(pc.facing, 2);
  handleMessage(room, player, { type: 'faceToken', id: pc.id, facing: 9 }); // wraps around the six directions
  assert.equal(pc.facing, 3);
  assert.throws(() => handleMessage(room, player, { type: 'faceToken', id: pc.id, facing: 1.5 }), UserError);
  assert.throws(() => handleMessage(room, player, { type: 'faceToken', id: pc.id, facing: 'x' as never }), UserError);
  assert.throws(() => handleMessage(room, player, { type: 'faceToken', id: 'nope', facing: 1 }), UserError);
});

test('facing: a map brings its own field of view when the party travels there', () => {
  setAtlas(() => {
    const maps = fakeAtlas();
    maps.find((m) => m.id === 'dm')!.battle!.arc = 120; // the editor narrowed this map
    return maps;
  });
  const { room, player, playerView } = (() => {
    const s = setup();
    return { ...s, playerView: () => buildView(s.room, s.player, new Set()) };
  })();
  handleMessage(room, dm, { type: 'travel', mapId: 'dm' });
  assert.equal(room.battle.fog!.arc, 120);
  assert.equal(playerView().battle.fog!.arc, 120);
  handleMessage(room, dm, { type: 'travel', mapId: 'wc' }); // a map with no setting: all around again
  assert.equal(room.battle.fog!.arc, undefined);
  assert.equal(playerView().battle.fog!.arc, 360);
  assert.throws(() => handleMessage(room, player, { type: 'setFog', arc: 180 }), UserError, 'only the DM sets it');
});

test('importAtlasMaps: a whole world at once goes in, past the 12 own pictures', () => {
  const maps = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, name: `Térkép ${i}`, parentId: null, kind: 'free', file: i ? 'a.png' : null, pins: [] }));
  setAtlas(() => maps as never);
  try {
    const room = createRoom('WHOLE001', 'Egész világ', 'dnd5e-wow', 'dm');
    handleMessage(room, { role: 'dm', playerId: 'dm' }, { type: 'importAtlasMaps', atlasIds: maps.map((m) => m.id) });
    assert.equal(room.world.maps.length, 19, 'the one with no picture is left out');
  } finally {
    setAtlas(() => []);
  }
});
