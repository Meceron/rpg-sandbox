import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acOf, mergeCatalogs, offsetToAxial, sanitizeCharacter, speedOf, spellBeams, spellDamage, type Character, type SpellDef } from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const spell = (p: Partial<SpellDef> & { id: string; name: string }): SpellDef => ({
  source: 'XPHB',
  level: 1,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V, S',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  ...p,
});

const FIREBALL = spell({
  id: 'fireball',
  name: 'Fireball',
  level: 3,
  range: '150 láb',
  save: { ability: 'dex', half: true },
  damage: [{ dice: '8d6', flat: 0, type: 'fire' }],
  higherDice: '1d6',
});
const FIRE_BOLT = spell({
  id: 'fire-bolt',
  name: 'Fire Bolt',
  level: 0,
  range: '120 láb',
  attack: 'ranged',
  damage: [{ dice: '1d10', flat: 0, type: 'fire' }],
});
const BLAST = spell({
  id: 'eldritch-blast',
  name: 'Eldritch Blast',
  level: 0,
  range: '120 láb',
  attack: 'ranged',
  damage: [{ dice: '1d10', flat: 0, type: 'force' }],
  text: 'A beam of crackling energy streaks toward a creature within range. The spell creates more than one beam when you reach higher levels. You can direct the beams at the same target or at different ones. Make a separate attack roll for each beam.',
});
const SCORCH = spell({
  id: 'scorching-ray',
  name: 'Scorching Ray',
  level: 2,
  range: '120 láb',
  attack: 'ranged',
  damage: [{ dice: '2d6', flat: 0, type: 'fire' }],
  text: 'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several. Make a ranged spell attack for each ray. On a hit, the target takes 2d6 fire damage.',
  higher: 'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
});
const CURE = spell({ id: 'cure-wounds', name: 'Cure Wounds', range: 'Érintés', heal: { dice: '2d8', addMod: true }, higherDice: '2d8' });
const HOLD = spell({
  id: 'hold-person',
  name: 'Hold Person',
  level: 2,
  concentration: true,
  duration: 'Koncentráció, 1 perc',
  save: { ability: 'wis', half: false },
  conditions: ['paralyzed'],
  conditionRounds: 10,
  text: 'Choose a humanoid that you can see within range. The target must succeed on a Wisdom saving throw or be paralyzed for the duration. At the end of each of its turns, the target can make another Wisdom saving throw. On a success, the spell ends on the target.',
});
const BLESS = spell({
  id: 'bless',
  name: 'Bless',
  concentration: true,
  range: '30 láb',
  text: 'You bless up to three creatures within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target adds 1d4 to the attack roll or save.',
});
const HEROISM_TEXT =
  'A willing creature you touch is imbued with bravery. Until the spell ends, the creature is immune to being frightened and gains temporary hit points equal to your spellcasting ability modifier at the start of each of its turns.';
const HEROISM = spell({
  id: 'heroism',
  name: 'Heroism',
  range: 'Érintés',
  concentration: true,
  text: HEROISM_TEXT + ' When the spell ends, the target loses any remaining temporary hit points from this spell.',
  higher: 'you can target one additional creature for each slot level above 1st.',
});
/** The 2024 text: what is left of the temporary hit points stays. */
const HEROISM_2024 = { ...HEROISM, id: 'heroism-2024', text: HEROISM_TEXT };
const SCARE = spell({ id: 'scare', name: 'Scare', save: { ability: 'wis', half: false }, conditions: ['frightened'], conditionRounds: 10 });
const SHIELD = spell({ id: 'shield', name: 'Shield', castingTime: 'reaction', range: 'Önmaga' });
const MISSILE = spell({ id: 'magic-missile', name: 'Magic Missile', damage: [{ dice: '1d4', flat: 1, type: 'force' }] });
const DARTS = spell({
  id: 'darts',
  name: 'Magic Missile (dartok)',
  text: 'You create three glowing darts of magical force. Each dart strikes a creature of your choice. A dart deals 1d4 + 1 Force damage to its target.',
  higher: 'The spell creates one more dart for each spell slot level above 1.',
  damage: [{ dice: '1d4', flat: 1, type: 'force' }],
});
const HEALING_WORD = spell({ id: 'healing-word', name: 'Healing Word', castingTime: 'bonus', heal: { dice: '1d4', addMod: true } });

const FAITH = spell({
  id: 'faith',
  name: 'Shield of Faith',
  castingTime: 'bonus',
  concentration: true,
  duration: 'Koncentráció, 10 perc',
  text: 'A shimmering field surrounds a creature of your choice within range, granting it a +2 bonus to AC for the duration.',
});
const ARMOR = spell({
  id: 'armor',
  name: 'Mage Armor',
  range: 'Érintés',
  duration: '8 óra',
  text: 'You touch a willing creature who isn’t wearing armor. Until the spell ends, the target’s base AC becomes 13 plus its Dexterity modifier.',
});
const LONGSTRIDER = spell({
  id: 'longstrider',
  name: 'Longstrider',
  range: 'Érintés',
  duration: '1 óra',
  text: 'You touch a creature. The target’s Speed increases by 10 feet until the spell ends.',
  higher: 'You can target one additional creature for each spell slot level above 1.',
});
// the import reads the Advantage on Dexterity saving throws as a save of the target
const HASTE = spell({
  id: 'haste',
  name: 'Haste',
  level: 3,
  concentration: true,
  range: '30 láb',
  duration: 'Koncentráció, 1 perc',
  save: { ability: 'dex', half: false },
  text: 'Choose a willing creature that you can see within range. Until the spell ends, the target’s Speed is doubled, it gains a +2 bonus to Armor Class, it has Advantage on Dexterity saving throws.',
});
const BARKSKIN = spell({
  id: 'barkskin',
  name: 'Barkskin',
  range: 'Érintés',
  concentration: true,
  duration: 'Koncentráció, 1 óra',
  text: 'You touch a willing creature. Until the spell ends, the target’s skin has a rough, bark-like appearance, and the target’s AC can’t be less than 16, regardless of what kind of armor it is wearing.',
});
const BLUR = spell({
  id: 'blur',
  name: 'Blur',
  level: 2,
  concentration: true,
  range: 'Önmaga',
  duration: 'Koncentráció, 1 perc',
  text: 'Your body becomes blurred.',
});
const MAGE_HAND = spell({ id: 'mage-hand', name: 'Mage Hand', level: 0, range: '30 láb' });
const MARK = spell({
  id: 'hunters-mark',
  name: "Hunter's Mark",
  castingTime: 'bonus',
  concentration: true,
  range: '90 láb',
  damage: [{ dice: '1d6', flat: 0, type: 'force' }],
  text: 'Until the spell ends, you deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.',
});
const FAVOR = spell({
  id: 'divine-favor',
  name: 'Divine Favor',
  castingTime: 'bonus',
  range: 'Önmaga',
  duration: '1 perc',
  damage: [{ dice: '1d4', flat: 0, type: 'radiant' }],
  text: 'Until the spell ends, your attacks with weapons deal an extra 1d4 Radiant damage on a hit.',
});
const FOUNT = spell({
  id: 'fount',
  name: 'Fount of Moonlight',
  level: 2,
  concentration: true,
  range: 'Önmaga',
  damage: [{ dice: '2d6', flat: 0, type: 'radiant' }],
  text: 'Until the spell ends, you have Resistance to Radiant damage, and your melee attacks deal an extra 2d6 Radiant damage on a hit.',
});
const ELEMENTAL = spell({
  id: 'elemental-weapon',
  name: 'Elemental Weapon',
  level: 3,
  concentration: true,
  range: 'Érintés',
  text: 'A nonmagical weapon you touch becomes a magic weapon. Choose one of the following damage types: Acid, Cold, Fire, Lightning, or Thunder. For the duration, the weapon has a +1 bonus to attack rolls and deals an extra 1d4 damage of the chosen type when it hits.',
});
const EBON = spell({
  id: 'ebon-might',
  name: 'Ebon Might',
  castingTime: 'bonus',
  range: 'Önmaga',
  area: { shape: 'emanation', size: 10, origin: 'self' },
  damage: [{ dice: '1d4', flat: 0, type: 'force' }],
  text: 'Each creature of your choice in a 10-foot Emanation originating from you is empowered until the end of your next turn. While a creature is empowered, when it hits a target with an attack roll, the attack deals an extra 1d4 Force damage.',
});
const ALARM = spell({ id: 'alarm', name: 'Alarm', ritual: true, range: '30 láb' });
const SUMMON_BEAST = spell({ id: 'summon-beast', name: 'Summon Beast', level: 2, concentration: true, range: '90 láb' });
const AREA_BALL = { ...FIREBALL, id: 'area-ball', name: 'Fireball (sablon)', area: { shape: 'sphere' as const, size: 20, origin: 'point' as const } };
const AREA_CONE = spell({
  id: 'area-cone',
  name: 'Burning Hands',
  range: 'Önmaga (15 láb kúp)',
  save: { ability: 'dex', half: true },
  damage: [{ dice: '3d6', flat: 0, type: 'fire' }],
  area: { shape: 'cone', size: 15, origin: 'self' },
});
const AREA_AURA = spell({
  id: 'area-aura',
  name: 'Spirit Guardians',
  level: 3,
  range: 'Önmaga (15 láb)',
  save: { ability: 'wis', half: true },
  damage: [{ dice: '3d8', flat: 0, type: 'radiant' }],
  area: { shape: 'emanation', size: 15, origin: 'self' },
});
const AREA_LINE = spell({
  id: 'area-line',
  name: 'Lightning Bolt',
  level: 3,
  range: 'Önmaga (100 láb vonal)',
  save: { ability: 'dex', half: true },
  damage: [{ dice: '8d6', flat: 0, type: 'lightning' }],
  area: { shape: 'line', size: 100, width: 5, origin: 'self' },
});

const monster = (id: string, dex: number, wis = 10) => ({
  id,
  name: id,
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 40,
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 10, dex, con: 10, int: 10, wis, cha: 10 },
  initBonus: 0,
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
});

/** A level 5 wizard (Int 16: attack +6, DC 14, slots 4/3/2) with all the test spells, two monsters in reach, on a 30 x 20 grid. */
function setup(
  known = [
    'fireball',
    'fire-bolt',
    'cure-wounds',
    'hold-person',
    'bless',
    'shield',
    'magic-missile',
    'darts',
    'healing-word',
    'area-ball',
    'area-cone',
    'area-aura',
    'area-line',
  ],
) {
  const prev = getCatalog();
  setCatalog(
    mergeCatalogs(prev, {
      spells: [
        FIREBALL,
        FIRE_BOLT,
        BLAST,
        SCORCH,
        CURE,
        HOLD,
        BLESS,
        SHIELD,
        MISSILE,
        DARTS,
        HEALING_WORD,
        AREA_BALL,
        AREA_CONE,
        AREA_AURA,
        AREA_LINE,
        MAGE_HAND,
        SUMMON_BEAST,
        ALARM,
        MARK,
        FAVOR,
        FOUNT,
        ELEMENTAL,
        EBON,
        HEROISM,
        HEROISM_2024,
        SCARE,
        FAITH,
        ARMOR,
        LONGSTRIDER,
        HASTE,
        BARKSKIN,
        BLUR,
      ],
      monsters: [monster('lumbering', 8), monster('agile', 18), { ...monster('prowler', 12), type: 'beast' }],
    }),
  );
  setAttackRng(() => 0.5); // a d20 -> 11, a d6 -> 4, a d8 -> 5
  const room: Room = createRoom('SPL001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-lyra-${++seq}`);
  const q = addPlayer(room, 'Thrall', `u-thrall-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  const mate: Actor = { role: 'player', playerId: q.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet: Character = sanitizeCharacter(
    { name: 'Lyra', classId: 'wizard', raceId: 'elf', level: 5, abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 10, cha: 10 }, spells: known },
    catalogOf('dnd5e-wow'),
    { id: `sp${++seq}`, ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => `e${++seq}`,
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  handleMessage(room, dm, {
    type: 'addToken',
    token: { name: 'Thrall', kind: 'pc', ownerId: q.id, hp: 30, maxHp: 30, ac: 14, speed: 30, ...offsetToAxial(3, 5) },
  });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'lumbering' });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'agile' });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  const friend = room.battle.tokens.find((t) => t.name === 'Thrall')!;
  const slow = room.battle.tokens.find((t) => t.monsterId === 'lumbering')!;
  const quick = room.battle.tokens.find((t) => t.monsterId === 'agile')!;
  handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(9, 5) });
  handleMessage(room, dm, { type: 'moveToken', id: quick.id, ...offsetToAxial(9, 6) });
  return { room, player, mate, me, friend, slow, quick, sheet, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

const log = (room: Room) => room.log.map((l) => l.text);
const cast = (id: string, spellId: string, extra: object = {}) => ({ type: 'cast' as const, casterId: id, spellId, ...extra });

test('slots: a level 5 wizard has 4/3/2 slots; a cast spends one, a long rest gives them back', () => {
  const { room, player, me, slow, done } = setup();
  try {
    slow.hp = slow.maxHp = 500; // the target must survive all of this
    assert.equal(buildView(room, player, new Set()).characters[0].spells?.length, 13);
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id], dmg: [[1, 1, 1, 1, 1, 1, 1, 1]] }));
    assert.deepEqual(me.slotsUsed?.slice(0, 3), [0, 0, 1]);
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id] }));
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id] })), /Nincs szabad 3\. szintű varázshelyed/);
    assert.throws(
      () => handleMessage(room, player, cast(me.id, 'fireball', { slot: 4, targetIds: [slow.id] })),
      /Nincs szabad 4\. szintű/,
      'a level 5 wizard has no 4th level slots',
    );
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.slotsUsed, undefined, 'a long rest: the slots are back');
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id] }));
    // the DM may cast for a hero without spending a slot
    handleMessage(room, dm, cast(me.id, 'fireball', { targetIds: [slow.id], free: true }));
    assert.deepEqual((me.slotsUsed as number[] | undefined)?.slice(2, 3), [1], "only the player's own cast was counted");
  } finally {
    done();
  }
});

test("save spell: one damage roll, every target saves; half damage on a success; the roller's dice are used", () => {
  const { room, player, me, slow, quick, done } = setup();
  try {
    // 8d6 = 8 dice of 3 = 24. lumbering (Dex 8: -1): d20 11 - 1 = 10 vs DC 14: fails. agile (Dex 18: +4): 15: saves, half.
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id, quick.id], dmg: [[3, 3, 3, 3, 3, 3, 3, 3]] }));
    assert.equal(slow.hp, 40 - 24);
    assert.equal(quick.hp, 40 - 12);
    const lines = log(room);
    assert.ok(lines.some((l) => l.includes('lumbering: DEX mentő d20 [11] -1 = 10 vs DC 14 – sikertelen, 24 sebzés')));
    assert.ok(lines.some((l) => l.includes('agile: DEX mentő d20 [11] +4 = 15 vs DC 14 – sikeres, 12 sebzés (a fele)')));
    assert.ok(lines.some((l) => l.includes('✨ Lyra varázsol: Fireball → lumbering, agile')));
    assert.throws(
      () => handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id], dmg: [[7, 1, 1, 1, 1, 1, 1, 1]] })),
      /sebzés-kockák/,
      'a die cannot show 7 on a d6',
    );
    // the wrong number of dice is no error: the server rolls them itself (8 d6 of 4 = 32)
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id], dmg: [[1, 1]] }));
    assert.equal(slow.hp, 0, 'the damage (32) is more than the 16 hp: it stops at 0, the target is dead');
    assert.equal(slow.dead, true);
  } finally {
    done();
  }
});

test('attack spell: a cantrip is free and grows with the level; a hit lowers HP, a miss does nothing', () => {
  const { room, player, me, slow, quick, done } = setup();
  try {
    // level 5: 2d10; d20 [15] + 6 = 21 vs AC 12: a hit; dice 4 + 6
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15], dmg: [[4, 6]] }));
    assert.equal(slow.hp, 30);
    assert.equal(me.slotsUsed, undefined, 'a cantrip costs no slot');
    assert.ok(log(room).some((l) => l.includes('Lyra → lumbering (Fire Bolt): d20 [15] +6 = 21 – találat, 10 sebzés')));
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [3], dmg: [[4, 6]] })); // 3 + 6 = 9 < 12
    assert.equal(slow.hp, 30);
    assert.ok(log(room).some((l) => l.includes('Fire Bolt') && l.includes('mellé')));
    // the wrong number of dice (a level 5 cantrip has two) is no error: the server rolls them itself (d10 -> 6 + 6)
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [quick.id], d20: [15], dmg: [[4]] }));
    assert.equal(quick.hp, 40 - 12);
  } finally {
    done();
  }
});

test("a monster's statblock resistances, immunities and vulnerabilities count: per damage type, after a save's half", () => {
  const { room, player, me, friend, slow, quick, done } = setup();
  try {
    const def = (id: string) => getCatalog().monsters.find((m) => m.id === id)!;
    def('lumbering').resist = ['fire'];
    def('agile').immune = ['fire'];
    // d20 [15] + 6 vs AC 12: a hit; 4 + 6 = 10 fire: the resistant one takes 5, the immune one nothing
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15], dmg: [[4, 6]] }));
    assert.equal(slow.hp, 35);
    assert.ok(log(room).some((l) => l.includes('lumbering: 10 → 5 sebzés (fire: ellenálló (fele))')));
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [quick.id], d20: [15], dmg: [[4, 6]] }));
    assert.equal(quick.hp, 40);
    // a save spell: 8 dice of 3 = 24; lumbering fails (24, resisted: 12), agile saves (12 half, immune: 0)
    handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id, quick.id], dmg: [[3, 3, 3, 3, 3, 3, 3, 3]] }));
    assert.deepEqual([slow.hp, quick.hp], [35 - 12, 40]);
    // vulnerable: double; a weapon blow of a kind the monster resists only from nonmagical attacks: half
    def('lumbering').resist = ["bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered"];
    def('lumbering').vulnerable = ['fire'];
    slow.hp = 40;
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15], dmg: [[4, 6]] }));
    assert.equal(slow.hp, 20);
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, q: slow.q - 1, r: slow.r });
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: friend.id,
      targetId: slow.id,
      custom: { name: 'Kard', bonus: 20, damage: '9', type: 'slashing' },
      d20: [12],
    });
    assert.equal(slow.hp, 16, '9 slashing from a mundane blow: 4');
    assert.ok(log(room).some((l) => l.includes('Thrall → lumbering (Kard): d20 [12] +20 = 32 – találat, 9 sebzés')));
  } finally {
    done();
  }
});

test('healing: heals with the casting modifier, wakes a downed hero; a higher slot heals more; never above the maximum', () => {
  const { room, player, me, friend, done } = setup();
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(6, 5) }); // next to the wizard (touch range)
    friend.hp = 0;
    friend.deathSaves = { successes: 1, failures: 1 };
    friend.conditions.push('unconscious');
    // Cure Wounds 2d8 + Int (+3): dice 5 + 4 + 3 = 12
    handleMessage(room, player, cast(me.id, 'cure-wounds', { targetIds: [friend.id], dmg: [[5, 4]] }));
    assert.deepEqual([friend.hp, friend.conditions.includes('unconscious'), friend.deathSaves], [12, false, undefined]);
    assert.ok(log(room).some((l) => l.includes('Thrall: +12 HP')));
    // a 2nd level slot: 4d8
    friend.hp = 1;
    handleMessage(room, player, cast(me.id, 'cure-wounds', { slot: 2, targetIds: [friend.id], dmg: [[1, 1, 1, 1]] }));
    assert.equal(friend.hp, 1 + 4 + 3);
    assert.deepEqual(me.slotsUsed?.slice(0, 2), [1, 1]);
    friend.hp = 29;
    handleMessage(room, player, cast(me.id, 'cure-wounds', { targetIds: [friend.id], dmg: [[8, 8]] }));
    assert.equal(friend.hp, 30, 'never above the maximum');
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(3, 5) });
    assert.throws(() => handleMessage(room, player, cast(me.id, 'cure-wounds', { targetIds: [friend.id] })), /túl messze van/, 'a touch is 5 ft');
    // a touch spell reaches the caster too, a distance spell as well
    me.hp = 1;
    handleMessage(room, player, cast(me.id, 'cure-wounds', { targetIds: [me.id], dmg: [[1, 1]] }));
    assert.equal(me.hp, 1 + 2 + 3);
  } finally {
    done();
  }
});

test('who may cast what: known spells, targets, range, sight', () => {
  const { room, player, mate, me, friend, slow, done } = setup(['fire-bolt']);
  try {
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fireball', { targetIds: [slow.id] })), /nem ismered/);
    assert.throws(() => handleMessage(room, mate, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /nem a te karaktered/);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'nope', { targetIds: [slow.id] })), /Nincs ilyen varázslat/);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fire-bolt')), /Válassz célpontot/);
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(29, 18) }); // well beyond 120 ft
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /túl messze van/);
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(9, 5) });
    slow.hidden = true;
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /Nem látod/);
    slow.hidden = false;
    // the DM casts anything for anyone (a monster casts for free); the player cannot cast for a token without a sheet
    handleMessage(room, dm, cast(slow.id, 'fireball', { targetIds: [friend.id], dmg: [[3, 3, 3, 3, 3, 3, 3, 3]] }));
    assert.equal(slow.slotsUsed, undefined, 'a monster has no slots to count');
    assert.equal(friend.hp, 30 - 12, 'the monster casts with DC 10 (8 + proficiency 2): a plain token saves with +0, 11 passes: half damage');
    handleMessage(room, dm, { type: 'updateToken', id: friend.id, patch: { ownerId: room.battle.tokens.find((t) => t.kind === 'pc')!.ownerId } });
    assert.throws(() => handleMessage(room, player, cast(friend.id, 'fire-bolt', { targetIds: [slow.id] })), /Karakterlap nélkül|nem a te karaktered/);
  } finally {
    done();
  }
});

test('concentration: one spell at a time, a hit asks for a Constitution save, falling loses it; a failed save puts the condition on', () => {
  const { room, player, mate, me, slow, quick, done } = setup();
  try {
    handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [slow.id] })); // lumbering Wis 10: d20 11 + 0 = 11 < 14: held
    assert.deepEqual([slow.conditions, slow.conditionTurns], [['paralyzed'], { paralyzed: 10 }]);
    assert.deepEqual([me.conditions.includes('concentrating'), me.concentration], [true, 'Hold Person']);
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [slow.id] }));
    assert.equal(me.concentration, 'Bless', 'a new concentration spell replaces the old one');
    assert.ok(log(room).some((l) => l.includes('elvesztette a koncentrációját (Hold Person): új varázslat: Bless')));
    assert.deepEqual([slow.conditions, slow.conditionTurns, slow.spellHolds], [[], undefined, undefined], 'the paralysis ended with the spell');
    assert.ok(log(room).some((l) => l.includes('lumbering: Megbénult véget ért (Hold Person)')));

    // damage: the player's hero gets a Constitution save to roll (DC 10); the spell goes on until then
    me.hp = me.maxHp;
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: quick.id,
      targetId: me.id,
      custom: { name: 'Szúrás', bonus: 20, damage: '4', rangeFt: 60 },
      d20: [12],
    });
    assert.deepEqual(me.concentrationSaves, [10]);
    assert.ok(log(room).some((l) => l.includes('koncentrációs mentőt dob: Constitution, DC 10 (Bless)')));
    assert.ok(me.conditions.includes('concentrating'));
    // only the owner (or the DM) rolls it; Con 14 = +2: a d20 of 8 makes 10, kept
    assert.throws(() => handleMessage(room, mate, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 20 } }), /nem a te karaktered/);
    handleMessage(room, player, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 8 } });
    assert.equal(me.concentrationSaves, undefined);
    assert.ok(log(room).some((l) => l.includes('megtartja a koncentrációját') && l.includes('d20 [8] +2 = 10 vs DC 10')));
    assert.ok(room.rolls.some((r) => r.purpose === 'Koncentrációs mentő: Lyra' && r.text.includes('megtartja')));
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'concentrationSave', payload: { id: me.id } }), /most nem dob/);
    // two hits before the roll: two saves wait, in order; the DM may roll for the player; a failed one ends the spell and the rest
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: quick.id,
      targetId: me.id,
      custom: { name: 'Csapás', bonus: 20, damage: '2', rangeFt: 60 },
      d20: [12],
    });
    handleMessage(room, dm, {
      type: 'attack',
      attackerId: quick.id,
      targetId: me.id,
      custom: { name: 'Csapás', bonus: 20, damage: '2', rangeFt: 60 },
      d20: [12],
    });
    assert.deepEqual(me.concentrationSaves, [10, 10]);
    handleMessage(room, dm, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 1 } }); // 1 + 2 = 3 < 10
    assert.deepEqual([me.conditions.includes('concentrating'), me.concentration, me.concentrationSaves], [false, undefined, undefined]);
    assert.ok(log(room).some((l) => l.includes('elvesztette a koncentrációját (Bless): Constitution mentő')));
  } finally {
    done();
  }
});

test('Hold Person holds only a humanoid: a beast is refused before anything is spent, a hero is a humanoid', () => {
  const { room, player, me, friend, slow, done } = setup();
  try {
    handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'prowler' });
    const beast = room.battle.tokens.find((t) => t.monsterId === 'prowler')!;
    handleMessage(room, dm, { type: 'moveToken', id: beast.id, ...offsetToAxial(8, 6) });
    assert.throws(
      () => handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [beast.id] })),
      /Hold Person csak humanoid lényre hat, prowler nem az/,
    );
    assert.deepEqual([beast.conditions, me.concentration, me.slotsUsed ?? []], [[], undefined, []]);
    handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [slow.id] })); // a humanoid of the bestiary
    assert.deepEqual(slow.conditions, ['paralyzed']);
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(7, 5) });
    setAttackRng(() => 0); // a d20 -> 1
    handleMessage(room, dm, cast(slow.id, 'hold-person', { targetIds: [me.id], free: true })); // a hero: a humanoid
    assert.ok(me.conditions.includes('paralyzed'));
  } finally {
    done();
  }
});

test('a held creature (Hold Person) saves again at the end of each of its turns; the paralysis goes with the save or the concentration', () => {
  const { room, player, me, slow, quick, done } = setup();
  try {
    me.initiative = 20;
    slow.initiative = 15;
    quick.initiative = 10;
    handleMessage(room, dm, { type: 'startCombat' });
    slow.conditions.push('concentrating'); // a spell of its own: the paralysis ends it
    slow.concentration = 'Bless';
    handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [slow.id] })); // Wis 10: d20 11 < DC 14
    assert.deepEqual([slow.conditions, slow.concentration], [['paralyzed'], undefined]);
    assert.ok(log(room).some((l) => l.includes('lumbering elvesztette a koncentrációját (Bless): Megbénult')));
    assert.deepEqual(slow.spellHolds, [{ by: me.id, spell: 'Hold Person', conditions: ['paralyzed'], concentration: true, save: { ability: 'wis', dc: 14 } }]);
    handleMessage(room, dm, { type: 'nextTurn' }); // the held one's turn
    handleMessage(room, dm, { type: 'nextTurn' }); // its end: d20 11 + 0 = 11, still held
    assert.ok(slow.conditions.includes('paralyzed'));
    assert.ok(log(room).some((l) => l.includes('lumbering újra ment (Hold Person): WIS d20 [11] +0 = 11 vs DC 14 – sikertelen.')));
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' }); // the held one's turn again
    setAttackRng(() => 0.95); // d20 20
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.deepEqual([slow.conditions, slow.spellHolds], [[], undefined], 'a success ends the spell on it');
    assert.ok(log(room).some((l) => l.includes('lumbering: Megbénult véget ért (Hold Person: sikeres mentő)')));
    // a paralysis it had from elsewhere is not the spell's: dropping the concentration leaves it
    quick.conditions.push('paralyzed');
    setAttackRng(() => 0.5);
    handleMessage(room, dm, cast(me.id, 'hold-person', { targetIds: [quick.id], free: true }));
    assert.equal(quick.spellHolds, undefined);
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: me.conditions.filter((c) => c !== 'concentrating') } });
    assert.ok(quick.conditions.includes('paralyzed'));
  } finally {
    done();
  }
});

test('Eldritch Blast (#21): one beam a tier, each beam its own attack, split between the targets as the caster asks', () => {
  assert.deepEqual(
    [1, 4, 5, 10, 11, 17].map((lv) => spellBeams(BLAST, lv)),
    [1, 1, 2, 2, 3, 4],
  );
  assert.deepEqual(spellDamage(BLAST, 0, 11)[0].dice, '1d10', 'a beam is one die, not 3d10');
  assert.equal(spellBeams({ ...BLAST, cantripDice: { 5: '2d10', 7: '3d10' } }, 7), 3, 'a book with its own table');
  assert.equal(spellBeams(FIRE_BOLT, 11), null);
  const { room, player, me, slow, quick, done } = setup(['eldritch-blast']);
  try {
    // level 5: two beams; evenly split, one each
    handleMessage(room, player, cast(me.id, 'eldritch-blast', { targetIds: [slow.id, quick.id] }));
    let lines = log(room).filter((l) => l.startsWith('⚔ Lyra →') && l.includes('Eldritch Blast'));
    assert.equal(lines.length, 2);
    assert.ok(lines[0].includes('(Eldritch Blast, 1. sugár)') && lines[0].includes(slow.name));
    assert.ok(lines[1].includes('(Eldritch Blast, 2. sugár)') && lines[1].includes(quick.name));
    // both at one creature
    room.log.length = 0;
    handleMessage(room, player, cast(me.id, 'eldritch-blast', { targetIds: [slow.id], beams: [2] }));
    lines = log(room).filter((l) => l.startsWith('⚔ Lyra →'));
    assert.equal(lines.length, 2);
    assert.ok(lines.every((l) => l.includes(slow.name)));
    assert.throws(() => handleMessage(room, player, cast(me.id, 'eldritch-blast', { targetIds: [slow.id], beams: [3] })), /2 sugarat kell szétosztani/);
    const third = room.battle.tokens.find((t) => t.name === 'Thrall')!;
    assert.throws(() => handleMessage(room, player, cast(me.id, 'eldritch-blast', { targetIds: [slow.id, quick.id, third.id] })), /Legfeljebb 2 célpont/);
  } finally {
    done();
  }
});

test('Scorching Ray: three rays (one more a slot level above), each its own attack of 2d6, split between the targets', () => {
  assert.deepEqual(
    [2, 3, 4].map((slot) => spellBeams(SCORCH, 5, slot)),
    [3, 4, 5],
  );
  assert.equal(spellDamage(SCORCH, 3, 5)[0].dice, '2d6', 'a ray keeps its dice');
  const y2024 = {
    ...SCORCH,
    text: 'You hurl three fiery rays. You can hurl them at one target within range or at several. Make a ranged spell attack for each ray.',
    higher: '',
  };
  assert.equal(
    spellBeams({ ...y2024, text: `${y2024.text} Using a Higher-Level Spell Slot. You create one additional ray for each spell slot level above 2.` }, 5, 3),
    4,
  );
  assert.equal(spellBeams(HOLD, 5, 3), null, 'no rays: no beams');
  const { room, player, me, slow, quick, done } = setup(['scorching-ray']);
  try {
    slow.hp = slow.maxHp = quick.hp = quick.maxHp = 500;
    handleMessage(room, player, cast(me.id, 'scorching-ray', { slot: 3, targetIds: [slow.id, quick.id], beams: [3, 1] }));
    const lines = log(room).filter((l) => l.startsWith('⚔ Lyra →') && l.includes('Scorching Ray'));
    assert.equal(lines.length, 4);
    assert.deepEqual(
      lines.map((l) => (l.includes(slow.name) ? 's' : 'q')),
      ['s', 's', 's', 'q'],
    );
    assert.ok(lines[3].includes('4. sugár'));
    assert.throws(() => handleMessage(room, player, cast(me.id, 'scorching-ray', { slot: 2, targetIds: [slow.id], beams: [4] })), /3 sugarat kell szétosztani/);
  } finally {
    done();
  }
});

test('the log names the parts of the to-hit bonus when a buff went in (#20): the d4 of Bless, then the spell attack bonus', () => {
  const { room, player, me, slow, done } = setup();
  try {
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15] }));
    assert.ok(
      log(room).some((l) => l.includes('(Fire Bolt): d20 [15] +6 = 21')),
      'no buff: the short form',
    );
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id] }));
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15] }));
    // the rng gives a d4 of 3; Int 16 and proficiency 3: +6
    assert.ok(
      log(room).some((l) => l.includes('(Fire Bolt): d20 [15] + 1d4 [3] + SAB [6] = 24')),
      log(room)
        .filter((l) => l.includes('Fire Bolt'))
        .join('\n'),
    );
  } finally {
    done();
  }
});

test('dropping concentration on purpose (#19): the owner or the DM, any time; the spell and its effects end', () => {
  const { room, player, mate, me, slow, done } = setup();
  try {
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'dropConcentration', payload: { id: me.id } }), /most nem koncentrál/);
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [slow.id] }));
    assert.ok(slow.blessed);
    assert.throws(() => handleMessage(room, mate, { type: 'rule', action: 'dropConcentration', payload: { id: me.id } }), /nem a te karaktered/);
    handleMessage(room, player, { type: 'rule', action: 'dropConcentration', payload: { id: me.id } });
    assert.deepEqual([me.conditions.includes('concentrating'), me.concentration, slow.blessed], [false, undefined, undefined]);
    assert.ok(log(room).some((l) => l.includes('elvesztette a koncentrációját (Bless): elengedte')));
    // the DM may end it too
    handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [slow.id] }));
    handleMessage(room, dm, { type: 'rule', action: 'dropConcentration', payload: { id: me.id } });
    assert.equal(me.concentration, undefined);
  } finally {
    done();
  }
});

test('the turn: a spell takes the action, a bonus action spell the bonus, a reaction spell the reaction', () => {
  const { room, player, me, friend, slow, quick, done } = setup();
  try {
    me.initiative = 18;
    friend.initiative = 10;
    slow.initiative = 5;
    quick.initiative = 1; // a random roll must not put it before the caster
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, me.id);
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15], dmg: [[4, 6]] }));
    assert.equal(me.actionUsed, true);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /akciódat már elhasználtad/);
    handleMessage(room, player, cast(me.id, 'healing-word', { targetIds: [friend.id], dmg: [[2]] }));
    assert.equal(me.bonusUsed, true);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'healing-word', { targetIds: [friend.id] })), /bónusz cselekvésedet már/);
    // #36: the DM casting for the hero in its own turn is bound the same way
    assert.throws(() => handleMessage(room, dm, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /akciódat már elhasználtad/);
    assert.throws(() => handleMessage(room, dm, cast(me.id, 'healing-word', { targetIds: [friend.id] })), /bónusz cselekvésedet már/);
    handleMessage(room, dm, { type: 'nextTurn' }); // the friend's turn
    assert.throws(() => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] })), /Nem a te köröd/);
    handleMessage(room, player, cast(me.id, 'shield')); // a reaction: any time, once
    assert.equal(me.reactionUsed, true);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'shield')), /reakciót már elhasználtad/);
    assert.throws(() => handleMessage(room, player, { type: 'longRest', id: me.id }), /Harc közben/);
  } finally {
    done();
  }
});

test('a spell with no roll (Magic Missile) just hits; a long rest restores a hero and the concentration', () => {
  const { room, player, me, slow, done } = setup();
  try {
    handleMessage(room, player, cast(me.id, 'magic-missile', { targetIds: [slow.id], dmg: [[3]] }));
    assert.equal(slow.hp, 40 - 4, '1d4 + 1 with a 3');
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id] }));
    me.hp = 3;
    handleMessage(room, player, { type: 'longRest', id: me.id });
    assert.deepEqual([me.hp === me.maxHp, me.slotsUsed, me.concentration, me.conditions.includes('concentrating')], [true, undefined, undefined, false]);
    assert.ok(log(room).some((l) => l.includes('Lyra hosszan pihent')));
  } finally {
    done();
  }
});

test('Magic Missile darts: split between the targets as asked (evenly when not), each dart is damage of its own, a higher slot adds darts', () => {
  const { room, player, me, slow, quick, done } = setup();
  try {
    // 2 darts at the slow one, 1 at the quick one; the roller's dice in the order of the targets: 1d4 + 1 each
    handleMessage(room, player, cast(me.id, 'darts', { targetIds: [slow.id, quick.id], darts: [2, 1], dmg: [[1, 4, 2]] }));
    assert.equal(slow.hp, 40 - (2 + 5));
    assert.equal(quick.hp, 40 - 3);
    assert.ok(log(room).some((l) => l.includes('2 dart') && l.includes('2 + 5 = 7')));
    // no split given: evenly, the first target gets the extra dart (d4 = 3 with this rng: 4 a dart)
    handleMessage(room, player, cast(me.id, 'darts', { targetIds: [slow.id, quick.id] }));
    assert.deepEqual([slow.hp, quick.hp], [33 - 8, 37 - 4]);
    // a 3rd level slot: 5 darts, all at one creature
    handleMessage(room, player, cast(me.id, 'darts', { slot: 3, targetIds: [quick.id], darts: [5] }));
    assert.equal(quick.hp, 33 - 20);
    // a wrong split, too many targets, bad dice: refused, nothing spent
    const used = [...(me.slotsUsed ?? [])];
    assert.throws(() => handleMessage(room, player, cast(me.id, 'darts', { targetIds: [slow.id, quick.id], darts: [2, 2] })), /3 dartot kell szétosztani/);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'darts', { targetIds: [slow.id, quick.id], darts: [3, 0] })), /legalább egyet/);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'darts', { targetIds: [slow.id], dmg: [[1, 9, 2]] })), /Érvénytelen sebzés-kockák/);
    assert.deepEqual(me.slotsUsed, used);
  } finally {
    done();
  }
});

test('Magic Missile darts: a concentrating target saves for every dart', () => {
  const { room, player, me, friend, done } = setup();
  try {
    friend.conditions.push('concentrating');
    friend.concentration = 'Bless';
    handleMessage(room, player, cast(me.id, 'darts', { targetIds: [friend.id], darts: [3] }));
    assert.equal(
      log(room).filter((l) => l.includes('Thrall megtartja a koncentrációját') || l.includes('Thrall elvesztette a koncentrációját')).length >= 1,
      true,
    );
    // a plain token has +0 Con: d20 11 vs DC 10 kept every time - three saves
    assert.equal(log(room).filter((l) => l.includes('Thrall megtartja a koncentrációját')).length, 3);
  } finally {
    done();
  }
});

test('area spell: everyone in the template is hit (the caster too for a point-origin one), the aim is checked, exclude spares', () => {
  const { room, player, me, friend, slow, quick, done } = setup();
  try {
    slow.hp = slow.maxHp = 200;
    quick.hp = quick.maxHp = 200;
    friend.hp = friend.maxHp = 200;
    me.hp = me.maxHp = 200;
    const aim = { q: slow.q, r: slow.r };
    // the aim is out of range / outside the map: nothing is spent
    assert.throws(() => handleMessage(room, player, cast(me.id, 'area-ball', { aim: { q: 40, r: 0 } })), /pályán kívül|túl messze/);
    assert.equal(me.slotsUsed, undefined);
    handleMessage(room, player, cast(me.id, 'area-ball', { aim, targetIds: [friend.id] /* ignored: the template decides */ }));
    const hit = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.match(hit, /lumbering/);
    assert.match(hit, /agile/);
    assert.match(hit, /Lyra/, 'a fireball burns its caster too');
    assert.doesNotMatch(hit, /Thrall/, 'out of the 20 ft radius');
    assert.match(log(room).join('\n'), /20 láb sugarú gömb/);
    // spare the caster and the monster that stands next to the target
    room.log.length = 0;
    delete me.slotsUsed;
    handleMessage(room, player, cast(me.id, 'area-ball', { aim, exclude: [me.id, quick.id] }));
    const spared = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.match(spared, /lumbering/);
    assert.doesNotMatch(spared, /agile|Lyra/);
    // an empty spot is a legal target
    room.log.length = 0;
    delete me.slotsUsed;
    handleMessage(room, player, cast(me.id, 'area-ball', { aim: { q: me.q - 2, r: me.r + 4 }, exclude: [me.id] }));
    assert.match(log(room).join('\n'), /senkit nem ér el|mentő d20/);
  } finally {
    done();
  }
});

test('area spell: a cone needs a direction and hits only that side; an aura needs no aim and spares its caster', () => {
  const { room, player, me, friend, slow, quick, done } = setup();
  try {
    slow.hp = slow.maxHp = 200;
    quick.hp = quick.maxHp = 200;
    // the monsters are 4 hexes east: a 15 ft cone (3 hexes) falls short, the aura (3 hexes) too; move them closer
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(7, 5) });
    handleMessage(room, dm, { type: 'moveToken', id: quick.id, ...offsetToAxial(7, 6) });
    assert.throws(() => handleMessage(room, player, cast(me.id, 'area-cone')), /Jelöld ki a területet/);
    assert.throws(() => handleMessage(room, player, cast(me.id, 'area-cone', { aim: { q: me.q, r: me.r } })), /merre irányítod/);
    handleMessage(room, player, cast(me.id, 'area-cone', { aim: { q: slow.q, r: slow.r } }));
    let hit = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.match(hit, /lumbering/);
    assert.doesNotMatch(hit, /Thrall|Lyra/, 'the cone opens to the east: neither the caster nor the friend in the west');
    // the other way: nobody
    room.log.length = 0;
    handleMessage(room, player, cast(me.id, 'area-cone', { aim: { q: friend.q + 1, r: friend.r } }));
    hit = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.doesNotMatch(hit, /lumbering/);
    // the aura: no aim, a ring around the caster, never the caster
    room.log.length = 0;
    handleMessage(room, player, cast(me.id, 'area-aura'));
    hit = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.match(hit, /lumbering/);
    assert.doesNotMatch(hit, /Lyra/);
  } finally {
    done();
  }
});

test('area spell: a line from the caster; dead creatures are never hit; the old way (targets by hand) still works with no aim', () => {
  const { room, player, me, friend, slow, quick, done } = setup();
  try {
    slow.hp = slow.maxHp = 200;
    // the line runs east along the row of the caster: slow (same row) is on it, quick (the next row) is not
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(8, 5) });
    handleMessage(room, dm, { type: 'moveToken', id: quick.id, ...offsetToAxial(8, 8) });
    quick.dead = true;
    handleMessage(room, player, cast(me.id, 'area-line', { aim: { q: slow.q, r: slow.r } }));
    const hit = log(room)
      .filter((l) => /mentő d20/.test(l))
      .join('\n');
    assert.match(hit, /lumbering/);
    assert.doesNotMatch(hit, /agile|Thrall/);
    // no aim: the old way still needs picked targets
    assert.throws(() => handleMessage(room, player, cast(me.id, 'area-ball')), /Jelöld ki a területet/);
    handleMessage(room, player, cast(me.id, 'area-ball', { targetIds: [friend.id] }));
    assert.match(log(room).join('\n'), /Thrall: DEX mentő/);
  } finally {
    done();
  }
});

test('a summoning spell leaves a placeholder token next to the caster: its owner moves it in the caster turn and dismisses it', () => {
  const { room, player, mate, me, slow, done } = setup(['mage-hand', 'summon-beast', 'hold-person']);
  try {
    handleMessage(room, player, cast(me.id, 'mage-hand'));
    const hand = () => room.battle.tokens.find((t) => t.summon?.by === me.id && t.summon.spell === 'Mage Hand');
    assert.ok(hand());
    assert.equal(hand()!.ownerId, me.ownerId);
    assert.equal(hand()!.kind, 'pc');
    assert.equal(hand()!.name, 'Mage Hand (Lyra)');
    // a second cast of it moves the hand: still one
    handleMessage(room, player, cast(me.id, 'mage-hand'));
    assert.equal(room.battle.tokens.filter((t) => t.summon?.spell === 'Mage Hand').length, 1);
    // nobody else may dismiss it; the owner may
    assert.throws(() => handleMessage(room, mate, { type: 'removeToken', id: hand()!.id }), /csak a DM/);
    handleMessage(room, player, { type: 'removeToken', id: hand()!.id });
    assert.equal(hand(), undefined);
    // a concentration summon goes when the concentration does
    handleMessage(room, player, cast(me.id, 'summon-beast'));
    assert.ok(room.battle.tokens.some((t) => t.summon?.spell === 'Summon Beast'));
    handleMessage(room, player, cast(me.id, 'hold-person', { targetIds: [slow.id] }));
    assert.equal(
      room.battle.tokens.some((t) => t.summon?.spell === 'Summon Beast'),
      false,
    );
    assert.ok(log(room).some((l) => /Summon Beast \(Lyra\) eltűnt/.test(l)));
  } finally {
    done();
  }
});

test("a caster's summons leave with it: its token removed, the hero taken out of the adventure, the caster dead", () => {
  const a = setup(['mage-hand']);
  try {
    const hand = () => a.room.battle.tokens.find((t) => t.summon?.by === a.me.id);
    handleMessage(a.room, a.player, cast(a.me.id, 'mage-hand'));
    assert.ok(hand());
    handleMessage(a.room, dm, { type: 'removeToken', id: a.me.id }); // the DM takes the hero off the map
    assert.equal(hand(), undefined);
    assert.ok(log(a.room).some((l) => /Mage Hand \(Lyra\) eltűnt \(a gazdája már nincs itt\)/.test(l)));
  } finally {
    a.done();
  }
  const b = setup(['mage-hand']);
  try {
    handleMessage(b.room, b.player, cast(b.me.id, 'mage-hand'));
    handleMessage(b.room, b.player, { type: 'detachCharacter', characterId: b.sheet.id }); // the player takes the hero out
    assert.equal(
      b.room.battle.tokens.some((t) => t.summon),
      false,
    );
  } finally {
    b.done();
  }
  const c = setup(['mage-hand']);
  try {
    handleMessage(c.room, c.player, cast(c.me.id, 'mage-hand'));
    c.me.hp = 1;
    // a hit far over the hero's hit points: dead outright (massive damage), the hand goes too
    handleMessage(c.room, dm, {
      type: 'attack',
      attackerId: c.slow.id,
      targetId: c.me.id,
      custom: { name: 'Csapás', bonus: 20, damage: '200', rangeFt: 60 },
      d20: [12],
    });
    assert.equal(c.me.dead, true);
    assert.equal(
      c.room.battle.tokens.some((t) => t.summon),
      false,
    );
  } finally {
    c.done();
  }
});

test("Hunter's Mark: no damage at the cast; the caster's hits on the marked creature add 1d6; it moves from a creature at 0 HP; it ends with the concentration", () => {
  const { room, player, me, slow, quick, done } = setup(['hunters-mark', 'fire-bolt', 'bless']);
  try {
    const hp0 = slow.hp;
    handleMessage(room, player, cast(me.id, 'hunters-mark', { targetIds: [slow.id] }));
    assert.equal(slow.hp, hp0, 'the cast hurts nobody');
    assert.equal(me.mark?.targetId, slow.id);
    assert.equal(me.concentration, "Hunter's Mark");
    assert.throws(() => handleMessage(room, player, cast(me.id, 'hunters-mark', { targetIds: [slow.id, quick.id] })), /Egy lényt jelölj meg/);
    // a weapon hit (here a plain attack of the token): +1d6 force (a d6 -> 4)
    handleMessage(room, player, {
      type: 'attack',
      attackerId: me.id,
      targetId: slow.id,
      custom: { name: 'Íj', bonus: 20, damage: '5', type: 'piercing', rangeFt: 150 },
      d20: [15],
    });
    assert.equal(slow.hp, hp0 - 9);
    assert.ok(log(room).some((l) => /🎯 Hunter's Mark: \+1d6 force sebzés a megjelölt célpontnak/.test(l)));
    // the other creature gets no extra
    const q0 = quick.hp;
    handleMessage(room, player, {
      type: 'attack',
      attackerId: me.id,
      targetId: quick.id,
      custom: { name: 'Íj', bonus: 20, damage: '5', type: 'piercing', rangeFt: 150 },
      d20: [15],
    });
    assert.equal(quick.hp, q0 - 5);
    // a spell attack roll counts too
    const before = slow.hp;
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15] }));
    const bolt = before - slow.hp;
    assert.ok(bolt > 4, `fire bolt + mark: ${bolt}`);
    // the mark moves only from a creature at 0 HP
    assert.throws(() => handleMessage(room, player, { type: 'rule', action: 'moveMark', payload: { id: me.id, targetId: quick.id } }), /0 HP/);
    slow.hp = 0;
    handleMessage(room, player, { type: 'rule', action: 'moveMark', payload: { id: me.id, targetId: quick.id } });
    assert.equal(me.mark?.targetId, quick.id);
    // a new concentration spell ends it
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id] }));
    assert.equal(me.mark, undefined);
  } finally {
    done();
  }
});

test('a buff on creatures (Bless): its targets are named in the log, no more than its text allows', () => {
  const { room, player, me, friend, slow, quick, done } = setup(['bless']);
  try {
    assert.throws(() => handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id, friend.id, slow.id, quick.id] })), /Legfeljebb 3 célpontot/);
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id, friend.id] }));
    assert.ok(log(room).some((l) => /varázsol: Bless → Lyra, Thrall/.test(l)));
    assert.deepEqual(me.blessed, { by: me.id, spell: 'Bless' });
    assert.equal(friend.blessed?.spell, 'Bless');
    assert.equal(slow.blessed, undefined);
    // the d4 shows on an attack roll of a blessed creature
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, q: me.q + 1, r: me.r });
    handleMessage(room, player, {
      type: 'attack',
      attackerId: me.id,
      targetId: slow.id,
      custom: { name: 'Bot', bonus: 2, damage: '1', type: 'bludgeoning', rangeFt: 5 },
      d20: [10],
    });
    assert.ok(log(room).some((l) => /🙏 Bless \+[1-4] a támadásra/.test(l)));
    // a new concentration ends the old blessing on every target
    me.actionUsed = false;
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [slow.id], slot: 2 }));
    assert.equal((slow.blessed as { spell: string } | undefined)?.spell, 'Bless');
    // the DM takes the concentration off by hand: the blessing ends too
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: me.conditions.filter((c) => c !== 'concentrating') } });
    assert.equal(slow.blessed, undefined);
    assert.equal(friend.blessed, undefined);
    assert.equal(me.blessed, undefined);
  } finally {
    done();
  }
});

test("Divine Favor, Fount of Moonlight: the cast hurts nobody; the caster's hits get the dice (weapon / melee only, as the text says); it ends with its time or the concentration", () => {
  const { room, player, me, slow, done } = setup(['divine-favor', 'fount', 'fire-bolt', 'bless']);
  try {
    const hp0 = slow.hp;
    handleMessage(room, player, cast(me.id, 'divine-favor'));
    assert.equal(slow.hp, hp0);
    assert.deepEqual(me.riders, [{ spell: 'Divine Favor', by: me.id, dice: '1d4', type: 'radiant', weaponOnly: true, rounds: 10 }]);
    // a spell attack is no weapon attack: nothing extra (a d10 -> 6)
    handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id], d20: [15] }));
    assert.ok(!log(room).some((l) => /Divine Favor: \+1d4/.test(l)));
    // the fight ends it (a minute)
    me.initiative = 20;
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'endCombat' });
    assert.equal(me.riders, undefined);

    // Fount of Moonlight: melee hits, while concentrating
    handleMessage(room, player, cast(me.id, 'fount', { slot: 2 }));
    assert.equal((me.riders as { concentration?: boolean }[] | undefined)?.[0]?.concentration, true);
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, q: me.q + 1, r: me.r });
    const before = slow.hp;
    handleMessage(room, player, {
      type: 'attack',
      attackerId: me.id,
      targetId: slow.id,
      custom: { name: 'Bot', bonus: 20, damage: '2', type: 'bludgeoning', rangeFt: 5 },
      d20: [15],
    });
    assert.equal(before - slow.hp, 2 + 8, 'two d6 (4 each) on a melee hit');
    assert.ok(log(room).some((l) => /Fount of Moonlight: \+2d6 radiant sebzés/.test(l)));
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id] }));
    assert.equal(me.riders, undefined, 'a new concentration ends it');
  } finally {
    done();
  }
});

test("Elemental Weapon on a touched ally's weapon (a chosen type), Ebon Might on the chosen creatures around the caster until its next turn ends; the caster's concentration ends them", () => {
  const { room, player, mate, me, friend, slow, quick, done } = setup(['elemental-weapon', 'ebon-might', 'bless']);
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(4, 5) });
    handleMessage(room, dm, { type: 'moveToken', id: quick.id, ...offsetToAxial(6, 5) });
    assert.throws(
      () => handleMessage(room, player, cast(me.id, 'elemental-weapon', { slot: 3, targetIds: [friend.id], riderType: 'radiant' })),
      /Válassz sebzéstípust: acid, cold, fire, lightning, thunder/,
    );
    handleMessage(room, player, cast(me.id, 'elemental-weapon', { slot: 3, targetIds: [friend.id], riderType: 'fire' }));
    assert.deepEqual(friend.riders, [
      { spell: 'Elemental Weapon', by: me.id, dice: '1d4', type: 'fire', attackBonus: 1, weaponOnly: true, concentration: true },
    ]);
    assert.equal(me.riders, undefined, "the caster touched another one's weapon");
    // Ebon Might: the ally beside the caster, not the creature it left out (the far one is out of the emanation anyway)
    handleMessage(room, player, cast(me.id, 'ebon-might', { exclude: [quick.id] }));
    assert.equal(friend.riders?.length, 2);
    assert.equal(quick.riders, undefined);
    assert.equal(slow.riders, undefined);
    assert.equal(slow.hp, slow.maxHp, 'Ebon Might hurts nobody');
    // the ally's hit (no weapon of its own here: a plain attack) gets Ebon Might's 1d4 force, not the weapon's buff
    const before = slow.hp;
    handleMessage(room, mate, {
      type: 'attack',
      attackerId: friend.id,
      targetId: slow.id,
      custom: { name: 'Csapás', bonus: 20, damage: '2', type: 'slashing', rangeFt: 60 },
      d20: [15],
    });
    assert.equal(before - slow.hp, 2 + 3, 'a d4 -> 3 (the rng gives 0.5)');
    assert.ok(log(room).some((l) => /Ebon Might: \+1d4 force sebzés/.test(l)));
    assert.ok(!log(room).some((l) => /Elemental Weapon: \+1 a támadásra/.test(l)));
    // a fight's end is the end of Ebon Might (a turn); the concentration ends the weapon's
    me.initiative = 20;
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'endCombat' });
    assert.deepEqual(
      friend.riders?.map((r) => r.spell),
      ['Elemental Weapon'],
    );
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [me.id] }));
    assert.equal(friend.riders, undefined);
  } finally {
    done();
  }
});

test('a ritual: no slot, out of combat only, and only a ritual spell', () => {
  const { room, player, me, slow, done } = setup(['alarm', 'bless']);
  try {
    handleMessage(room, player, cast(me.id, 'alarm', { ritual: true }));
    assert.equal(me.slotsUsed, undefined, 'no slot spent');
    assert.ok(log(room).some((l) => /Alarm.*rituáléként, hely nélkül, \+10 perc/.test(l)));
    assert.throws(() => handleMessage(room, player, cast(me.id, 'bless', { ritual: true })), /nem rituálé/);
    me.initiative = 20;
    slow.initiative = 1;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.throws(() => handleMessage(room, player, cast(me.id, 'alarm', { ritual: true })), /csak harcon kívül/);
    // with a slot it is cast as usual
    handleMessage(room, player, cast(me.id, 'alarm'));
    assert.deepEqual((me.slotsUsed as number[] | undefined)?.slice(0, 1), [1]);
  } finally {
    done();
  }
});

test('concentration: a monster (no player) saves at once, nothing waits on it', () => {
  const { room, me, slow, done } = setup();
  try {
    handleMessage(room, dm, cast(slow.id, 'bless', { targetIds: [slow.id] }));
    assert.ok(slow.conditions.includes('concentrating'));
    handleMessage(room, dm, { type: 'attack', attackerId: me.id, targetId: slow.id, custom: { name: 'Ütés', bonus: 20, damage: '4', rangeFt: 60 }, d20: [12] });
    assert.equal(slow.concentrationSaves, undefined);
    assert.ok(log(room).some((l) => l.includes('lumbering megtartja a koncentrációját') || l.includes('lumbering elvesztette a koncentrációját')));
  } finally {
    done();
  }
});

test('Heroism: temporary hit points at the start of the turn and no fear, until the concentration ends', () => {
  const { room, player, me, friend, slow, quick, done } = setup(['heroism']);
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, q: me.q + 1, r: me.r });
    me.initiative = 20;
    friend.initiative = 19; // right after the caster
    slow.initiative = quick.initiative = 1; // fixed: no random roll comes between them
    handleMessage(room, dm, { type: 'startCombat' });
    assert.throws(() => handleMessage(room, player, cast(me.id, 'heroism', { targetIds: [me.id, friend.id] })), /Legfeljebb 1 célpontot/);
    friend.conditions.push('frightened');
    handleMessage(room, player, cast(me.id, 'heroism', { targetIds: [me.id, friend.id], slot: 2 })); // a higher slot: one more
    assert.deepEqual(friend.heroism, { by: me.id, spell: 'Heroism', hp: 3, drop: true });
    assert.ok(!friend.conditions.includes('frightened'), 'the fear is gone');
    assert.equal(friend.tempHp, undefined, 'in combat the points come at the start of a turn');
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    assert.equal(friend.tempHp, 3);
    handleMessage(room, dm, cast(me.id, 'scare', { targetIds: [friend.id], free: true }));
    assert.ok(!friend.conditions.includes('frightened'), 'immune');
    assert.equal(friend.conditionTurns?.frightened, undefined);
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: me.conditions.filter((c) => c !== 'concentrating') } });
    assert.equal(friend.heroism, undefined);
    assert.equal(friend.tempHp, undefined, '2014: the leftover points end with the spell');
    assert.equal(slow.heroism, undefined);
  } finally {
    done();
  }
});

test('Heroism outside combat gives its points at once; the 2024 one leaves them when it ends', () => {
  const { room, player, me, done } = setup(['heroism-2024']);
  try {
    handleMessage(room, player, cast(me.id, 'heroism-2024', { targetIds: [me.id] }));
    assert.equal(me.tempHp, 3);
    handleMessage(room, dm, { type: 'updateToken', id: me.id, patch: { conditions: [] } });
    assert.equal(me.heroism, undefined);
    assert.equal(me.tempHp, 3);
  } finally {
    done();
  }
});

test('a spell the game counts nothing for shows on whoever it is on, until it ends', () => {
  const { room, player, me, friend, done } = setup(['faith', 'armor', 'haste', 'blur']);
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, q: me.q + 1, r: me.r });
    const on = (t: typeof me) => (t.riders ?? []).map((r) => r.spell);

    handleMessage(room, player, cast(me.id, 'armor', { targetIds: [friend.id] }));
    assert.deepEqual(on(friend), ['Mage Armor']);
    assert.match(friend.riders![0].note!, /base AC becomes 13/);
    handleMessage(room, player, cast(me.id, 'armor', { targetIds: [me.id] })); // the other one keeps theirs
    assert.deepEqual(on(friend), ['Mage Armor']);

    handleMessage(room, player, cast(me.id, 'faith', { targetIds: [friend.id] }));
    assert.deepEqual(on(friend), ['Mage Armor', 'Shield of Faith']);

    // Haste: nobody saves; the new concentration ends the old buff
    handleMessage(room, player, cast(me.id, 'haste', { targetIds: [friend.id] }));
    assert.deepEqual(on(friend), ['Mage Armor', 'Haste']);
    assert.ok(!log(room).some((l) => /DEX mentő/.test(l)));

    handleMessage(room, player, cast(me.id, 'blur'));
    assert.deepEqual(on(friend), ['Mage Armor']);
    assert.deepEqual(on(me), ['Mage Armor', 'Blur']);

    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(me.riders, undefined);
  } finally {
    done();
  }
});
test('AC buffs count: Shield of Faith +2 against an attack, Mage Armor 13 + Dex on an unarmored hero, Haste +2 AC and double speed, Barkskin a floor', () => {
  const { room, player, me, friend, slow, done } = setup(['faith', 'armor', 'haste', 'barkskin']);
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, q: me.q + 1, r: me.r });
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, q: friend.q + 1, r: friend.r });
    const swing = (d20: number) =>
      handleMessage(room, dm, {
        type: 'attack',
        attackerId: slow.id,
        targetId: friend.id,
        custom: { name: 'Bot', bonus: 0, damage: '1', type: 'bludgeoning' },
        d20: [d20],
        dmg: [[]],
      });

    // Shield of Faith: 14 -> 16; a 15 hits a bare AC 14, not the buffed one
    handleMessage(room, player, cast(me.id, 'faith', { targetIds: [friend.id] }));
    assert.equal(friend.ac, 14, 'the own AC stays: the spell is on top of it');
    assert.equal(acOf(friend), 16);
    assert.ok(log(room).some((l) => l.includes('Thrall: Shield of Faith (+2 AC)')));
    const hp = friend.hp;
    swing(15);
    assert.equal(friend.hp, hp, 'a 15 misses AC 16');
    assert.ok(log(room).some((l) => l.includes('vs AC 16')));
    swing(16);
    assert.equal(friend.hp, hp - 1);

    // Haste (a new concentration): Shield of Faith ends, +2 AC and double speed instead
    handleMessage(room, player, cast(me.id, 'haste', { targetIds: [friend.id] }));
    assert.equal(acOf(friend), 16);
    assert.equal(speedOf(friend), 60);
    assert.ok(log(room).some((l) => l.includes('Thrall: Haste (2× sebesség, +2 AC)')));

    // Barkskin (a new concentration): Haste ends; the AC is at least 16
    handleMessage(room, player, cast(me.id, 'barkskin', { targetIds: [friend.id] }));
    assert.equal(speedOf(friend), 30);
    assert.equal(acOf(friend), 16);

    // Mage Armor on the unarmored wizard: 13 in place of the bare 10
    const bare = me.ac;
    handleMessage(room, player, cast(me.id, 'armor', { targetIds: [me.id] }));
    assert.equal(acOf(me), bare + 3);
    assert.ok(log(room).some((l) => l.includes(`Lyra: AC ${bare + 3}`)));
    // on a token with no sheet the game can't tell its armor: it changes nothing
    handleMessage(room, player, cast(me.id, 'armor', { targetIds: [friend.id] }));
    assert.equal(friend.riders?.find((r) => r.spell === 'Mage Armor')?.acBase, undefined);

    // a long rest ends them all
    handleMessage(room, dm, { type: 'longRest', id: me.id });
    assert.equal(acOf(me), bare);
  } finally {
    done();
  }
});

test("Longstrider: +10 feet of Speed on the target, in the hex preview's budget, in the sheet of the turn, until the spell is cast again or the rest", () => {
  const { room, mate, player, me, friend, slow, quick, done } = setup(['longstrider']);
  try {
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, q: me.q + 1, r: me.r }); // within touch
    handleMessage(room, player, cast(me.id, 'longstrider', { targetIds: [friend.id] }));
    assert.deepEqual(
      friend.riders?.map((r) => [r.spell, r.speed]),
      [['Longstrider', 10]],
    );
    assert.equal(speedOf(friend), 40);
    assert.equal(friend.speed, 30, 'the base speed stays: the spell is on top of it');
    assert.ok(log(room).some((l) => l.includes('Thrall: Longstrider (+10 láb sebesség)')));
    assert.equal(speedOf(me), 30, 'only the one it was cast on');

    // the budget of a turn: 40 ft = 8 hexes, not 6
    friend.initiative = 20;
    me.initiative = 5;
    // the monsters in sight would roll a real d20 at the start of the fight (Dex 18: up to 24), and could come before Thrall
    slow.initiative = quick.initiative = 1;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, friend.id);
    handleMessage(room, dm, { type: 'moveToken', id: friend.id, ...offsetToAxial(3, 4) });
    handleMessage(room, mate, { type: 'moveToken', id: friend.id, ...offsetToAxial(3, 12) }); // 8 hexes
    assert.equal(friend.movementUsed, 8);
    assert.throws(() => handleMessage(room, mate, { type: 'moveToken', id: friend.id, ...offsetToAxial(3, 13) }), /nincs elég mozgásod/i);
    // Dash adds the speed it has now
    handleMessage(room, mate, { type: 'turnAction', id: friend.id, kind: 'dash' });
    assert.ok(log(room).some((l) => l.includes('Thrall rohan: még 40 láb mozgás')));
    handleMessage(room, dm, { type: 'endCombat' });

    // a long rest ends it
    handleMessage(room, dm, { type: 'longRest', id: friend.id });
    assert.equal(speedOf(friend), 30);
  } finally {
    done();
  }
});
test('War Magic: a cantrip takes one attack of the action, not the whole action; once an action', () => {
  const { room, player, me, friend, slow, quick, done } = setup(['fire-bolt']);
  try {
    // the wizard of the tests, given the features of a level 7 Eldritch Knight
    const wizard = getCatalog().classes.find((c) => c.id === 'wizard')!;
    const features = [
      ...wizard.features,
      { level: 5, name: 'Extra Attack', text: 'You can attack twice.' },
      { level: 5, name: 'War Magic', text: 'You can replace one of the attacks with a casting of one of your Wizard cantrips.' },
    ];
    setCatalog(mergeCatalogs(getCatalog(), { classes: [{ ...wizard, features }] }));
    me.initiative = 20;
    friend.initiative = 19;
    slow.initiative = quick.initiative = 1;
    handleMessage(room, dm, { type: 'startCombat' });
    const bolt = () => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] }));

    bolt();
    assert.equal(me.actionUsed, true);
    assert.equal(me.attacksLeft, 1, 'the other attack is still there');
    assert.throws(bolt, /Az akciódat már elhasználtad/);
    assert.equal(buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!.warMagic, 0);
  } finally {
    done();
  }
});

test('War Caster, Eldritch Mind: the concentration save is rolled with advantage (two d20s, the higher counts)', () => {
  const { room, player, me, slow, quick, sheet, done } = setup(['bless']);
  try {
    setCatalog(
      mergeCatalogs(getCatalog(), {
        feats: [
          { id: 'war-caster', name: 'War Caster', source: 'builtin', text: '' },
          { id: 'eldritch-mind', name: 'Eldritch Mind', source: 'builtin', category: 'invocation', text: '' },
        ] as never,
      }),
    );
    const hurt = () => {
      me.hp = me.maxHp;
      handleMessage(room, dm, {
        type: 'attack',
        attackerId: quick.id,
        targetId: me.id,
        custom: { name: 'Szúrás', bonus: 20, damage: '4', rangeFt: 60 },
        d20: [12],
      });
    };
    const view = () => buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    handleMessage(room, player, cast(me.id, 'bless', { targetIds: [slow.id] }));
    assert.equal(view().concentrationAdvantage, undefined, 'no feat: one d20');
    getCharacterBook().put({ ...sheet, feats: ['war-caster'] });
    assert.equal(view().concentrationAdvantage, true);
    // Con 14 = +2 vs DC 10: the d20s 3 and 9 make 9 + 2 = 11, kept
    hurt();
    handleMessage(room, player, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 3, d20b: 9 } });
    assert.ok(me.conditions.includes('concentrating'));
    assert.ok(log(room).some((l) => l.includes('2d20 előnnyel (War Caster) [3, 9] → 9 +2 = 11 vs DC 10')));
    assert.ok(room.rolls.some((r) => r.purpose === 'Koncentrációs mentő: Lyra' && r.text.includes('[3, 9] → 9')));
    // Eldritch Mind does the same; both low: lost
    getCharacterBook().put({ ...sheet, feats: ['eldritch-mind'] });
    hurt();
    handleMessage(room, player, { type: 'rule', action: 'concentrationSave', payload: { id: me.id, d20: 2, d20b: 4 } });
    assert.ok(!me.conditions.includes('concentrating'));
    assert.ok(log(room).some((l) => l.includes('2d20 előnnyel (Eldritch Mind) [2, 4] → 4')));
  } finally {
    done();
  }
});

test('War Caster: a spell at the one that left the reach is the reaction, the action stays', () => {
  const { room, player, me, friend, slow, quick, sheet, done } = setup(['fire-bolt']);
  try {
    setCatalog(mergeCatalogs(getCatalog(), { feats: [{ id: 'war-caster', name: 'War Caster', source: 'builtin', text: '' }] as never }));
    getCharacterBook().put({ ...sheet, feats: ['war-caster'] });
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(6, 5) }); // next to the wizard
    slow.initiative = 20;
    me.initiative = 10;
    friend.initiative = quick.initiative = 1;
    handleMessage(room, dm, { type: 'startCombat' });
    const bolt = () => handleMessage(room, player, cast(me.id, 'fire-bolt', { targetIds: [slow.id] }));
    assert.throws(bolt, /Nem a te köröd/);
    handleMessage(room, dm, { type: 'moveToken', id: slow.id, ...offsetToAxial(9, 5) });
    assert.equal(me.opportunity?.length, 1);
    bolt();
    assert.equal(me.reactionUsed, true);
    assert.equal(me.actionUsed, undefined);
    assert.equal(me.opportunity, undefined, 'the offer is taken');
  } finally {
    done();
  }
});

import { readDamageEntry } from '../src/rules/damage5e';

test('a statblock damage entry: plain types, the "from nonmagical attacks" kind, and the ones the game leaves to the DM', () => {
  assert.deepEqual(readDamageEntry('poison'), { types: ['poison'], mundane: false });
  assert.deepEqual(readDamageEntry('cold; fire'), { types: ['cold', 'fire'], mundane: false });
  assert.deepEqual(readDamageEntry('bludgeoning, piercing, slashing from nonmagical attacks'), {
    types: ['bludgeoning', 'piercing', 'slashing'],
    mundane: true,
  });
  assert.deepEqual(readDamageEntry("bludgeoning, piercing, and slashing from nonmagical attacks that aren't adamantine")?.mundane, true);
  assert.equal(readDamageEntry('bludgeoning, piercing, slashing while in dim light or darkness'), null);
  assert.equal(readDamageEntry('damage from spells'), null);
  assert.equal(readDamageEntry('fire (Fire only)'), null);
});
