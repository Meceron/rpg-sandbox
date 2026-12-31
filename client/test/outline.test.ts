import { describe, expect, test } from 'vitest';
import { outlineScenes } from '../src/outline';

describe('the outline of a new adventure', () => {
  const foes = [{ monsterId: 'goblin', count: 3, hidden: false }];
  test('enemies stand on a drawn map, else they wait on the scene’s list', () => {
    const asked: unknown[] = [];
    const made = outlineScenes(
      [
        { title: ' Erdő ', where: 'biome:forest', foes: 'low' },
        { title: '', where: 'map:m1', foes: 'high', land: 'cave' },
        { title: 'Fogadó', where: '', foes: '' },
      ],
      (difficulty, land) => {
        asked.push([difficulty, land]);
        return foes;
      },
    );
    expect(asked).toEqual([
      ['low', 'forest'],
      ['high', 'cave'],
    ]);
    expect(made.map((m) => [m.scene.title, m.biome, m.placed.length, m.scene.encounters.length, m.scene.atlasMapId])).toEqual([
      ['Erdő', 'forest', 1, 0, undefined],
      ['2. jelenet', '', 0, 1, 'm1'],
      ['Fogadó', '', 0, 0, undefined],
    ]);
    expect(new Set(made.map((m) => m.scene.id)).size).toBe(3);
  });
});
