import { expect, test } from 'vitest';
import { readDice } from '@rpg/shared';
import { diceOf, thrownFor } from '../src/rules/generic/dice';

const d100 = readDice('1d100')!;

test('a d100 is a tens die and a d10; the damage gets its own dice of the same kind', () => {
  const damage = readDice('2d10+3')!;
  expect(diceOf(d100, damage)).toEqual([
    { sides: 100, qty: 1 },
    { sides: 10, qty: 3 },
  ]);
  const got = thrownFor(
    [
      { sides: 100, values: [40] },
      { sides: 10, values: [7, 2, 9] },
    ],
    d100,
    damage,
  );
  expect(got).toEqual({ roll: [47], damage: [2, 9] });
});

test('00 and 0 is a hundred, 00 and 5 is five, 30 and 0 is thirty', () => {
  const roll = (tens: number, ones: number) =>
    thrownFor(
      [
        { sides: 100, values: [tens] },
        { sides: 10, values: [ones] },
      ],
      d100,
      null,
    ).roll[0];
  expect(roll(100, 10)).toBe(100);
  expect(roll(100, 5)).toBe(5);
  expect(roll(30, 10)).toBe(30);
});
