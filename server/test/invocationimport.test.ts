import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedFeats, fightingStyleMax, metamagicMax, unmetPrerequisites, type Catalog } from '@rpg/shared';
import { convertInvocations, convertMetamagic, prerequisiteText } from '../src/import/convert';

const warlock = (level: number) => ({ level: { level, class: { name: 'Warlock', source: 'XPHB' } } });
const RAW = {
  optionalfeature: [
    { name: 'Pact of the Legion', source: 'WoW', featureType: ['EI'], entries: ['You learn the {@spell Find Familiar|XPHB} spell.'] },
    {
      name: 'Call of the Void',
      source: 'WoW',
      featureType: ['EI'],
      prerequisite: [{ ...warlock(5), optionalfeature: ['pact of the legion|wow'] }],
      entries: ['When you cast {@spell Find Familiar|XPHB} ...'],
    },
    {
      name: 'Agonizing Blast',
      source: 'XPHB',
      featureType: ['EI'],
      prerequisite: [{ spell: [{ entry: 'a Warlock Cantrip That Deals Damage' }], ...warlock(2) }],
      entries: [
        'Choose one ...',
        { type: 'entries', entries: [{ type: 'entries', name: 'Repeatable', entries: ['You can gain this invocation more than once.'] }] },
      ],
    },
    {
      name: 'Agonizing Blast',
      source: 'PHB',
      featureType: ['EI'],
      prerequisite: [{ spell: ['eldritch blast#c'] }],
      entries: ['When you cast eldritch blast ...'],
    },
    { name: 'Thirsting Blade', source: 'XPHB', featureType: ['EI'], prerequisite: [warlock(5)], entries: ['Extra Attack.'] },
    {
      name: 'Devouring Blade',
      source: 'XPHB',
      featureType: ['EI'],
      prerequisite: [{ ...warlock(12), optionalfeature: ['thirsting blade|xphb'] }],
      entries: ['More.'],
    },
    { name: 'Battle Shout', source: 'WoW', featureType: ['MV:B'], entries: ['A maneuver, not an invocation.'] },
  ],
};

test('the invocations of the chosen books become feats of the catalog, under its own source', () => {
  const feats = convertInvocations(RAW, ['WoW', 'XPHB'], 'WoW');
  assert.deepEqual(
    feats.map((f) => f.id),
    [
      'invocation-agonizing-blast-wow-xphb',
      'invocation-call-of-the-void-wow',
      'invocation-devouring-blade-wow-xphb',
      'invocation-pact-of-the-legion-wow',
      'invocation-thirsting-blade-wow-xphb',
    ],
  );
  assert.ok(feats.every((f) => f.source === 'WoW' && f.category === 'invocation'));
  const blast = feats.find((f) => f.name === 'Agonizing Blast')!;
  assert.equal(blast.prerequisite, 'Level 2+ Warlock, a Warlock Cantrip That Deals Damage');
  assert.match(blast.text, /Repeatable/);
  assert.equal(feats.find((f) => f.name === 'Call of the Void')!.prerequisite, 'Level 5+ Warlock, Pact of the Legion');
  assert.match(feats.find((f) => f.name === 'Pact of the Legion')!.text, /learn the Find Familiar spell/);
  // the PHB book: its own form of the prerequisite
  assert.equal(prerequisiteText(RAW.optionalfeature[3].prerequisite, new Map()), 'Eldritch Blast cantrip');
});

test('an invocation named in the prerequisite must be taken first (a Pact, or any other)', () => {
  const feats = convertInvocations(RAW, ['WoW', 'XPHB'], 'WoW');
  const catalog = { races: [], classes: [], monsters: [], items: [], spells: [], feats } as unknown as Catalog;
  const id = (name: string) => feats.find((f) => f.name === name)!;
  assert.deepEqual(unmetPrerequisites(id('Call of the Void'), { level: 5, feats: [] }, catalog, []), ['Pact of the Legion']);
  assert.deepEqual(unmetPrerequisites(id('Call of the Void'), { level: 5, feats: [id('Pact of the Legion').id] }, catalog, []), []);
  assert.deepEqual(unmetPrerequisites(id('Devouring Blade'), { level: 12, feats: [] }, catalog, []), ['Thirsting Blade']);
  assert.deepEqual(unmetPrerequisites(id('Devouring Blade'), { level: 12, feats: [id('Thirsting Blade').id] }, catalog, []), []);
});

test('Metamagic import: the MM options as feats, under the catalog own source (WoW) or each under its own book; the sheet limit 2/4/6 or 2/3/4', () => {
  const raw = {
    optionalfeature: [
      { name: 'Twinned Spell', source: 'PHB', featureType: ['MM'], entries: ['When you cast a spell that targets only one creature ...'] },
      { name: 'Twinned Spell', source: 'XPHB', featureType: ['MM'], entries: ['When you cast a spell, such as {@spell Charm Person|XPHB} ...'] },
      { name: 'Quickened Spell', source: 'XPHB', featureType: ['MM'], entries: ['... a casting time of an action ...'] },
      { name: 'Agonizing Blast', source: 'XPHB', featureType: ['EI'], entries: ['x'] },
    ],
  };
  const wow = convertMetamagic(raw, ['XPHB'], 'WoW');
  assert.deepEqual(
    wow.map((f) => [f.id, f.source, f.category]),
    [
      ['metamagic-quickened-spell-wow-xphb', 'WoW', 'metamagic'],
      ['metamagic-twinned-spell-wow-xphb', 'WoW', 'metamagic'],
    ],
  );
  assert.match(wow[1].text, /Charm Person/);
  const books = convertMetamagic(raw, ['PHB', 'XPHB']);
  assert.deepEqual(
    books.map((f) => [f.name, f.source]),
    [
      ['Quickened Spell', 'XPHB'],
      ['Twinned Spell', 'PHB'],
      ['Twinned Spell', 'XPHB'],
    ],
  );
  // the sheet: the class's Metamagic features say how many (2024: first at 2, two more each; 2014: first at 3, one more each)
  const at = (levels: number[]) => levels.map((level) => ({ level, name: 'Metamagic', text: '' }));
  const catalog = {
    classes: [
      { id: 's24', name: 'Sorcerer', features: at([2, 10, 17]) },
      { id: 's14', name: 'Sorcerer', features: at([3, 10, 17]) },
    ],
    feats: [...wow, { id: 'mm2', name: 'Careful Spell', source: 'WoW', category: 'metamagic', text: '' }],
  } as unknown as Catalog;
  const mm = (classId: string, level: number) => metamagicMax({ classId, level }, catalog);
  assert.deepEqual([mm('s24', 1), mm('s24', 2), mm('s24', 10), mm('s24', 17)], [0, 2, 4, 6]);
  assert.deepEqual([mm('s14', 2), mm('s14', 3), mm('s14', 10), mm('s14', 17)], [0, 2, 3, 4]);
  const ids = [...wow.map((f) => f.id), 'mm2'];
  const next = { classId: 's24', level: 2, raceId: 'human', feats: ids };
  assert.equal(allowedFeats(next, [], catalog, []).length, 2);
  assert.equal(allowedFeats({ ...next, level: 10 }, [], catalog, []).length, 3);
});

test('Fighting Styles (#26): as many as the class features give, one more for an Additional Fighting Style', () => {
  const style = (id: string) => ({ id, name: id, source: 'XPHB', category: 'fighting-style' as const, prerequisite: 'Fighting Style Feature', text: '' });
  const catalog = {
    races: [],
    classes: [
      {
        id: 'warrior',
        name: 'Warrior',
        source: 'WoW',
        hitDie: 10,
        saves: [],
        skillCount: 2,
        skillOptions: [],
        features: [{ level: 1, name: 'Fighting Style' }],
        subclasses: [{ id: 'champ', name: 'Champion', source: 'WoW', features: [{ level: 7, name: 'Additional Fighting Style' }] }],
      },
      { id: 'rogue', name: 'Rogue', source: 'XPHB', hitDie: 8, saves: [], skillCount: 4, skillOptions: [], features: [] },
    ],
    monsters: [],
    items: [],
    spells: [],
    feats: [style('archery'), style('defense'), style('dueling'), { id: 'tough', name: 'Tough', source: 'XPHB', category: 'general' as const, text: '' }],
  } as unknown as Catalog;
  const all = ['archery', 'defense', 'dueling', 'tough'];
  assert.equal(fightingStyleMax({ classId: 'warrior', level: 1 }, catalog), 1);
  assert.equal(fightingStyleMax({ classId: 'warrior', level: 7, subclassId: 'champ' }, catalog), 2);
  assert.deepEqual(allowedFeats({ classId: 'warrior', level: 1, raceId: '', feats: all }, [], catalog, []), ['archery', 'tough']);
  assert.deepEqual(allowedFeats({ classId: 'warrior', level: 7, subclassId: 'champ', raceId: '', feats: all }, [], catalog, []), [
    'archery',
    'defense',
    'tough',
  ]);
  assert.deepEqual(allowedFeats({ classId: 'rogue', level: 4, raceId: '', feats: all }, [], catalog, []), ['tough'], 'no Fighting Style feature: none');
  // what the sheet already held stays
  assert.deepEqual(allowedFeats({ classId: 'warrior', level: 1, raceId: '', feats: ['archery', 'defense'] }, ['archery', 'defense'], catalog, []), [
    'archery',
    'defense',
  ]);
});
