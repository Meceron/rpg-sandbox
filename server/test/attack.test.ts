import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter } from '@rpg/shared';
import {
  addPlayer,
  attackOptionsForActor,
  catalogOf,
  createRoom,
  getCatalog,
  getCharacterBook,
  handleMessage,
  setAttackRng,
  setCatalog,
  UserError,
  type Actor,
} from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

const BRUTE = {
  id: 'brute',
  name: 'Brute',
  source: 'WoW',
  size: 'M',
  type: 'humanoid',
  cr: '1',
  crNum: 1,
  ac: 12,
  hp: 30,
  hpFormula: '4d10',
  speed: 30,
  speedText: '30 ft.',
  abilities: { str: 14, dex: 10, con: 12, int: 8, wis: 8, cha: 8 },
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
  bonus: [],
  reactions: [],
  legendary: [],
  actions: [
    { name: 'Multiattack', text: 'The brute makes two attacks.' },
    { name: 'Club', text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 3) bludgeoning damage.' },
    { name: 'Javelin', text: 'Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 7 (1d6 + 3) piercing damage.' },
  ],
};

let seq = 0;
/** A hero (player-owned) standing next to a brute on a 30 x 20 grid. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { monsters: [BRUTE] }));
  setAttackRng(() => 0.5); // a d8 -> 5, a d6 -> 4
  const room = createRoom('ATK001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Arthas', `u-arthas-${++seq}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Arthas', kind: 'pc', ownerId: p.id, hp: 20, maxHp: 20, ac: 16, ...offsetToAxial(5, 5) } });
  handleMessage(room, dm, { type: 'spawnMonster', monsterId: 'brute' });
  const pc = room.battle.tokens.find((t) => t.kind === 'pc')!;
  const brute = room.battle.tokens.find((t) => t.monsterId === 'brute')!;
  handleMessage(room, dm, { type: 'moveToken', id: brute.id, ...offsetToAxial(6, 5) });
  return { room, player, pc, brute, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

const sword = (extra: object = {}) => ({ custom: { name: 'Kard', bonus: 5, damage: '1d8+3', type: 'slashing' }, ...extra });
const shown = (room: ReturnType<typeof setup>['room']) => room.log.filter((l) => l.text.includes('⚔')).map((l) => l.text);

test("attack: the attack list of a token comes from its bestiary entry; a hit lowers the target's HP and is logged", () => {
  const { room, player, pc, brute, done } = setup();
  try {
    assert.deepEqual(
      attackOptionsForActor(room, dm, brute.id).map((o) => [o.id, o.name, o.bonus]),
      [
        ['multi', 'Többtámadás: 2× Club', 5],
        ['m1', 'Club', 5],
        ['m2', 'Javelin', 5],
      ],
      'the Multiattack comes first as a whole action, then the single attacks (the Multiattack itself is no attack roll)',
    );
    assert.deepEqual(attackOptionsForActor(room, dm, brute.id)[0].steps, ['m1', 'm1']);
    assert.throws(() => attackOptionsForActor(room, player, brute.id), UserError, "a player does not see the monster's attacks");
    assert.deepEqual(attackOptionsForActor(room, player, pc.id), [], 'a plain token has no data: it attacks with a hand-typed attack');

    handleMessage(room, player, { type: 'attack', attackerId: pc.id, targetId: brute.id, ...sword(), d20: [10], dmg: [[4]] });
    assert.equal(brute.hp, 30 - 7, '10 + 5 = 15 >= AC 12: 4 + 3 = 7 damage');
    assert.match(shown(room)[0], /Arthas → Brute \(Kard\): d20 \[10\] \+5 = 15 – találat, 7 sebzés/);
    assert.ok(!shown(room)[0].includes('AC'), "the table does not learn an NPC's AC");
    assert.ok(
      room.log.some((l) => l.dmOnly && l.text.includes('AC 12') && l.text.includes('30 → 23')),
      'the DM does',
    );

    // the brute misses, then crits the hero: the hero's AC is public, a crit rolls the d8 again (rng 0.5 -> 5)
    handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm1', d20: [3], dmg: [[5]] });
    assert.equal(pc.hp, 20);
    assert.match(shown(room).at(-1)!, /Brute → Arthas \(Club\): d20 \[3\] \+5 = 8 vs AC 16 – mellé/);
    handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm1', d20: [20], dmg: [[5]] });
    assert.equal(pc.hp, 20 - (5 + 5 + 3), 'natural 20: both d8s count, plus 3');
    assert.match(shown(room).at(-1)!, /KRITIKUS TALÁLAT/);
  } finally {
    done();
  }
});

test("attack: who may attack, how far, and what the roller's dice must look like", () => {
  const { room, player, pc, brute, done } = setup();
  try {
    const hit = { type: 'attack' as const, attackerId: pc.id, targetId: brute.id, ...sword(), d20: [10], dmg: [[4]] };
    assert.throws(() => handleMessage(room, player, { ...hit, attackerId: brute.id, targetId: pc.id }), /nem a te karaktered/);
    assert.throws(() => handleMessage(room, player, { ...hit, targetId: pc.id }), /Magadat/);
    assert.throws(() => handleMessage(room, player, { ...hit, custom: { bonus: 5, damage: 'sok' } }), /Érvénytelen sebzés/);
    assert.throws(() => handleMessage(room, player, { ...hit, custom: undefined, attackId: 'nope' }), /nincs ilyen támadása/);
    assert.throws(() => handleMessage(room, player, { ...hit, d20: [21] }), /d20/);
    assert.throws(() => handleMessage(room, player, { ...hit, dmg: [[9]] }), /sebzés-kockák/);
    // the wrong NUMBER of dice is no error: the server rolls those itself (the roller cannot know every modifier)
    handleMessage(room, player, { ...hit, d20: [10, 10], dmg: undefined });
    assert.ok(brute.hp < 30);

    // a hand-typed melee attack reaches 5 ft; the brute is 2 hexes (10 ft) away now
    handleMessage(room, dm, { type: 'moveToken', id: brute.id, ...offsetToAxial(7, 5) });
    assert.throws(() => handleMessage(room, player, hit), /Túl messze van \(10 láb/);
    handleMessage(room, player, { ...hit, custom: { bonus: 5, damage: '1d8+3', rangeFt: 30 } }); // typed with a longer reach
    // the monster's javelin: melee within 5 ft, thrown up to 120 ft, disadvantage beyond 30 ft
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(25, 5) });
    handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm2', d20: [15, 3], dmg: [[2]] });
    assert.match(shown(room).at(-1)!, /2d20 \[15, 3\] → 3/, 'beyond the normal range: disadvantage, the lower d20');
    assert.throws(() => handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm1', d20: [15] }), /Túl messze/);

    // in combat only on the hero's own turn
    handleMessage(room, dm, { type: 'moveToken', id: pc.id, ...offsetToAxial(6, 4) });
    handleMessage(room, dm, { type: 'moveToken', id: brute.id, ...offsetToAxial(7, 4) });
    pc.initiative = 15;
    brute.initiative = 18;
    handleMessage(room, dm, { type: 'startCombat' });
    assert.equal(room.battle.combat.turnTokenId, brute.id);
    assert.throws(() => handleMessage(room, player, hit), /Nem a te köröd/);
    handleMessage(room, dm, { type: 'nextTurn' });
    handleMessage(room, player, hit);
    // a hero who cannot act cannot attack
    pc.conditions.push('stunned');
    assert.throws(() => handleMessage(room, player, hit), /nem tud támadni \(Kábult\)/);
  } finally {
    done();
  }
});

test('attack: conditions give advantage or disadvantage, a paralyzed target is a crit, a downed hero is unconscious', () => {
  const { room, pc, brute, done } = setup();
  try {
    const detail = () => room.log.filter((l) => l.dmOnly && l.text.includes('↳')).at(-1)!.text;
    const swing = (extra: object = {}) =>
      handleMessage(room, dm, { type: 'attack', attackerId: pc.id, targetId: brute.id, custom: { bonus: 5, damage: '1d8' }, ...extra } as never);
    brute.conditions = ['stunned'];
    swing({ d20: [4, 12], dmg: [[2]] });
    assert.match(shown(room).at(-1)!, /2d20 \[4, 12\] → 12/, 'a stunned target: advantage');
    assert.match(detail(), /előny: Kábult/);
    pc.conditions = ['poisoned'];
    swing({ d20: [9], dmg: [[2]] });
    assert.match(detail(), /előny és hátrány kiolvassa egymást/, 'advantage and disadvantage cancel');
    pc.conditions = [];
    brute.conditions = ['paralyzed'];
    swing({ d20: [4, 12], dmg: [[2]] });
    assert.match(shown(room).at(-1)!, /KRITIKUS TALÁLAT/, 'a hit on a paralyzed target next to you is a critical hit');
    swing({ d20: [12], mode: 'dis', dmg: [[2]] }); // a manual disadvantage cancels the advantage: one plain d20
    assert.match(shown(room).at(-1)!, /d20 \[12\]/);

    // a hero dropped to 0 falls unconscious (damage stops at 0); a monster just falls
    brute.conditions = [];
    pc.hp = 3;
    handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm1', d20: [18], dmg: [[8]] });
    assert.deepEqual([pc.hp, pc.conditions.includes('unconscious')], [0, true]);
    assert.ok(room.log.some((l) => l.text.includes('Arthas elesett: haldoklik')));
    brute.hp = 2;
    swing({ d20: [18], dmg: [[5]] });
    assert.equal(brute.hp, 0);
    assert.ok(room.log.some((l) => l.text.includes('💀 Brute elesett')));
  } finally {
    done();
  }
});

test("attack: hidden attackers and targets stay out of the players' log; the DM is notified of a player's attack", () => {
  const { room, player, pc, brute, done } = setup();
  try {
    const playerLog = () =>
      buildView(room, player, new Set())
        .log.map((l) => l.text)
        .join('\n');
    brute.hidden = true;
    handleMessage(room, dm, { type: 'attack', attackerId: brute.id, targetId: pc.id, attackId: 'm1', d20: [18], dmg: [[4]] });
    assert.ok(!playerLog().includes('Brute') && !playerLog().includes('⚔'), "a hidden monster's attack is not announced to the players");
    assert.throws(
      () => handleMessage(room, player, { type: 'attack', attackerId: pc.id, targetId: brute.id, custom: { bonus: 5, damage: '1d8' } }),
      /Nem látod/,
      'a player cannot target what they cannot see',
    );
    brute.hidden = false;
    handleMessage(room, player, { type: 'attack', attackerId: pc.id, targetId: brute.id, ...sword(), d20: [10], dmg: [[4]] });
    const n = buildView(room, dm, new Set()).rolls.at(-1)!;
    assert.deepEqual([n.purpose, n.playerId !== null, n.total], ['Támadás: Kard → Brute', true, 7]);
    assert.match(n.text, /találat/);
    assert.ok(playerLog().includes('Arthas → Brute'));
  } finally {
    done();
  }
});

test('attack: a hero with Extra Attack gets every weapon also as a whole action (N attacks in one)', () => {
  const { room, p, done } = (() => {
    const s = setup();
    return { ...s, p: s.player.playerId! };
  })();
  try {
    const sheet = sanitizeCharacter(
      { name: 'Harcos', classId: 'fighter', raceId: 'human', level: 5, abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } },
      catalogOf('dnd5e-wow'),
      { id: 'xa1', ownerId: p, rulesetId: 'dnd5e-wow' },
      () => 'e1',
    );
    getCharacterBook().put(sheet);
    room.attached[p] = [...(room.attached[p] ?? []), 'xa1'];
    handleMessage(room, dm, { type: 'spawnCharacter', id: 'xa1' });
    const hero = room.battle.tokens.find((t) => t.characterId === 'xa1')!;
    const list = attackOptionsForActor(room, dm, hero.id);
    assert.deepEqual(
      list.map((o) => o.id),
      ['unarmed', 'unarmed*'],
    );
    assert.equal(list[1].name, 'Extra Attack ×2: Ütés (fegyvertelen)');
    assert.deepEqual(list[1].steps, ['unarmed', 'unarmed']);
    // level 1: no Extra Attack, no whole-action entries
    getCharacterBook().put({ ...sheet, level: 1 });
    assert.deepEqual(
      attackOptionsForActor(room, dm, hero.id).map((o) => o.id),
      ['unarmed'],
    );
  } finally {
    done();
  }
});
