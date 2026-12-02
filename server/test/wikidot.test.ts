import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  costCp,
  decode,
  pageContent,
  pageTitle,
  parseBackground,
  parseEquipment,
  parseFeat,
  parseFeatCategories,
  parseInvocations,
  parseMagicItem,
  parseSpell,
  sourceCode,
  textOf,
  weightLb,
} from '../src/import/wikidot';

/** A wiki page: the title and the content div, with a nested div (the table of contents) and the page furniture after it. */
const page = (title: string, content: string): string =>
  `<html><head><title>${title}</title></head><body><div id="page-content">\n<div id="toc"><div class="title">Contents</div></div>\n${content}\n</div><div class="footer">ad</div></body></html>`;

const FIREBALL_2014 = page(
  'Fireball - DND 5th Edition',
  `<p>Source: Player's Handbook</p>
<p><em>3rd-level evocation</em></p>
<p><strong>Casting Time:</strong> 1 action<br />
<strong>Range:</strong> 150 feet<br />
<strong>Components:</strong> V, S, M (a tiny ball of bat guano and sulfur)<br />
<strong>Duration:</strong> Instantaneous</p>
<p>Each creature in a 20-foot radius must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.</p>
<p><strong><em>At Higher Levels.</em></strong> When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.</p>
<p><strong><em>Spell Lists.</em></strong> <a href="/spells:sorcerer">Sorcerer</a>, <a href="/spells:wizard">Wizard</a></p>`,
);

const FIRE_BOLT_2024 = page(
  'Fire Bolt - D&amp;D 5e (2024)',
  `<p>Source: Player's Handbook</p>
<p><em>Evocation Cantrip (Artificer, Sorcerer, Wizard)</em></p>
<p><strong>Casting Time:</strong> Action<br />
<strong>Range:</strong> 120 feet<br />
<strong>Components:</strong> V, S<br />
<strong>Duration:</strong> Instantaneous</p>
<p>You hurl a mote of fire at a creature or an object within range. Make a ranged spell attack against the target. On a hit, the target takes 1d10 Fire damage.</p>
<p><strong>Cantrip Upgrade.</strong> The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).</p>`,
);

// some pages have the header and the fields in one paragraph, and a bracketed note in the class list
const MERGED_2024 = page(
  'Chains of Ice - D&amp;D 5e (2024)',
  `<p>Source: World of Warcraft</p>
<p><em>Level 1 Evocation (Paladin [Death Knight])</em><br />
<strong>Casting Time:</strong> Action<br />
<strong>Range:</strong> 30 feet<br />
<strong>Components:</strong> V<br />
<strong>Duration:</strong> Concentration, up to 1 minute</p>
<p>The target makes a Wisdom saving throw. On a failed save, the target takes 2d6 Cold damage and has the Restrained condition. Creatures can't be Charmed by this spell.</p>`,
);

test('decode / textOf / pageContent / pageTitle: entities, line breaks, the nested content div, the title without the site name', () => {
  assert.equal(decode('Tom &amp; Jerry&#160;&rsquo;s &#x41;'), 'Tom & Jerry\u00a0’s A');
  assert.equal(textOf('<p>a <b>b</b><br />c&nbsp;&nbsp;d</p>'), 'a b\nc d');
  const content = pageContent(FIREBALL_2014)!;
  assert.ok(content.includes('3rd-level evocation') && !content.includes('ad</div>') && !content.includes('class="footer"'));
  assert.equal(pageTitle(FIREBALL_2014), 'Fireball');
  assert.equal(pageTitle(FIRE_BOLT_2024), 'Fire Bolt');
  assert.equal(pageContent('<html>no content</html>'), null);
});

test('sourceCode: the known books by edition, the first of several, initials for a book it does not know, a code for a page with no source', () => {
  assert.equal(sourceCode("Source: Player's Handbook", '2014'), 'PHB');
  assert.equal(sourceCode("Source: Player's Handbook", '2024'), 'XPHB');
  assert.equal(sourceCode("Dungeon Master's Guide", '2014'), 'DMG');
  assert.equal(sourceCode("Dungeon Master's Guide", '2024'), 'XDMG');
  assert.equal(sourceCode("Xanathar's Guide to Everything/Elemental Evil Player's Companion", '2014'), 'XGE');
  assert.equal(sourceCode('World of Warcraft', '2024'), 'WoW');
  assert.equal(sourceCode('Source: Forgotten Realms - Heroes of Faerun', '2024'), 'FRHF');
  assert.equal(sourceCode(null, '2014'), 'HB14');
  assert.equal(sourceCode('', '2024'), 'HB24');
});

test('parseSpell, 2014 page: the fields, the save, the damage, the higher-level dice, the area with no shape word, the class list', () => {
  const s = parseSpell(FIREBALL_2014, '2014').entry!;
  assert.deepEqual([s.id, s.name, s.source, s.level, s.school], ['fireball-phb', 'Fireball', 'PHB', 3, 'V']);
  assert.deepEqual([s.castingTime, s.range, s.duration, s.concentration, s.ritual], ['action', '150 láb', 'Azonnali', false, false]);
  assert.match(s.components, /^V, S, M \(a tiny ball of bat guano/);
  assert.deepEqual(s.save, { ability: 'dex', half: true });
  assert.deepEqual(s.damage, [{ dice: '8d6', flat: 0, type: 'fire' }]);
  assert.equal(s.higherDice, '1d6');
  assert.deepEqual(s.area, { shape: 'sphere', size: 20, origin: 'point' });
  assert.deepEqual(s.classes, ['Sorcerer', 'Wizard']);
  assert.ok(!s.text.includes('Spell Lists') && !s.text.includes('At Higher Levels'));
});

test('parseSpell, 2024 cantrip: the attack, the damage, the dice that grow with the character level, the class list of the header', () => {
  const s = parseSpell(FIRE_BOLT_2024, '2024').entry!;
  assert.deepEqual([s.id, s.source, s.level, s.attack], ['fire-bolt-xphb', 'XPHB', 0, 'ranged']);
  assert.deepEqual(s.damage, [{ dice: '1d10', flat: 0, type: 'fire' }]);
  assert.deepEqual(s.cantripDice, { 1: '1d10', 5: '2d10', 11: '3d10', 17: '4d10' });
  assert.deepEqual(s.classes, ['Artificer', 'Sorcerer', 'Wizard']);
});

test('parseSpell: the header and the fields in one paragraph; the conditions only where a failed save gives them', () => {
  const s = parseSpell(MERGED_2024, '2024').entry!;
  assert.deepEqual([s.source, s.level, s.concentration, s.classes], ['WoW', 1, true, ['Paladin']]);
  assert.deepEqual(s.save, { ability: 'wis', half: false });
  assert.deepEqual(s.conditions, ['restrained'], '"can\'t be Charmed" is no condition it inflicts');
  assert.equal(s.conditionRounds, 10);
});

test('parseSpell: a page that is no spell (a list, a school) is no entry, and nothing throws', () => {
  assert.equal(parseSpell(page('Spells - D&amp;D 5e (2024)', '<p>All spells</p><ul><li>Fireball</li></ul>'), '2024').entry, null);
  assert.equal(parseSpell('<html></html>', '2014').entry, null);
});

test('parseMagicItem: type, rarity and attunement of both header styles; a +N weapon has its bonus; a page that is no item is skipped', () => {
  const ring = parseMagicItem(
    page(
      'Ring of Protection - DND 5th Edition',
      `<p>Source: Dungeon Master's Guide</p><p><em>Ring, rare (requires attunement)</em></p><p>You gain a +1 bonus to AC and saving throws.</p>`,
    ),
    '2014',
  ).entry!;
  assert.deepEqual([ring.id, ring.category, ring.rarity, ring.attune, ring.source], ['ring-of-protection-dmg', 'ring', 'rare', '', 'DMG']);
  assert.equal(ring.kind, 'item', 'a magic item is no base armor: it never changes the AC by itself');
  assert.match(ring.text, /\+1 bonus to AC/);

  const sword = parseMagicItem(
    page(
      'Vicious Sword +1 - D&amp;D 5e (2024)',
      `<p>Source: Dungeon Master's Guide</p><p><em>Weapon (Any Sword), Very Rare (Requires Attunement by a Cleric)</em></p><p>text</p>`,
    ),
    '2024',
  ).entry!;
  assert.deepEqual([sword.category, sword.rarity, sword.attune, sword.bonus, sword.source], ['weapon', 'very rare', 'a Cleric', '+1 fegyver', 'XDMG']);

  const odd = parseMagicItem(page('Mystery - D&amp;D 5e (2024)', `<p>Source: Dungeon Master's Guide</p><p><em>Wondrous Item</em></p><p>x</p>`), '2024').entry!;
  assert.equal(odd.rarity, 'varies', 'an unknown rarity is never "" (that would make it a mundane item a player may pick)');
  assert.equal(parseMagicItem(page('All Magic Items', '<p>Source: x</p><p>A long list of items follows.</p>'), '2024').entry, null);
});

test('costCp / weightLb: coins and pounds, "—" and "-" are nothing', () => {
  assert.deepEqual(
    [costCp('15 gp'), costCp('1 SP'), costCp('2,500 GP'), costCp('5 cp'), costCp('—'), costCp('Varies')],
    [1500, 10, 250000, 5, undefined, undefined],
  );
  assert.deepEqual([weightLb('3 lb.'), weightLb('1/2 lb.'), weightLb('2\u00a0lb.'), weightLb('-'), weightLb('1 1/2 lb.')], [3, 0.5, 2, undefined, 1.5]);
});

const TABLE = (rows: string[][]): string => `<table>${rows.map((r) => `<tr>${r.join('')}</tr>`).join('')}</table>`;
const TH = (...c: string[]): string[] => c.map((x) => `<th>${x}</th>`);
const TD = (...c: string[]): string[] => c.map((x) => `<td>${x}</td>`);

test("parseEquipment, weapons: damage, properties, mastery, price; only the Simple / Martial / Ammunition tables (not the setting books' weapons)", () => {
  const html = page(
    'Weapons - DND 5th Edition',
    `<h1>Simple Weapons</h1>${TABLE([[`<th colspan="6">Simple Melee Weapons</th>`], TH('Name', 'Cost', 'Damage', 'Weight', 'Properties'), TD('Dagger*', '2 gp', '1d4 Piercing', '1&#160;lb.', 'Finesse, light, thrown (20/60)'), TD('Club', '1 sp', '1d4 bludgeoning', '2&#160;lb.', 'Light')])}
<h1>Setting Specific Weapons</h1>${TABLE([TH('Name', 'Cost', 'Damage', 'Weight', 'Properties'), TD('Elven Thinblade', '100 gp', '1d6 piercing', '2&#160;lb.', 'Finesse')])}`,
  );
  const { items } = parseEquipment(html, '2014', 'weapons');
  assert.deepEqual(
    items.map((i) => i.name),
    ['Dagger', 'Club'],
  );
  const dagger = items[0];
  assert.deepEqual(
    [dagger.id, dagger.source, dagger.category, dagger.damage, dagger.valueCp, dagger.weight],
    ['dagger-phb', 'PHB', 'weapon', '1d4 piercing', 200, 1],
  );
  assert.deepEqual(dagger.properties, ['Finesse', 'Light', 'Thrown (20/60)']);
});

test('parseEquipment, armor: base AC, the Dex cap by weight class, the Strength need, the shield as a bonus', () => {
  const html = page(
    'Armor - D&amp;D 5e (2024)',
    TABLE([
      TH('Armor', 'Armor Class (AC)', 'Strength', 'Stealth', 'Weight', 'Cost'),
      TD('Leather Armor', '11 + Dex modifier', '-', '-', '10&#160;lb.', '10 GP'),
      TD('Half Plate Armor', '15 + Dex modifier (max 2)', '-', 'Disadvantage', '40&#160;lb.', '750 GP'),
      TD('Chain Mail', '16', 'Str 13', 'Disadvantage', '55&#160;lb.', '75 GP'),
      TD('Shield', '+2', '-', '-', '6&#160;lb.', '10 GP'),
    ]),
  );
  const by = Object.fromEntries(parseEquipment(html, '2024', 'armor').items.map((i) => [i.name, i]));
  assert.deepEqual([by['Leather Armor'].ac, by['Leather Armor'].dexCap, by['Leather Armor'].kind], [11, null, 'armor']);
  assert.deepEqual([by['Half Plate Armor'].ac, by['Half Plate Armor'].dexCap], [15, 2]);
  assert.deepEqual([by['Chain Mail'].ac, by['Chain Mail'].dexCap, by['Chain Mail'].strength, by['Chain Mail'].source], [16, 0, 13, 'XPHB']);
  assert.deepEqual([by['Shield'].kind, by['Shield'].ac, by['Shield'].category], ['shield', 2, 'shield']);
});

test('parseEquipment, gear: the first column is the name; a description sits in the name cell or in its own column', () => {
  const html = page(
    'Adventuring Gear - DND 5th Edition',
    `<h1>Common Items</h1>${TABLE([TH('Common Item', 'Cost', 'Weight'), TD('Backpack', '2 gp', '5&#160;lb.'), TD('Acid (vial)\n\n* As an action, you can splash it.', '25 gp', '1&#160;lb.')])}`,
  );
  const items = parseEquipment(html, '2014', 'gear').items;
  assert.deepEqual(
    items.map((i) => [i.name, i.category, i.valueCp, i.weight, i.text]),
    [
      ['Backpack', 'gear', 200, 5, ''],
      ['Acid (vial)', 'gear', 2500, 1, 'As an action, you can splash it.'],
    ],
  );
});

test("buildLexiconPackFrom: the entries of one book become a lexicon zip that the installer reads back, with the pack's own source code", async () => {
  const { buildLexiconPackFrom } = await import('../src/pack-build');
  const spell = parseSpell(FIREBALL_2014, '2014').entry!;
  const item = parseMagicItem(
    page('Ring of Protection - DND 5th Edition', `<p>Source: Dungeon Master's Guide</p><p><em>Ring, rare (requires attunement)</em></p><p>+1 AC.</p>`),
    '2014',
  ).entry!;
  const pack = buildLexiconPackFrom(
    '/nonexistent',
    { races: [], classes: [], monsters: [], items: [item], spells: [spell] },
    { id: 'dnd5e-2014-test', name: 'Teszt', description: 'x', source: 'TST14', rules: ['dnd5e'] },
  );
  assert.equal(pack.file, 'dnd5e-2014-test.zip');
  assert.deepEqual([pack.counts.spells, pack.counts.items, pack.counts.races], [1, 1, 0]);
});

test('parseBackground / parseFeat: the labelled lines of a background, the prerequisite of a feat; a page with no source is neither', () => {
  const bg = parseBackground(
    page(
      'Acolyte - D&amp;D 5e (2024)',
      `<p>Source: Player's Handbook</p><p>Temple life.</p><p><strong>Ability Scores:</strong> Intelligence, Wisdom, Charisma<br />
<strong>Feat:</strong> Magic Initiate (Cleric)<br /><strong>Skill Proficiencies:</strong> Insight and Religion<br /><strong>Tool Proficiency:</strong> Calligrapher's Supplies</p>`,
    ),
    '2024',
  ).entry!;
  assert.deepEqual(
    [bg.id, bg.source, bg.abilities, bg.skills, bg.feat],
    ['acolyte-xphb', 'XPHB', ['int', 'wis', 'cha'], ['insight', 'religion'], 'Magic Initiate (Cleric)'],
  );
  const old = parseBackground(
    page(
      'Guide - DND 5th Edition',
      `<p>Source: Player's Handbook</p><p><strong>Skill Proficiencies:</strong> Sleight of Hand, plus one of Arcana or History<br />Tool Proficiencies: None</p>`,
    ),
    '2014',
  ).entry!;
  assert.deepEqual([old.skills, old.abilities, old.tool], [['sleight-of-hand'], [], undefined], 'a free choice stays in the text only');
  const feat = parseFeat(
    page('Actor - D&amp;D 5e (2024)', `<p>Source: Player's Handbook</p><p>Prerequisite: Level 4+, Charisma 13+</p><p>You act.</p>`),
    '2024',
  ).entry!;
  assert.deepEqual([feat.id, feat.prerequisite], ['actor-xphb', 'Level 4+, Charisma 13+']);
  assert.equal(parseFeat(page('All Feats', '<p>A list.</p>'), '2024').entry, null);
});

test('parseFeatCategories / parseInvocations: the headings of the feat list; a heading, source and prerequisite per invocation', () => {
  const list = page(
    'Feats',
    '<h1><span>Origin Feats</span></h1><table><tr><td><a href="/feat:alert">Alert</a></td></tr></table><h1><span>General Feats</span></h1><a href="/feat:actor">Actor</a>',
  );
  assert.deepEqual(
    [...parseFeatCategories(list)],
    [
      ['alert', 'origin'],
      ['actor', 'general'],
    ],
  );
  const inv = parseInvocations(
    page(
      'Invocations',
      `<h3 id="toc0"><span>Agonizing Blast</span></h3><p>Source: Player's Handbook<br /><em>Prerequisite: Level 2+ Warlock</em></p><p>Add your Charisma.</p><h3 id="toc1"><span>Call of the Void</span></h3><p>Souce: World of Warcraft</p><p>Void.</p>`,
    ),
    '2024',
  );
  assert.deepEqual(
    inv.map((i) => [i.id, i.category, i.prerequisite, i.text]),
    [
      ['invocation-agonizing-blast-xphb', 'invocation', 'Level 2+ Warlock', 'Add your Charisma.'],
      ['invocation-call-of-the-void-wow', 'invocation', undefined, 'Void.'],
    ],
  );
});
