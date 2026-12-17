import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeCatalogs,
  monsterAttacks,
  multiattackPlan,
  sanitizeCharacter,
  scaleSpirit,
  spiritVariants,
  summonChoices,
  pactFamiliarForms,
  pactFixesFamiliar,
  summonMaxCount,
  type MonsterDef,
  type SpellDef,
} from '@rpg/shared';
import {
  addPlayer,
  attackOptionsFor,
  catalogOf,
  createRoom,
  familiarFormsOf,
  getCatalog,
  getCharacterBook,
  handleMessage,
  setCatalog,
  type Actor,
  type Room,
} from '../src/rooms';

const spell = (id: string, name: string, level = 1): SpellDef => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'C',
  castingTime: 'action',
  castingText: '1 akció',
  range: '10 láb',
  components: 'V, S',
  duration: 'Koncentráció',
  concentration: id === 'conjure-animals',
  ritual: false,
  text: '',
});
const FAMILIAR = spell('find-familiar', 'Find Familiar');
const ANIMALS = spell('conjure-animals', 'Conjure Animals', 3);
const SUMMON_BEAST = spell('summon-beast', 'Summon Beast', 2);
const SUMMON_FIEND = spell('summon-fiend', 'Summon Fiend', 6);

const monster = (id: string, name: string, type: string, crNum: number, extra: Partial<MonsterDef> = {}): MonsterDef => ({
  id,
  name,
  source: 'WoW',
  size: 'S',
  type,
  cr: String(crNum),
  crNum,
  ac: 12,
  hp: 7,
  speed: 40,
  speedText: '40 ft.',
  abilities: { str: 8, dex: 14, con: 10, int: 3, wis: 12, cha: 6 },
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
  actions: [{ name: 'Bite', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage.' }],
  bonus: [],
  reactions: [],
  legendary: [],
  ...extra,
});
const OWL = monster('owl', 'Owl', 'beast', 0);
const CAT = monster('cat', 'Cat', 'beast', 0);
const WOLF = monster('wolf', 'Wolf', 'beast', 0.25);
const BEAR = monster('bear', 'Brown Bear', 'beast', 1);
const TROLL = monster('troll', 'Troll', 'giant', 5);
const DRAKE = monster('drake', 'Big Cat', 'beast', 3); // too strong for Conjure Animals
const MONSTERS = [OWL, CAT, WOLF, BEAR, TROLL, DRAKE];

const dm: Actor = { role: 'dm', playerId: null };

test('summonChoices: fixed names for a familiar, a type and a CR cap for Conjure Animals, nothing for other spells', () => {
  assert.deepEqual(
    summonChoices(FAMILIAR, MONSTERS).map((m) => m.name),
    ['Cat', 'Owl'],
  );
  assert.deepEqual(
    summonChoices(ANIMALS, MONSTERS).map((m) => m.name),
    ['Cat', 'Owl', 'Wolf', 'Brown Bear'],
    'beasts up to CR 2, weakest first',
  );
  assert.deepEqual(summonChoices({ name: 'Fireball' }, MONSTERS), []);
  // the wording decides: the 2014 spell picks creatures by CR, the 2024 one calls spirits with the spell's own numbers
  assert.equal(summonChoices({ ...ANIMALS, text: 'You summon fey spirits ... creature of challenge rating 2 or lower' }, MONSTERS).length, 4);
  assert.deepEqual(summonChoices({ ...ANIMALS, text: 'You conjure nature spirits that appear as a Large pack of spectral animals.' }, MONSTERS), []);
  assert.deepEqual(summonChoices({ name: 'Find Steed', text: 'You summon an otherworldly being that appears as a loyal steed.' }, MONSTERS), []);
  // one entry per name: the first book wins
  assert.equal(summonChoices(FAMILIAR, [OWL, { ...OWL, id: 'owl2', source: 'XMM' }]).length, 1);
});

function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [FAMILIAR, ANIMALS, SUMMON_BEAST, SUMMON_FIEND], monsters: [...MONSTERS, SPIRIT, VARIANT_SPIRIT] }));
  const room: Room = createRoom('SMB001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', 'u-lyra-smb');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    { name: 'Lyra', classId: 'wizard', level: 5, abilities: { int: 16 }, spells: ['find-familiar', 'conjure-animals', 'summon-beast'] },
    catalogOf('dnd5e-wow'),
    { id: 'smb-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => 'e',
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const cast = (spellId: string, extra: object = {}) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId, ...extra });
  const pick = (name: string) => catalogOf(room.rulesetId, room.worldId).monsters.find((m) => m.name === name)!; // the real bestiary may hold the same name: whichever won the merge
  const summoned = () => room.battle.tokens.find((t) => t.summon?.by === me.id);
  return { room, me, cast, summoned, pick, done: () => setCatalog(prev) };
}

test('a summon with a picked stat block gets its HP, AC, speed, attacks and the bestiary link', () => {
  const { room, cast, summoned, pick, done } = setup();
  try {
    const owl = pick('Owl');
    cast('find-familiar', { summonId: owl.id });
    const t = summoned()!;
    assert.equal(t.monsterId, owl.id);
    assert.equal(t.name, 'Owl (Lyra)');
    assert.deepEqual([t.hp, t.maxHp, t.ac, t.speed, t.initBonus], [owl.hp, owl.hp, owl.ac, owl.speed, owl.initBonus]);
    assert.equal(t.kind, 'pc', "the owner sees its HP like a hero's");
    assert.deepEqual(
      attackOptionsFor(room, t).map((o) => o.name),
      ['Bite'],
    );
    assert.ok(room.log.some((l) => /megidézte: Owl \(7 HP, VÉ 12\)/.test(l.text)));
    // a new cast replaces it
    cast('find-familiar', { summonId: pick('Cat').id });
    assert.equal(room.battle.tokens.filter((x) => x.summon).length, 1);
    assert.equal(summoned()!.monsterId, pick('Cat').id);
  } finally {
    done();
  }
});

test('a pick the spell does not allow, or none at all, leaves the plain placeholder', () => {
  const { room, cast, summoned, pick, done } = setup();
  try {
    cast('find-familiar', { summonId: pick('Troll').id });
    assert.equal(summoned()!.monsterId, null);
    assert.equal(summoned()!.hp, 10);
    assert.ok(room.log.some((l) => /nem idézhető vele/.test(l.text)));
    cast('find-familiar');
    assert.equal(summoned()!.monsterId, null);
    assert.equal(room.battle.tokens.filter((x) => x.summon).length, 1);
    // Conjure Animals: a beast of CR 2 or less is fine, the stronger one is not
    cast('conjure-animals', { slot: 3, summonId: pick('Big Cat').id });
    assert.equal(room.battle.tokens.find((x) => x.summon?.spell === 'Conjure Animals')!.monsterId, null);
    cast('conjure-animals', { slot: 3, summonId: pick('Brown Bear').id });
    assert.equal(room.battle.tokens.find((x) => x.summon?.spell === 'Conjure Animals')!.monsterId, pick('Brown Bear').id);
  } finally {
    done();
  }
  void dm;
});

// the spirit as the 5e.tools importer leaves it: placeholder numbers, the real ones are in the spell
const SPIRIT = monster('bestial-spirit', 'Bestial Spirit', 'beast', 0, {
  hp: 1,
  ac: 10,
  actions: [
    { name: 'Multiattack', text: "The spirit makes a number of Rend attacks equal to half this spell's level (round down)." },
    { name: 'Rend', text: 'Közelharci támadás: Bonus equals your spell attack modifier, reach 5 ft. Találat: 1d8 + 4 + summonSpellLevel Piercing damage.' },
  ],
});

test('scaleSpirit: HP, AC, to-hit, damage and the attack count follow the slot and the caster', () => {
  const s = scaleSpirit(SPIRIT, 4, 7)!;
  assert.deepEqual([s.hp, s.ac], [30, 15], 'Bestial: 20 + 5 per level above 2, AC 11 + level');
  const rend = monsterAttacks(s.actions)[0];
  assert.equal(rend.bonus, 7);
  assert.deepEqual(rend.damage, [{ dice: '1d8', flat: 8, type: 'piercing' }], '1d8 + 4 + level 4');
  assert.deepEqual(multiattackPlan(s.actions, monsterAttacks(s.actions)), [rend.id, rend.id], 'half the level: two attacks');
  assert.equal(scaleSpirit(SPIRIT, 5, 7)!.hp, 35);
  assert.match(scaleSpirit(SPIRIT, 2, 7)!.actions[0].text ?? '', /one Rend attack./, 'singular at level 2');
  assert.equal(scaleSpirit(SPIRIT, 2, 7)!.hp, 20, 'the base at the spell level');
  assert.equal(scaleSpirit(OWL, 4, 7), null, 'only the Summon spirits scale');
  assert.deepEqual(
    summonChoices({ name: 'Summon Beast' }, [SPIRIT, OWL]).map((m) => m.name),
    ['Bestial Spirit'],
  );
});

test('a Summon spell leaves its spirit scaled by the slot; the numbers come from the cast, not the bestiary', () => {
  const { room, cast, summoned, pick, done } = setup();
  try {
    const spirit = pick('Bestial Spirit');
    handleMessage(
      room,
      { role: 'dm', playerId: null },
      { type: 'cast', casterId: room.battle.tokens.find((t) => t.characterId)!.id, spellId: 'summon-beast', slot: 3, free: true, summonId: spirit.id },
    );
    const t = summoned()!;
    assert.deepEqual([t.hp, t.maxHp, t.ac], [25, 25, 14]);
    assert.equal(t.summon?.level, 3);
    const bonus = t.summon?.attackBonus ?? NaN;
    assert.ok(Number.isFinite(bonus));
    const [rend] = attackOptionsFor(room, t).filter((o) => o.name === 'Rend');
    assert.equal(rend.bonus, bonus);
    assert.deepEqual(rend.damage, [{ dice: '1d8', flat: 7, type: 'piercing' }]);
  } finally {
    done();
  }
  void cast;
});

test('summonMaxCount: a pack spell fills its CR, any other spell calls one', () => {
  assert.equal(summonMaxCount(ANIMALS, { crNum: 2 }), 1);
  assert.equal(summonMaxCount(ANIMALS, { crNum: 1 }), 2);
  assert.equal(summonMaxCount(ANIMALS, { crNum: 0.5 }), 4);
  assert.equal(summonMaxCount(ANIMALS, { crNum: 0.25 }), 8);
  assert.equal(summonMaxCount(ANIMALS, { crNum: 0 }), 8);
  assert.equal(summonMaxCount(FAMILIAR, { crNum: 0 }), 1);
});

test('Conjure Animals calls a pack: several tokens, capped by the CR, all gone with the next cast', () => {
  const { room, me, cast: castSpell, pick, done } = setup();
  const cast = (id: string, extra: object) => (delete me.slotsUsed, castSpell(id, extra)); // a level 5 wizard has two 3rd level slots: rest in between
  try {
    const wolf = pick('Wolf'); // CR 1/4: up to eight
    const bear = pick('Brown Bear'); // CR 1: up to two
    const pack = () => room.battle.tokens.filter((x) => x.summon?.spell === 'Conjure Animals');
    cast('conjure-animals', { slot: 3, summonId: wolf.id, summonCount: 3 });
    assert.deepEqual(
      pack().map((x) => x.name),
      ['Wolf 1 (Lyra)', 'Wolf 2 (Lyra)', 'Wolf 3 (Lyra)'],
    );
    assert.equal(new Set(pack().map((x) => `${x.q},${x.r}`)).size, 3, 'each on its own cell');
    assert.ok(pack().every((x) => x.monsterId === wolf.id && x.hp === wolf.hp));
    cast('conjure-animals', { slot: 3, summonId: wolf.id, summonCount: 99 });
    assert.equal(pack().length, 8, 'capped at eight');
    cast('conjure-animals', { slot: 3, summonId: bear.id, summonCount: 5 });
    assert.equal(pack().length, 2, 'a CR 1 beast: two');
    cast('conjure-animals', { slot: 3, summonId: bear.id });
    assert.equal(pack().length, 1);
    assert.equal(pack()[0].name, 'Brown Bear (Lyra)');
    assert.ok(room.log.some((l) => /megidézte: 8× Wolf/.test(l.text)));
  } finally {
    done();
  }
});

const VARIANT_SPIRIT = monster('fiend-spirit', 'Fiendish Spirit', 'fiend', 0, {
  hp: 1,
  ac: 10,
  traits: [
    { name: 'Death Throes (Demon Only)', text: 'x' },
    { name: "Devil's Sight (Devil Only)", text: 'x' },
    { name: 'Magic Resistance', text: 'x' },
  ],
  actions: [
    { name: 'Multiattack', text: "The spirit makes a number of attacks equal to half this spell's level (round down)." },
    {
      name: 'Bite (Demon Only)',
      text: 'Közelharci támadás: Bonus equals your spell attack modifier, reach 5 ft. Találat: 1d12 + 3 + summonSpellLevel Necrotic damage.',
    },
    {
      name: 'Claws (Yugoloth Only)',
      text: 'Közelharci támadás: Bonus equals your spell attack modifier, reach 5 ft. Találat: 1d8 + 3 + summonSpellLevel Slashing damage.',
    },
  ],
});

test('a spirit variant sets the base HP and keeps only its own attacks and traits', () => {
  assert.deepEqual(spiritVariants(VARIANT_SPIRIT), ['Demon', 'Devil', 'Yugoloth']);
  assert.deepEqual(spiritVariants(OWL), []);
  const hp = (v?: string) => scaleSpirit(VARIANT_SPIRIT, 6, 7, v)!.hp;
  assert.deepEqual([hp('Demon'), hp('Devil'), hp('Yugoloth'), hp()], [50, 40, 60, 40], 'base HP at the spell level; no variant: the lowest');
  assert.equal(scaleSpirit(VARIANT_SPIRIT, 7, 7, 'devil')!.hp, 55, '15 for each level above 6; any letter case');
  const demon = scaleSpirit(VARIANT_SPIRIT, 6, 7, 'Demon')!;
  assert.equal(demon.name, 'Demon Fiendish Spirit');
  assert.deepEqual(
    monsterAttacks(demon.actions).map((o) => o.name),
    ['Bite (Demon Only)'],
  );
  assert.deepEqual(
    demon.traits.map((x) => x.name),
    ['Death Throes (Demon Only)', 'Magic Resistance'],
  );
  assert.deepEqual(monsterAttacks(scaleSpirit(VARIANT_SPIRIT, 6, 7)!.actions).length, 2, 'no variant: all of them');
  assert.equal(scaleSpirit(VARIANT_SPIRIT, 6, 7, 'Nonsense')!.hp, 40, 'an unknown variant is ignored');
  // "Air, Fire, and Water Only": the last of a list with a comma before the "and" counts too
  const listed = { ...VARIANT_SPIRIT, name: 'Elemental Spirit', traits: [{ name: 'Amorphous Form (Air, Fire, and Water Only)', text: 'x' }], actions: [] };
  assert.deepEqual(scaleSpirit(listed, 4, 7, 'Water')!.traits.length, 1);
  assert.deepEqual(scaleSpirit(listed, 4, 7, 'Earth')!.traits.length, 0);
});

test('a Summon cast with a variant keeps it on the token: HP, attacks and statblock follow', () => {
  const { room, me, pick, done } = setup();
  try {
    // the DM casts for the hero: no slot needed
    const dmCast = (extra: object) => handleMessage(room, dm, { type: 'cast', casterId: me.id, spellId: 'summon-fiend', free: true, slot: 6, ...extra });
    const spirit = pick('Fiendish Spirit');
    dmCast({ summonId: spirit.id, summonVariant: 'Devil' });
    const t = room.battle.tokens.find((x) => x.summon?.spell === 'Summon Fiend')!;
    assert.equal(t.summon?.variant, 'Devil');
    assert.deepEqual([t.hp, t.ac], [40, 18]);
    dmCast({ summonId: spirit.id, summonVariant: 'Elf' });
    const u = room.battle.tokens.find((x) => x.summon?.spell === 'Summon Fiend')!;
    assert.equal(u.summon?.variant, undefined, 'a variant the spirit does not have is dropped');
  } finally {
    done();
  }
});

test("a warlock pact adds its familiar forms to Find Familiar (the Legion's Fel Imp, the Chain's special forms), not to other spells", () => {
  const IMP = monster('imp', 'Imp', 'fiend', 1);
  const FEL = monster('fel-imp', 'Fel Imp', 'fiend', 1);
  const forms = pactFamiliarForms([
    { text: 'You learn the Find Familiar spell. When you cast the spell, you summon a Fel Imp familiar.' },
    {
      text: 'you choose one of the normal forms for your familiar or one of the following special forms: Imp, Pseudodragon, Quasit, or Sprite (see appendix B).',
    },
  ]);
  assert.deepEqual(forms, ['fel imp', 'imp', 'pseudodragon', 'quasit', 'sprite']);
  assert.deepEqual(
    summonChoices(FAMILIAR, [...MONSTERS, IMP, FEL], forms).map((m) => m.name),
    ['Cat', 'Owl', 'Fel Imp', 'Imp'],
  );
  assert.deepEqual(
    summonChoices(FAMILIAR, [...MONSTERS, IMP, FEL]).map((m) => m.name),
    ['Cat', 'Owl'],
  );
  assert.equal(
    summonChoices(ANIMALS, [...MONSTERS, IMP], forms).some((m) => m.name === 'Imp'),
    false,
  );
});

test('the Legion fixes the familiar to the Fel Imp; Magic Initiate keeps the normal forms beside it (#18)', () => {
  const FEL = monster('fel-imp', 'Fel Imp', 'fiend', 1);
  const LEGION = 'You learn the Find Familiar spell. When you cast the spell, you summon a Fel Imp familiar.';
  const CHAIN = 'you choose one of the normal forms for your familiar or one of the following special forms: Imp, Pseudodragon, Quasit, or Sprite.';
  assert.equal(pactFixesFamiliar([{ text: LEGION }]), true);
  assert.equal(pactFixesFamiliar([{ text: CHAIN }]), false);
  assert.deepEqual(
    summonChoices(FAMILIAR, [...MONSTERS, FEL], ['fel imp'], true).map((m) => m.name),
    ['Fel Imp'],
  );
  // the 2024 spell: "or another Beast that has a Challenge Rating of 0"
  const RAT = monster('rat', 'Giant Rat', 'beast', 0);
  const FAMILIAR24 = {
    ...FAMILIAR,
    text: 'Bat, Cat, Frog, Hawk, Lizard, Octopus, Owl, Rat, Raven, Spider, Weasel, or another Beast that has a Challenge Rating of 0',
  };
  assert.deepEqual(
    summonChoices(FAMILIAR24, [...MONSTERS, RAT]).map((m) => m.name),
    ['Cat', 'Giant Rat', 'Owl'],
  );
  assert.deepEqual(
    summonChoices(FAMILIAR, [...MONSTERS, RAT]).map((m) => m.name),
    ['Cat', 'Owl'],
  );

  // a hero: the Legion pact alone, then with Magic Initiate's Find Familiar
  const prev = getCatalog();
  const ff = { ...FAMILIAR, classes: ['Wizard'] } as SpellDef;
  setCatalog(
    mergeCatalogs(prev, {
      spells: [ff],
      monsters: [...MONSTERS, FEL],
      feats: [
        { id: 'legion', name: 'Pact of the Legion', source: 'WoW', text: LEGION, category: 'invocation' },
        { id: 'mi', name: 'Magic Initiate', source: 'WoW', text: 'Choose one of those lists: Cleric, Druid, or Wizard spell list.', category: 'origin' },
      ],
    } as never),
  );
  try {
    const room: Room = createRoom('SMB002', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Zul', 'u-zul-smb');
    const player: Actor = { role: 'player', playerId: p.id };
    const hero = (id: string, input: object) => {
      const sheet = sanitizeCharacter(
        { name: id, level: 3, ...input },
        catalogOf('dnd5e-wow'),
        { id, ownerId: p.id, rulesetId: 'dnd5e-wow', dm: true },
        () => 'e',
      );
      getCharacterBook().put(sheet);
      handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
      handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
      return room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    };
    const legion = hero('smb-legion', { feats: ['legion'] });
    assert.deepEqual(familiarFormsOf(room, legion), { forms: ['fel imp'], only: true });
    const both = hero('smb-both', {
      feats: ['legion', 'mi'],
      featChoices: { mi: { list: 'Wizard' } },
      spellPicks: { 'feat:mi|spell': ['find-familiar'] },
    });
    assert.deepEqual(getCharacterBook().get('smb-both')?.spellPicks, { 'feat:mi|spell': ['find-familiar'] });
    assert.deepEqual(familiarFormsOf(room, both), { forms: ['fel imp'], only: false });
  } finally {
    setCatalog(prev);
  }
});
