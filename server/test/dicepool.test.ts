import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modules, offsetToAxial, sanitizeBasicCharacter, getRuleset } from '@rpg/shared';
import { loadModuleEngines } from '../src/modules';
import { getEngine } from '../src/rules/engine';
import { addPlayer, createRoom, engineFor, getCharacterBook, handleMessage, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

// the shipped module: its engine is loaded from modules/rules-dicepool/engine.ts, exactly like the server does at startup
await loadModuleEngines();
const pool = await import('../../modules/rules-dicepool/engine');

function table() {
  const room: Room = createRoom('DIC001', 'Teszt', 'dicepool-demo', 'u-dm');
  const p = addPlayer(room, 'Futár', 'u-runner');
  const player: Actor = { role: 'player', playerId: p.id };
  const add = (name: string, kind: 'pc' | 'npc', col: number, ext: Record<string, unknown>, ownerId: string | null = null) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, ownerId, hp: 8, maxHp: 8, ac: 0, speed: 6, ...offsetToAxial(col, 3) } });
    const t = room.battle.tokens.find((x) => x.name === name)!;
    t.ext = ext;
    return t;
  };
  const hero = add('Hős', 'pc', 2, { pool: 5, defense: 2, reaction: 3 }, p.id);
  const guard = add('Őr', 'npc', 3, { pool: 4, defense: 3 });
  return { room, player, hero, guard };
}

test('the shipped module is a normal rules module: manifest, engine, preset in a sandbox world, no broken references', () => {
  assert.ok(modules.get('rules', 'dicepool'));
  assert.equal(getEngine('dicepool'), pool.default);
  const preset = getRuleset('dicepool-demo');
  assert.equal(preset.engine, 'dicepool');
  assert.equal(preset.world, 'sandbox');
  assert.deepEqual(
    preset.conditions.map((c) => c.id),
    ['dazed', 'prone', 'burning'],
  );
  assert.deepEqual(preset.sources, [], 'no lexicon: no bestiary, items or spells');
  assert.deepEqual(modules.problems(), []);
  assert.equal(createRoom('DIC002', 'T', 'dicepool-demo', 'u').worldId, 'sandbox');
});

test('a strike: 5 and 6 are hits, net hits (attacker minus defender) plus the weapon power are lost as hit points', () => {
  const { room, player, hero, guard } = table();
  // the roller's own dice: 5 pool dice [6,5,4,1,2] = 2 hits; 3 defence dice [5,1,1] = 1 hit -> 1 net hit + power 2 = 3 damage
  handleMessage(room, player, {
    type: 'rule',
    action: 'strike',
    payload: { attackerId: hero.id, targetId: guard.id, power: 2, attack: [6, 5, 4, 1, 2], defense: [5, 1, 1] },
  });
  assert.equal(guard.hp, 5);
  assert.match(
    room.log.map((l) => l.text).join('\n'),
    /Hős → Őr: támadás \[6, 5, 4, 1, 2\] = 2 találat, védelem \[5, 1, 1\] = 1 találat – 1 nettó találat, 3 sebzés/,
  );
  assert.match(room.rolls.at(-1)!.purpose, /Támadás: Hős → Őr/);
  // the defence holds: no net hits, no damage
  handleMessage(room, player, {
    type: 'rule',
    action: 'strike',
    payload: { attackerId: hero.id, targetId: guard.id, attack: [1, 1, 1, 1, 1], defense: [6, 6, 6] },
  });
  assert.equal(guard.hp, 5);
  assert.match(room.log.at(-1)!.text, /elhárítva/);
  // down at 0 hit points
  handleMessage(room, dm, {
    type: 'rule',
    action: 'strike',
    payload: { attackerId: hero.id, targetId: guard.id, power: 10, attack: [6, 6, 6, 6, 6], defense: [1, 1, 1] },
  });
  assert.equal(guard.hp, 0);
  assert.equal(buildView(room, dm, new Set()).battle.tokens.find((t) => t.id === guard.id)!.down, true);
  assert.match(room.log.map((l) => l.text).join('\n'), /Őr kiesett/);
});

test('dice that do not fit the pool are ignored (the server rolls), the rules of who may strike hold', () => {
  const { room, player, hero, guard } = table();
  pool.setPoolRng(() => 0.99); // every die a 6
  try {
    // wrong count / out of range: the server rolls 5 + 3 sixes: 5 hits - 3 = 2 net, power 1 -> 3
    handleMessage(room, player, { type: 'rule', action: 'strike', payload: { attackerId: hero.id, targetId: guard.id, attack: [6, 6], defense: [9, 9, 9] } });
    assert.equal(guard.hp, 5);
    assert.throws(
      () => handleMessage(room, player, { type: 'rule', action: 'strike', payload: { attackerId: guard.id, targetId: hero.id } }),
      /Ez nem a te karaktered/,
    );
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'strike', payload: { attackerId: hero.id, targetId: hero.id } }), /Magadat/);
    assert.throws(
      () => handleMessage(room, player, { type: 'rule', action: 'strike', payload: { attackerId: hero.id, targetId: 'nincs' } }),
      /Nincs ilyen token/,
    );
    guard.hp = 0;
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'strike', payload: { attackerId: guard.id, targetId: hero.id } }), /nem tud harcolni/);
  } finally {
    pool.setPoolRng(Math.random);
  }
});

test('the DM sets the numbers of a token, a player may not; the own initiative uses the reaction number', () => {
  const { room, player, hero, guard } = table();
  handleMessage(room, dm, { type: 'rule', action: 'setStats', payload: { id: guard.id, pool: 9, defense: 99, reaction: -4 } });
  assert.deepEqual(guard.ext, { pool: 9, defense: 30, reaction: 0 }, 'clamped to the limits');
  assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'setStats', payload: { id: hero.id, pool: 30 } }), /csak a DM/);
  pool.setPoolRng(() => 0.5); // a d6 = 4
  try {
    handleMessage(room, player, { type: 'rollInitiative', ids: [hero.id] });
    assert.equal(hero.initiative, 4 + 3);
    assert.match(room.log.at(-1)!.text, /Kezdeményezés – Hős: 7 \(d6 \[4\] \+ reakció 3\)/);
  } finally {
    pool.setPoolRng(Math.random);
  }
  // the 5e actions do not exist here
  assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: hero.id, spellId: 'x' } as never), /Ismeretlen művelet/);
});

test('a sheet of this system: the hit-point track and the dice numbers live in the ext of the sheet and reach the token', () => {
  const { room } = table();
  const eng = engineFor(room);
  const sheet = eng.sanitizeCharacter(
    { name: 'Futár', ext: { track: 10, pool: 7, defense: 4, reaction: 5, speed: 12 } },
    { id: 'cp1', ownerId: 'u-runner', rulesetId: 'dicepool-demo' },
  );
  assert.deepEqual(sheet.ext, { track: 10, pool: 7, defense: 4, reaction: 5, speed: 12 });
  assert.deepEqual(eng.characterStats(sheet, room), { maxHp: 10, ac: 0, speed: 12, initBonus: 0 });
  assert.deepEqual(eng.tokenExt!(sheet, room), { pool: 7, defense: 4, reaction: 5 });
  getCharacterBook().put(sheet);
  const owner = room.players[Object.keys(room.players)[0]];
  room.attached[owner.id] = ['cp1'];
  handleMessage(room, dm, { type: 'spawnCharacter', id: 'cp1' });
  const token = room.battle.tokens.find((t) => t.characterId === 'cp1')!;
  assert.equal(token.maxHp, 10);
  assert.deepEqual(token.ext, { pool: 7, defense: 4, reaction: 5 });
  // editing the sheet refreshes the numbers of the token but keeps what the engine added to the token since
  token.ext = { ...token.ext, marked: true };
  sheet.ext = { ...sheet.ext, pool: 9 };
  handleMessage(room, dm, { type: 'saveCharacter', character: { ...sheet } });
  assert.equal(token.ext!.pool, 9);
  assert.equal(token.ext!.marked, true);
  assert.equal(sanitizeBasicCharacter({ ext: { pool: 3 } }, { id: 'x', ownerId: null, rulesetId: 'dicepool-demo' }).ext!.pool, 3);
});
