import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lairActionsOf,
  legendaryOf,
  mergeCatalogs,
  monsterAuras,
  monsterSpellcasting,
  monsterTouchAuras,
  offsetToAxial,
  type MonsterDef,
  type SpellDef,
} from '@rpg/shared';
import { addPlayer, createRoom, getCatalog, handleMessage, setAttackRng, setCatalog, type Actor } from '../src/rooms';
import { lairEntries } from '../src/import/convert';

const dm: Actor = { role: 'dm', playerId: null };
let seq = 0;

const FIREBALL: SpellDef = {
  id: 'fireball-test',
  name: 'Fireball',
  source: 'XPHB',
  level: 3,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '150 láb',
  components: 'V, S, M',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  save: { ability: 'dex', half: true },
  damage: [{ dice: '8d6', flat: 0, type: 'fire' }],
  higherDice: '1d6',
};
const MISSILE: SpellDef = {
  ...FIREBALL,
  id: 'missile-test',
  name: 'Magic Missile',
  level: 1,
  save: undefined,
  damage: [{ dice: '1d4', flat: 1, type: 'force' }],
};

const base = (p: Partial<MonsterDef> & { id: string; name: string }): MonsterDef => ({
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '6',
  crNum: 6,
  ac: 12,
  hp: 60,
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 10, dex: 10, con: 12, int: 18, wis: 12, cha: 10 },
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
  ...p,
});

// Made-up creatures in the wordings of the catalog's importers (not book creatures).
const ASH_MAGE = base({
  id: 'ash-mage',
  name: 'Ash Mage',
  actions: [
    {
      name: 'Spellcasting',
      text: 'The mage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 15):\nAt Will: Light, Mage Hand\n2/Day Each: Fireball (level 4 version), Fly',
    },
  ],
});
const EMBER_SAGE = base({
  id: 'ember-sage',
  name: 'Ember Sage',
  traits: [
    {
      name: 'Spellcasting',
      text: "The sage is a 7th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). The sage has the following wizard spells prepared:\n0. szint: fire bolt, light\n1. szint (2 hely): magic missile, shield\n3. szint (1 hely): fireball, Melf's minute meteors*",
    },
  ],
});
const PACT_SEER = base({
  id: 'pact-seer',
  name: 'Pact Seer',
  traits: [
    {
      name: 'Spellcasting',
      text: 'The seer is a 5th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks).\nCantrips (at will): Eldritch Blast\n1st-3rd level (2 3rd-level slots): Hex, Misty Step\n1/day each: Fly',
    },
  ],
});
const CINDER_FIEND = base({
  id: 'cinder-fiend',
  name: 'Cinder Fiend',
  type: 'fiend',
  size: 'L',
  hp: 200,
  traits: [
    {
      name: 'Fear Aura',
      text: "Any creature hostile to the fiend that starts its turn within 10 feet of the fiend must make a DC 15 Wisdom saving throw, unless the fiend is incapacitated. On a failed save, the creature is frightened until the start of its next turn. If a creature's saving throw is successful, the creature is immune to the fiend's Fear Aura for the next 24 hours.",
    },
    {
      name: 'Fire Aura',
      text: "At the end of each of the fiend's turns, each creature in a 5-foot Emanation originating from the fiend takes 7 (2d6) Fire damage.",
    },
    {
      name: 'Burning Hide',
      text: 'A creature that touches the fiend or hits it with a melee attack while within 5 feet of it takes 3 (1d6) fire damage.',
    },
  ],
  legendary: [
    { name: 'Legendary Actions', text: "Legendary Action Uses: 2 (3 in Lair). Immediately after another creature's turn, the fiend can expend a use." },
    { name: 'Stomp', text: 'Each creature within 10 feet of the fiend must succeed on a DC 15 Dexterity saving throw or be knocked prone.' },
  ],
  lair: [
    {
      name: 'Lair Actions',
      text: "On initiative count 20 (losing initiative ties), the fiend takes a lair action; it can't use the same effect two rounds in a row:",
    },
    {
      name: 'Lair Action 1',
      text: 'Cinders rain down. Each creature within 30 feet of the fiend must make a DC 13 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one.',
    },
    { name: 'Lair Action 2', text: 'The fiend wreathes itself in smoke; it is heavily obscured until initiative count 20 on the next round.' },
  ],
});

function setup(monster: MonsterDef) {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [ASH_MAGE, EMBER_SAGE, PACT_SEER, CINDER_FIEND], spells: [FIREBALL, MISSILE] }));
  setAttackRng(() => 0.5);
  const room = createRoom(`MSC${String(++seq).padStart(3, '0')}`, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Jaina', `u-jaina-msc-${seq}`);
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: monster.id });
  const m = room.battle.tokens.find((t) => t.monsterId === monster.id)!;
  handleMessage(room, dm, { type: 'moveToken', id: m.id, ...offsetToAxial(5, 5) });
  const add = (name: string, col: number) =>
    handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'pc', ownerId: p.id, hp: 100, maxHp: 100, ac: 10, speed: 30, ...offsetToAxial(col, 5) } });
  add('Jaina', 6);
  add('Thrall', 12);
  const [jaina, thrall] = ['Jaina', 'Thrall'].map((n) => room.battle.tokens.find((t) => t.name === n)!);
  const log = () => room.log.map((l) => l.text);
  return { room, m, jaina, thrall, log, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

test("Spellcasting blocks: at-will, daily and slot lines in the importers' wordings, the DC, the upcast levels", () => {
  const mage = monsterSpellcasting(ASH_MAGE)!;
  assert.equal(mage.saveDc, 15);
  assert.equal(mage.ability, 'int');
  assert.deepEqual(
    mage.spells.map((s) => [s.name, s.use.kind, s.upcast ?? null]),
    [
      ['Light', 'will', null],
      ['Mage Hand', 'will', null],
      ['Fireball', 'day', 4],
      ['Fly', 'day', null],
    ],
  );
  // "2/Day Each": every spell counts its own uses
  assert.notEqual(mage.spells[2].useKey, mage.spells[3].useKey);
  const sage = monsterSpellcasting(EMBER_SAGE)!;
  assert.equal(sage.casterLevel, 7);
  assert.equal(sage.attackBonus, 8);
  assert.deepEqual(sage.slots.slice(0, 3), [2, 0, 1]);
  assert.ok(
    sage.spells.some((s) => s.name === "Melf's minute meteors"),
    'the asterisk is dropped',
  );
  const seer = monsterSpellcasting(PACT_SEER)!;
  assert.deepEqual(seer.slots.slice(0, 3), [0, 0, 2]);
  assert.deepEqual(
    seer.spells.filter((s) => s.use.kind === 'slot').map((s) => [s.name, s.upcast]),
    [
      ['Hex', 3],
      ['Misty Step', 3],
    ],
  );
  assert.equal(seer.spells.find((s) => s.name === 'Fly')?.use.kind, 'day');
});

test('a monster casts from its block: its DC, the "level 4 version", two a day; the third is refused until a long rest', () => {
  const { room, m, jaina, log, done } = setup(ASH_MAGE);
  try {
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] });
    // 9d6 of 4s (level 4: +1d6) = 36, a failed DC 15 save (d20 11) — not 8+3+4 = 15 by chance: the log names the DC
    assert.equal(jaina.hp, 100 - 36);
    assert.ok(log().some((l) => l.includes('(4. szintű változat)')));
    assert.ok(log().some((l) => l.includes('DC 15')));
    assert.ok(log().some((l) => l.includes('Fireball: 1/2 maradt mára')));
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] });
    assert.throws(
      () => handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] }),
      /a mai használatai elfogytak/,
    );
    // the end of a fight does not bring it back (it does the recharges), a long rest does
    for (const t of room.battle.tokens) t.initiative = 10;
    handleMessage(room, dm, { type: 'startCombat' });
    handleMessage(room, dm, { type: 'endCombat' });
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] }), /elfogytak/);
    handleMessage(room, dm, { type: 'longRest', id: m.id });
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] });
    // a spell the block does not list: the DM's call, said in the log
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'missile-test', targetIds: [jaina.id] });
    assert.ok(log().some((l) => l.includes('nincs a Ash Mage varázslatlistáján')));
  } finally {
    done();
  }
});

test('a slot caster spends the slots of its block; none left, the cast is refused', () => {
  const { room, m, jaina, done } = setup(EMBER_SAGE);
  try {
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] });
    assert.equal(m.slotsUsed?.[2], 1);
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'fireball-test', targetIds: [jaina.id] }), /Nincs szabad 3\. szintű/);
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'missile-test', targetIds: [jaina.id] });
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'missile-test', targetIds: [jaina.id] });
    assert.equal(m.slotsUsed?.[0], 2);
  } finally {
    done();
  }
});

test("auras: read from the traits (the monster's own incapacitation is no condition); a touch that burns", () => {
  const [fear, fire] = monsterAuras(CINDER_FIEND);
  assert.equal(fear.trigger, 'enter');
  assert.equal(fear.rangeFt, 10);
  assert.deepEqual(fear.conditions, ['frightened']);
  assert.equal(fear.conditionRounds, 1);
  assert.equal(fear.enemiesOnly, true);
  assert.equal(fear.immuneOnSave, true);
  assert.equal(fire.trigger, 'ownEnd');
  assert.equal(fire.rangeFt, 5);
  assert.equal(fire.damage[0].dice, '2d6');
  assert.deepEqual(
    monsterTouchAuras(CINDER_FIEND).map((a) => a.name),
    ['Burning Hide'],
  );
});

test('a creature starting its turn in a Fear Aura saves or is frightened; one that saved is immune; the Fire Aura burns at the end of the turn', () => {
  const { room, m, jaina, thrall, log, done } = setup(CINDER_FIEND);
  try {
    m.initiative = 15;
    jaina.initiative = 10;
    thrall.initiative = 5;
    setAttackRng(() => 0.3); // d20 7: fails DC 15
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, m.id);
    handleMessage(room, dm, { type: 'nextTurn' });
    // the fiend's turn ended: 2d6 of 2s = 4 fire to Jaina beside it, not to Thrall far off
    assert.equal(jaina.hp, 96);
    assert.equal(thrall.hp, 100);
    // Jaina's turn begins within 10 feet: frightened
    assert.ok(jaina.conditions.includes('frightened'));
    assert.ok(log().some((l) => l.includes('Fear Aura aurájában')));
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(!thrall.conditions.includes('frightened'), 'out of reach');
    // a success next time: immune for a day
    setAttackRng(() => 0.99);
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.ok(jaina.auraSafe?.includes(`${m.id}:0`));
    // the DM turns the auras off: nothing more
    handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: m.id, aurasOff: true } });
    const hp = jaina.hp;
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.equal(jaina.hp, hp);
  } finally {
    done();
  }
});

test('a melee hit on a burning hide hurts the attacker', () => {
  const { room, m, jaina, log, done } = setup(CINDER_FIEND);
  try {
    setAttackRng(() => 0.99);
    handleMessage(room, dm, { type: 'attack', attackerId: jaina.id, targetId: m.id, custom: { name: 'Kard', bonus: 5, damage: '1d8', type: 'slashing' } });
    assert.ok(
      log().some((l) => l.includes('Burning Hide')),
      log().join('\n'),
    );
    assert.ok(jaina.hp < 100);
  } finally {
    done();
  }
});

test("lair actions: in the lair only, one a round, not the same two rounds in a row; the lair's legendary number", () => {
  const { room, m, jaina, thrall, log, done } = setup(CINDER_FIEND);
  try {
    assert.deepEqual(
      lairActionsOf(CINDER_FIEND)!.map((o) => [o.index, o.save]),
      [
        [1, true],
        [2, false],
      ],
    );
    assert.equal(legendaryOf(CINDER_FIEND)!.uses, 2);
    assert.equal(legendaryOf(CINDER_FIEND, true)!.uses, 3);
    m.initiative = 15;
    jaina.initiative = 22;
    thrall.initiative = 5;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'monster:lair:1' }), /odújában/);
    handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: m.id, inLair: true } });
    assert.equal(m.inLair, true);
    handleMessage(room, dm, { type: 'nextTurn' }); // Jaina (22) -> the fiend (15): initiative count 20 has passed
    assert.ok(log().some((l) => l.includes('Kezdeményezés 20') && l.includes('Cinder Fiend')));
    handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'monster:lair:1' });
    assert.ok(log().some((l) => l.includes('odú-akciója')));
    assert.equal(m.actionUsed, undefined, 'the turn is not spent');
    assert.ok(jaina.hp < 100);
    assert.throws(() => handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: m.id, lairUsed: 2 } }), /már volt/);
    // next round: not the same one again, the other is fine
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, dm, { type: 'nextTurn' });
    assert.throws(() => handleMessage(room, dm, { type: 'cast', casterId: m.id, spellId: 'monster:lair:1' }), /két egymást követő/);
    handleMessage(room, dm, { type: 'rule', action: 'monsterUses', payload: { id: m.id, lairUsed: 2 } });
    assert.equal(m.lairLast?.index, 2);
  } finally {
    done();
  }
});

test('5e.tools legendary groups: the intro and the options of the lair actions list', () => {
  const lair = lairEntries({
    name: 'Cinder Fiend',
    source: 'WoW',
    lairActions: [
      'On initiative count 20 (losing initiative ties), the fiend takes a lair action:',
      {
        type: 'list',
        items: [
          'Cinders rain. Each creature within 30 feet must make a {@dc 13} Dexterity saving throw, taking 7 ({@damage 2d6}) fire damage on a failed save.',
          'Smoke.',
        ],
      },
    ],
  });
  assert.deepEqual(
    lair.map((t) => t.name),
    ['Lair Actions', 'Lair Action #1', 'Lair Action #2'],
  );
  assert.match(lair[1].text!, /DC 13 Dexterity saving throw, taking 7 \(2d6\) fire damage/);
});
