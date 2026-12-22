// The Wild Magic Surge table: every row of the two editions is there, and the rows with numbers happen on the map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acOf, SURGE_TABLES, surgeRowAt, surgeTableOf } from '@rpg/shared';
import { handleMessage, setAttackRng } from '../src/rooms';
import { applySurge } from '../src/rules/surge5e';
import { dm, type Feature, type Ctx, hero, startOn, tail, blow, feature, cast, answer, failsWith, at, place, spellOf } from './heroKit';

const W14: Feature = ['Wild Magic Surge', 'If you roll a 1, roll on the Wild Magic Surge table.\nWild Magic Surge\n01-02: Roll on this table …'];
const W24: Feature = ['Wild Magic Surge', 'If you roll a 20, roll on the Wild Magic Surge table.\nWild Magic Surge\n01–04: Roll on this table …'];
const BALL = { save: { ability: 'dex', half: true }, damage: [{ dice: '8d6', flat: 0, type: 'fire' }], area: { shape: 'sphere', size: 20, origin: 'point' } };
const SORC = {
  className: 'Sorcerer',
  level: 9,
  cls: { spellcasting: 'cha' as const, caster: 'full' as const },
  sheet: { spells: ['shock-t', 'bolt-t', 'foresee-t'] },
  spells: [
    spellOf('ball-t', 'Fireball', 3, { range: '150 láb', ...BALL }),
    spellOf('missile-t', 'Magic Missile', 1, {
      range: '120 láb',
      damage: [{ dice: '1d4', flat: 1, type: 'force' }],
      text: 'You create three glowing darts.',
      higher: 'The spell creates one more dart for each spell slot level above 1.',
    }),
    spellOf('mirror-t', 'Mirror Image', 2, { range: 'Önmaga', duration: '1 perc' }),
    spellOf('fly-t', 'Fly', 3, { range: 'Érintés', duration: 'Koncentráció, legfeljebb 10 perc', concentration: true }),
  ],
};
const surged = (name: string, run: (w: Ctx) => void, features: Feature[] = [W24, ['Font of Magic']]) =>
  hero(`Wild Magic Surge: ${name}`, features, SORC, (w) => {
    startOn(w.room, w.me.id);
    run(w);
  });

test('the surge tables cover 1-100 once, and are found by the first row of the text', () => {
  for (const table of Object.values(SURGE_TABLES)) {
    for (let n = 1; n <= 100; n++) assert.equal(table.filter((r) => n >= r.from && n <= r.to).length, 1, `${n}`);
    assert.equal(new Set(table.map((r) => r.key)).size, table.length, 'every key once');
  }
  assert.equal(surgeTableOf(W14[1]!), SURGE_TABLES['2014']);
  assert.equal(surgeTableOf(W24[1]!), SURGE_TABLES['2024']);
  assert.equal(surgeTableOf('If you roll a 20, roll on the table. / 01–50: Your hair falls out. / 51–100: You turn blue.'), null, 'a table of its own');
  assert.equal(surgeRowAt(SURGE_TABLES['2014'], 7)!.key, 'fireball');
  assert.equal(surgeRowAt(SURGE_TABLES['2024'], 100)!.key, 'boon');
});

surged('the d100 picks the row, and it happens at once', (w) => {
  // the save, 2d8, then the d20 of the surge (20) and the d100 (55: one more action)
  w.me.slotsUsed = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const seq = [0.5, 0.5, 0.5, 0.99, 0.54];
  let i = 0;
  setAttackRng(() => seq[i++] ?? 0.5);
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.match(tail(w.room), /Wild Magic Surge!.*d100 \[55\]/);
  assert.equal(w.me.actionUsed, undefined, 'one more action');
});
surged('a surge at the start of every turn for a minute', (w) => {
  applySurge(w.room, w.me, 'every-turn');
  startOn(w.room, w.me.id);
  assert.match(tail(w.room), /Wild Magic Surge!/);
  const before = w.me.riders!.length;
  applySurge(w.room, w.me, 'every-turn');
  assert.equal(w.me.riders!.length, before, 'not twice');
});
surged('5 hit points at the start of each turn', (w) => {
  w.me.hp = 50;
  applySurge(w.room, w.me, 'regen');
  startOn(w.room, w.me.id);
  assert.equal(w.me.hp, 55);
});
surged('Fireball on itself: no slot, no action, everybody saves', (w) => {
  applySurge(w.room, w.me, 'fireball');
  assert.ok(w.me.hp < 100 && w.ogre.hp < 59, tail(w.room));
  assert.equal(w.me.actionUsed, undefined);
  assert.equal(w.me.slotsUsed?.[2] ?? 0, 0);
});
surged('Magic Missile: seven darts at the nearest enemy', (w) => {
  applySurge(w.room, w.me, 'magic-missile');
  assert.equal(w.ogre.hp, 59 - 7 * 4, tail(w.room));
});
surged('a spell that needs concentration does not need it', (w) => {
  applySurge(w.room, w.me, 'fly');
  assert.ok(!w.me.conditions.includes('concentrating'));
  assert.ok(
    w.room.battle.tokens.some((t) => t.riders?.some((r) => r.spell === 'Fly')),
    tail(w.room),
  );
});
surged('a spell the catalog does not have is left to the DM', (w) => {
  applySurge(w.room, w.me, 'grease');
  assert.match(tail(w.room), /Grease.*DM/);
});
surged('disadvantage on the saves against the next spell only', (w) => {
  applySurge(w.room, w.me, 'weak-saves');
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.match(tail(w.room), /hátrány a mentőre/);
  delete w.me.actionUsed;
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.equal(tail(w.room).match(/hátrány a mentőre/g)!.length, 1);
});
surged('the next damaging spell does the most it can', (w) => {
  applySurge(w.room, w.me, 'max-damage');
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.match(tail(w.room), /2d8 \[8, 8\]/);
  w.ogre.hp = 59;
  delete w.me.actionUsed;
  cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
  assert.match(tail(w.room).split('Lightning Touch').pop()!, /2d8 \[5, 5\]/);
});
surged('spells of an action go as a bonus action too', (w) => {
  applySurge(w.room, w.me, 'swift');
  cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
  assert.equal(w.me.bonusUsed, true);
  assert.equal(w.me.actionUsed, undefined);
  cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
  assert.equal(w.me.actionUsed, true);
  failsWith(() => cast(w, 'bolt-t', { targetIds: [w.ogre.id] }), /elhasználtad/);
});
surged('a teleport up to 60 feet, for nothing, once', (w) => {
  applySurge(w.room, w.me, 'teleport');
  cast(w, 'hero:wild-teleport', { aim: at(10, 5) });
  assert.equal(w.me.q, at(10, 5).q);
  assert.equal(w.me.bonusUsed, undefined);
  failsWith(() => cast(w, 'hero:wild-teleport', { aim: at(11, 5) }), /nincs ilyen/i);
});
surged('a 20 foot teleport as a bonus action each turn', (w) => {
  applySurge(w.room, w.me, 'blink-step');
  cast(w, 'hero:wild-step', { aim: at(5, 8) });
  assert.equal(w.me.bonusUsed, true);
  failsWith(() => cast(w, 'hero:wild-step', { aim: at(5, 9) }), /bónusz/);
  startOn(w.room, w.me.id);
  cast(w, 'hero:wild-step', { aim: at(5, 9) });
});
surged('the Astral Plane: nobody reaches it, it reaches nobody, until the end of its next turn', (w) => {
  applySurge(w.room, w.me, 'astral');
  failsWith(() => cast(w, 'bolt-t', { targetIds: [w.ogre.id] }), /Asztrális/);
  startOn(w.room, w.ogre.id);
  failsWith(() => blow(w, w.me, 15), /Asztrális/);
  startOn(w.room, w.me.id);
  handleMessage(w.room, dm, { type: 'nextTurn' });
  startOn(w.room, w.ogre.id);
  blow(w, w.me, 15);
  assert.equal(w.me.hp, 90);
});
surged('a potted plant: incapacitated and vulnerable until its next turn', (w) => {
  applySurge(w.room, w.me, 'potted-plant');
  assert.ok(w.me.conditions.includes('incapacitated'));
  startOn(w.room, w.ogre.id);
  blow(w, w.me, 15);
  assert.equal(w.me.hp, 80, tail(w.room));
  startOn(w.room, w.me.id);
  assert.ok(!w.me.conditions.includes('incapacitated'));
});
surged('+2 AC, and no Magic Missile', (w) => {
  const ac = acOf(w.me);
  applySurge(w.room, w.me, 'shielded');
  assert.equal(acOf(w.me), ac + 2);
  handleMessage(w.room, dm, { type: 'cast', casterId: w.ogre.id, spellId: 'missile-t', targetIds: [w.me.id], free: true } as never);
  assert.equal(w.me.hp, 100, tail(w.room));
});
surged('resistance to all damage', (w) => {
  applySurge(w.room, w.me, 'resist-all');
  startOn(w.room, w.ogre.id);
  blow(w, w.me, 15);
  assert.equal(w.me.hp, 95);
});
surged('everybody near takes double piercing damage', (w) => {
  applySurge(w.room, w.me, 'pierced');
  startOn(w.room, w.ogre.id);
  blow(w, w.me, 15, { custom: { name: 'Szúrás', bonus: 5, damage: '2d6+4', type: 'piercing', rangeFt: 5 } });
  assert.equal(w.me.hp, 80);
});
surged('4d10 lightning to three creatures near', (w) => {
  applySurge(w.room, w.me, 'lightning');
  assert.equal(w.ogre.hp, 59 - 24);
  assert.equal(w.friend.hp, 30, 'the enemies first, the friends spared');
});
surged('necrotic damage around, as many hit points back', (w) => {
  w.me.hp = 50;
  applySurge(w.room, w.me, 'drain');
  assert.equal(w.ogre.hp, 59 - 6);
  assert.equal(w.me.hp, 56);
});
surged('invisible with the friends near, until each attacks or casts', (w) => {
  applySurge(w.room, w.me, 'invisible-all');
  assert.ok(w.me.conditions.includes('invisible') && w.friend.conditions.includes('invisible'));
  assert.ok(!w.ogre.conditions.includes('invisible'));
  cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
  assert.ok(!w.me.conditions.includes('invisible'));
  assert.ok(w.friend.conditions.includes('invisible'));
});
surged('an invisible creature is seen', (w) => {
  w.ogre.conditions = ['invisible'];
  applySurge(w.room, w.me, 'see-invisible');
  cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
  assert.doesNotMatch(tail(w.room), /hátrány/);
});
surged('bright light blinds whoever ends its turn next to it', (w) => {
  applySurge(w.room, w.me, 'glow');
  startOn(w.room, w.ogre.id);
  handleMessage(w.room, dm, { type: 'nextTurn' });
  assert.ok(w.ogre.conditions.includes('blinded'));
  place(w, w.ogre, 12, 5);
  startOn(w.room, w.ogre.id);
  handleMessage(w.room, dm, { type: 'nextTurn' });
  assert.ok(!w.ogre.conditions.includes('blinded'), tail(w.room));
});
surged('frightened of the nearest until the end of its next turn', (w) => {
  applySurge(w.room, w.me, 'frightened');
  assert.ok(w.me.conditions.includes('frightened'));
  handleMessage(w.room, dm, { type: 'nextTurn' });
  assert.ok(w.me.conditions.includes('frightened'));
  startOn(w.room, w.me.id);
  handleMessage(w.room, dm, { type: 'nextTurn' });
  assert.ok(!w.me.conditions.includes('frightened'));
});
surged('poisoned, somebody near', (w) => {
  applySurge(w.room, w.me, 'poison');
  assert.ok([w.ogre, w.friend].some((t) => t.conditions.includes('poisoned')));
});
surged('the lowest slot back; every sorcery point back; 2d10 hit points', (w) => {
  w.me.slotsUsed = [0, 2, 1, 0, 0, 0, 0, 0, 0];
  applySurge(w.room, w.me, 'slot-back');
  assert.deepEqual(w.me.slotsUsed!.slice(0, 3), [0, 1, 1]);
  w.me.featureUsed = { sorcery: 7 };
  applySurge(w.room, w.me, 'points-back');
  assert.equal(w.me.featureUsed?.sorcery, undefined);
  w.me.hp = 10;
  applySurge(w.room, w.me, 'heal');
  assert.equal(w.me.hp, 22);
});

hero(
  'Controlled Chaos: two rolls, the player picks one',
  [W24, ['Controlled Chaos', 'you can roll twice and use either number']],
  { ...SORC, level: 14 },
  (w) => {
    startOn(w.room, w.me.id);
    w.me.hp = 50;
    // save, 2d8, d20 = 20, then 55 (one more action) and 9 (5 hit points a turn)
    const seq = [0.5, 0.5, 0.5, 0.99, 0.54, 0.08];
    let i = 0;
    setAttackRng(() => seq[i++] ?? 0.5);
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    assert.equal(w.me.actionUsed, true, 'nothing yet');
    answer(w, w.me, 'chaos', false);
    assert.equal(w.me.actionUsed, true);
    startOn(w.room, w.me.id);
    assert.equal(w.me.hp, 55);
  },
);
hero(
  'Tamed Surge: a chosen row right after a spell with a slot, once a long rest, never the last one',
  [W24, ['Tamed Surge', 'you can create an effect of your choice from the Wild Magic Surge table instead of rolling']],
  { ...SORC, level: 18 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'tamed-surge', { mode: 'extra-action' }), /varázshellyel/);
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    failsWith(() => feature(w, 'tamed-surge', { mode: 'boon' }), /Válassz/);
    feature(w, 'tamed-surge', { mode: 'extra-action' });
    assert.equal(w.me.actionUsed, undefined);
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    failsWith(() => feature(w, 'tamed-surge', { mode: 'extra-action' }), /nincs több használat/);
  },
);
hero(
  'Spell Bombardment: a die at its highest is rolled again on top, once a turn',
  [['Spell Bombardment', 'choose one of those dice, roll it again and add that roll to the damage']],
  { ...SORC, level: 18 },
  (w) => {
    startOn(w.room, w.me.id);
    w.ogre.hp = w.ogre.maxHp = 200;
    // 2d8: 8 and 5; one more d8: 3
    const seq = [0.99, 0.5, 0.3];
    let i = 0;
    setAttackRng(() => seq[i++] ?? 0.5);
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    assert.match(tail(w.room), /Spell Bombardment/);
    assert.equal(w.ogre.hp, 200 - 16, tail(w.room));
    setAttackRng(() => 0.99);
    delete w.me.actionUsed;
    cast(w, 'shock-t', { targetIds: [w.ogre.id], slot: 1 });
    assert.equal(tail(w.room).match(/Spell Bombardment/g)!.length, 1);
  },
);
