import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_CATALOG, deriveStats, sanitizeCharacter, sanitizeClassDef } from '../src';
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

test('the 2024 Divine Order: none chosen keeps heavy armor trained; a Thaumaturge is not, and adds Wisdom to Arcana; a pack keeps the lists', () => {
  const catalog = {
    ...BUILTIN_CATALOG,
    classes: [
      {
        id: 'cl',
        name: 'Cleric',
        source: 'XPHB',
        hitDie: 8,
        saves: ['wis'],
        skillCount: 2,
        skillOptions: [],
        spellcasting: 'wis' as const,
        features: [{ level: 1, name: 'Divine Order', text: 'Protector or Thaumaturge' }],
      },
    ],
  };
  const make = (order?: string) =>
    sanitizeCharacter(
      {
        classId: 'cl',
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
        equipment: [{ name: 'Plate', kind: 'armor', ac: 18, dexCap: 0, equipped: true }],
        ...(order ? { order } : {}),
      },
      catalog as never,
      { id: 'c', ownerId: 'p', rulesetId: 'x' },
      () => 'g',
    );
  assert.equal(deriveStats(make(), catalog as never).untrainedArmor, undefined);
  assert.equal(deriveStats(make('protector'), catalog as never).untrainedArmor, undefined);
  const thaum = deriveStats(make('thaumaturge'), catalog as never);
  assert.equal(thaum.untrainedArmor, 'Plate');
  assert.equal(thaum.skills.find((s) => s.id === 'arcana')?.total, 2);
  assert.equal(make('warden').order, 'warden', 'kept by the sanitizer (it fits no feature here, so it does nothing)');
  assert.equal(make('nonsense').order, undefined);
  assert.deepEqual(sanitizeClassDef({ name: 'X', armorTraining: ['Light', 'shield'], weaponTraining: [] }, 'x', 'S')?.armorTraining, ['light', 'shield']);
});
