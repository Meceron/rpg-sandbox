import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getRuleset, hasRuleset, modules, offsetToAxial, type RuleSystem } from '@rpg/shared';
import '../src/modules';
import { closeDb } from '../src/db';
import { createWorld, removePack } from '../src/packs';
import { createRoom, handleMessage, type Actor } from '../src/rooms';
import { systemEdited } from '../src/rules/generic';
import { RuleSystems, SystemStoreError } from '../src/systems';

const dm: Actor = { role: 'dm', playerId: null };

function shop(fn: (dir: string, s: RuleSystems) => void): void {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-systems-'));
  const s = new RuleSystems(dir);
  try {
    fn(dir, s);
  } finally {
    for (const { module: m } of s.list()) {
      modules.remove('rules', m.id);
      modules.remove('preset', m.id);
    }
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a rule system made in the editor can be chosen at once, and it is there after a restart', () =>
  shop((dir, s) => {
    const made = s.create({ name: 'Éjféli krónika', description: 'Próba' }, 'Mesélő');
    assert.equal(made.module.id, 'ejfeli-kronika');
    assert.equal(made.rev, 1);
    assert.ok(hasRuleset('ejfeli-kronika'));
    assert.equal(getRuleset('ejfeli-kronika').engine, 'generic');
    assert.deepEqual(modules.problems(), []);
    assert.throws(() => s.create({ name: 'éjféli KRÓNIKA' }), /Már van ilyen nevű/);
    assert.throws(() => s.create({ name: ' ' }), /Adj nevet/);

    const m: RuleSystem = structuredClone(made.module);
    m.system.fields.push({ id: 'szerencse', name: 'Szerencse', type: 'number', group: 'Tulajdonságok', min: 0, max: 9, default: 1 });
    m.system.initiative.dice = '2d10';
    const saved = s.save(m.id, { rev: 1, module: m }, 'Mesélő');
    assert.equal(saved.rev, 2);
    assert.equal(getRuleset(m.id).initiativeDie, 10);
    assert.throws(
      () => s.save(m.id, { rev: 1, module: m }),
      (e: SystemStoreError) => e.status === 409,
      'an older copy does not overwrite a newer one',
    );

    modules.remove('rules', m.id);
    modules.remove('preset', m.id);
    const again = new RuleSystems(dir);
    assert.deepEqual(again.load(), [m.id]);
    assert.ok(getRuleset(m.id).system!.fields.some((f) => f.id === 'szerencse'));
    assert.equal(again.list()[0].rev, 2);
  }));

test('a broken description is refused and the saved one stays; the id and the engine cannot be changed', () =>
  shop((_dir, s) => {
    const { module: m } = s.create({ name: 'Törékeny' });
    const bad = structuredClone(m);
    bad.system.derived[0].formula = 'nincs_ilyen + 1';
    assert.throws(() => s.save(m.id, { rev: 1, module: bad }), /nincs_ilyen/);
    assert.throws(() => s.save(m.id, { rev: 1, module: null }), SystemStoreError);
    assert.throws(() => s.save('magus', { rev: 1, module: m }), /Nincs ilyen saját/);
    assert.deepEqual(getRuleset(m.id).system, m.system);
    s.save(m.id, { rev: 1, module: { ...m, id: 'dnd5e', engine: 'dnd5e' } });
    assert.equal(getRuleset(m.id).engine, 'generic');
    assert.equal(modules.get('rules', 'dnd5e')!.engine, '5e');
  }));

test('a copy starts from another described system; the ones written in code cannot be copied', () =>
  shop((_dir, s) => {
    const { module: m } = s.create({ name: 'Ynev másként', from: 'magus' });
    assert.deepEqual(m.system, getRuleset('magus').system);
    assert.equal(m.glossary!.length, 4);
    assert.throws(() => s.create({ name: 'Ötödik', from: 'dnd5e' }), /programkódban/);
  }));

test('what is in use cannot be deleted; the rest goes for good', () => {
  let adventures = 1;
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-systems-'));
  const s = new RuleSystems(dir, () => ({ adventures, characters: 0 }));
  try {
    const { module: m } = s.create({ name: 'Használt' });
    const world = createWorld(dir, { name: 'Használt világa', rules: [m.id] });
    assert.deepEqual(s.list()[0].uses, { adventures: 1, characters: 0, worlds: ['Használt világa'] });
    assert.throws(() => s.remove(m.id), /1 kaland, 1 világ/);
    adventures = 0;
    assert.throws(() => s.remove(m.id), /Használt világa/);
    removePack(dir, 'world', world.id, () => false);
    s.remove(m.id);
    assert.equal(hasRuleset(m.id), false);
    assert.deepEqual(new RuleSystems(dir).load(), []);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the rules change under an enemy: its hit points follow, the ones typed by the DM stay', () =>
  shop((_dir, s) => {
    const { module: m } = s.create({ name: 'Élő szerkesztés' });
    const room = createRoom('SYS101', 'Teszt', m.id, 'u-dm');
    for (const name of ['Ork', 'Kobold']) handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'npc' } });
    const [orc, kobold] = room.battle.tokens.slice(-2);
    Object.assign(orc, offsetToAxial(2, 2));
    for (const t of [orc, kobold]) handleMessage(room, dm, { type: 'rule', action: 'setSheet', payload: { id: t.id, sheet: { values: { kitartas: 5 } } } });
    assert.equal(orc.maxHp, 20);
    kobold.maxHp = 7;
    kobold.hp = 3;
    const next = structuredClone(m);
    next.system.tracks[0].max = '10 + kitartas * 3';
    next.system.speed = '40';
    s.save(m.id, { rev: 1, module: next });
    systemEdited(room, m.system);
    assert.deepEqual([orc.maxHp, orc.hp, orc.speed], [25, 25, 40]);
    assert.deepEqual([kobold.maxHp, kobold.hp], [7, 3]);
  }));
