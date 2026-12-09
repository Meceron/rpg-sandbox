import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  featCastAs,
  featFreeCast,
  featSpellsOf,
  mergeCatalogs,
  raceAsksCastAbility,
  raceFreeCast,
  raceSpellAbility,
  offsetToAxial,
  sanitizeCharacter,
  type Catalog,
  type FeatDef,
  type SpellDef,
} from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';

const spell = (id: string, name: string, level: number): SpellDef => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'C',
  castingTime: 'bonus',
  castingText: '1 bónusz akció',
  range: 'Önmaga',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
});
const FEY: FeatDef = {
  id: 'fey',
  name: 'Fey Touched',
  source: 'builtin',
  text: 'Ability Score Increase. Increase your Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20. Fey Magic. You learn the Misty Step spell. You can cast it without expending a spell slot. Once you cast it in this way, you cannot cast it in this way again until you finish a Long Rest. The spell’s spellcasting ability is the ability increased by this feat.',
};
const INITIATE: FeatDef = {
  id: 'mi',
  name: 'Magic Initiate',
  source: 'builtin',
  text: 'Intelligence, Wisdom, or Charisma is your spellcasting ability for this feat’s spells (choose when you select this feat). You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest.',
};
const catalog: Partial<Catalog> = {
  classes: [{ id: 'blade', name: 'Blade', source: 'builtin', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [] }],
  feats: [FEY, INITIATE],
  spells: [spell('misty-step', 'Misty Step', 2)],
};

test("a feat's text tells how its spells are cast without a slot", () => {
  assert.equal(featFreeCast(FEY.text), 'long');
  assert.equal(featFreeCast('You can cast Mage Armor on yourself at will, without expending a spell slot or material components.'), 'atwill');
  assert.equal(
    featFreeCast('Using this feat, you can cast the spell once at its lowest level. You must finish a long rest before you can cast it in this way again.'),
    'long',
  );
  assert.equal(featFreeCast('You can cast it using spell slots.'), undefined);
});

test("a feat's spells use the feat's ability: the one it raised, or the one chosen for it", () => {
  const cat = mergeCatalogs(catalog);
  const c = sanitizeCharacter(
    { name: 'X', classId: 'blade', feats: ['fey', 'mi'], featChoices: { fey: { ability: 'wis' }, mi: { castWith: 'int', ability: 'str' } } },
    cat,
    { id: 'x', ownerId: null, rulesetId: 'x' },
    () => 'e',
  );
  assert.equal(featSpellsOf(c, cat).get('misty-step')?.ability, 'wis');
  assert.deepEqual(c.featChoices?.mi, { castWith: 'int' }, 'Magic Initiate keeps the chosen casting ability');
});

test("in play: a feat's spell is cast once without a slot, the long rest gives it back", () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, catalog));
  setAttackRng(() => 0.5);
  try {
    const room: Room = createRoom('FTS001', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Robi', 'u-robi-fey');
    const player: Actor = { role: 'player', playerId: p.id };
    const sheet = sanitizeCharacter(
      { name: 'Robi', classId: 'blade', level: 4, abilities: { wis: 15 }, feats: ['fey'], featChoices: { fey: { ability: 'wis' } } },
      catalogOf('dnd5e-wow'),
      { id: 'fey-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
      () => 'e',
    );
    assert.ok(sheet.spells?.includes('misty-step'), 'the feat gives the spell');
    getCharacterBook().put(sheet);
    handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
    handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
    const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    handleMessage(room, { role: 'dm', playerId: null }, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
    const cast = (extra: object) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'misty-step', targetIds: [], ...extra });
    assert.throws(() => cast({ slot: 2 }), /Nincs szabad 2\. szintű/, 'a fighter has no slots');
    cast({ featFree: true });
    assert.ok(room.log.some((l) => /hely nélkül: Fey Touched/.test(l.text)));
    assert.throws(() => cast({ featFree: true }), /már elhasználtad/);
    handleMessage(room, player, { type: 'longRest', id: me.id });
    cast({ featFree: true });
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});

const TIEFLING = {
  id: 'tief',
  name: 'Tiefling',
  source: 'builtin',
  speed: 30,
  abilityBonus: { cha: 2 },
  traits: [
    {
      name: 'Infernal Legacy',
      text: 'You know the thaumaturgy cantrip. Once you reach 3rd level, you can cast the hellish rebuke spell as a 2nd-level spell with this trait; you regain the ability to cast it when you finish a long rest. Once you reach 5th level, you can also cast the darkness spell once per day with this trait; you regain the ability to cast it when you finish a long rest. Charisma is your spellcasting ability for these spells.',
    },
  ],
  spells: [
    { level: 1, names: ['thaumaturgy'] },
    { level: 3, names: ['hellish rebuke'] },
    { level: 5, names: ['darkness'] },
  ],
};
const HARANIR = {
  id: 'haranir',
  name: 'Haranir',
  source: 'WoW',
  speed: 30,
  abilityBonus: {},
  traits: [
    {
      name: 'Haranir Magic',
      text: 'You know the Druidcraft cantrip.\nWhen you reach character level 3, you learn the Entangle spell. You always have it prepared. You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest.\nIntelligence, Wisdom, or Charisma is your spellcasting ability for the spells you cast with this trait (choose the ability when you select this species).',
    },
  ],
  spells: [{ level: 3, names: ['entangle'] }],
};
const raceCatalog: Partial<Catalog> = {
  ...catalog,
  races: [TIEFLING, HARANIR],
  spells: [spell('thaum', 'Thaumaturgy', 0), spell('rebuke', 'Hellish Rebuke', 1), spell('dark', 'Darkness', 2), spell('entangle', 'Entangle', 1)],
};

test("a race's spells: free once per long rest, at the level its text says, with the race's ability", () => {
  assert.deepEqual(raceFreeCast(TIEFLING, 'Hellish Rebuke'), { free: 'long', level: 2 });
  assert.deepEqual(raceFreeCast(TIEFLING, 'Darkness'), { free: 'long' });
  assert.equal(raceSpellAbility(TIEFLING), 'cha');
  assert.equal(raceSpellAbility(HARANIR), undefined, 'a choice is not one ability');
  assert.ok(raceAsksCastAbility(HARANIR) && !raceAsksCastAbility(TIEFLING));
  const cat = mergeCatalogs(raceCatalog);
  const make = (raceId: string, extra: object = {}) =>
    sanitizeCharacter({ name: 'X', classId: 'blade', raceId, level: 5, ...extra }, cat, { id: 'x', ownerId: null, rulesetId: 'x' }, () => 'e');
  const tief = featSpellsOf(make('tief'), cat);
  assert.deepEqual(tief.get('rebuke'), { spellId: 'rebuke', featId: 'race', feat: 'Tiefling', ability: 'cha', free: 'long', level: 2 });
  assert.equal(tief.get('dark')?.free, 'long');
  const har = make('haranir', { raceCastWith: 'wis', abilities: { int: 16 } });
  assert.equal(har.raceCastWith, 'wis');
  assert.equal(featSpellsOf(har, cat).get('entangle')?.ability, 'wis', 'the chosen ability');
  assert.equal(featSpellsOf(make('haranir', { abilities: { int: 16 } }), cat).get('entangle')?.ability, 'int', 'none chosen: the best mental one');
  assert.equal(make('tief', { raceCastWith: 'str' }).raceCastWith, undefined);
});

test('in play: a Tiefling casts Darkness once without a slot, the long rest gives it back', () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, raceCatalog));
  setAttackRng(() => 0.5);
  try {
    const room: Room = createRoom('FTS002', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Robi', 'u-robi-tief');
    const player: Actor = { role: 'player', playerId: p.id };
    const sheet = sanitizeCharacter(
      { name: 'Robi', classId: 'blade', raceId: 'tief', level: 5 },
      catalogOf('dnd5e-wow'),
      { id: 'tief-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
      () => 'e',
    );
    assert.ok(sheet.spells?.includes('dark'), 'the race gives the spell');
    getCharacterBook().put(sheet);
    handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
    handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
    const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    handleMessage(room, { role: 'dm', playerId: null }, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
    const cast = (extra: object) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'dark', targetIds: [], ...extra });
    assert.throws(() => cast({ slot: 2 }), /Nincs szabad 2\. szintű/);
    cast({ featFree: true });
    assert.ok(room.log.some((l) => /hely nélkül: Tiefling/.test(l.text)));
    assert.throws(() => cast({ featFree: true }), /már elhasználtad/);
    handleMessage(room, player, { type: 'longRest', id: me.id });
    cast({ featFree: true });
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});

const CHAIN: FeatDef = {
  id: 'chain',
  name: 'Pact of the Chain',
  source: 'builtin',
  category: 'invocation',
  text: 'You learn the Find Familiar spell and can cast it as a Magic action without expending a spell slot. When you cast the spell, you choose one of the normal forms for your familiar.',
};

test('Pact of the Chain / Legion: Find Familiar at will without a slot, as a Magic action (not its 1 hour)', () => {
  assert.equal(featFreeCast(CHAIN.text), 'atwill');
  assert.equal(featCastAs(CHAIN.text), 'action');
  assert.equal(featCastAs('You can cast it as a Bonus Action once.'), 'bonus');
  assert.equal(featCastAs(FEY.text), undefined);
  // a "without a slot" that a rest limits is not at will
  assert.equal(featFreeCast('You can cast it without a spell slot, and you must finish a Short Rest before you can cast it in this way again.'), undefined);

  const prev = getCatalog();
  const familiar: SpellDef = { ...spell('find-familiar', 'Find Familiar', 1), castingTime: 'longer', castingText: '1 óra', ritual: true };
  setCatalog(mergeCatalogs(prev, { ...catalog, feats: [CHAIN], spells: [familiar] }));
  try {
    const room: Room = createRoom('FTS003', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Robi', 'u-robi-chain');
    const player: Actor = { role: 'player', playerId: p.id };
    const sheet = sanitizeCharacter(
      { name: 'Robi', classId: 'blade', level: 3, feats: ['chain'] },
      catalogOf('dnd5e-wow'),
      { id: 'chain-hero', ownerId: p.id, rulesetId: 'dnd5e-wow', dm: true },
      () => 'e',
    );
    assert.ok(sheet.spells?.includes('find-familiar'));
    assert.deepEqual(
      [featSpellsOf(sheet, catalogOf('dnd5e-wow')).get('find-familiar')?.free, featSpellsOf(sheet, catalogOf('dnd5e-wow')).get('find-familiar')?.castAs],
      ['atwill', 'action'],
    );
    getCharacterBook().put(sheet);
    handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
    handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
    const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    me.initiative = 20;
    handleMessage(room, { role: 'dm', playerId: null }, { type: 'startCombat' });
    const cast = (extra: object) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'find-familiar', targetIds: [], ...extra });
    // this hero has no slots; the pact's way is an action, even in combat (the spell's own 1 hour would not be)
    assert.throws(() => cast({ slot: 1 }), /Nincs szabad 1\. szintű/);
    cast({ featFree: true });
    assert.equal(me.actionUsed, true);
    assert.ok(room.battle.tokens.some((t) => t.summon?.by === me.id));
    assert.throws(() => cast({ featFree: true }), /akciódat már elhasználtad/);
  } finally {
    setCatalog(prev);
  }
});
