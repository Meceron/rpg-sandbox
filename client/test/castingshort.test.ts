import { describe, expect, it } from 'vitest';
import { castingShort } from '../src/Spells';

describe('castingShort', () => {
  it('keeps the casting time, drops the trigger of a reaction', () => {
    expect(castingShort('1 reakció, which you take when you make a D20 Test with Advantage or Disadvantage')).toBe('1 reakció');
    expect(castingShort('1 akció')).toBe('1 akció');
    expect(castingShort('1 bonus action or 1 minute of something long')).toBe('1 bonus action or 1 min…');
  });
});
