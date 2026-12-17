import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { IconPackError, installIconPack, listIconPacks, removeIconPack } from '../src/iconpacks';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const manifest = { format: 1, kind: 'icons', id: 'game-icons', name: 'Game icons', license: 'CC BY 3.0', author: 'Someone', source: 'https://example.org' };
const zip = (files: Record<string, Uint8Array>, m: object | null = manifest): Buffer =>
  Buffer.from(zipSync({ ...(m ? { 'pack.json': strToU8(JSON.stringify(m)) } : {}), ...files } as Zippable));

test('icon packs: pictures only, a licence is required, the same id replaces, a refused zip changes nothing', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-icons-'));
  try {
    const info = installIconPack(dir, zip({ 'images/sword.png': png, 'images/fire-bolt.png': png }));
    assert.equal(info.id, 'game-icons');
    assert.equal(info.license, 'CC BY 3.0');
    assert.deepEqual(info.icons, ['fire-bolt.png', 'sword.png']);
    assert.ok(existsSync(path.join(dir, 'icon-packs/game-icons/images/sword.png')));

    for (const bad of [
      zip({ 'images/x.png': png }, { ...manifest, license: '' }),
      zip({ 'images/x.png': png }, { ...manifest, id: '../x' }),
      zip({ 'images/x.png': png }, { ...manifest, id: 'wowhead' }),
      zip({ 'images/x.png': png }, { ...manifest, kind: 'world' }),
      zip({ 'images/x.png': png }, { ...manifest, format: 2 }),
      zip({ 'images/x.png': strToU8('<script>alert(1)</script>') }),
      zip({ 'images/x.svg': strToU8('<svg/>') }),
      zip({ 'images/Upper.png': png }),
      zip({ 'images/sub/x.png': png }),
      zip({ 'icons.js': strToU8('alert(1)') }),
      zip({ 'images/x.png': png }, null),
      zip({}),
      Buffer.from('not a zip'),
    ])
      assert.throws(() => installIconPack(dir, bad), IconPackError);
    assert.deepEqual(
      listIconPacks(dir).map((p) => p.icons),
      [['fire-bolt.png', 'sword.png']],
      'a refused zip leaves the pack as it was',
    );

    // the same id: replaced, not merged
    installIconPack(dir, zip({ 'images/shield.png': png }));
    assert.deepEqual(listIconPacks(dir)[0].icons, ['shield.png']);

    removeIconPack(dir, 'game-icons');
    assert.deepEqual(listIconPacks(dir), []);
    assert.throws(() => removeIconPack(dir, 'game-icons'), IconPackError);
    assert.throws(() => removeIconPack(dir, '..'), IconPackError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
