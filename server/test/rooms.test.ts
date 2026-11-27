import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs } from '@rpg/shared';
import { addPlayer, buildView, createRoom, getCatalog, handleMessage, setCatalog, UserError, type Actor } from '../src/rooms';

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
