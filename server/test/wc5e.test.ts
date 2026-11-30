import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, parseWc5eStatblock } from '../src/import/wc5e';

// Synthetic stat blocks in the format of the supplement's markdown pages (not copied from them).
const TREANT = `---
title: "Test Treant"
type: "plant"
cr: "7"
crDecimal: "7"
template: "creature"
path: "/bestiary/test-treant"
---

___
>
> ## Test Treant
>*Huge plant, neutral good*
> ___
>
> - **Armor Class** 15 (natural armor)
> - **Hit Points** 115 (11d12 + 44)
> - **Speed** 30 ft., swim 20 ft.
>___
>
>|STR|DEX|CON|INT|WIS|CHA|
>|:---:|:---:|:---:|:---:|:---:|:---:|
>|17 (+3)|8 (-1)|19 (+4)|14 (+2)|21 (+5)|12 (+1)|
>___
>
> - **Saving Throws** Wis +8
> - **Skills** History +5, Nature +8
> - **Damage Vulnerabilities** fire
> - **Damage Resistances** bludgeoning, piercing
> - **Condition Immunities** charmed, frightened
> - **Senses** darkvision 120 ft., passive Perception ##
> - **Languages** Darnassian, Druidic
> - **Challenge** 7 (2,900 XP)
> ___
>
> ***False Appearance.*** While the treant remains motion&shy;less, it is
> indistinguishable from a normal tree.
>
> ***Spellcasting.*** The treant casts druid spells.
>
> Cantrips (at will): *druidcraft, thorn whip*
> <br> 1st level (4 slots): *faerie fire, starfire*
>
> ### Actions
> ***Multiattack.*** The treant makes two slam attacks.
>
> ***Slam.*** *Melee Weapon Attack:* +6 to hit, reach 5 ft., one target. *Hit:* 13 (3d6 + 3) bludgeoning damage.
>
> ### Bonus Actions
> ***Root.*** The treant roots itself.
>
> ### Reactions
> ***Bark.*** The treant hardens.
>
> ### <br><br> Legendary Actions
> The treant can take 2 legendary actions.
>
> ***Stomp.*** The treant stomps.
>
> ### Test Treant Type
> |Type|Effect|
`;

// the other table layout: no leading pipe, a plain header
const KOBOLD = `---
title: "Test Kobold"
type: "humanoid"
cr: "1/8"
template: "creature"
---
> ## Test Kobold
> *Small humanoid (kobold), chaotic neutral*
> ___
> - **Armor Class** 12
> - **Hit Points** 5 (2d6 - 2)
> - **Speed** 30 ft.
> ___
> STR | DEX | CON | INT | WIS | CHA
>|:---:|:---:|:---:|:---:|:---:|:---:|
> 10 (+0)|14 (+2)|8 (-1)|7 (-2)|7 (-2)|8 (-1)|
> ___
> - **Skills** Perception +2
> - **Senses** passive Perception ##
> - **Languages** Low Common, Common
> - **Challenge** 1/8 (25 XP)
> ___
> ***Sunlight Sensitivity.*** Disadvantage in sunlight.
> ### Actions
> ***Pickaxe.*** *Melee Weapon Attack:* +4 to hit.
`;

test('wc5e: a stat block becomes a complete bestiary entry', () => {
  const { monster: m, warnings } = parseWc5eStatblock(TREANT, 'test-treant');
  assert.ok(m);
  assert.deepEqual([m.id, m.name, m.source, m.size, m.type, m.cr, m.crNum], ['wc5e-test-treant', 'Test Treant', 'WC5E', 'H', 'plant', '7', 7]);
  assert.deepEqual([m.ac, m.acNote, m.hp, m.hpFormula, m.speed, m.speedText], [15, 'natural armor', 115, '11d12 + 44', 30, '30 ft., swim 20 ft.']);
  assert.deepEqual(m.abilities, { str: 17, dex: 8, con: 19, int: 14, wis: 21, cha: 12 });
  assert.equal(m.initBonus, -1, 'initiative = Dex modifier');
  assert.deepEqual(m.saves, ['Wis +8']);
  assert.deepEqual([m.vulnerable, m.resist, m.conditionImmune], [['fire'], ['bludgeoning', 'piercing'], ['charmed', 'frightened']]);
  assert.deepEqual(m.senses, ['darkvision 120 ft.', 'passive Perception 15'], 'the book prints ## for the passive score: it is computed (10 + Wis modifier)');
  assert.equal(m.passive, 15);
  assert.deepEqual(m.languages, ['Darnassian', 'Druidic']);
  assert.deepEqual(
    m.traits.map((t) => t.name),
    ['False Appearance', 'Spellcasting'],
  );
  assert.equal(
    m.traits[0].text,
    'While the treant remains motionless, it is indistinguishable from a normal tree.',
    'soft hyphens and line breaks are cleaned',
  );
  assert.match(
    m.traits[1].text!,
    /Cantrips \(at will\): druidcraft, thorn whip 1st level \(4 slots\): faerie fire, starfire/,
    'continuation lines belong to the entry',
  );
  assert.deepEqual(
    m.actions.map((t) => t.name),
    ['Multiattack', 'Slam'],
  );
  assert.match(m.actions[1].text!, /^Melee Weapon Attack: \+6 to hit/);
  assert.deepEqual([m.bonus.map((t) => t.name), m.reactions.map((t) => t.name), m.legendary.map((t) => t.name)], [['Root'], ['Bark'], ['Stomp']]);
  assert.ok(
    warnings.some((w) => w.includes('Test Treant Type')),
    'a table section is skipped with a note',
  );
});

test('wc5e: the other ability table layout and a Perception skill work too', () => {
  const { monster: m } = parseWc5eStatblock(KOBOLD, 'test-kobold');
  assert.ok(m);
  assert.deepEqual([m.size, m.cr, m.crNum, m.ac, m.hp, m.hpFormula], ['S', '1/8', 0.125, 12, 5, '2d6 - 2']);
  assert.deepEqual(m.abilities, { str: 10, dex: 14, con: 8, int: 7, wis: 7, cha: 8 });
  assert.equal(m.passive, 12, 'passive Perception comes from the Perception skill bonus (10 + 2)');
  assert.deepEqual(m.senses, ['passive Perception 12']);
  assert.deepEqual(
    m.traits.map((t) => t.name),
    ['Sunlight Sensitivity'],
  );
  assert.deepEqual(
    m.actions.map((t) => t.name),
    ['Pickaxe'],
  );
});

test('wc5e: a broken page is skipped with a reason instead of making a bad entry', () => {
  const noStats = parseWc5eStatblock('---\ntitle: "Nothing"\n---\n> ## Nothing\n> just words', 'nothing');
  assert.equal(noStats.monster, null);
  assert.match(noStats.warnings[0], /Armor Class/);
  const noAbilities = parseWc5eStatblock('---\ntitle: "Half"\n---\n> - **Armor Class** 10\n> - **Hit Points** 5 (1d8)', 'half');
  assert.equal(noAbilities.monster, null);
  assert.match(noAbilities.warnings[0], /képesség/);
});

test('wc5e: cleanText strips the book layout', () => {
  assert.equal(cleanText('A *b* &amp; <br> c&nbsp;d <i>e</i> mo&shy;tion'), 'A b & c d e motion');
});
