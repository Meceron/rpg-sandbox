import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damageTypesInName, deriveStats, equipmentFromItem, featureDefense, magicTotals, optionsFor, sanitizeCharacter, wornAc } from '../src';

test('hero defense: plain resistances of the race traits (2014 and 2024 wording), none from a sentence with a condition', () => {
  const d = featureDefense([
    { name: 'Dwarven Resilience', text: 'You have advantage on saving throws against poison, and you have resistance against poison damage.' },
    { name: 'Celestial Resistance', text: 'You have Resistance to Necrotic damage and Radiant damage.' },
    { name: 'Damage Resistance', text: 'You have resistance to the damage type associated with your draconic ancestry.' },
    { name: 'Bear', text: 'While your Rage is active, you have Resistance to every damage type except Force, Necrotic, Psychic, and Radiant.' },
    { name: 'Elemental Affinity', text: 'At the same time, you can spend 1 sorcery point to gain resistance to that damage type for 1 hour.' },
    { name: 'Superior Defense', text: 'You can take a Reaction to gain resistance to fire damage until the end of the turn.' },
  ]);
  assert.deepEqual(d.resist, ['poison', 'necrotic', 'radiant']);
  assert.deepEqual(d.saveAdv, [{ source: 'Dwarven Resilience', conditions: ['poisoned'] }]);
});

test('hero defense: the saves with advantage – Gnome Cunning (against magic / 2024 always), Fey Ancestry, Brave, Danger Sense, Magic Resistance', () => {
  const d = featureDefense([
    { name: 'Gnome Cunning', text: 'You have advantage on all Intelligence, Wisdom, and Charisma saving throws against magic.' },
    { name: 'Gnomish Cunning', text: 'You have Advantage on Intelligence, Wisdom, and Charisma saving throws.' },
    { name: 'Fey Ancestry', text: "You have advantage on saving throws against being charmed, and magic can't put you to sleep." },
    { name: 'Brave', text: 'You have Advantage on saving throws you make to avoid or end the Frightened condition.' },
    { name: 'Danger Sense', text: 'You have advantage on Dexterity saving throws against effects that you can see, such as traps and spells.' },
    { name: 'Magic Resistance', text: 'You have advantage on saving throws against spells and other magical effects.' },
  ]);
  assert.deepEqual(d.saveAdv, [
    { source: 'Gnome Cunning', abilities: ['int', 'wis', 'cha'], magic: true },
    { source: 'Gnomish Cunning', abilities: ['int', 'wis', 'cha'] },
    { source: 'Fey Ancestry', conditions: ['charmed'] },
    { source: 'Brave', conditions: ['frightened'] },
    { source: 'Danger Sense', abilities: ['dex'], senses: true },
    { source: 'Magic Resistance', magic: true },
  ]);
});

test('hero defense: the Dragonborn chooses an ancestry; resistance items take the type from their name and need attunement', () => {
  const anc = optionsFor({ name: 'Draconic Ancestry', text: 'Choose the kind of dragon from the Draconic Ancestors table.' });
  assert.equal(anc.length, 10);
  const red = anc.find((o) => o.key === 'ancestry-red')!;
  assert.deepEqual(featureDefense([{ name: red.name, text: red.text }]).resist, ['fire']);
  assert.deepEqual(damageTypesInName('Ring of Resistance (Cold)'), ['cold']);
  assert.deepEqual(damageTypesInName('Tűzellenállás gyűrűje'), ['fire']);
  const item = (name: string, attuned: boolean) => ({ name, equipped: true, attuned });
  assert.deepEqual(magicTotals([item('Ring of Resistance (Cold)', true), item('Plate Armor of Resistance (Fire)', true)]).resist, ['cold', 'fire']);
  assert.deepEqual(magicTotals([item('Ring of Resistance (Cold)', false)]).resist, []);
  assert.deepEqual(magicTotals([item('Mantle of Spell Resistance', true)]).spellSaves, ['Mantle of Spell Resistance']);
});

test('magic armor: the "+1" of the name adds to the AC of an armor and a shield; a catalog "+1 Plate Armor" keeps its base AC', () => {
  const cat = { races: [], classes: [], monsters: [], items: [], spells: [] };
  const sheet = (equipment: object[]) =>
    deriveStats(
      sanitizeCharacter({ name: 'X', abilities: { dex: 14 }, equipment }, cat as never, { id: 'x', ownerId: null, rulesetId: 'x' }, () => 'e'),
      cat as never,
    );
  const chain = { name: 'Chain Mail', kind: 'armor', ac: 16, dexCap: 0, equipped: true, qty: 1 };
  assert.equal(sheet([chain]).ac, 16);
  assert.equal(sheet([{ ...chain, name: 'Chain Mail +2' }]).ac, 18);
  assert.equal(
    sheet([
      { ...chain, name: 'Chain Mail +2' },
      { name: '+1 Shield', kind: 'shield', ac: 2, equipped: true, qty: 1 },
    ]).ac,
    21,
  );
  const plate = { id: 'p1', name: '+1 Plate Armor', kind: 'armor' as const, ac: 19, dexCap: 0, bonus: '+1 AC' };
  const e = equipmentFromItem(plate, [], 'e1');
  assert.equal(e.ac, 18);
  assert.equal(wornAc(e), 19);
  // an older sheet that kept 19 for it: saved again with the catalog, the base becomes 18
  const withItem = { ...cat, items: [plate] };
  const old = sanitizeCharacter({ name: 'X', equipment: [{ ...e, ac: 19 }] }, withItem as never, { id: 'x', ownerId: null, rulesetId: 'x' }, () => 'e');
  assert.equal(old.equipment[0].ac, 18);
});
