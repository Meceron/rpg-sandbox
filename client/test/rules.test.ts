import { beforeAll, expect, test } from 'vitest';
import { registerModules, type Module } from '@rpg/shared';
import { registerRulesUi, rulesUiFor } from '../src/rules';

beforeAll(() => {
  const mods: Module[] = [
    { kind: 'rules', id: 'sys-a', name: 'A', description: '', engine: 'engine-a', hexFeet: 5, initiativeDie: 20, conditions: [] },
    { kind: 'rules', id: 'sys-b', name: 'B', description: '', engine: 'engine-b', hexFeet: 5, initiativeDie: 6, conditions: [] },
    { kind: 'preset', id: 'preset-a', name: 'PA', description: '', rules: 'sys-a', world: null, lexicons: [] },
    { kind: 'preset', id: 'preset-b', name: 'PB', description: '', rules: 'sys-b', world: null, lexicons: [] },
  ];
  registerModules(mods);
});

test('the rules UI is looked up by the engine of the room\'s preset; a system without one gets the common panels only', () => {
  const ui = { engine: 'engine-a', sidebar: [], tokenExtras: [] };
  registerRulesUi(ui);
  expect(rulesUiFor('preset-a')).toBe(ui);
  const none = rulesUiFor('preset-b');
  expect(none.engine).toBe('none');
  expect(none.sidebar).toEqual([]);
});
