import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monsterHitEffect } from '../src/monsterAbility';

test('a monster hit: a grapple that restrains, a save with damage and a condition, a condition with no save for the small', () => {
  assert.deepEqual(
    monsterHitEffect(
      'Melee Weapon Attack: +6 to hit, reach 10 ft., one creature. Hit: 13 (2d8 + 4) bludgeoning damage, and the target is grappled (escape DC 16). Until this grapple ends, the creature is restrained, and the snake can’t constrict another target.',
    ),
    { grapple: { escape: 16, restrained: true }, conditions: [] },
  );
  const spider = monsterHitEffect(
    'Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one.',
  );
  assert.deepEqual(
    [spider?.save?.dc, spider?.save?.ability, spider?.save?.half, spider?.save?.damage],
    [11, 'con', true, [{ dice: '2d8', flat: 0, type: 'poison' }]],
  );
  const wolf = monsterHitEffect(
    'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage. If the target is a Medium or smaller creature, it has the Prone condition.',
  );
  assert.deepEqual(wolf, { conditions: ['prone'], maxSize: 'M' });
  assert.equal(monsterHitEffect('Melee Weapon Attack: +6 to hit, reach 5 ft. Hit: 13 (2d8 + 4) bludgeoning damage.'), null);
});
