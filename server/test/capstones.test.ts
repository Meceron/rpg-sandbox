// The features of the high levels (11 to 20): what keeps a hero up, what comes back with the initiative, the transformations of the
// paladins, and the channel divinities and sorceries of the lower levels that go with them.
import assert from 'node:assert/strict';
import { deriveStats, speedOf, swiftCast } from '@rpg/shared';
import { saveEdge } from '../src/rules/damage5e';
import { catalogOf, handleMessage, setAttackRng } from '../src/rooms';
import { type Ctx, type Feature, answer, blow, cast, dm, failsWith, feature, hero, log, place, spellOf, startOn, swing, tail } from './heroKit';

const stat = (w: Ctx) => deriveStats(w.sheet, catalogOf('dnd5e-wow'));
const spent = (w: Ctx, key: string) => w.me.featureUsed?.[key] ?? 0;
const kill = (w: Ctx) => {
  w.me.hp = 5;
  blow(w, w.me, 19);
};
/** The next roll of a d20 comes out as this one; then the dice are at the middle again. */
const roll20 = (n: number) => {
  let first = true;
  setAttackRng(() => {
    if (!first) return 0.5;
    first = false;
    return (n - 0.5) / 20;
  });
};

// ---------- the barbarian ----------
const RAGE: Feature = ['Rage', 'You can enter it as a Bonus Action. You regain one expended use when you finish a Short Rest'];
const RELENT14: Feature = ['Relentless Rage', 'you can make a DC 10 Constitution saving throw. If you succeed, you drop to 1 hit point instead.'];
const RELENT24: Feature = ['Relentless Rage', 'If you succeed, your Hit Points instead change to a number equal to twice your Barbarian level.'];
const PERSIST14: Feature = ['Persistent Rage', 'your rage is so fierce that it ends early only if you fall unconscious or if you choose to end it.'];
const PERSIST24: Feature = ['Persistent Rage', 'When you roll Initiative, you can regain all expended uses of Rage. it now lasts for 10 minutes'];

hero('Relentless Rage (2014): a raging hero stays up with 1 HP on a DC 10 Constitution save, 5 more each time', [RAGE, RELENT14], { level: 11 }, (w) => {
  startOn(w.room, w.me.id);
  w.me.raging = true;
  kill(w); // d20 11 + Con 2 + proficiency 4 = 17
  assert.equal(w.me.hp, 1, tail(w.room));
  assert.equal(w.me.raging, true);
  kill(w); // DC 15
  assert.equal(w.me.hp, 1, tail(w.room));
  kill(w); // DC 20
  assert.equal(w.me.hp, 0);
  assert.ok(w.me.conditions.includes('unconscious'));
  assert.ok(!w.me.raging);
});
hero('Relentless Rage (2024): twice the barbarian level comes back; not without a rage', [RAGE, RELENT24], { level: 11 }, (w) => {
  startOn(w.room, w.me.id);
  w.me.raging = true;
  kill(w);
  assert.equal(w.me.hp, 22, tail(w.room));
  delete w.me.raging;
  kill(w);
  assert.equal(w.me.hp, 0);
});
hero('Relentless Rage: a short rest puts the DC back to 10', [RAGE, RELENT14], { level: 11 }, (w) => {
  w.me.featureUsed = { 'relentless-rage': 2 };
  handleMessage(w.room, w.player, { type: 'rule', action: 'shortRest', payload: { id: w.me.id, dice: 0 } });
  assert.equal(spent(w, 'relentless-rage'), 0);
});
for (const [y, f] of [
  ['2014', PERSIST14],
  ['2024', PERSIST24],
] as const)
  hero(`Persistent Rage (${y}): the rage goes on through a turn with no attack and no damage`, [RAGE, f], { level: 15 }, (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'rage');
    delete w.me.rageFed;
    handleMessage(w.room, dm, { type: 'nextTurn' });
    assert.equal(w.me.raging, true);
  });
hero('Persistent Rage (2024): the rages come back with the initiative, once a long rest', [RAGE, PERSIST24], { level: 15 }, (w) => {
  w.me.featureUsed = { rage: 3 };
  handleMessage(w.room, dm, { type: 'startCombat' });
  assert.equal(spent(w, 'rage'), 0);
  handleMessage(w.room, dm, { type: 'endCombat' });
  w.me.initiative = 15;
  w.me.featureUsed = { ...w.me.featureUsed, rage: 2 };
  handleMessage(w.room, dm, { type: 'startCombat' });
  assert.equal(spent(w, 'rage'), 2);
});
hero(
  'Primal Champion (2014): Strength and Constitution + 4, at most 24',
  [['Primal Champion', 'Your Strength and Constitution scores increase by 4. Your maximum for those scores is now 24.']],
  { level: 20, sheet: { abilities: { str: 22, dex: 14, con: 14, int: 10, wis: 10, cha: 10 } } },
  (w) => {
    const d = stat(w);
    assert.deepEqual([d.scores.str, d.scores.con, d.scores.dex], [24, 18, 14]);
  },
);
hero(
  'Body and Mind (2024): Dexterity and Wisdom + 4, at most 25',
  [['Body and Mind', 'Your Dexterity and Wisdom scores increase by 4, to a maximum of 25.']],
  { level: 20, sheet: { abilities: { str: 10, dex: 22, con: 14, int: 10, wis: 16, cha: 10 } } },
  (w) => assert.deepEqual([stat(w).scores.dex, stat(w).scores.wis], [25, 20]),
);

// ---------- what comes back with the initiative ----------
const INSP: Feature = ['Bardic Inspiration'];
const begins = (name: string, features: Feature[], level: number, key: string, used: number, left: number) =>
  hero(name, features, { level }, (w) => {
    w.me.featureUsed = { [key]: used };
    handleMessage(w.room, dm, { type: 'startCombat' });
    assert.equal(spent(w, key), left, tail(w.room));
  });
const KI14: Feature = ['Ki', 'You have a number of ki points.'];
const FOCUS: Feature = ["Monk's Focus", 'You have a number of Focus Points.'];
const SUP14: Feature = ['Superior Inspiration', 'when you roll initiative and have no uses of Bardic Inspiration left, you regain one use.'];
const SUP24: Feature = ['Superior Inspiration', 'you regain expended uses of Bardic Inspiration until you have two if you have fewer than that.'];
begins('Superior Inspiration (2014): one use when none is left', [INSP, SUP14], 20, 'bardic-inspiration', 3, 2);
begins('Superior Inspiration (2014): nothing when one is left', [INSP, SUP14], 20, 'bardic-inspiration', 2, 2);
begins('Superior Inspiration (2024): up to two', [INSP, SUP24], 18, 'bardic-inspiration', 3, 1);
begins('Perfect Self (2014): four ki when none is left', [KI14, ['Perfect Self', 'you regain 4 ki points']], 20, 'ki', 20, 16);
begins('Perfect Focus (2024): up to four', [FOCUS, ['Perfect Focus', 'until you have 4']], 15, 'ki', 13, 11);
const SHAPE: Feature = ['Wild Shape', 'Known Forms. You know four forms.'];
const ARCHDRUID: Feature = [
  'Archdruid',
  'Evergreen Wild Shape. Whenever you roll Initiative and have no uses of Wild Shape left, you regain one expended use of it.\nNature Magician. You can convert uses of Wild Shape into a spell slot (no action required).',
];
begins('Archdruid (2024): a Wild Shape when none is left', [SHAPE, ARCHDRUID], 20, 'wild-shape', 4, 3);
hero(
  'Nature Magician (Archdruid 2024): Wild Shapes into a spent slot of twice the level, once a long rest',
  [SHAPE, ARCHDRUID],
  { level: 20, className: 'Druid', cls: { spellcasting: 'wis', caster: 'full' } },
  (w) => {
    failsWith(() => feature(w, 'nature-magician', { mode: '2' }), /elhasznált/);
    w.me.slotsUsed = [0, 0, 0, 2, 0, 0, 0, 0, 0];
    feature(w, 'nature-magician', { mode: '2' });
    assert.equal(w.me.slotsUsed?.[3], 1);
    assert.equal(spent(w, 'wild-shape'), 2);
    failsWith(() => feature(w, 'nature-magician', { mode: '2' }), /nincs több használat/);
  },
);
hero(
  'Uncanny Metabolism: at the start of a fight all the Focus Points, and the martial die + the level in HP',
  [FOCUS, ['Uncanny Metabolism', 'When you roll Initiative, you can regain all expended Focus Points.']],
  { level: 10, className: 'Monk' },
  (w) => {
    w.me.featureUsed = { ki: 7 };
    w.me.hp = 50;
    failsWith(() => feature(w, 'uncanny-metabolism'), /harc első/);
    handleMessage(w.room, dm, { type: 'startCombat' });
    feature(w, 'uncanny-metabolism');
    assert.equal(spent(w, 'ki'), 0);
    assert.ok(w.me.hp > 60 && w.me.hp <= 70, `${w.me.hp}`);
    failsWith(() => feature(w, 'uncanny-metabolism'), /nincs több használat/);
  },
);

// ---------- the monk ----------
hero(
  'Empty Body: four ki, invisible for a minute, and half of every damage but force',
  [KI14, ['Empty Body', 'spend 4 ki points to become invisible for 1 minute']],
  { level: 18 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'empty-body');
    assert.equal(spent(w, 'ki'), 4);
    assert.ok(w.me.conditions.includes('invisible'));
    assert.equal(w.me.actionUsed, true);
    blow(w, w.me, 19);
    assert.equal(w.me.hp, 95, tail(w.room));
    blow(w, w.me, 19, { custom: { name: 'Csapás', bonus: 5, damage: '2d6+4', type: 'force', rangeFt: 5 } });
    assert.equal(w.me.hp, 85, tail(w.room));
  },
);
hero(
  'Superior Defense: three Focus Points, nothing of the turn; gone when the monk is incapacitated',
  [FOCUS, ['Superior Defense', 'At the start of your turn, you can expend 3 Focus Points']],
  { level: 18 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'superior-defense');
    assert.equal(spent(w, 'ki'), 3);
    assert.ok(!w.me.actionUsed && !w.me.bonusUsed);
    blow(w, w.me, 19);
    assert.equal(w.me.hp, 95);
    handleMessage(w.room, dm, { type: 'updateToken', id: w.me.id, patch: { conditions: ['stunned'] } });
    handleMessage(w.room, dm, { type: 'updateToken', id: w.me.id, patch: { conditions: [] } });
    blow(w, w.me, 19);
    assert.equal(w.me.hp, 85, tail(w.room));
  },
);

// ---------- the paladins of level 20 ----------
const PAL = { className: 'Paladin', cls: { spellcasting: 'cha' as const, caster: 'half' as const }, level: 20 };
const SAVESPELL = [
  spellOf('cmd-t', 'Test Command', 1, {
    text: 'The target must succeed on a Wisdom saving throw.',
    save: { ability: 'wis', half: false },
    conditions: ['prone'],
  }),
];
const NIMBUS14: Feature = ['Holy Nimbus', 'as an action, you can emanate an aura of sunlight. For 1 minute the creature takes 10 radiant damage.'];
const NIMBUS24: Feature = [
  'Holy Nimbus',
  'As a Bonus Action, you can imbue your Aura of Protection with holy power. You can also restore your use of it by expending a level 5 spell slot',
];
hero('Holy Nimbus (2014): an enemy starting its turn in the light takes 10 radiant', [NIMBUS14], PAL, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'holy-nimbus-2014');
  assert.equal(w.me.actionUsed, true);
  startOn(w.room, w.ogre.id);
  assert.equal(w.ogre.hp, 49, tail(w.room));
  assert.equal(w.friend.hp, 30);
});
hero('Holy Nimbus (2024): Charisma + proficiency; a 5th level slot brings it back', [NIMBUS24], PAL, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'holy-nimbus');
  assert.equal(w.me.bonusUsed, true);
  startOn(w.room, w.ogre.id);
  assert.equal(w.ogre.hp, 50, tail(w.room));
  startOn(w.room, w.me.id);
  feature(w, 'holy-nimbus');
  assert.equal(w.me.slotsUsed?.[4], 1);
  startOn(w.room, w.me.id);
  feature(w, 'holy-nimbus');
  startOn(w.room, w.me.id);
  failsWith(() => feature(w, 'holy-nimbus'), /5\. szintű/);
});
for (const [y, f, key, byAbility] of [
  ['2014', NIMBUS14, 'holy-nimbus-2014', false],
  ['2024', NIMBUS24, 'holy-nimbus', true],
] as const)
  hero(`Holy Nimbus (${y}): advantage on the save against a fiend, not against a giant`, [f], { ...PAL, spells: SAVESPELL }, (w) => {
    const curse = () => {
      startOn(w.room, w.ogre.id);
      handleMessage(w.room, dm, { type: 'cast', casterId: w.ogre.id, spellId: 'cmd-t', targetIds: [w.me.id] } as never);
      return log(w.room).slice(-3).join('\n');
    };
    startOn(w.room, w.me.id);
    feature(w, key);
    assert.doesNotMatch(curse(), /Holy Nimbus/);
    w.ogre.monsterId = 'fiend-t';
    assert.match(curse(), /Holy Nimbus/);
    // a hit's or an ability's save: the 2024 one only
    assert.equal(/Holy Nimbus/.test(saveEdge(w.room, w.me, 'con', { by: w.ogre })), byAbility);
  });
hero('Holy Nimbus: too far from the light nothing happens', [NIMBUS24], PAL, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'holy-nimbus');
  place(w, w.ogre, 20, 5);
  startOn(w.room, w.ogre.id);
  assert.equal(w.ogre.hp, 59);
});
const CHAMP14: Feature = [
  'Elder Champion',
  'Using your action, you undergo a transformation. For 1 minute: At the start of each of your turns, you regain 10 hit points.',
];
const CHAMP24: Feature = ['Elder Champion', 'As a Bonus Action, you can imbue your Aura of Protection with primal power.'];
for (const [key, f] of [
  ['elder-champion-2014', CHAMP14],
  ['elder-champion', CHAMP24],
] as const)
  hero(
    `Elder Champion (${key}): 10 HP a turn, swift spells, and weaker saves near it`,
    [f],
    { ...PAL, spells: SAVESPELL, sheet: { spells: ['cmd-t'] } },
    (w) => {
      startOn(w.room, w.me.id);
      feature(w, key);
      w.me.hp = 50;
      startOn(w.room, w.me.id);
      assert.equal(w.me.hp, 60, tail(w.room));
      assert.ok(swiftCast(w.me, { castingTime: 'action' }));
      cast(w, 'cmd-t', { targetIds: [w.ogre.id] });
      assert.equal(w.me.bonusUsed, true);
      assert.ok(!w.me.actionUsed);
      assert.match(tail(w.room), /Elder Champion – hátrány/);
    },
  );
const ANGEL14: Feature = [
  'Avenging Angel',
  'Using your action, you undergo a transformation. For 1 hour. The first time any enemy creature enters the aura or starts its turn there during a battle',
];
const ANGEL24: Feature = ['Avenging Angel', 'As a Bonus Action, you gain the benefits below for 10 minutes. Flight. Frightful Aura.'];
hero('Avenging Angel (2024): 60 feet of flight; the enemy starting its turn near is frightened until it is hurt', [ANGEL24], PAL, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'avenging-angel');
  assert.equal(speedOf(w.me), 60);
  startOn(w.room, w.ogre.id);
  assert.ok(w.ogre.conditions.includes('frightened'), tail(w.room));
  startOn(w.room, w.me.id);
  swing(w, 'unarmed', { d20: [3, 12] });
  assert.match(tail(w.room), /előny.*Avenging Angel/);
  assert.ok(!w.ogre.conditions.includes('frightened'));
});
hero('Avenging Angel (2014): once a fight for each enemy, on walking in too', [ANGEL14], PAL, (w) => {
  place(w, w.ogre, 20, 5);
  startOn(w.room, w.me.id);
  feature(w, 'avenging-angel-2014');
  startOn(w.room, w.ogre.id);
  assert.ok(!w.ogre.conditions.includes('frightened'));
  place(w, w.ogre, 7, 6);
  assert.ok(w.ogre.conditions.includes('frightened'), tail(w.room));
  w.ogre.conditions = [];
  startOn(w.room, w.ogre.id);
  assert.ok(!w.ogre.conditions.includes('frightened'));
});
const LEGEND: Feature = ['Living Legend', 'As a Bonus Action. Saving Throw Reroll. Unerring Strike.'];
const SWORD = [{ itemId: 'greatsword-t', name: 'Greatsword' }];
hero('Living Legend: a missed weapon attack hits instead, once a turn', [LEGEND, ['Extra Attack']], { ...PAL, equipment: SWORD }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'living-legend');
  swing(w, 'w0', { d20: [1] });
  answer(w, w.me, 'unerring');
  assert.ok(w.ogre.hp < 59, tail(w.room));
  const hp = w.ogre.hp;
  swing(w, 'w0', { d20: [1] });
  assert.equal(w.me.asks, undefined);
  assert.equal(w.ogre.hp, hp);
});
hero(
  'Living Legend: a failed save is rolled again with the reaction',
  [LEGEND],
  { ...PAL, spells: SAVESPELL, sheet: { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 } } },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'living-legend');
    startOn(w.room, w.ogre.id);
    roll20(2);
    handleMessage(w.room, dm, { type: 'cast', casterId: w.ogre.id, spellId: 'cmd-t', targetIds: [w.me.id], saveDc: 11 } as never);
    answer(w, w.me, 'legendsave');
    assert.equal(w.me.reactionUsed, true);
    assert.ok(!w.me.conditions.includes('prone'), tail(w.room));
  },
);
hero(
  'Soul of Vengeance: the sworn enemy that attacks anybody draws a reaction attack',
  [['Channel Divinity', 'Vow of Enmity. As a bonus action, you can utter a vow of enmity'], ['Soul of Vengeance']],
  { ...PAL, equipment: SWORD },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'vow-of-enmity-2014', { targetId: w.ogre.id });
    startOn(w.room, w.ogre.id);
    blow(w, w.friend, 3);
    assert.ok(
      w.me.opportunity?.some((o) => o.id === w.ogre.id),
      tail(w.room),
    );
    swing(w, 'w0', { reaction: true, d20: [12, 15] });
    assert.equal(w.me.reactionUsed, true);
  },
);

// ---------- the rogue and the ranger ----------
hero('Elusive: no attack has advantage against the rogue, unless it is incapacitated', [['Elusive']], { level: 18 }, (w) => {
  startOn(w.room, w.ogre.id);
  w.me.conditions = ['restrained'];
  blow(w, w.me, 12);
  assert.doesNotMatch(tail(w.room), /előny/);
  startOn(w.room, w.ogre.id);
  w.me.conditions = ['restrained', 'incapacitated'];
  blow(w, w.me, 12, { d20: [12, 13] });
  assert.match(tail(w.room), /előny/);
});
const LUCK14: Feature = ['Stroke of Luck', 'If your attack misses a target within range, you can turn the miss into a hit.'];
const LUCK24: Feature = ['Stroke of Luck', 'If you fail a D20 Test, you can turn the roll into a 20.'];
hero('Stroke of Luck (2014): a miss becomes a hit, once a rest', [LUCK14], { level: 20, equipment: SWORD }, (w) => {
  startOn(w.room, w.me.id);
  swing(w, 'w0', { d20: [1] });
  answer(w, w.me, 'stroke');
  assert.ok(w.ogre.hp < 59, tail(w.room));
  assert.doesNotMatch(tail(w.room), /KRITIKUS/);
  assert.equal(spent(w, 'stroke-of-luck'), 1);
  startOn(w.room, w.me.id);
  swing(w, 'w0', { d20: [1] });
  assert.equal(w.me.asks, undefined);
});
hero('Stroke of Luck (2024): the d20 becomes a 20, a critical hit', [LUCK24], { level: 20, equipment: SWORD }, (w) => {
  startOn(w.room, w.me.id);
  swing(w, 'w0', { d20: [1] });
  answer(w, w.me, 'stroke');
  assert.match(tail(w.room), /KRITIKUS/);
});
hero('Stroke of Luck (2024): a failed save too', [LUCK24], { level: 20, spells: SAVESPELL }, (w) => {
  startOn(w.room, w.ogre.id);
  roll20(2);
  handleMessage(w.room, dm, { type: 'cast', casterId: w.ogre.id, spellId: 'cmd-t', targetIds: [w.me.id], saveDc: 18 } as never);
  answer(w, w.me, 'stroke');
  assert.ok(!w.me.conditions.includes('prone'), tail(w.room));
});
const MARK = [
  spellOf('mark-t', "Hunter's Mark", 1, {
    castingTime: 'bonus',
    concentration: true,
    text: 'You magically mark one creature you can see within range as your quarry. Until the spell ends, you deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.',
  }),
];
hero(
  "Foe Slayer (2024): the Hunter's Mark is a d10",
  [['Foe Slayer', "The damage die of your Hunter's Mark is a d10 rather than a d6."]],
  { level: 20, className: 'Ranger', cls: { spellcasting: 'wis', caster: 'half' }, spells: MARK, sheet: { spells: ['mark-t'] } },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'mark-t', { targetIds: [w.ogre.id] });
    assert.equal(w.me.mark?.dice, '1d10', tail(w.room));
  },
);
const FERAL24: Feature = ['Feral Senses', 'grants you Blindsight with a range of 30 feet.'];
const FERAL14: Feature = [
  'Feral Senses',
  "When you attack a creature you can't see, your inability to see it doesn't impose disadvantage on your attack rolls against it.",
];
for (const [y, f, sees] of [
  ['2024', FERAL24, true],
  ['2014', FERAL14, false],
] as const)
  hero(`Feral Senses (${y}): the invisible enemy next to the ranger`, [f], { level: 18, equipment: SWORD }, (w) => {
    w.ogre.conditions = ['invisible'];
    startOn(w.room, w.me.id);
    swing(w, 'w0');
    assert.doesNotMatch(tail(w.room), /hátrány/);
    startOn(w.room, w.ogre.id);
    blow(w, w.me, 12);
    // 2014: the ranger's own attacks only
    assert.equal(/előny/.test(log(w.room).slice(-6).join('\n')), !sees);
  });

// ---------- casters ----------
const SORC = { className: 'Sorcerer', cls: { spellcasting: 'cha' as const, caster: 'full' as const }, sheet: { spells: ['shock-t', 'bolt-t'] } };
const rest = (w: Ctx) => handleMessage(w.room, w.player, { type: 'rule', action: 'shortRest', payload: { id: w.me.id, dice: 0 } });
hero(
  'Sorcerous Restoration (2014): four points with every short rest',
  [['Font of Magic'], ['Sorcerous Restoration', 'you regain 4 expended sorcery points whenever you finish a short rest.']],
  { ...SORC, level: 20 },
  (w) => {
    w.me.featureUsed = { sorcery: 10 };
    rest(w);
    assert.equal(spent(w, 'sorcery'), 6);
    rest(w);
    assert.equal(spent(w, 'sorcery'), 2);
  },
);
hero(
  'Sorcerous Restoration (2024): half the level, once a long rest',
  [
    ['Font of Magic'],
    ['Sorcerous Restoration', "no more than a number equal to half your Sorcerer level. you can't do so again until you finish a Long Rest."],
  ],
  { ...SORC, level: 9 },
  (w) => {
    w.me.featureUsed = { sorcery: 2 };
    rest(w); // it would be a waste: kept for a later rest
    assert.equal(spent(w, 'sorcery'), 2);
    w.me.featureUsed = { sorcery: 9 };
    rest(w);
    assert.equal(spent(w, 'sorcery'), 5);
    rest(w);
    assert.equal(spent(w, 'sorcery'), 5);
  },
);
const INNATE: Feature = ['Innate Sorcery', 'As a Bonus Action, you can unleash that magic for 1 minute'];
hero(
  'Innate Sorcery: + 1 on the save DC, advantage on the spell attacks; two points when no use is left (Sorcery Incarnate)',
  [['Font of Magic'], INNATE, ['Sorcery Incarnate', 'you can use it if you spend 2 Sorcery Points']],
  { ...SORC, level: 7 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'innate-sorcery');
    assert.equal(w.me.bonusUsed, true);
    cast(w, 'shock-t', { targetIds: [w.ogre.id] });
    assert.match(tail(w.room), /DC 15/); // 8 + 3 + 3 + 1
    startOn(w.room, w.me.id);
    place(w, w.ogre, 9, 5);
    cast(w, 'bolt-t', { targetIds: [w.ogre.id], d20: [3, 14] });
    assert.match(tail(w.room), /\[3, 14\]/);
    w.me.featureUsed = { 'innate-sorcery': 2 };
    feature(w, 'innate-sorcery');
    assert.equal(spent(w, 'sorcery'), 2);
    startOn(w.room, w.me.id);
    w.me.featureUsed = { 'innate-sorcery': 2, sorcery: 6 };
    failsWith(() => feature(w, 'innate-sorcery'), /2 varázslópont/);
  },
);
const HEIGHTENED = (w: Ctx) => ({ type: 'cast', casterId: w.me.id, spellId: 'shock-t', targetIds: [w.ogre.id], metamagic: 'heightened' }) as never;
hero(
  'Arcane Apotheosis: one Metamagic a turn is free while the Innate Sorcery lasts',
  [
    ['Font of Magic'],
    ['Metamagic'],
    INNATE,
    ['Arcane Apotheosis', 'you can use one Metamagic option on each of your turns without spending Sorcery Points on it.'],
  ],
  {
    ...SORC,
    level: 20,
    sheet: { spells: ['shock-t'], feats: ['heightened-t'] },
    feats: [{ id: 'heightened-t', name: 'Heightened Spell', source: 'builtin', category: 'metamagic', text: '' }],
  },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'innate-sorcery');
    handleMessage(w.room, w.player, HEIGHTENED(w));
    assert.equal(spent(w, 'sorcery'), 0, tail(w.room));
    delete w.me.actionUsed;
    handleMessage(w.room, w.player, HEIGHTENED(w));
    assert.ok(spent(w, 'sorcery') > 0);
  },
);
const LOCK = { className: 'Warlock', cls: { spellcasting: 'cha' as const, caster: 'pact' as const } };
const CUNNING: Feature = ['Magical Cunning', 'You can perform an esoteric rite for 1 minute.'];
hero('Magical Cunning: half of the pact slots, rounded up, once a long rest', [CUNNING], { ...LOCK, level: 11 }, (w) => {
  w.me.slotsUsed = [0, 0, 0, 0, 3, 0, 0, 0, 0];
  feature(w, 'magical-cunning');
  assert.equal(w.me.slotsUsed?.[4], 1);
  failsWith(() => feature(w, 'magical-cunning'), /nincs több használat/);
});
hero(
  'Eldritch Master (2024): Magical Cunning gives every slot back',
  [CUNNING, ['Eldritch Master', 'When you use your Magical Cunning feature']],
  { ...LOCK, level: 20 },
  (w) => {
    w.me.slotsUsed = [0, 0, 0, 0, 4, 0, 0, 0, 0];
    feature(w, 'magical-cunning');
    assert.equal(w.me.slotsUsed, undefined);
  },
);
hero(
  'Eldritch Master (2014): every pact slot, once a long rest',
  [['Eldritch Master', 'You can spend 1 minute entreating your patron']],
  { ...LOCK, level: 20 },
  (w) => {
    failsWith(() => feature(w, 'eldritch-master-2014'), /elhasznált/);
    w.me.slotsUsed = [0, 0, 0, 0, 4, 0, 0, 0, 0];
    feature(w, 'eldritch-master-2014');
    assert.equal(w.me.slotsUsed, undefined);
  },
);
const CLERIC = { className: 'Cleric', cls: { spellcasting: 'wis' as const, caster: 'full' as const } };
hero(
  'Supreme Healing: the healing dice at their highest',
  [['Supreme Healing', 'use the highest number possible for each die']],
  { ...CLERIC, level: 17, spells: [spellOf('cure-t', 'Cure Test', 1, { heal: { dice: '1d8', addMod: true } })], sheet: { spells: ['cure-t'] } },
  (w) => {
    w.friend.hp = 10;
    cast(w, 'cure-t', { targetIds: [w.friend.id], dmg: [[1]] });
    assert.equal(w.friend.hp, 21, tail(w.room));
  },
);
const FAITH = spellOf('faith-t', 'Shield of Faith', 1, {
  castingTime: 'bonus',
  concentration: true,
  duration: 'Koncentráció, legfeljebb 10 perc',
  text: 'A shimmering field surrounds a creature of your choice within range, granting it a +2 bonus to AC for the duration.',
});
const CHANNEL: Feature = ['Channel Divinity', 'You start with two such effects: Divine Spark and Turn Undead.'];
hero(
  "War God's Blessing (2024): Shield of Faith by Channel Divinity, for a minute, with no concentration",
  [
    CHANNEL,
    ["War God's Blessing", 'You can expend a use of your Channel Divinity to cast Shield of Faith or Spiritual Weapon rather than expending a spell slot.'],
  ],
  { ...CLERIC, level: 6, spells: [FAITH] },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'war-gods-blessing', { targetId: w.friend.id, mode: 'shield-of-faith' });
    const r = w.friend.riders?.find((x) => x.spell === 'Shield of Faith');
    assert.equal(r?.acBonus, 2, tail(w.room));
    assert.equal(r?.rounds, 10);
    assert.ok(!w.me.conditions.includes('concentrating'));
    assert.equal(spent(w, 'channel-divinity'), 1);
    assert.equal(w.me.bonusUsed, true);
    assert.equal(w.me.slotsUsed, undefined);
  },
);
hero(
  'Blessing of the Trickster (2014): a companion next to the cleric, until it is given again',
  [['Blessing of the Trickster', 'you can use your action to touch a willing creature other than yourself']],
  { ...CLERIC, level: 3 },
  (w) => {
    failsWith(() => feature(w, 'blessing-of-the-trickster-2014', { targetId: w.me.id }), /másik/);
    failsWith(() => feature(w, 'blessing-of-the-trickster-2014', { targetId: w.friend.id }), /messze/);
    place(w, w.friend, 5, 6);
    feature(w, 'blessing-of-the-trickster-2014', { targetId: w.friend.id });
    assert.ok(w.friend.riders?.some((r) => r.spell === 'Blessing of the Trickster'));
  },
);

// ---------- the paladins' Channel Divinity ----------
hero(
  'Turn the Unholy: fiends and undead flee until they are hurt',
  [['Turn the Unholy', 'Each fiend or undead that can see or hear you within 30 feet of you must make a Wisdom saving throw.']],
  { ...PAL, level: 3 },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'turn-the-unholy'), /30 lábon/);
    w.ogre.monsterId = 'fiend-t';
    feature(w, 'turn-the-unholy');
    assert.ok(w.ogre.conditions.includes('frightened') && w.ogre.conditions.includes('incapacitated'), tail(w.room));
    assert.equal(spent(w, 'channel-divinity'), 1);
    startOn(w.room, w.me.id);
    swing(w, 'unarmed', { d20: [15] });
    assert.ok(!w.ogre.conditions.includes('frightened'), tail(w.room));
  },
);
hero(
  'Abjure Enemy: frightened with no speed until it is hurt; a fiend saves with disadvantage',
  [['Abjure Enemy', 'Choose one creature within 60 feet of you that you can see.']],
  { ...PAL, level: 3 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'abjure-enemy', { targetId: w.ogre.id });
    assert.ok(w.ogre.conditions.includes('frightened'), tail(w.room));
    assert.equal(speedOf(w.ogre), 0);
    startOn(w.room, w.me.id);
    swing(w, 'unarmed', { d20: [15] });
    assert.equal(speedOf(w.ogre), 40);
    assert.ok(!w.ogre.conditions.includes('frightened'));
  },
);
hero(
  'Abjure Enemy: a fiend saves with disadvantage, and is only slowed when it succeeds',
  [['Abjure Enemy', 'Choose one creature within 60 feet of you that you can see.']],
  { ...PAL, level: 3 },
  (w) => {
    startOn(w.room, w.me.id);
    w.ogre.monsterId = 'fiend-t';
    w.ogre.foretold = 20;
    feature(w, 'abjure-enemy', { targetId: w.ogre.id });
    assert.match(tail(w.room), /hátrány a mentőre/);
    assert.ok(!w.ogre.conditions.includes('frightened'));
    assert.equal(speedOf(w.ogre), 20);
  },
);
hero(
  'Abjure Foes: as many enemies as the Charisma modifier within 60 feet, frightened until hurt',
  [
    ['Channel Divinity', 'You start with one such effect: Divine Sense'],
    ['Abjure Foes', 'As a Magic action, you can target a number of creatures'],
  ],
  { ...PAL, level: 9 },
  (w) => {
    startOn(w.room, w.me.id);
    cast(w, 'hero:abjure-foes', { targetIds: [w.ogre.id] });
    assert.ok(w.ogre.conditions.includes('frightened'), tail(w.room));
    assert.equal(spent(w, 'channel-divinity'), 1);
    blow({ ...w, ogre: w.friend } as never, w.ogre, 19);
    assert.ok(!w.ogre.conditions.includes('frightened'), tail(w.room));
  },
);
