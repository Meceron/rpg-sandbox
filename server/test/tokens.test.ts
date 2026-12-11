import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MonsterDef } from '@rpg/shared';
import { attachTokens, tokenFileName, tokenUrl } from '../src/import/tokens';
import { isSafeImageName } from '../src/images';

test('the token file name is the creature name in plain ASCII', () => {
  assert.equal(tokenFileName('Deep Rothé'), 'Deep Rothe');
  assert.equal(tokenFileName('Ætherwing'), 'AEtherwing');
  assert.equal(tokenFileName('Bob "the" Ogre'), 'Bob the Ogre');
  assert.equal(
    tokenUrl({ source: 'MM', name: 'Adult Red Dragon' }),
    'https://raw.githubusercontent.com/5etools-mirror-3/5etools-img/main/bestiary/tokens/MM/Adult%20Red%20Dragon.webp',
  );
});

const monster = (name: string, source: string, image?: string): MonsterDef =>
  ({ id: `${name}-${source}`, name, source, ...(image ? { image } : {}) }) as MonsterDef;

test('a cached token becomes the monster picture; nothing is downloaded without the flag', async () => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tokens-'));
  try {
    // a (tiny, not decodable) WebP file: only its magic bytes matter here
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(12)]);
    const dir = path.join(dataDir, 'import-cache', 'bestiary-tokens', 'MM');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'Deep Rothe.webp'), webp);
    const list = [monster('Deep Rothé', 'MM'), monster('Gloomhound', 'MM'), monster('Goblin', 'MM', '0123456789abcdef.png'), monster('Nobody', 'HB')];
    await attachTokens(dataDir, list, (m) => (m.source === 'HB' ? null : { source: m.source, name: m.name }), { download: false, label: 'teszt' });

    const [rothe, gloom, goblin, nobody] = list;
    assert.ok(rothe.image && isSafeImageName(rothe.image), 'a content-named file');
    assert.deepEqual(readFileSync(path.join(dataDir, 'catalog-images', rothe.image!)), webp);
    assert.equal(gloom.image, undefined, 'not cached and no --images: no picture, no download');
    assert.equal(goblin.image, '0123456789abcdef.png', 'a picture the monster already has stays');
    assert.equal(nobody.image, undefined);
    assert.ok(!existsSync(path.join(dataDir, 'import-cache', 'bestiary-tokens', 'MM', 'Gloomhound.webp.404')), 'nothing was asked');
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
