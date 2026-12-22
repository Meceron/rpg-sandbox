// The Knowledge Domain of a cleric and the Aberrant Sorcery of a sorcerer.
import assert from 'node:assert/strict';
import { deriveStats, distance } from '@rpg/shared';
import { catalogOf } from '../src/rooms';
import { type Feature, hero, startOn, tail, feature, cast, failsWith, at, place, spellOf } from './heroKit';

const AGES: Feature = ['Channel Divinity: Knowledge of the Ages', 'As an action, you choose one skill or tool. For 10 minutes, you have proficiency.'];
const THOUGHTS: Feature = [
  'Channel Divinity: Read Thoughts',
  "As an action, choose one creature that you can see within 60 feet of you. That creature must make a Wisdom saving throw. If the creature succeeds on the saving throw, you can't use this feature on it again until you finish a long rest.",
];
const CLERIC = { className: 'Cleric', cls: { spellcasting: 'wis' as const, caster: 'full' as const } };
const SUGGEST = spellOf('suggest-t', 'Suggestion', 2, {
  save: { ability: 'wis', half: false },
  conditions: ['charmed'],
  concentration: true,
  duration: 'Koncentráció, legfeljebb 8 óra',
});

hero(
  'Blessings of Knowledge: the two chosen skills are proficient, with the bonus doubled',
  [['Blessings of Knowledge', 'You also become proficient in your choice of two of the following skills: Arcana, History, Nature, or Religion.']],
  { ...CLERIC, level: 5, sheet: { options: { 'blessings of knowledge': 'knowledge-arcana-religion' } } },
  (w) => {
    const d = deriveStats(w.sheet, catalogOf('dnd5e-wow'));
    const of = (id: string) => d.skills.find((s) => s.id === id)!;
    // Int +3, proficiency +3 doubled
    assert.deepEqual([of('arcana').total, of('arcana').expert, of('religion').total, of('history').total], [9, true, 9, 3]);
  },
);
hero('Knowledge of the Ages: a skill for ten minutes, by Channel Divinity', [AGES], { ...CLERIC, level: 2 }, (w) => {
  startOn(w.room, w.me.id);
  failsWith(() => feature(w, 'knowledge-of-the-ages', { mode: 'cooking' }), /jártasság/);
  feature(w, 'knowledge-of-the-ages', { mode: 'stealth' });
  assert.equal(w.me.riders?.find((r) => r.skill)?.skill, 'stealth');
  assert.equal(w.me.actionUsed, true);
  assert.equal(w.me.featureUsed?.['channel-divinity'], 1);
});
hero(
  'Read Thoughts: a failed Wisdom save opens the mind, and Suggestion then lands by itself',
  [AGES, THOUGHTS],
  { ...CLERIC, level: 6, spells: [SUGGEST] },
  (w) => {
    startOn(w.room, w.me.id);
    failsWith(() => feature(w, 'thoughts-suggestion'), /gondolat/i);
    feature(w, 'read-thoughts', { targetId: w.ogre.id });
    assert.ok(
      w.ogre.riders?.some((r) => r.spell === 'Read Thoughts'),
      tail(w.room),
    );
    startOn(w.room, w.me.id);
    feature(w, 'thoughts-suggestion');
    assert.ok(w.ogre.conditions.includes('charmed'), tail(w.room));
    assert.ok(w.me.conditions.includes('concentrating'));
    assert.equal(w.me.slotsUsed?.[1] ?? 0, 0);
    assert.ok(!w.ogre.riders?.some((r) => r.spell === 'Read Thoughts'));
    assert.equal(w.me.actionUsed, true);
  },
);
hero('Read Thoughts: a creature that saved is safe until a long rest', [AGES, THOUGHTS], { ...CLERIC, level: 6 }, (w) => {
  startOn(w.room, w.me.id);
  w.ogre.foretold = 20;
  feature(w, 'read-thoughts', { targetId: w.ogre.id });
  assert.ok(!w.ogre.riders?.some((r) => r.spell === 'Read Thoughts'));
  startOn(w.room, w.me.id);
  failsWith(() => feature(w, 'read-thoughts', { targetId: w.ogre.id }), /hosszú pihenő/);
});
hero('Visions of the Past: in peace, once a rest', [['Visions of the Past', 'visions']], { ...CLERIC, level: 17 }, (w) => {
  feature(w, 'visions-of-the-past');
  assert.match(tail(w.room), /Visions of the Past/);
  failsWith(() => feature(w, 'visions-of-the-past'), /nincs több használat/);
});

// ---------- Aberrant Sorcery ----------
const PSI: Feature[] = [
  ['Font of Magic'],
  ['Psionic Spells', 'you always have the listed spells prepared.\nPsionic Spells\n3: Arms of Hadar, Lightning Touch\n5: Augury'],
  ['Psionic Sorcery', 'you can cast it by expending a spell slot as normal or by spending a number of Sorcery Points equal to the spell’s level'],
];
const SORC = { className: 'Sorcerer', cls: { spellcasting: 'cha' as const, caster: 'full' as const }, sheet: { spells: ['shock-t', 'bolt-t', 'foresee-t'] } };
hero('Psionic Sorcery: a psionic spell for its level in sorcery points', PSI, { ...SORC, level: 6 }, (w) => {
  startOn(w.room, w.me.id);
  cast(w, 'shock-t', { targetIds: [w.ogre.id], points: true });
  assert.equal(w.me.featureUsed?.sorcery, 1);
  assert.equal(w.me.slotsUsed?.[0] ?? 0, 0);
  assert.match(tail(w.room), /1 varázslópont/);
  delete w.me.actionUsed;
  w.me.featureUsed = { sorcery: 6 };
  failsWith(() => cast(w, 'shock-t', { targetIds: [w.ogre.id], points: true }), /varázslópont/);
});
hero('Psionic Sorcery: only the psionic spells', PSI.slice(0, 1), { ...SORC, level: 6 }, (w) =>
  failsWith(() => cast(w, 'shock-t', { targetIds: [w.ogre.id], points: true }), /Psionic/),
);
hero('Telepathic Speech: one creature at a time', [['Telepathic Speech', 'As a Bonus Action, choose one creature']], { ...SORC, level: 3 }, (w) => {
  startOn(w.room, w.me.id);
  feature(w, 'telepathic-speech', { targetId: w.friend.id });
  assert.equal(w.me.bonusUsed, true);
  delete w.me.bonusUsed;
  feature(w, 'telepathic-speech', { targetId: w.ogre.id });
  const on = w.me.riders!.filter((r) => r.spell === 'Telepathic Speech');
  assert.equal(on.length, 1);
  assert.match(on[0].note!, /Ogre/);
});
hero(
  'Revelation in Flesh: a point for each change; the invisible is seen within 60 feet',
  [['Font of Magic'], ['Revelation in Flesh', 'As a Bonus Action, you can spend 1 Sorcery Point or more']],
  { ...SORC, level: 14 },
  (w) => {
    startOn(w.room, w.me.id);
    feature(w, 'revelation-in-flesh', { mode: 'flight+see' });
    assert.equal(w.me.featureUsed?.sorcery, 2);
    assert.equal(w.me.bonusUsed, true);
    w.ogre.conditions = ['invisible'];
    cast(w, 'bolt-t', { targetIds: [w.ogre.id] });
    assert.doesNotMatch(tail(w.room), /hátrány/);
  },
);
hero(
  'Warping Implosion: a teleport, and whoever was near is crushed and pulled in; again for 5 points',
  [['Font of Magic'], ['Warping Implosion', 'You can unleash a space-warping anomaly.']],
  { ...SORC, level: 18 },
  (w) => {
    startOn(w.room, w.me.id);
    w.ogre.hp = w.ogre.maxHp = 200;
    place(w, w.ogre, 9, 5);
    const from = { q: w.me.q, r: w.me.r };
    // DC 8 + 6 + 3 = 17; Str 11 + 4 = 15 fails: 3d10 of 6s
    cast(w, 'hero:implosion', { aim: at(5, 18) });
    assert.equal(w.me.r, at(5, 18).r);
    assert.equal(w.ogre.hp, 200 - 18, tail(w.room));
    assert.equal(distance(w.ogre, from), 0 + (w.friend.q === from.q && w.friend.r === from.r ? 1 : 0), tail(w.room));
    assert.equal(w.me.actionUsed, true);
    startOn(w.room, w.me.id);
    cast(w, 'hero:implosion', { aim: at(8, 18) });
    assert.equal(w.me.featureUsed?.sorcery, 5);
  },
);
