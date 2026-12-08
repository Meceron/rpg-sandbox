import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monsterAttacks } from '@rpg/shared';
import { dd2024Slugs, dndrollSlugs, parseDd2024Monster, parseDndrollCreature, sizeAndType, sourceBookName, splitList } from '../src/import/bestiary';

// Synthetic pages in the layout of the two sites (made up creatures, not copied from them).

const WIKI = (body: string, title = 'Test Gloomhound') =>
  `<html><head><title>${title} - DnD content</title></head><body><div id="main-content"><div id="page-content">${body}</div><div id="page-info">x</div></div></body></html>`;

const ABILITY_TABLE = `<table class="wiki-content-table">
<tr><th>Ability</th><th>Score</th><th>Bonus</th></tr>
<tr><td>Strength</td><td>16</td><td>+3</td></tr><tr><td>Dexterity</td><td>14</td><td>+2</td></tr>
<tr><td>Constitution</td><td>15</td><td>+2</td></tr><tr><td>Intelligence</td><td>3</td><td>-4</td></tr>
<tr><td>Wisdom</td><td>12</td><td>+1</td></tr><tr><td>Charisma</td><td>6</td><td>-2</td></tr></table>`;

const GLOOMHOUND = WIKI(`
<img src="x.jpeg" class="image" /><br />
Large monstrosity, neutral evil<br />
<strong>Armor Class</strong> 14 (natural armor)<br />
<strong>Hit Points</strong> 45 (6d10 + 12)<br />
<strong>Speed</strong> 40 ft., climb 20 ft.
${ABILITY_TABLE}
<p><strong>Saving Throws</strong> Dex +4, Wis +3<br />
<strong>Skills</strong> Perception +5, Stealth +4<br />
<strong>Damage Resistances</strong> Cold; Bludgeoning, Piercing, and Slashing from Nonmagical Attacks<br />
<strong>Condition Immunities</strong> Frightened<br />
<strong>Senses</strong> Darkvision 60 ft., Passive Perception 15<br />
<strong>Languages</strong> &#8212;<br />
<strong>Challenge</strong> 3 (700 XP)</p>
<p><em><strong>Shadow Step.</strong></em> In dim light the hound can teleport 30 feet.</p>
<p><em><strong>Spellcasting.</strong></em> The hound casts:</p>
<p>At will: <a href="/spells:darkness">Darkness</a><br />
1/day: Fear</p>
<h3 id="toc0"><span>Actions</span></h3>
<p><em><strong>Multiattack.</strong></em> The hound makes two bite attacks.</p>
<p><em><strong>Bite.</strong></em> Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) piercing damage plus 3 (1d6) cold damage.</p>
<h3 id="toc1"><span>Legendary Actions</span></h3>
<p>The hound can take 2 legendary actions.</p>
<p><em><strong>Howl.</strong></em> Each creature within 30 feet is frightened.</p>
<h3 id="toc2"><span>Description</span></h3>
<p><em><strong>Lore.</strong></em> Not part of the stat block.</p>
<p><em>Source: Monster Manual</em></p>`);

test('dndroll: a 2014 creature page -> a bestiary entry under the code of its book', () => {
  const books: string[] = [];
  const r = parseDndrollCreature(GLOOMHOUND, 'gloomhound', (b) => (books.push(b), b === 'Monster Manual' ? 'MM' : 'X'));
  const m = r.monster!;
  assert.equal(r.warning, undefined);
  assert.deepEqual(books, ['Monster Manual']);
  assert.deepEqual([m.id, m.name, m.source, m.size, m.type, m.cr, m.crNum], ['dndroll-gloomhound', 'Test Gloomhound', 'MM', 'L', 'monstrosity', '3', 3]);
  assert.deepEqual([m.ac, m.acNote, m.hp, m.hpFormula, m.speed, m.speedText], [14, 'natural armor', 45, '6d10 + 12', 40, '40 ft., climb 20 ft.']);
  assert.deepEqual(m.abilities, { str: 16, dex: 14, con: 15, int: 3, wis: 12, cha: 6 });
  assert.deepEqual(m.saves, ['Dex +4', 'Wis +3']);
  assert.deepEqual(m.resist, ['cold', 'bludgeoning, piercing, and slashing from nonmagical attacks']);
  assert.deepEqual(m.conditionImmune, ['frightened']);
  assert.deepEqual([m.senses, m.passive, m.languages], [['Darkvision 60 ft'], 15, []]);
  assert.deepEqual(
    m.traits.map((t) => t.name),
    ['Shadow Step', 'Spellcasting'],
  );
  assert.equal(m.traits[1].text, 'The hound casts:\nAt will: Darkness\n1/day: Fear', 'a paragraph without a name continues the entry before it');
  assert.deepEqual(
    m.actions.map((t) => t.name),
    ['Multiattack', 'Bite'],
  );
  assert.deepEqual(
    m.legendary.map((t) => t.name),
    ['Legendary Actions', 'Howl'],
    'the opening paragraph of the legendary actions is kept',
  );
  const [bite] = monsterAttacks(m.actions);
  assert.deepEqual([bite.name, bite.bonus, bite.damage.length], ['Bite', 5, 2]);
});

test('dndroll: a slip in the ability table (Constitution twice, no Charisma) is read in row order', () => {
  const slip = GLOOMHOUND.replace('<td>Charisma</td><td>6</td>', '<td>Constitution</td><td>6</td>');
  assert.deepEqual(parseDndrollCreature(slip, 'g', () => 'MM').monster!.abilities, { str: 16, dex: 14, con: 15, int: 3, wis: 12, cha: 6 });
});

test('dndroll: the typing slips of the wiki ("1 d6", "+ 12 to hit") do not hide an attack', () => {
  const slip = GLOOMHOUND.replace('+5 to hit', '+ 5 to hit').replace('(1d10 + 3)', '(1 d10 + 3)');
  const [bite] = monsterAttacks(parseDndrollCreature(slip, 'g', () => 'MM').monster!.actions);
  assert.deepEqual([bite.bonus, bite.damage[0].dice], [5, '1d10']);
});

test('dndroll: not a stat block, a missing source line', () => {
  assert.equal(parseDndrollCreature(WIKI('<p>Just a list of creatures.</p>'), 'x', () => 'X').monster, null);
  const noSource = parseDndrollCreature(GLOOMHOUND.replace('<p><em>Source: Monster Manual</em></p>', ''), 'g', (b) => (b ? 'MM' : 'HB14'));
  assert.equal(noSource.monster!.source, 'HB14');
  assert.match(noSource.warning!, /Source/);
});

const DD = (fields: string, sections: string) =>
  `<html><body><div id="root"><main><nav>…</nav><article><h1>Test Ember Drake</h1><p>Test Ember Drake: Large Dragon, CR 4.</p><ul>${fields}</ul>${sections}</article></main></div></body></html>`;

const DRAKE = DD(
  `<li><strong>Type:</strong> Dragon</li><li><strong>Size:</strong> Large</li><li><strong>Challenge Rating:</strong> 4</li>
<li><strong>Armor Class:</strong> 16</li><li><strong>Hit Points:</strong> 60 (8d10 + 16)</li><li><strong>Speed:</strong> 30 ft, fly 60 ft</li>
<li><strong>Ability Scores:</strong> STR 18 (+4), DEX 12 (+1), CON 15 (+2), INT 8 (-1), WIS 11 (+0), CHA 10 (+0)</li>
<li><strong>Skills:</strong> Perception +2</li><li><strong>Immunities:</strong> Fire, Poison, Charmed, Poisoned</li>
<li><strong>Senses:</strong> Darkvision 60 ft; Passive Perception 12</li><li><strong>Languages:</strong> None</li>`,
  `<section><h2>Actions</h2><ul><li><strong>Claw</strong>: Melee <a href="/rules/attack-roll">Attack Roll</a>: +6, reach 5 ft. Hit: 9 (2d4 + 4) Slashing damage.</li>
<li><strong>Spellcasting</strong>: The drake casts:<ul><li>At Will: <a href="/spells/light">Light</a></li><li>1/Day: Fireball</li></ul></li></ul></section>
<section><h2>Legendary Actions</h2><ul><li><strong></strong>: Legendary Action Uses: 2.</li><li><strong>Tail</strong>: The drake swipes.</li></ul></section>
<section><h2>Lair</h2><ul><li><strong>Heat</strong>: Not part of the stat block.</li></ul></section>`,
);

test('dd2024: an SRD 5.2.1 monster page -> a bestiary entry of the SRD52 book', () => {
  const m = parseDd2024Monster(DRAKE, 'test-ember-drake').monster!;
  assert.deepEqual([m.id, m.name, m.source, m.size, m.type, m.cr], ['srd52-test-ember-drake', 'Test Ember Drake', 'SRD52', 'L', 'dragon', '4']);
  assert.deepEqual([m.ac, m.hp, m.hpFormula, m.speed], [16, 60, '8d10 + 16', 30]);
  assert.deepEqual(m.abilities, { str: 18, dex: 12, con: 15, int: 8, wis: 11, cha: 10 });
  assert.deepEqual(
    [m.immune, m.conditionImmune],
    [
      ['fire', 'poison'],
      ['charmed', 'poisoned'],
    ],
    'one 2024 "Immunities" line, split',
  );
  assert.deepEqual([m.senses, m.passive, m.languages], [['Darkvision 60 ft'], 12, []]);
  assert.deepEqual(
    m.actions.map((a) => [a.name, a.text]),
    [
      ['Claw', 'Melee Attack Roll: +6, reach 5 ft. Hit: 9 (2d4 + 4) Slashing damage.'],
      ['Spellcasting', 'The drake casts:\nAt Will: Light\n1/Day: Fireball'],
    ],
  );
  assert.deepEqual(
    m.legendary.map((a) => a.name),
    ['Legendary Actions', 'Tail'],
  );
  assert.equal(monsterAttacks(m.actions)[0].bonus, 6, 'the 2024 attack is clickable');
  const minus = parseDd2024Monster(DRAKE.replace('9 (2d4 + 4)', '1 (1d4 − 1)'), 'x').monster!;
  assert.deepEqual(monsterAttacks(minus.actions)[0].damage, [{ dice: '1d4', flat: -1, type: 'Slashing' }], 'the typographic minus');
  assert.equal(parseDd2024Monster('<html></html>', 'x').monster, null);
});

test('helpers: lists, kind line, book name, link lists', () => {
  assert.deepEqual(splitList('Common, Elvish (and one other, any); —'), ['Common', 'Elvish (and one other, any)']);
  assert.deepEqual(sizeAndType('Medium swarm of Tiny beasts, unaligned'), { size: 'M', type: 'beast' });
  assert.deepEqual(sizeAndType('Small or Medium humanoid (any race), any alignment'), { size: 'S', type: 'humanoid' });
  assert.equal(sourceBookName("Source: Volo's Guide to Monsters, page 207"), "Volo's Guide to Monsters");
  assert.deepEqual(
    dd2024Slugs('<a href="/monsters/goblin">x</a><a href="/monsters/type/beast">t</a><a href="/monsters/cr/2">c</a><a href="/monsters/goblin">x</a>'),
    ['goblin'],
  );
  assert.deepEqual(dndrollSlugs(WIKI('<a href="/creatures:ape">Ape</a><a href="/creatures:beasts">B</a>'), ['beasts']), ['ape']);
});
