import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRuleset } from '@rpg/shared';
import '../src/modules';
import { PackError, readPack } from '../src/packs';
import { checkPackFolder } from '../src/pack-check';

const EXAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/pack-example');
const conditions = () => getRuleset('dnd5e-wow').conditions;

function folder(pack: unknown, catalog: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hexa-packcheck-'));
  writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(pack));
  writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(catalog));
  return dir;
}
const manifest = { format: 1, kind: 'lexicon', id: 'zz-test', name: 'Teszt', description: '', source: 'ZZT', rules: ['dnd5e'] };

test('the example pack of the docs is a good pack: it reads back, nothing is dropped, and its Second Wind and Extra Attack are known (Ember Sense is text only)', () => {
  const r = checkPackFolder(EXAMPLE, conditions());
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.counts, { races: 1, classes: 1, monsters: 1, items: 1, spells: 1, backgrounds: 1, feats: 1, languages: 1 });
  assert.ok(r.working.includes('Emberwarden: Second Wind'));
  assert.ok(r.working.includes('Emberwarden: Extra Attack'));
  assert.ok(r.textOnly.includes('Emberwarden: Ember Sense'));
  assert.equal(r.file, 'ashen-lands.zip');
  const pack = readPack(r.zip);
  assert.equal(pack.catalog.monsters[0].cr, '5');
  assert.equal(pack.catalog.spells[0].school, 'V');
});

test('what the cleaning drops or changes is reported, not lost in silence', () => {
  const dir = folder(manifest, {
    spells: [
      // "Evocation" is not a school code: the first letter ("E") would be Enchantment
      { name: 'Zap', level: 1, school: 'Evocation', damaage: [{ dice: '1d6', type: 'fire' }], conditions: ['dazzled'], text: 'x' },
    ],
    monsters: [{ name: 'Rat', cr: 'one', hp: 3, challenge: 1 }],
    classes: [{ name: 'Tester', hitDie: 99, features: [{ name: 'Second Wind', level: 1, text: 'x' }, { text: 'no name' }] }],
    spelz: [],
  });
  try {
    const w = checkPackFolder(dir, conditions()).warnings.join('\n');
    assert.match(w, /spells "Zap": school: "Evocation" → "E"/);
    assert.match(w, /spells "Zap": nem ismert mező, kihagyva: damaage/);
    assert.match(w, /spells "Zap": ismeretlen állapot: dazzled/);
    assert.match(w, /monsters "Rat": cr: "one" → "0"/);
    assert.match(w, /monsters "Rat": nem ismert mező, kihagyva: challenge/);
    assert.match(w, /classes "Tester": hitDie: 99 → 20/);
    assert.match(w, /classes "Tester": features: 2 elemből 1 maradt/);
    assert.match(w, /ismeretlen lista, kihagyva: spelz/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pack that cannot be installed is refused with the installer’s own message', () => {
  const missing = mkdtempSync(path.join(tmpdir(), 'hexa-packcheck-'));
  const empty = folder(manifest, { spells: [] });
  const noName = folder(manifest, { spells: [{ level: 1 }] });
  const builtin = folder({ ...manifest, source: 'builtin' }, { spells: [{ name: 'A' }] });
  try {
    assert.throws(
      () => checkPackFolder(missing),
      (e) => e instanceof PackError && /Hiányzik a pack\.json/.test(e.message),
    );
    assert.throws(() => checkPackFolder(empty), /üres/);
    assert.throws(() => checkPackFolder(noName), /neve kell/);
    assert.throws(() => checkPackFolder(builtin), /builtin/);
  } finally {
    for (const d of [missing, empty, noName, builtin]) rmSync(d, { recursive: true, force: true });
  }
});

test('pictures of the images folder go into the zip; a missing one is refused', () => {
  const png = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write('IHDR', 12, 'latin1');
  png.writeUInt32BE(64, 16);
  png.writeUInt32BE(48, 20);
  const dir = folder(manifest, { monsters: [{ name: 'Rat', hp: 3, image: 'rat.png' }] });
  try {
    assert.throws(() => checkPackFolder(dir), /rat\.png/);
    mkdirSync(path.join(dir, 'images'));
    writeFileSync(path.join(dir, 'images', 'rat.png'), png);
    assert.equal(checkPackFolder(dir).counts.monsters, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
