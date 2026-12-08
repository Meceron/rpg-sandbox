import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unmetPrerequisites, type Catalog } from '@rpg/shared';
import { convertInvocations, prerequisiteText } from '../src/import/convert';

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
