import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADVENTURE_LIMITS, emptyAdventure, sanitizeAdventure } from '../src/index';

const ids = () => {
  let n = 0;
  return () => 'gen' + n++;
};

test('sanitizeAdventure keeps valid content and normalizes the rest', () => {
  const a = sanitizeAdventure(
    {
      title: '  Elwynn  ',
      backstory: 'Régen…',
      currentSceneId: 's1',
      scenes: [
        {
          id: 's1',
          title: '',
          story: 'x',
          readAloud: 'y',
          hints: [{ id: 'h1', text: 'Nyom', revealed: true }, { text: '   ' }, { text: 'Másik' }],
          encounters: [{ monsterId: 'goblin', count: 99, hidden: 1 }, { monsterId: '' }],
          loot: [
            { name: 'Pajzs', kind: 'shield', ac: 2, qty: 0 },
            { name: 'Láncing', kind: 'armor', ac: 16, dexCap: 2 },
            { name: 'Kard', kind: 'weapon', ac: 5, note: 'n', awardedTo: 'c1' },
            { name: '' },
          ],
          done: 1,
        },
      ],
    },
    ids(),
  );
  assert.equal(a.title, 'Elwynn');
  assert.equal(a.currentSceneId, 's1');
  const s = a.scenes[0];
  assert.equal(s.title, 'Jelenet'); // empty title replaced
  assert.deepEqual(
    s.hints.map((h) => [h.id, h.text, h.revealed]),
    [
      ['h1', 'Nyom', true],
      ['gen0', 'Másik', false],
    ],
  );
  assert.deepEqual(s.encounters, [{ monsterId: 'goblin', count: 20, hidden: true }]);
  assert.deepEqual(
    s.loot.map((l) => [l.name, l.kind, l.qty, l.ac, l.dexCap, l.awardedTo]),
    [
      ['Pajzs', 'shield', 1, 2, null, null],
      ['Láncing', 'armor', 1, 16, 2, null],
      ['Kard', 'item', 1, 0, null, 'c1'],
    ],
  );
  assert.equal(s.done, true);
});

test('sanitizeAdventure: unknown current scene, duplicate ids, limits, garbage input', () => {
  const a = sanitizeAdventure({ currentSceneId: 'nope', scenes: [{ id: 'a' }, { id: 'a' }, ...Array.from({ length: 100 }, () => ({}))] }, ids());
  assert.equal(a.currentSceneId, null);
  assert.equal(a.scenes.length, ADVENTURE_LIMITS.scenes);
  assert.equal(new Set(a.scenes.map((s) => s.id)).size, a.scenes.length, 'ids stay unique');
  assert.deepEqual(sanitizeAdventure('junk', ids()), emptyAdventure());
  assert.equal(sanitizeAdventure({ backstory: 'x'.repeat(20000) }, ids()).backstory.length, 8000);
});
