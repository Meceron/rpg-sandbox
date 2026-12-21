import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modules, offsetToAxial, validateModule, type Token } from '@rpg/shared';
import { loadedModules } from '../src/modules';
import { NO_RULES, engineIds, getEngine, registerEngine, type RulesEngine } from '../src/rules/engine';
import { addLog, addPlayer, createRoom, engineFor, handleMessage, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

/** Register a toy rule system (rules module + engine + preset) for the length of a test. */
function withToySystem(engine: RulesEngine | null, fn: (presetId: string) => void) {
  for (const m of [
    { kind: 'rules', id: 'toy', name: 'Toy', engine: 'toy', hexFeet: 2, initiativeDie: 6, conditions: [] },
    { kind: 'preset', id: 'toy-table', name: 'Toy', rules: 'toy', world: null, lexicons: [] },
  ])
    modules.register(validateModule(m));
  if (engine) registerEngine(engine);
  try {
    fn('toy-table');
  } finally {
    modules.clear();
    for (const m of loadedModules.loaded) modules.register(m);
  }
}

const joinToken = (room: Room, name: string, q = 2, r = 2): Token => {
  handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'npc', hp: 5, maxHp: 5, ac: 10, speed: 6, ...offsetToAxial(q, r) } });
  return room.battle.tokens.find((t) => t.name === name)!;
};

test('the D&D 5e engine is registered and is what the 5e presets run', () => {
  assert.ok(engineIds().includes('5e'));
  assert.equal(engineFor({ rulesetId: 'dnd5e-wow' }), getEngine('5e'));
  assert.equal(engineFor({ rulesetId: 'dnd5e' }), getEngine('5e'));
  assert.deepEqual(Object.keys(getEngine('5e')!.messages).sort(), ['attack', 'cast', 'deathSave', 'longRest', 'turnAction']);
});

test('a system without an engine plays with no rules: the map works, the 5e actions do not exist', () => {
  withToySystem(null, (preset) => {
    const room = createRoom('ENG001', 'Teszt', preset, 'u-dm');
    assert.equal(engineFor(room), NO_RULES);
    const t = joinToken(room, 'Gyalogos');
    handleMessage(room, dm, { type: 'moveToken', id: t.id, ...offsetToAxial(4, 2) });
    assert.deepEqual([t.q, t.r], [offsetToAxial(4, 2).q, offsetToAxial(4, 2).r], 'moving needs no rules');
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: t.id, targetId: t.id } as never), /Ismeretlen művelet/);
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: t.id, spellId: 'x' } as never), /Ismeretlen művelet/);
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'nincs' }), /Ismeretlen szabály-művelet/);
  });
});

test('an engine of another system: its own messages, the "rule" channel, movement rules, turn hooks and view fields', () => {
  const calls: string[] = [];
  const toy: RulesEngine = {
    ...NO_RULES,
    id: 'toy',
    // a system may reuse a typed message of the core for its own meaning
    messages: { longRest: (room, _actor, msg) => void addLog(room, `pihenő ${msg.id}`) },
    actions: { ping: (room, _actor, payload) => void addLog(room, `ping ${JSON.stringify(payload)}`) },
    moveBlock: (_room, t) => (t.name === 'Béna' ? 'A béna nem mozog.' : null),
    moveBudget: (room, t) => (room.battle.combat.active ? 1 - t.movementUsed : Infinity),
    afterMove: (_room, t) => void calls.push(`moved ${t.name}`),
    combatStarted: () => void calls.push('combat start'),
    combatEnded: () => void calls.push('combat end'),
    turnStarted: (_room, t) => void calls.push(`turn ${t.name}`),
    turnEnded: (_room, t) => void calls.push(`end ${t.name}`),
    viewToken: (_room, t) => ({ bloodied: t.hp < 3 }),
  };
  withToySystem(toy, (preset) => {
    const room = createRoom('ENG002', 'Teszt', preset, 'u-dm');
    const p = addPlayer(room, 'Játékos', 'u-p');
    const player: Actor = { role: 'player', playerId: p.id };
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name: 'Béna', kind: 'pc', ownerId: p.id, hp: 5, maxHp: 5, ac: 10, speed: 6, ...offsetToAxial(2, 2) },
    });
    handleMessage(room, dm, {
      type: 'addToken',
      token: { name: 'Fürge', kind: 'pc', ownerId: p.id, hp: 5, maxHp: 5, ac: 10, speed: 6, ...offsetToAxial(2, 4) },
    });
    const bena = room.battle.tokens.find((t) => t.name === 'Béna')!;
    const furge = room.battle.tokens.find((t) => t.name === 'Fürge')!;
    assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: bena.id, ...offsetToAxial(3, 2) }), /A béna nem mozog/);
    handleMessage(room, player, { type: 'moveToken', id: furge.id, ...offsetToAxial(3, 4) });
    assert.ok(calls.includes('moved Fürge'), 'the move hook ran');
    // the engine's own typed message and the open channel
    handleMessage(room, dm, { type: 'longRest', id: bena.id });
    handleMessage(room, dm, { type: 'rule', action: 'ping', payload: { n: 1 } });
    const log = room.log.map((l) => l.text).join('\n');
    assert.match(log, /pihenő /);
    assert.match(log, /ping \{"n":1\}/);
    // combat: the lifecycle hooks and the movement budget of the system (one hex per turn here)
    for (const t of [bena, furge]) handleMessage(room, dm, { type: 'rollInitiative', ids: [t.id] });
    handleMessage(room, dm, { type: 'startCombat' });
    assert.ok(calls.includes('combat start') && calls.some((c) => c.startsWith('turn ')));
    const turn = room.battle.tokens.find((t) => t.id === room.battle.combat.turnTokenId)!;
    if (turn.id === furge.id) {
      assert.throws(() => handleMessage(room, player, { type: 'moveToken', id: furge.id, ...offsetToAxial(5, 4) }), /Nincs elég mozgásod/);
    }
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(
      calls.some((c) => c.startsWith('end ')),
      'turnEnded ran for the token whose turn ended',
    );
    handleMessage(room, dm, { type: 'endCombat' });
    assert.ok(calls.includes('combat end'));
    // the view carries the system's own token fields
    furge.hp = 1;
    assert.equal(buildView(room, dm, new Set()).battle.tokens.find((t) => t.id === furge.id)!.bloodied, true);
  });
});

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadModuleEngines } from '../src/modules';

test('a rules module ships its own engine file: it is imported and registered; a wrong id or shape is refused', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-engine-'));
  const engineSrc = pathToFileURL(path.resolve('server/src/rules/engine.ts')).href;
  const put = (folder: string, manifest: object, engine: string) => {
    mkdirSync(path.join(dir, folder));
    writeFileSync(path.join(dir, folder, 'module.json'), JSON.stringify(manifest));
    writeFileSync(path.join(dir, folder, 'engine.ts'), engine);
  };
  const rules = (id: string, engine: string) => ({ kind: 'rules', id, name: id, engine, hexFeet: 1, initiativeDie: 6, conditions: [] });
  put(
    'rules-good',
    rules('good', 'shipped'),
    `import { NO_RULES } from '${engineSrc}';\nexport default { ...NO_RULES, id: 'shipped', actions: { hi: () => undefined } };`,
  );
  put('rules-wrong-id', rules('wrong', 'one'), `import { NO_RULES } from '${engineSrc}';\nexport default { ...NO_RULES, id: 'another' };`);
  put('rules-no-engine', rules('bad', 'x'), 'export default 42;');
  const r = await loadModuleEngines(dir);
  assert.deepEqual(r.loaded, ['shipped']);
  assert.deepEqual(r.failed.map((f) => f.folder).sort(), ['rules-no-engine', 'rules-wrong-id']);
  assert.match(r.failed.find((f) => f.folder === 'rules-wrong-id')!.reason, /nem egyezik/);
  assert.ok(getEngine('shipped')?.actions?.hi);
});

test("characters go through the engine of their system: 5e keeps its fields, another system keeps its data in ext; initiative can be the system's own", () => {
  const five = engineFor({ rulesetId: 'dnd5e-wow' }).sanitizeCharacter(
    { name: 'Hős', level: 3, abilities: { str: 16 }, ext: { x: 1 } },
    { id: 'c1', ownerId: 'u', rulesetId: 'dnd5e-wow' },
  );
  assert.equal(five.level, 3);
  assert.equal(five.abilities.str, 16);
  assert.equal(five.ext, undefined, '5e has no use for the bag');
  const toy: RulesEngine = { ...NO_RULES, id: 'toy', rollInitiative: (_room, t) => ({ value: 7, text: `pool ${t.name}` }) };
  withToySystem(toy, (preset) => {
    const other = engineFor({ rulesetId: preset }).sanitizeCharacter(
      { name: 'Runner', ext: { nuyen: 5 }, level: 20 },
      { id: 'c2', ownerId: 'u', rulesetId: preset },
    );
    assert.deepEqual(other.ext, { nuyen: 5 });
    assert.equal(other.level, 1);
    const room = createRoom('ENG003', 'Teszt', preset, 'u-dm');
    const t = joinToken(room, 'Fürge');
    handleMessage(room, dm, { type: 'rollInitiative', ids: [t.id] });
    assert.equal(t.initiative, 7);
    assert.match(room.log.map((l) => l.text).join('\n'), /Kezdeményezés – Fürge: 7 \(pool Fürge\)/);
    // the engine's data on a token reaches the clients
    t.ext = { wounds: 2 };
    assert.deepEqual(buildView(room, dm, new Set()).battle.tokens.find((x) => x.id === t.id)!.ext, { wounds: 2 });
  });
});
