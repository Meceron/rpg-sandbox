import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getRuleset, modules } from '@rpg/shared';
import '../src/modules';
import { closeDb } from '../src/db';
import { WorldBooksError, loadWorldBooks, saveWorldBooks } from '../src/worldbooks';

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
