import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseWeapon, classTraining, heroTraining, trainingFromText, untrainedArmor, weaponCategory, weaponTrained } from '../src/training';

test('weapon names: the base weapon and its category, a magic one and a homebrew one', () => {
  assert.equal(baseWeapon('+1 Longsword'), 'longsword');
  assert.equal(baseWeapon('Light Crossbow'), 'light crossbow');
  assert.equal(weaponCategory('Hand Crossbow'), 'martial');
  assert.equal(weaponCategory('Quarterstaff'), 'simple');
  assert.equal(weaponCategory('Frostmourne'), null);
});

test('class training by edition: a 2014 rogue has rapiers by name, a 2024 one any finesse or light martial weapon', () => {
  const r14 = classTraining({ name: 'Rogue', source: 'PHB' });
  const r24 = classTraining({ name: 'Rogue', source: 'XPHB' });
  assert.equal(weaponTrained(r14, 'Rapier', ['Finesse']), true);
  assert.equal(weaponTrained(r14, 'Scimitar', ['Finesse', 'Light']), false);
  assert.equal(weaponTrained(r24, 'Scimitar', ['Finesse', 'Light']), true);
  assert.equal(weaponTrained(r24, 'Longsword', ['Versatile']), false);
  // the built-in Hungarian names, an imported class's own lists, and a class the tables lack (trained with everything)
  assert.deepEqual(classTraining({ name: 'Varázsló', source: 'builtin' })?.armor, []);
  assert.deepEqual(classTraining({ name: 'X', source: 'XPHB', armorTraining: ['light', 'shield'], weaponTraining: ['simple'] }), {
    armor: ['light', 'shield'],
    weapons: ['simple'],
  });
  assert.equal(classTraining({ name: 'Death Knight', source: 'wow' }), null);
  assert.equal(weaponTrained(null, 'Greatsword'), true);
});

test('granted training: a race trait, a subclass feature, a feat; a prerequisite grants nothing', () => {
  assert.deepEqual(trainingFromText('You have proficiency with the battleaxe, handaxe, light hammer, and warhammer.').weapons, [
    'handaxe',
    'light hammer',
    'battleaxe',
    'warhammer',
  ]);
  assert.deepEqual(trainingFromText('You gain training with Medium armor and Shields.').armor, ['medium', 'shield']);
  assert.deepEqual(trainingFromText('Prerequisite: Proficiency with medium armor\nYou gain proficiency with heavy armor.').armor, ['heavy']);
  const wizard = heroTraining({ name: 'Wizard', source: 'PHB' }, ['You have proficiency with light and medium armor.']);
  assert.deepEqual(wizard?.armor, ['light', 'medium']);
  const plate = { name: 'Plate', kind: 'armor', dexCap: 0, equipped: true };
  const shield = { name: 'Shield', kind: 'shield', dexCap: null, equipped: true };
  assert.equal(untrainedArmor(wizard!, [shield, { ...plate, equipped: false }]), 'Shield');
  assert.equal(untrainedArmor(heroTraining({ name: 'Fighter', source: 'PHB' }, []), [plate, shield]), undefined);
});
