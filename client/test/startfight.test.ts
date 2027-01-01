import { afterEach, expect, test, vi } from 'vitest';
import type { ClientMsg, RoomView } from '@rpg/shared';
import { startFight } from '../src/Panels';

afterEach(() => vi.unstubAllGlobals());

const view = (...initiatives: (number | null)[]) =>
  ({ battle: { tokens: initiatives.map((initiative, i) => ({ id: `t${i}`, initiative })) } }) as unknown as RoomView;
function press(v: RoomView, yes: boolean) {
  const sent: ClientMsg[] = [];
  const asked = vi.fn(() => yes);
  vi.stubGlobal('confirm', asked);
  startFight(v, (m) => sent.push(m));
  return { sent, asked: asked.mock.calls.length };
}

test('with nobody in the order the DM is asked, then the server rolls and the fight starts', () => {
  expect(press(view(null, null), true)).toEqual({ sent: [{ type: 'rollInitiative' }, { type: 'startCombat' }], asked: 1 });
});

test('the DM may say no: nothing is rolled and nothing starts (the players roll their own)', () => {
  expect(press(view(null, null), false)).toEqual({ sent: [], asked: 1 });
});

test('with somebody in the order, or nobody on the map, there is no question', () => {
  for (const v of [view(12, null), view()]) expect(press(v, false)).toEqual({ sent: [{ type: 'startCombat' }], asked: 0 });
});
