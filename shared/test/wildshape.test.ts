import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wildCost, wildEdition, wildForms, wildLimits, wildTempHp } from '../src/wildshape';

const beast = (name: string, crNum: number, speedText = '40 ft.', type = 'beast') => ({ name, type, crNum, speedText });

test('the wording tells the edition', () => {
  assert.equal(wildEdition('Known Forms. You know four Beast forms'), '2024');
  assert.equal(wildEdition('you can use your action to magically assume the shape of a beast'), '2014');
});

test('the challenge rating and the speeds grow with the level; the Circle of the Moon reaches higher', () => {
  assert.deepEqual(wildLimits('2014', 2, false), { maxCr: 0.25, swim: false, fly: false, elementals: false });
  assert.deepEqual(wildLimits('2014', 4, false), { maxCr: 0.5, swim: true, fly: false, elementals: false });
  assert.deepEqual(wildLimits('2024', 2, false), { maxCr: 0.25, swim: true, fly: false, elementals: false });
  assert.deepEqual(wildLimits('2024', 8, false), { maxCr: 1, swim: true, fly: true, elementals: false });
  assert.equal(wildLimits('2014', 2, true).maxCr, 1);
  assert.equal(wildLimits('2014', 9, true).maxCr, 3);
  assert.equal(wildLimits('2024', 3, true).maxCr, 1);
  assert.equal(wildLimits('2024', 12, true).maxCr, 4);
  assert.equal(wildLimits('2014', 10, true).elementals, true);
  assert.equal(wildLimits('2024', 10, true).elementals, false);
  assert.equal(wildTempHp(5, false), 5);
  assert.equal(wildTempHp(5, true), 15);
});

test('only beasts within the limits, once by name, the weakest first; elementals for two uses', () => {
  const low = wildLimits('2014', 2, false);
  assert.equal(wildCost(beast('Wolf', 0.25), low), 1);
  assert.equal(wildCost(beast('Brown Bear', 1), low), 0);
  assert.equal(wildCost(beast('Hawk', 0, '10 ft., fly 60 ft.'), low), 0);
  assert.equal(wildCost(beast('Frog', 0, '20 ft., swim 20 ft.'), low), 0);
  assert.equal(wildCost(beast('Goblin', 0.25, '30 ft.', 'humanoid'), low), 0);
  assert.equal(wildCost(beast('Swarm of Rats', 0.25), low), 0);
  const moon = wildLimits('2014', 10, true);
  const forms = wildForms([beast('Fire Elemental', 5, '50 ft.', 'elemental'), beast('Wolf', 0.25), beast('Brown Bear', 1), beast('wolf', 0.25)], moon);
  assert.deepEqual(
    forms.map((f) => [f.monster.name, f.cost]),
    [
      ['Wolf', 1],
      ['Brown Bear', 1],
      ['Fire Elemental', 2],
    ],
  );
});
