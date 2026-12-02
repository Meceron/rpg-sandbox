import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { ThemePackError, installThemePack, listThemePacks, removeThemePack } from '../src/themepacks';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const zip = (files: Record<string, Uint8Array>, manifest: object = { format: 1, kind: 'theme', theme: 'warcraft' }): Buffer =>
  Buffer.from(zipSync({ 'pack.json': strToU8(JSON.stringify(manifest)), ...files } as Zippable));

test('theme packs: only the pictures a theme asks for are installed; anything else refuses the whole zip', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-theme-'));
  try {
    assert.deepEqual(installThemePack(dir, zip({ 'images/head-board.jpg': png })).files, ['head-board.jpg']);
    assert.ok(existsSync(path.join(dir, 'theme-assets/warcraft/head-board.jpg')));
    for (const bad of [
      zip({ 'images/evil.jpg': png }),
      zip({ 'images/head-board.jpg': strToU8('<script>') }),
      zip({ 'theme.css': strToU8('body{}') }),
      zip({ 'images/head-board.jpg': png }, { format: 1, kind: 'theme', theme: '../x' }),
      zip({ 'images/head-board.jpg': png }, { format: 1, kind: 'world' }),
      zip({}),
      Buffer.from('not a zip'),
    ])
      assert.throws(() => installThemePack(dir, bad), ThemePackError);
    assert.deepEqual(listThemePacks(dir), [{ theme: 'warcraft', files: ['head-board.jpg'] }], 'a refused zip leaves the pictures as they were');
    removeThemePack(dir, 'warcraft');
    assert.deepEqual(listThemePacks(dir), []);
    assert.throws(() => removeThemePack(dir, '..'), ThemePackError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
