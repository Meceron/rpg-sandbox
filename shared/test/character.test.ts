import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_CATALOG,
  deriveStats,
  emptyCharacter,
  keepChoices,
  equipmentFromItem,
  levelForXp,
  mergeCatalogs,
  modifier,
  proficiencyBonus,
  sanitizeCharacter,
  magicPlus,
  originAllowance,
  allowedFeats,
  unmetPrerequisites,
  invocationMax,
  newInvocationPlaces,
  payCoins,
  sanitizeClassDef,
  subclassLevel,
  type Catalog,
  applyLevelUp,
  canLevelUp,
  levelUpPlan,
  backgroundGear,
  backgroundToolChoice,
  findGearItem,
  gearName,
  splitCoins,
  sanitizeCoins,
  type EquipmentItem,
} from '../src/index';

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

test('equipment picked from the catalog: armor and a shield are put on at once, so the AC counts them (the reported bug: they were only carried)', () => {
  const chain = { id: 'chain-mail|xphb', name: 'Chain Mail', kind: 'armor' as const, ac: 16, dexCap: 0 };
  const shield = { id: 'shield|xphb', name: 'Shield', kind: 'shield' as const, ac: 2, dexCap: null };
  const rope = { id: 'rope|xphb', name: 'Rope', kind: 'item' as const, ac: null, dexCap: null };
  const c = emptyCharacter('c1', null);
  Object.assign(c, { raceId: 'human', classId: 'fighter', level: 1 });
  c.abilities = { str: 15, dex: 14, con: 14, int: 8, wis: 10, cha: 10 };
  const ac = () => deriveStats(c, BUILTIN_CATALOG).ac;
  const add = (item: Parameters<typeof equipmentFromItem>[0]): EquipmentItem => {
    const e = equipmentFromItem(item, c.equipment, `e${c.equipment.length}`);
    c.equipment = [...c.equipment, e];
    return e;
  };
  assert.equal(ac(), 12, 'no armor: 10 + Dex 2');
  const base = ac();

  const mail = add(chain);
  assert.equal(mail.equipped, true);
  assert.deepEqual([mail.ac, mail.dexCap, mail.itemId, mail.qty], [16, 0, 'chain-mail|xphb', 1]);
  assert.equal(ac(), 16, 'chain mail: 16, no Dex (heavy armor)');
  assert.equal(add(shield).equipped, true);
  assert.equal(ac(), 18, 'and the shield: +2');
  assert.equal(add(rope).equipped, false, 'a rope is carried, not worn');
  assert.equal(ac(), 18);

  // a second armor and a second shield are carried, not worn on top (the AC takes the best armor, but every shield would add up)
  assert.equal(add({ ...chain, id: 'plate', name: 'Plate', ac: 18 }).equipped, false);
  assert.equal(add({ ...shield, id: 'shield2', name: 'Another Shield' }).equipped, false);
  assert.equal(ac(), 18, 'nothing doubled');

  // the first one taken off: the next one that is added is worn
  c.equipment = c.equipment.map((e) => (e.kind === 'shield' ? { ...e, equipped: false } : e));
  assert.equal(ac(), 16);
  assert.equal(add({ ...shield, id: 'shield3', name: 'Third Shield' }).equipped, true);
  assert.equal(ac(), 18);
  assert.ok(base < 16);
});

test('sanitizeCharacter: a spellcaster keeps only the spells of its class list; a class that does not cast, and a spell with no list, are not narrowed', () => {
  const spell = (id: string, classes?: string[]) => ({
    id,
    name: id,
    source: 'X',
    level: 1,
    school: 'V',
    castingTime: 'action',
    castingText: '',
    range: '',
    components: '',
    duration: '',
    concentration: false,
    ritual: false,
    text: '',
    ...(classes ? { classes } : {}),
  });
  const catalog = {
    ...BUILTIN_CATALOG,
    classes: [
      { id: 'w', name: 'Wizard', source: 'X', hitDie: 6, saves: ['int'], skillCount: 2, skillOptions: [], spellcasting: 'int' as const, features: [] },
      { id: 'f', name: 'Fighter', source: 'X', hitDie: 10, saves: ['str'], skillCount: 2, skillOptions: [], features: [] },
    ],
    spells: [spell('fireball', ['Sorcerer', 'Wizard']), spell('cure', ['Cleric']), spell('plain')],
  };
  const make = (classId: string) =>
    sanitizeCharacter({ classId, spells: ['fireball', 'cure', 'plain'] }, catalog as never, { id: 'c', ownerId: 'p', rulesetId: 'x' }, () => 'g').spells;
  assert.deepEqual(make('w'), ['fireball', 'plain']);
  assert.deepEqual(make('f'), ['fireball', 'cure', 'plain']);
  assert.deepEqual(make(''), ['fireball', 'cure', 'plain']);
});

test('background and feats: skills and the 2024 ability bonuses count, the bonus stays within its rules, unknown ids are dropped', () => {
  const catalog = {
    ...BUILTIN_CATALOG,
    backgrounds: [
      {
        id: 'aco',
        name: 'Acolyte',
        source: 'X',
        abilities: ['int', 'wis', 'cha'] as const,
        skills: ['insight', 'religion'],
        feat: 'Magic Initiate (Cleric)',
        text: 't',
      },
    ],
    feats: [
      { id: 'mi', name: 'Magic Initiate', source: 'X', text: 'two cantrips' },
      { id: 'al', name: 'Alert', source: 'X', text: 'initiative' },
    ],
  };
  const c = sanitizeCharacter(
    { backgroundId: 'aco', backgroundBonus: { wis: 5, int: 2, str: 2 }, feats: ['al', 'al', 'nincs'] },
    catalog as never,
    { id: 'c', ownerId: 'p', rulesetId: 'x' },
    () => 'g',
  );
  assert.deepEqual(c.backgroundBonus, { int: 2, wis: 1 }, '+2 at most on one, +3 together, only the abilities of the background');
  assert.deepEqual(c.feats, ['al']);
  const d = deriveStats(c, catalog as never);
  assert.deepEqual([d.scores.int, d.scores.wis, d.scores.str], [12, 11, 10]);
  assert.ok(d.skills.find((s) => s.id === 'religion')!.prof);
  assert.deepEqual(
    d.features.filter((f) => f.name === 'Magic Initiate (Cleric)' || f.name === 'Alert').map((f) => f.text),
    ['two cantrips', 'initiative'],
  );
  const none = sanitizeCharacter(
    { backgroundId: 'nincs', backgroundBonus: { int: 2 } },
    catalog as never,
    { id: 'c', ownerId: 'p', rulesetId: 'x' },
    () => 'g',
  );
  assert.deepEqual([none.backgroundId, none.backgroundBonus], [undefined, undefined]);
});

test('feat effects: the numbers of the simple feats, the edition read from the text, the picks kept within the feat', () => {
  const feat = (id: string, name: string, text = '') => ({ id, name, source: 'X', text });
  const catalog = {
    ...BUILTIN_CATALOG,
    backgrounds: [{ id: 'bg', name: 'Guard', source: 'X', abilities: [], skills: [], feat: 'Alert', text: '' }],
    feats: [
      feat('al', 'Alert', 'You add your Proficiency Bonus.'),
      feat('al14', 'Alert', 'You gain a +5 bonus to initiative.'),
      feat('to', 'Tough'),
      feat('sp', 'Speedy', 'Your Speed increases by 10 feet.'),
      feat('de', 'Defense'),
      feat('ac', 'Actor', 'Increase your Charisma score by 1, to a maximum of 20.'),
      feat('at', 'Athlete', 'Increase your Strength or Dexterity score by 1.'),
      feat('sk', 'Skilled'),
    ],
  };
  const base = emptyCharacter('c', null);
  const plain = deriveStats(base, catalog);
  const hero = {
    ...base,
    level: 3,
    backgroundId: 'bg',
    feats: ['to', 'sp', 'de', 'ac', 'at', 'sk'],
    equipment: [{ id: 'a', name: 'Chain', qty: 1, kind: 'armor' as const, equipped: true, ac: 16, dexCap: 0 }],
    featChoices: { at: { ability: 'str' as const }, sk: { skills: ['arcana', 'stealth', 'history', 'nature'] } },
  };
  const d = deriveStats(hero, catalog);
  assert.deepEqual([d.scores.cha, d.scores.str, d.scores.dex], [11, 11, 10]);
  assert.equal(d.initiative, d.proficiency, 'the 2024 Alert of the background');
  assert.equal(d.maxHp - deriveStats({ ...hero, feats: [] }, catalog).maxHp, 6);
  assert.equal(d.speed, plain.speed + 10);
  assert.equal(d.ac, 17);
  assert.deepEqual(
    d.skills
      .filter((s) => s.prof)
      .map((s) => s.id)
      .sort(),
    ['arcana', 'history', 'stealth'],
  );
  assert.equal(deriveStats({ ...base, feats: ['al14'] }, catalog).initiative, 5);
  const saved = sanitizeCharacter(
    { feats: ['at'], featChoices: { at: { ability: 'cha' }, sk: { skills: ['arcana'] } } },
    catalog,
    { id: 'c', ownerId: 'p', rulesetId: 'x' },
    () => 'g',
  );
  assert.equal(saved.featChoices, undefined, 'an ability the feat does not offer, and a pick for a feat not taken');
});

test('magic items: worn (and attuned) items change the numbers; at most three attunements; the same item once', () => {
  const item = (name: string, extra: object = {}) => ({
    id: name,
    name,
    qty: 1,
    kind: 'item' as const,
    equipped: true,
    attuned: true,
    ac: 0,
    dexCap: null,
    ...extra,
  });
  const base = emptyCharacter('c', null);
  const plain = deriveStats(base, BUILTIN_CATALOG);
  const d = deriveStats(
    { ...base, equipment: [item('Ring of Protection'), item('Ring of Protection'), item('Gauntlets of Ogre Power'), item('Bracers of Defense')] },
    BUILTIN_CATALOG,
  );
  assert.equal(d.ac, plain.ac + 1 + 2);
  assert.equal(d.saves.dex.total, plain.saves.dex.total + 1);
  assert.equal(d.scores.str, 19);
  assert.equal(deriveStats({ ...base, equipment: [item('Ring of Protection', { attuned: false })] }, BUILTIN_CATALOG).ac, plain.ac, 'not attuned');
  assert.equal(deriveStats({ ...base, equipment: [item('Ring of Protection', { equipped: false })] }, BUILTIN_CATALOG).ac, plain.ac, 'not worn');
  const saved = sanitizeCharacter(
    { equipment: [item('a'), item('b'), item('c'), item('d')] },
    BUILTIN_CATALOG,
    { id: 'c', ownerId: 'p', rulesetId: 'x' },
    () => 'g',
  );
  assert.equal(saved.equipment.filter((e) => e.attuned).length, 3);
  assert.deepEqual([magicPlus('Longsword +1'), magicPlus('+2 fegyver'), magicPlus('Longsword'), magicPlus('d6+5')], [1, 2, 0, 0]);
});

test('Skilled takes a tool as well as a skill; an origin feat may be picked only where something gives one', () => {
  const feat = (id: string, name: string, category?: 'origin' | 'invocation') => ({ id, name, source: 'X', text: '', ...(category ? { category } : {}) });
  const catalog = {
    ...BUILTIN_CATALOG,
    races: [{ id: 'human', name: 'Human', source: 'X', speed: 30, abilityBonus: {}, traits: [{ name: 'Versatile' }] }],
    feats: [feat('sk', 'Skilled', 'origin'), feat('lf', 'Lessons of the First Ones', 'invocation')],
  };
  const saved = sanitizeCharacter(
    { raceId: 'human', feats: ['sk'], featChoices: { sk: { skills: ['arcana', "tool:Thieves' Tools", 'tool:Nincs', 'stealth'] } } },
    catalog,
    { id: 'c', ownerId: 'p', rulesetId: 'x' },
    () => 'g',
  );
  assert.deepEqual(saved.featChoices?.sk.skills, ['arcana', "tool:Thieves' Tools", 'stealth']);
  const d = deriveStats(saved, catalog);
  assert.deepEqual(
    d.skills
      .filter((s) => s.prof)
      .map((s) => s.id)
      .sort(),
    ['arcana', 'stealth'],
  );
  assert.equal(d.features.find((f) => f.name === 'Szerszám-jártasság')?.text, "Thieves' Tools");
  assert.equal(originAllowance({ raceId: 'human', feats: [] }, catalog), 1);
  assert.equal(originAllowance({ raceId: '', feats: ['lf'] }, catalog), 1);
  assert.equal(originAllowance({ raceId: '', feats: [] }, catalog), 0);
});

test('invocations and origin feats: the count of the level, the prerequisites, Repeatable; what was there stays; the DM may go past', () => {
  const inv = (id: string, name: string, extra: object = {}) => ({ id, name, source: 'X', category: 'invocation' as const, text: '', ...extra });
  const catalog = {
    ...BUILTIN_CATALOG,
    classes: [
      {
        id: 'wl',
        name: 'Warlock',
        source: 'X',
        hitDie: 8,
        saves: ['wis' as const],
        skillCount: 2,
        skillOptions: [],
        features: ['Eldritch Invocations', 'Magical Cunning'].map((name) => ({ name, level: 1 })),
      },
    ],
    feats: [
      inv('ab', 'Agonizing Blast', { text: 'Repeatable. Again.' }),
      inv('as', 'Armor of Shadows'),
      inv('pb', 'Pact of the Blade'),
      inv('ts', 'Thirsting Blade', { prerequisite: 'Level 5+ Warlock, Pact of the Blade' }),
      { id: 'or', name: 'Alert', source: 'X', category: 'origin' as const, text: '' },
    ],
  };
  const sheet = (level: number, feats: string[]) => ({ classId: 'wl', raceId: '', level, feats });
  assert.equal(invocationMax(sheet(1, []), catalog), 1);
  assert.equal(invocationMax(sheet(5, []), catalog), 5);
  // a level up offers every new place: 2024 level 2 goes from 1 to 3 (Robi: only one could be picked), a place left empty is offered too
  assert.equal(newInvocationPlaces(sheet(1, ['as']), 2, catalog), 2);
  assert.equal(newInvocationPlaces(sheet(1, []), 2, catalog), 3);
  assert.equal(newInvocationPlaces(sheet(3, ['as', 'ab', 'ts']), 4, catalog), 0);
  assert.deepEqual(allowedFeats(sheet(1, ['as', 'ab']), [], catalog, []), ['as'], 'one at level 1');
  assert.deepEqual(allowedFeats(sheet(2, ['ts', 'as']), [], catalog, []), ['as'], 'level and pact missing');
  assert.deepEqual(
    allowedFeats(sheet(5, ['pb', 'ts', 'ab', 'ab', 'as', 'as', 'or']), [], catalog, []),
    ['pb', 'ts', 'ab', 'ab', 'as'],
    'repeatable twice, others once, no origin',
  );
  assert.deepEqual(allowedFeats(sheet(1, ['as', 'ab', 'or']), ['ab', 'or'], catalog, []), ['ab', 'or'], 'what was there stays, nothing new fits');
  const base = { id: 'c', ownerId: 'p', rulesetId: 'x' };
  const input = { classId: 'wl', level: 1, feats: ['as', 'ab', 'or'] };
  assert.deepEqual(sanitizeCharacter(input, catalog, base, () => 'g').feats, ['as']);
  assert.deepEqual(sanitizeCharacter(input, catalog, { ...base, dm: true }, () => 'g').feats, ['as', 'ab', 'or']);
});

test('coins: paying makes change, a find is shared with what cannot be divided left over, junk is dropped', () => {
  assert.deepEqual(payCoins({ gp: 5, sp: 3 }, { gp: 2 }), { gp: 3, sp: 3 });
  assert.deepEqual(payCoins({ gp: 1 }, { sp: 3 }), { sp: 7 });
  assert.deepEqual(payCoins({ pp: 2 }, { gp: 5 }), { pp: 1, gp: 5 });
  assert.equal(payCoins({ sp: 5 }, { gp: 1 }), null);
  assert.deepEqual(splitCoins({ gp: 10 }, 3), { each: { gp: 3, sp: 3, cp: 3 }, rest: { cp: 1 } });
  assert.deepEqual(sanitizeCoins({ gp: 2.7, sp: -1, cp: 'x', zz: 4 }), { gp: 2 });
});

test('a background: the tool kind to choose and the equipment of A or B are read from its text', () => {
  assert.equal(backgroundToolChoice({ tool: 'Choose one kind of Gaming Set' })!.kind, 'Gaming Set');
  assert.equal(backgroundToolChoice({ tool: 'Choose one kind of Artisan’s Tools' })!.kind, "Artisan's Tools");
  assert.equal(backgroundToolChoice({ tool: "Thieves' Tools" }), null);
  const [a, b] = backgroundGear({
    text: 'Skill Proficiencies: x\n\nEquipment: Choose A or B: (A) Spear, 20 Bolts, Gaming Set (same as above), Parchment (10 sheets), Traveler’s Clothes, 12 GP; or (B) 50 GP',
  });
  assert.deepEqual([a.gp, b.gp, b.items.length], [12, 50, 0]);
  assert.deepEqual(a.items[1], { name: 'Bolts', qty: 20 });
  assert.equal(gearName(a.items[2].name, 'Gaming Set', 'Dice Set'), 'Dice Set');
  const catalog = [{ name: "Clothes, Traveler's" }, { name: 'Dagger' }, { name: 'Lantern, Hooded' }];
  assert.equal(findGearItem('Traveler’s Clothes', catalog), catalog[0]);
  assert.equal(findGearItem('Daggers', catalog), catalog[1]);
  assert.equal(findGearItem('Hooded Lantern', catalog), catalog[2]);
  const mixed = backgroundToolChoice({ tool: "One type of gaming set, thieves' tools" })!;
  assert.deepEqual([mixed.kind, mixed.rest], ['Gaming Set', ["thieves' tools"]]);
  assert.equal(backgroundToolChoice({ tool: "Thieves' Tools", text: 'Equipment: Choose A or B: (A) Gaming Set (any), 16 GP; or (B) 50 GP' })!.gearOnly, true);
  assert.deepEqual(backgroundGear({ text: 'Equipment: Choose A or B: (A) Parchment (10 sheets), 8 GP; or (B) 50 GP' })[0].items, [
    { name: 'Parchment', qty: 10 },
  ]);
  assert.equal(findGearItem('Dice Set', [{ name: 'Dice' }])?.name, 'Dice');
  const [old] = backgroundGear({
    text: 'Equipment: A musical instrument (one of your choice), 5 sticks of incense, a set of bone diceValue:1sp Weight:0 or a deck of cards, a scroll case with notes from your studies or prayers, and a pouchValue:5sp Weight:1lb containing 15gp',
  });
  assert.equal(old.gp, 15);
  assert.deepEqual(
    old.items.map((e) => [e.name, e.qty, e.choices?.length ?? 0]),
    [
      ['Musical Instrument (any)', 1, 0],
      ['Sticks of incense', 5, 0],
      ['Bone dice', 1, 2],
      ['Scroll case with notes from your studies or prayers', 1, 0],
      ['Pouch', 1, 0],
    ],
  );
});

test('level-up: offered by the XP, one level at a time; the roll and the choices go on the sheet', () => {
  const c = { ...emptyCharacter('l', null), classId: 'x', level: 3, xp: 6500 };
  const catalog = {
    races: [],
    monsters: [],
    items: [],
    spells: [],
    classes: [
      { id: 'x', name: 'X', source: 'b', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [{ level: 4, name: 'Ability Score Improvement' }] },
    ],
  } as unknown as Catalog;
  assert.equal(canLevelUp(c), true);
  assert.equal(canLevelUp({ level: 3, xp: 900 }), false);
  const plan = levelUpPlan(c, catalog);
  assert.deepEqual([plan.level, plan.improvement, plan.average], [4, true, 6]);
  const patch = applyLevelUp(c, catalog, { hp: 9, abilities: { str: 2 } });
  assert.deepEqual([patch.level, patch.hpBonus, patch.abilities!.str], [4, 3, 12]);
  assert.equal(deriveStats({ ...c, ...patch }, catalog).maxHp - deriveStats(c, catalog).maxHp, 9);
});

test('subclass: due from its first feature level, its features join the class, the sheet keeps only a real one', () => {
  const cls = {
    id: 'p',
    name: 'Pap',
    source: 'b',
    hitDie: 8,
    saves: [],
    skillCount: 2,
    skillOptions: [],
    features: [{ level: 6, name: 'Domain feature' }],
    subclasses: [{ id: 'life', name: 'Life', source: 'b', features: [{ level: 3, name: 'Disciple of Life' }] }],
  };
  const catalog = { races: [], monsters: [], items: [], spells: [], classes: [cls] } as unknown as Catalog;
  const c = { ...emptyCharacter('s', null), classId: 'p', level: 2, xp: 900 };
  assert.equal(subclassLevel(cls as never), 3);
  assert.equal(levelUpPlan(c, catalog).subclass, true);
  const next = { ...c, ...applyLevelUp(c, catalog, { hp: 5, subclassId: 'life' }) };
  assert.deepEqual(
    deriveStats(next, catalog).cls!.features.map((f) => f.name),
    ['Disciple of Life'],
  );
  const keep = (subclassId: string) =>
    sanitizeCharacter({ ...next, subclassId }, catalog, { id: 's', ownerId: null, rulesetId: 'dnd5e-wow' }, () => 'e').subclassId;
  assert.deepEqual([keep('life'), keep('nope')], ['life', undefined]);
  assert.equal(sanitizeClassDef(cls, 'p', 'b')!.subclasses![0].features.length, 1);
});

test('feat prerequisites: level, an epic boon at 19, ability scores, spellcasting, a Fighting Style, armor training, a race', () => {
  const feat = (id: string, prerequisite: string, category = 'general') => ({ id, name: id, source: 'XPHB', category, prerequisite, text: '' });
  const catalog = {
    races: [
      { id: 'elf', name: 'Elf' },
      { id: 'dwarf', name: 'Dwarf' },
    ],
    classes: [
      { id: 'wiz', name: 'Wizard', spellcasting: 'int', features: [] },
      { id: 'fig', name: 'Fighter', features: [{ name: 'Fighting Style', level: 1 }] },
    ],
    feats: [
      feat('grappler', 'Level 4+, Strength or Dexterity 13+'),
      feat('boon', '', 'epic'),
      feat('warcaster', 'Level 4+, Spellcasting or Pact Magic Feature'),
      feat('archery', 'Fighting Style Feature', 'fighting-style'),
      feat('heavy', 'Level 4+, Medium Armor Training'),
      feat('elvenacc', 'Elf'),
    ],
  } as unknown as Catalog;
  const f = (id: string) => catalog.feats!.find((x) => x.id === id)!;
  const wiz = { classId: 'wiz', raceId: 'dwarf', level: 1, feats: [] };
  const fig = { classId: 'fig', raceId: 'elf', level: 4, feats: [] };
  const scores = { str: 8, dex: 12, con: 14, int: 16, wis: 10, cha: 10 };
  assert.deepEqual(unmetPrerequisites(f('grappler'), wiz, catalog, [], scores), ['4. szint', 'Erő vagy Ügyesség 13+']);
  assert.deepEqual(unmetPrerequisites(f('grappler'), fig, catalog, [], { ...scores, dex: 13 }), []);
  assert.deepEqual(unmetPrerequisites(f('grappler'), fig, catalog, []), [], 'no scores given: not checked');
  assert.deepEqual(unmetPrerequisites(f('boon'), fig, catalog, []), ['19. szint']);
  assert.deepEqual(unmetPrerequisites(f('warcaster'), fig, catalog, []), ['varázslás']);
  assert.deepEqual(unmetPrerequisites(f('warcaster'), { ...wiz, level: 4 }, catalog, []), []);
  assert.deepEqual(unmetPrerequisites(f('archery'), { ...wiz, level: 4 }, catalog, []), ['Fighting Style']);
  assert.deepEqual(unmetPrerequisites(f('archery'), fig, catalog, []), []);
  assert.deepEqual(unmetPrerequisites(f('heavy'), { ...wiz, level: 4 }, catalog, []), ['Medium Armor Training']);
  assert.deepEqual(unmetPrerequisites(f('heavy'), fig, catalog, []), []);
  assert.deepEqual(unmetPrerequisites(f('elvenacc'), wiz, catalog, []), ['Elf']);
  assert.deepEqual(unmetPrerequisites(f('elvenacc'), fig, catalog, []), []);
  // the server: a new feat whose level, spellcasting or Fighting Style is missing is not taken; what was there stays
  assert.deepEqual(allowedFeats({ ...wiz, feats: ['grappler', 'warcaster', 'archery'] }, [], catalog, []), []);
  assert.deepEqual(allowedFeats({ ...wiz, level: 4, feats: ['grappler', 'warcaster', 'archery'] }, [], catalog, []), ['grappler', 'warcaster']);
  assert.deepEqual(allowedFeats({ ...wiz, feats: ['boon'] }, ['boon'], catalog, []), ['boon']);
});

test('a lineage and the picks of a Skilled feat are chosen once: a player save brings them back', () => {
  const race = { id: 'elf-l', name: 'Elf', source: 'builtin', speed: 30, abilityBonus: {}, traits: [], subraces: [{ id: 'drow', name: 'Drow' }] };
  const feat = { id: 'skilled-l', name: 'Skilled', source: 'builtin', text: '' };
  const background = { id: 'sage-l', name: 'Sage', source: 'builtin', abilities: [], skills: [], feat: 'Skilled' };
  const catalog = mergeCatalogs(BUILTIN_CATALOG, { races: [race], feats: [feat], backgrounds: [background] } as never);
  const saved = {
    ...emptyCharacter('c1', 'u1', 'dnd5e'),
    raceId: 'elf-l',
    subraceId: 'drow',
    feats: ['skilled-l'],
    featChoices: { 'skilled-l': { skills: ['stealth', 'arcana'] } },
  };
  const out = keepChoices(saved, { raceId: 'human', feats: [], featChoices: { 'skilled-l': { skills: ['history', 'stealth'] } } }, catalog);
  assert.equal(out.raceId, 'elf-l');
  assert.equal(out.subraceId, 'drow');
  assert.deepEqual(out.feats, ['skilled-l'], 'the feat stays');
  assert.deepEqual(out.featChoices?.['skilled-l'].skills, ['stealth', 'arcana', 'history'], 'the saved picks stay, a third one may be added');

  // nothing picked yet: the lineage and the feat are still open
  const open = { ...saved, subraceId: undefined, featChoices: undefined };
  const free = keepChoices(open, { raceId: 'human', feats: [] }, catalog);
  assert.equal(free.raceId, 'human');
  assert.deepEqual(free.feats, []);

  // given by the background: the background stays with it
  const given = { ...saved, feats: undefined, backgroundId: 'sage-l' };
  assert.equal(keepChoices(given, { backgroundId: 'other' }, catalog).backgroundId, 'sage-l');
});
