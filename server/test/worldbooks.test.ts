import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getRuleset, modules } from '@rpg/shared';
import '../src/modules';
import { closeDb } from '../src/db';
import { catalogOf, getCatalog, setCatalog } from '../src/rooms';
import { WorldBooksError, loadWorldBooks, saveWorldBooks, saveWorldSubclasses } from '../src/worldbooks';

test('world books: saved in the database, put back into the registry at start, checked, and removable', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-worldbooks-'));
  try {
    assert.deepEqual(saveWorldBooks(dir, 'sandbox', [{ id: 'phb' }, { id: 'xge', only: ['spells'] }]), [{ id: 'phb' }, { id: 'xge', only: ['spells'] }]);
    assert.deepEqual(getRuleset('dnd5e', 'sandbox').bookOrder, ['PHB', 'XGE']);
    // a restart: the registry has lost the list, loading it brings it back
    modules.setWorldBooks('sandbox', null);
    assert.equal(modules.hasOwnBooks('sandbox'), false);
    loadWorldBooks(dir);
    assert.deepEqual(modules.booksOf('sandbox'), [{ id: 'phb' }, { id: 'xge', only: ['spells'] }]);
    // what is refused leaves the list as it was
    for (const bad of [[{ id: 'nincs-ilyen' }], [{ id: 'phb' }, { id: 'phb' }], [{ id: '../x' }]]) {
      assert.throws(() => saveWorldBooks(dir, 'sandbox', bad), WorldBooksError);
    }
    assert.throws(() => saveWorldBooks(dir, 'nincs-vilag', []), WorldBooksError);
    assert.equal(modules.booksOf('sandbox').length, 2);
    // an empty list: as before
    saveWorldBooks(dir, 'sandbox', []);
    assert.equal(modules.hasOwnBooks('sandbox'), false);
    loadWorldBooks(dir);
    assert.deepEqual(modules.booksOf('sandbox'), []);
  } finally {
    modules.setWorldBooks('sandbox', null);
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('subclasses of a world: switched off the catalog offers none, switched on they are back', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-sub-'));
  const world = 'sandbox';
  const preset = 'dnd5e';
  const prev = getCatalog();
  try {
    const source = getRuleset(preset, world).sources[0] ?? 'builtin';
    setCatalog({
      ...prev,
      classes: [
        {
          id: 'sc',
          name: 'Sc',
          source,
          hitDie: 8,
          saves: [],
          skillCount: 2,
          skillOptions: [],
          features: [],
          subclasses: [{ id: 's1', name: 'S', source, features: [{ level: 3, name: 'F' }] }],
        },
      ],
    });
    const offered = () => catalogOf(preset, world).classes.find((c) => c.id === 'sc')?.subclasses?.length ?? 0;
    const before = offered();
    saveWorldSubclasses(dir, world, false);
    assert.equal(offered(), 0);
    saveWorldSubclasses(dir, world, true);
    assert.equal(offered(), before);
    assert.throws(() => saveWorldSubclasses(dir, 'nincs', false), WorldBooksError);
  } finally {
    setCatalog(prev);
    modules.setSubclasses(world, true);
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
