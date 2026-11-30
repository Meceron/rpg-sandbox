import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_CATALOG, deriveStats, emptyCharacter, levelForXp, mergeCatalogs, modifier, proficiencyBonus, sanitizeCharacter } from '../src/index';

test('modifier / proficiency / xp', () => {
  assert.equal(modifier(10), 0);
  assert.equal(modifier(8), -1);
  assert.equal(modifier(15), 2);
  assert.equal(proficiencyBonus(1), 2);
  assert.equal(proficiencyBonus(5), 3);
  assert.equal(proficiencyBonus(17), 6);
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(300), 2);
  assert.equal(levelForXp(355000), 20);
});

test('derived stats: dwarf fighter', () => {
  const c = emptyCharacter('c1', null);
  Object.assign(c, { raceId: 'dwarf', classId: 'fighter', level: 3 });
  c.abilities = { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 10 };
  c.skillProf = ['athletics'];
  const d = deriveStats(c, BUILTIN_CATALOG);
  assert.equal(d.scores.con, 16); // racial +2
  assert.equal(d.maxHp, 10 + 3 + 2 * (5 + 1 + 3)); // 31
  assert.equal(d.ac, 12); // 10 + dex 2
  assert.equal(d.speed, 25);
  assert.equal(d.proficiency, 2);
  assert.equal(d.saves.str.total, 2 + 2); // +2 mod, +2 prof
  assert.equal(d.saves.dex.total, 2);
  assert.equal(d.skills.find((s) => s.id === 'athletics')!.total, 2 + 2);
  assert.equal(d.passivePerception, 10);
  assert.ok(d.features.some((f) => f.name === 'Akciólöket')); // level 2 feature
  c.level = 1;
  assert.ok(!deriveStats(c, BUILTIN_CATALOG).features.some((f) => f.name === 'Akciólöket'));
});

test('AC from equipped armor and shield, dex cap', () => {
  const c = emptyCharacter('c1', null);
  c.abilities.dex = 18; // +4
  const mk = (kind: 'armor' | 'shield', ac: number, dexCap: number | null, equipped = true) => ({
    id: kind + ac,
    name: kind,
    qty: 1,
    kind,
    equipped,
    ac,
    dexCap,
  });
  c.equipment = [mk('armor', 14, 2), mk('shield', 2, null)];
  assert.equal(deriveStats(c, BUILTIN_CATALOG).ac, 14 + 2 + 2); // medium armor caps dex at +2
  c.equipment = [mk('armor', 11, null), mk('armor', 16, 0, false)];
  assert.equal(deriveStats(c, BUILTIN_CATALOG).ac, 11 + 4); // unequipped plate ignored
});

test('spellcasting DC for casters only', () => {
  const c = emptyCharacter('c1', null);
  c.classId = 'wizard';
  c.abilities.int = 16; // +3
  const d = deriveStats(c, BUILTIN_CATALOG);
  assert.equal(d.spellSaveDc, 8 + 2 + 3);
  assert.equal(d.spellAttack, 5);
  c.classId = 'fighter';
  assert.equal(deriveStats(c, BUILTIN_CATALOG).spellSaveDc, undefined);
});

test('sanitizeCharacter clamps and drops junk', () => {
  let n = 0;
  const c = sanitizeCharacter(
    {
      name: '  ' + 'x'.repeat(100),
      raceId: 'nope',
      classId: 'rogue',
      level: 99,
      abilities: { str: 500, dex: 'abc' },
      skillProf: ['stealth', 'bogus'],
      expertise: ['stealth', 'arcana'],
      equipment: [{ name: 'Rapír', kind: 'weapon', qty: -5 }],
    },
    BUILTIN_CATALOG,
    { id: 'id1', ownerId: 'p1', rulesetId: 'dnd5e-wow' },
    () => 'gen' + n++,
  );
  assert.equal(c.name.length, 40);
  assert.equal(c.raceId, '');
  assert.equal(c.classId, 'rogue');
  assert.equal(c.level, 20);
  assert.equal(c.abilities.str, 30);
  assert.equal(c.abilities.dex, 10);
  assert.deepEqual(c.skillProf, ['stealth']);
  assert.deepEqual(c.expertise, ['stealth']);
  assert.equal(c.equipment[0].kind, 'item');
  assert.equal(c.equipment[0].qty, 0);
  assert.equal(c.ownerId, 'p1');
});

test('mergeCatalogs overrides by id', () => {
  const m = mergeCatalogs(BUILTIN_CATALOG, { races: [{ id: 'elf', name: 'Elf (WoW)', source: 'WoW', speed: 35, abilityBonus: {}, traits: [] }] });
  assert.equal(m.races.length, BUILTIN_CATALOG.races.length);
  assert.equal(m.races.find((r) => r.id === 'elf')!.speed, 35);
});

test('catalogFor keeps only the rulebooks of a ruleset (builtin fallback always stays)', async () => {
  const { catalogFor } = await import('../src/index');
  const WOW = { sources: ['WoW', 'WC5E'], itemSources: ['WoW', 'XPHB'] };
  const mk = (id: string, source: string) => ({ id, name: id, source });
  const cat = {
    races: [mk('r-wow', 'WoW'), mk('r-xphb', 'XPHB'), mk('r-phb', 'PHB'), mk('r-other', 'Other'), mk('r-b', 'builtin')],
    classes: [mk('c-wow', 'wow')],
    monsters: [mk('m-wow', 'WoW'), mk('m-mm', 'MM')],
    items: [mk('i-xphb', 'XPHB')],
  } as never;
  const wow = catalogFor(cat, WOW.sources, WOW.itemSources);
  assert.deepEqual(
    wow.races.map((r) => r.id),
    ['r-wow', 'r-b'],
    'XPHB races are not part of the WoW book',
  );
  assert.deepEqual(
    wow.items.map((r) => r.id),
    ['i-xphb'],
    'but its basic gear is',
  );
  assert.deepEqual(
    wow.classes.map((r) => r.id),
    ['c-wow'],
    'source match is case-insensitive',
  );
  assert.deepEqual(
    wow.monsters.map((r) => r.id),
    ['m-wow'],
  );
  const base = catalogFor(cat, ['XPHB', 'PHB']);
  assert.deepEqual(
    base.races.map((r) => r.id),
    ['r-xphb', 'r-phb', 'r-b'],
  );
  assert.deepEqual(base.classes, []);
});

test('point buy costs and budget', async () => {
  const { pointBuyCost, pointBuySpent, POINT_BUY_BUDGET } = await import('../src/index');
  assert.deepEqual([8, 9, 10, 11, 12, 13, 14, 15].map(pointBuyCost), [0, 1, 2, 3, 4, 5, 7, 9]);
  assert.equal(pointBuyCost(7), Infinity);
  assert.equal(pointBuyCost(16), Infinity);
  assert.equal(pointBuySpent([15, 15, 15, 8, 8, 8]), 27);
  assert.equal(pointBuySpent([15, 14, 13, 12, 10, 8]), 9 + 7 + 5 + 4 + 2 + 0); // the standard array costs 27
  assert.equal(pointBuySpent([15, 14, 13, 12, 10, 8]), POINT_BUY_BUDGET);
});

test('rolled ability pool: six scores, 3..18, sorted, lowest die dropped', async () => {
  const { rollAbilityPool } = await import('../src/index');
  assert.deepEqual(
    rollAbilityPool(() => 0.999),
    [18, 18, 18, 18, 18, 18],
  );
  assert.deepEqual(
    rollAbilityPool(() => 0),
    [3, 3, 3, 3, 3, 3],
  );
  // first score: dice 1,6,6,6 -> drop the 1 -> 18; second: 6,1,1,1 -> drop a 1 -> 8; the rest: 4,4,4,4 -> 12
  const seq = [0, 0.99, 0.99, 0.99, 0.99, 0, 0, 0, ...Array(16).fill(0.5)];
  let i = 0;
  const pool = rollAbilityPool(() => seq[i++]);
  assert.deepEqual(pool, [18, 12, 12, 12, 12, 8]);
  assert.deepEqual(
    [...pool].sort((a, b) => b - a),
    pool,
  );
});
