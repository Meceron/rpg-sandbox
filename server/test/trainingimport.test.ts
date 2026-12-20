import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertTraining } from '../src/import/convert';

test('a class book’s starting proficiencies become its armor and weapon training', () => {
  assert.deepEqual(
    convertTraining({
      armor: ['light'],
      weapons: ['simple', '{@item hand crossbow|phb|hand crossbows}', '{@item rapier|phb|rapiers}'],
    }),
    { armorTraining: ['light'], weaponTraining: ['simple', 'hand crossbow', 'rapier'] },
  );
  assert.deepEqual(
    convertTraining({
      armor: ['light', 'medium', '{@item shield|phb|shields}'],
      weapons: ['simple', { proficiency: 'martial', optional: true, full: 'Martial weapons that have the Finesse or Light property' }],
    }),
    { armorTraining: ['light', 'medium', 'shield'], weaponTraining: ['simple', 'martial-finesse-light'] },
  );
  assert.equal(convertTraining({ skills: [] }), undefined);
});
