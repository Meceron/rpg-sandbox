import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLevelUp,
  lockSpells,
  mergeCatalogs,
  offsetToAxial,
  sanitizeCharacter,
  spellReadiness,
  type Catalog,
  type Character,
  type SpellDef,
  type SpellPrep,
} from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';

const T = (f: (lvl: number) => number) => Array.from({ length: 20 }, (_, i) => f(i + 1));
const spell = (id: string, level: number): SpellDef => ({
  id,
  name: id,
  source: 'XPHB',
  level,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
});
const SPELLS = [spell('c1', 0), spell('c2', 0), spell('c3', 0), spell('s1', 1), spell('s2', 1), spell('s3', 1), spell('s4', 1), spell('h2', 2)];
const PREPARES: SpellPrep = { mode: 'list', cantrips: T(() => 2), count: T(() => 2) };

function catalogWith(prep: SpellPrep): Catalog {
  return mergeCatalogs({
    classes: [
      {
        id: 'caster',
        name: 'Caster',
        source: 'builtin',
        hitDie: 8,
        saves: [],
        skillCount: 2,
        skillOptions: [],
        spellcasting: 'int',
        caster: 'full',
        features: [],
        spellPrep: prep,
      },
    ],
    spells: SPELLS,
  });
}
const hero = (catalog: Catalog, p: Partial<Character>): Character =>
  sanitizeCharacter({ name: 'H', classId: 'caster', level: 1, ...p }, catalog, { id: 'h1', ownerId: 'u1', rulesetId: 'x' }, () => 'e');

test('a preparing class: the first prepared list is taken at once, a change waits for a long rest; no more than the table allows', () => {
  const cat = catalogWith(PREPARES);
  const before = hero(cat, { spells: ['c1', 'c2', 's1', 's2', 's3'] });
  assert.deepEqual([...spellReadiness(before, cat)!.prepared], ['s1', 's2', 's3'], 'no prepared list kept yet: all of them are ready');

  const first = lockSpells(before, hero(cat, { spells: before.spells, prepared: ['s1', 's2', 's3'] }), cat);
  assert.deepEqual(first.prepared, ['s1', 's2'], 'taken at once, cut to the limit');
  assert.equal(first.pendingPrepared, undefined);

  const swap = lockSpells(first, hero(cat, { spells: first.spells, prepared: ['s1', 's2'], pendingPrepared: ['s1', 's3'] }), cat);
  assert.deepEqual(swap.prepared, ['s1', 's2'], 'what is ready stays');
  assert.deepEqual(swap.pendingPrepared, ['s1', 's3'], 'the new list waits');
  assert.equal(
    lockSpells(swap, hero(cat, { spells: swap.spells, prepared: ['s1', 's3'] }), cat).prepared!.includes('s3'),
    false,
    'the player cannot write it over',
  );
  const back = lockSpells(swap, hero(cat, { spells: swap.spells, prepared: ['s1', 's2'], pendingPrepared: ['s2', 's1'] }), cat);
  assert.equal(back.pendingPrepared, undefined, 'asking for what is ready clears the wish');

  assert.deepEqual(lockSpells(before, hero(cat, { spells: before.spells }), cat).prepared, ['s1', 's2'], 'an old sheet: its spells up to the limit');

  const more = lockSpells(first, hero(cat, { spells: [...first.spells!, 'c3'] }), cat);
  assert.deepEqual(more.spells, first.spells, 'a third cantrip is over the limit');
});

test('a known caster keeps no prepared list and learns no more than its table; a spellbook holds its free size', () => {
  const known = catalogWith({ mode: 'known', count: T(() => 2) });
  const k0 = hero(known, { spells: ['s1', 's2'] });
  const k1 = lockSpells(k0, hero(known, { spells: ['s1', 's2', 's3'], prepared: ['s1'] }), known);
  assert.deepEqual(k1.spells, ['s1', 's2']);
  assert.equal(k1.prepared, undefined);
  // no level up: a learned spell cannot be swapped or dropped (Robi: the sheet let anyone change them)
  assert.deepEqual(lockSpells(k0, hero(known, { spells: ['s1', 's3'] }), known).spells, ['s1', 's2'], 'a swap is refused');
  assert.deepEqual(lockSpells(k0, hero(known, { spells: ['s2'] }), known).spells?.sort(), ['s1', 's2'], 'a drop is refused');
  // a free place of the table is filled in the wizard or on a level up, not by a plain save of the sheet
  assert.deepEqual(lockSpells(hero(known, { spells: ['s1'] }), hero(known, { spells: ['s1', 's3'] }), known).spells, ['s1']);
  const k2 = lockSpells(hero(known, { spells: ['s1'] }), hero(known, { spells: ['s1', 's3'] }), known, { creating: true });
  assert.deepEqual(k2.spells, ['s1', 's3']);

  const book = catalogWith({ mode: 'book', count: T(() => 1), book: T((l) => (l === 1 ? 3 : 2)) });
  const b0 = hero(book, { spells: [] });
  const b1 = lockSpells(b0, hero(book, { spells: ['s1', 's2', 's3', 's4'], prepared: ['s1', 's2'] }), book, { creating: true });
  assert.deepEqual(b1.spells, ['s1', 's2', 's3'], 'a level 1 book: 3 spells');
  assert.deepEqual(b1.prepared, ['s1'], 'one of them prepared');
});

test('in play: an unprepared spell cannot be cast; the long rest makes the asked list ready', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, catalogWith(PREPARES)));
  setAttackRng(() => 0.5);
  try {
    const room: Room = createRoom('PRP001', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Lyra', 'u-lyra-prep');
    const player: Actor = { role: 'player', playerId: p.id };
    const dm: Actor = { role: 'dm', playerId: null };
    const sheet = sanitizeCharacter(
      { name: 'Lyra', classId: 'caster', level: 1, abilities: { int: 16 }, spells: ['s1', 's2', 's3'], prepared: ['s1', 's2'], pendingPrepared: ['s3'] },
      catalogOf('dnd5e-wow'),
      { id: 'prep-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
      () => 'e',
    );
    getCharacterBook().put(sheet);
    handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
    handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
    const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
    const cast = (id: string) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: id, targetIds: [me.id] });
    assert.throws(() => cast('s3'), /nincs előkészítve/);
    cast('s1');
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.deepEqual(getCharacterBook().get(sheet.id)!.prepared, ['s3']);
    assert.equal(getCharacterBook().get(sheet.id)!.pendingPrepared, undefined);
    assert.ok(room.log.some((l) => /új varázslatokat készített fel/.test(l.text)));
    cast('s3');
    assert.throws(() => cast('s1'), /nincs előkészítve/);
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});

test('a level up: a known caster learns new spells up to its table and may swap one; the server keeps it to the new level', () => {
  const cat = catalogWith({ mode: 'known', count: T((l) => l + 1) });
  const k = hero(cat, { spells: ['s1', 's2'], xp: 300 });
  const patch = applyLevelUp(k, cat, { hp: 5, spells: ['s3', 's4'], replace: 's1' });
  assert.equal(patch.level, 2);
  assert.deepEqual(patch.spells, ['s2', 's3', 's4']);
  const saved = lockSpells(k, hero(cat, { ...k, ...patch }), cat);
  assert.deepEqual(saved.spells, ['s2', 's3', 's4'], 'level 2: three learned spells');
  const greedy = lockSpells(k, hero(cat, { ...k, ...applyLevelUp(k, cat, { hp: 5, spells: ['s3', 's4'] }) }), cat);
  assert.deepEqual(greedy.spells, ['s1', 's2', 's3'], 'without a swap only one new spell fits');
});

test('a spellbook: a spell over its free size is copied in for gold (50 GP a level); an unpaid copy is not kept', () => {
  const cat = catalogWith({ mode: 'book', count: T(() => 1), book: T((l) => (l === 1 ? 2 : 2)) });
  const w = hero(cat, { spells: ['s1', 's2'], prepared: ['s1'], coins: { gp: 60 } });
  const paid = lockSpells(w, hero(cat, { ...w, spells: ['s1', 's2', 's3'], bookCopies: ['s3'], coins: { gp: 10 } }), cat);
  assert.deepEqual(paid.spells, ['s1', 's2', 's3']);
  assert.deepEqual(paid.bookCopies, ['s3']);
  assert.deepEqual(spellReadiness(paid, cat)!.copies, ['s3']);
  assert.deepEqual(paid.prepared, ['s1'], 'a copy raises no prepared limit');
  const unpaid = lockSpells(w, hero(cat, { ...w, spells: ['s1', 's2', 's3'], bookCopies: ['s3'] }), cat);
  assert.deepEqual(unpaid.spells, ['s1', 's2'], 'the purse is as heavy as before: no copy');
  assert.equal(unpaid.bookCopies, undefined);
  const kept = lockSpells(paid, hero(cat, { ...paid, notes: 'x' }), cat);
  assert.deepEqual(kept.bookCopies, ['s3'], 'a copy paid once stays');
});

test("no spell above the level the hero's slots reach (Robi: the sheet let any level in); one the sheet had stays", () => {
  const known = catalogWith({ mode: 'known', count: T(() => 4) });
  const lvl1 = hero(known, { spells: ['s1'] });
  assert.equal(spellReadiness(lvl1, known)?.maxLevel, 1);
  assert.deepEqual(
    lockSpells(lvl1, hero(known, { spells: ['s1', 'h2', 's2'] }), known, { creating: true }).spells,
    ['s1', 's2'],
    'a 2nd level spell at the 1st level',
  );
  const lvl3 = hero(known, { level: 3, spells: ['s1'] });
  assert.equal(spellReadiness(lvl3, known)?.maxLevel, 2);
  assert.deepEqual(lockSpells(lvl3, hero(known, { level: 3, spells: ['s1', 'h2'] }), known, { creating: true }).spells, ['s1', 'h2']);
  // the DM gave it once: a later save keeps it (and adds nothing: no level up)
  const gift = hero(known, { spells: ['s1', 'h2'] });
  assert.deepEqual(lockSpells(gift, hero(known, { spells: ['s1', 'h2', 's2'] }), known).spells, ['s1', 'h2']);
  assert.deepEqual(lockSpells(gift, hero(known, { spells: ['s1', 'h2', 's2'] }), known, { creating: true }).spells, ['s1', 'h2', 's2']);
  // a new sheet (the wizard): checked from nothing
  const made = hero(known, { spells: ['c1', 'h2', 's1'] });
  assert.deepEqual(lockSpells({ ...made, spells: [] }, made, known, { creating: true }).spells, ['c1', 's1']);
});

test('the sheet without a level up (Robi: only the wizard and the level-up window): no new cantrip, book spell or race/feat pick; a list caster prepares freely; the DM is not locked', () => {
  const list = catalogWith(PREPARES);
  const l0 = hero(list, { spells: ['c1', 's1'], prepared: ['s1'] });
  const l1 = lockSpells(l0, hero(list, { spells: ['c1', 'c2', 's1', 's2'], prepared: ['s1'], pendingPrepared: ['s2'] }), list);
  assert.deepEqual(l1.spells, ['c1', 's1', 's2'], 'a new cantrip waits for a level up; the pool of a list caster is free');
  assert.deepEqual(l1.pendingPrepared, ['s2']);
  assert.deepEqual(lockSpells(l0, hero(list, { spells: ['s1'], prepared: ['s1'] }), list).spells, ['s1', 'c1'], 'a cantrip is not dropped either');
  // a level up opens it
  const up = lockSpells({ ...l0, xp: 300 }, hero(list, { level: 2, xp: 300, spells: ['c1', 'c2', 's1'], prepared: ['s1'] }), list);
  assert.deepEqual(up.spells, ['c1', 'c2', 's1']);

  const book = catalogWith({ mode: 'book', count: T(() => 2), book: T(() => 4) });
  const w0 = hero(book, { spells: ['s1'], prepared: ['s1'], coins: { gp: 60 } });
  assert.deepEqual(lockSpells(w0, hero(book, { ...w0, spells: ['s1', 's2'] }), book).spells, ['s1'], 'a free page is no free spell');
  const copied = lockSpells(w0, hero(book, { ...w0, spells: ['s1', 's2'], bookCopies: ['s2'], coins: { gp: 10 } }), book);
  assert.deepEqual(copied.spells, ['s1', 's2'], 'a copy for gold is still allowed');
});

test('a class with no spellcasting learns no spell of its own: a new hero gets none, an old sheet keeps what it had', () => {
  const cat = mergeCatalogs({
    classes: [{ id: 'fighter', name: 'Fighter', source: 'builtin', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [] }],
    spells: SPELLS,
  });
  const make = (p: Partial<Character>): Character =>
    sanitizeCharacter({ name: 'F', classId: 'fighter', level: 1, ...p }, cat, { id: 'f1', ownerId: 'u1', rulesetId: 'x' }, () => 'e');
  const typed = make({ spells: ['c1', 's1', 'h2'] });
  assert.deepEqual(typed.spells, ['c1', 's1', 'h2'], 'the sanitizer alone does not narrow a class with no spellcasting');

  // the wizard: nothing of its own
  const created = lockSpells({ ...typed, spells: [] }, typed, cat, { creating: true });
  assert.deepEqual(created.spells, []);

  // what the race gives stays on a hero of a class with no spellcasting
  const withRace = mergeCatalogs({
    races: [{ id: 'imp', name: 'Imp', source: 'builtin', speed: 30, size: 'M', abilityBonus: {}, traits: [], spells: [{ level: 1, names: ['c2'] }] }],
    classes: cat.classes,
    spells: SPELLS,
  });
  const racial = sanitizeCharacter(
    { name: 'F', classId: 'fighter', raceId: 'imp', level: 1, spells: ['c2', 's1'] },
    withRace,
    { id: 'f2', ownerId: 'u1', rulesetId: 'x' },
    () => 'e',
  );
  assert.deepEqual(
    lockSpells({ ...racial, spells: [] }, racial, withRace, { creating: true }).spells,
    ['c2'],
    'the racial cantrip stays, the chosen spell goes',
  );

  // a player's later save: the sheet's own spells stay (the DM's gift), nothing new is added
  const had = make({ spells: ['s1'] });
  assert.deepEqual(lockSpells(had, make({ spells: ['s1', 's2', 'c1'] }), cat).spells, ['s1']);
  assert.deepEqual(lockSpells(had, make({ spells: [] }), cat).spells, [], 'taking one off is allowed');
});

test('a class with spellcasting but no spell table is not narrowed by the lock', () => {
  const cat = mergeCatalogs({
    classes: [
      {
        id: 'adept',
        name: 'Adept',
        source: 'builtin',
        hitDie: 8,
        saves: [],
        skillCount: 2,
        skillOptions: [],
        spellcasting: 'wis',
        caster: 'full',
        features: [],
      },
    ],
    spells: SPELLS,
  });
  const h = sanitizeCharacter({ name: 'A', classId: 'adept', level: 1, spells: ['s1', 's2'] }, cat, { id: 'a1', ownerId: 'u1', rulesetId: 'x' }, () => 'e');
  assert.deepEqual(lockSpells({ ...h, spells: [] }, h, cat, { creating: true }).spells, ['s1', 's2']);
});
