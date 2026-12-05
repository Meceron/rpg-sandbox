import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findGearItem, sanitizeClassDef, sanitizeClassGear } from '@rpg/shared';
import { convertClassGear } from '../src/import/convert';

const cls = {
  startingEquipment: {
    defaultData: [
      { a: ['chain mail|phb'], b: ['leather armor|phb', 'arrows (20)|phb'] },
      { a: [{ equipmentType: 'weaponMartial' }, 'shield|phb'], b: [{ equipmentType: 'weaponMartial', quantity: 2 }] },
      { _: [{ item: "explorer's pack|phb" }, { equipmentTypes: ['instrumentMusical', 'toolArtisan'] }, { value: 1500 }] },
    ],
  },
};

describe('class starting equipment', () => {
  const gear = convertClassGear(cls);

  it('turns the 5etools table into questions with options', () => {
    assert.deepEqual(
      gear[0].map((o) => o.text),
      ['Chain Mail', 'Leather Armor, 20× Arrows'],
    );
    assert.equal(gear[1][1].items.length, 2); // two martial weapons are asked one by one
    assert.ok(gear[1][1].items[0].choices?.includes('Longsword'));
    assert.equal(gear[2][0].gp, 15);
    assert.deepEqual(
      gear[2][0].items.map((i) => i.name),
      ["Explorer's Pack", "Musical instrument / Artisan's tools"],
    );
    assert.ok(gear[2][0].items[1].choices?.includes('Lute'));
    assert.ok(gear[2][0].items[1].choices?.includes("Smith's Tools"));
  });

  it('survives the cleaning of a pack or an editor', () => {
    assert.deepEqual(sanitizeClassGear(gear), gear);
    assert.deepEqual(sanitizeClassDef({ name: 'Harcos', startingEquipment: gear }, 'x', 'S')?.startingEquipment, gear);
    assert.deepEqual(sanitizeClassGear([[{ key: 'A', items: [{}] }], 'x']), []);
  });

  it('finds the 2014 "Leather" behind "Leather Armor"', () => {
    assert.equal(findGearItem('Leather Armor', [{ name: 'Leather' }])?.name, 'Leather');
    assert.equal(findGearItem('Light Crossbow', [{ name: 'Crossbow, Light' }])?.name, 'Crossbow, Light');
  });
});
