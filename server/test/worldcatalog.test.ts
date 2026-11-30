import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sanitizeItemDef, sanitizeMonsterDef, type Catalog, type ItemDef, type MonsterDef } from '@rpg/shared';
import { closeDb } from '../src/db';
import { WorldCatalog } from '../src/worldcatalog';

const rand = () => 'abc123';

const SWORD: ItemDef = {
  id: 'longsword|xphb',
  name: 'Longsword',
  source: 'XPHB',
  category: 'weapon',
  kind: 'item',
  rarity: '',
  weight: 3,
  valueCp: 1500,
  dexCap: null,
  damage: '1d8 slashing',
  properties: ['Versatile (1d10)'],
  mastery: ['Sap'],
  text: '',
};
const GOBLIN = sanitizeMonsterDef({ name: 'Goblin', source: 'WoW', cr: '1/4', hp: 7, ac: 15 }, null, rand);
const BASE: Catalog = { races: [], classes: [], spells: [], items: [SWORD], monsters: [{ ...GOBLIN, id: 'goblin|wow' }] };

function withCatalog(fn: (w: WorldCatalog, dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rpg-wcat-'));
  try {
    fn(new WorldCatalog(dir), dir);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

test('items: whatever comes in becomes a well-formed entry', () => {
  const item = sanitizeItemDef(
    {
      name: '  Lángpenge  ',
      category: 'nonsense' as never,
      kind: 'shield',
      rarity: 'rare',
      ac: 9999,
      weight: -5,
      valueCp: 12.7,
      properties: ['a', '', 'b'],
      source: 'Evil',
    },
    null,
    rand,
  );
  assert.equal(item.name, 'Lángpenge');
  assert.equal(item.id, 'wx-langpenge-abc123');
  assert.equal(item.category, 'other', 'unknown category falls back');
  assert.equal(item.ac, 40, 'clamped');
  assert.equal(item.weight, 0);
  assert.equal(item.valueCp, 13);
  assert.deepEqual(item.properties, ['a', 'b']);
  assert.equal(item.source, 'WoW', 'unknown rulebooks are not accepted');
  assert.equal(item.rarity, 'rare');
  const plain = sanitizeItemDef({ name: 'Kard', kind: 'item', ac: 5, strength: 13 }, null, rand);
  assert.equal(plain.ac, undefined, 'only armor and shields have an AC');
});

test('items: editing keeps id and rulebook', () => {
  const edited = sanitizeItemDef({ name: 'Longsword +1', id: 'hack', source: 'WoW', damage: '1d8+1 slashing' }, SWORD, rand);
  assert.equal(edited.id, 'longsword|xphb');
  assert.equal(edited.source, 'XPHB');
  assert.equal(edited.category, 'weapon', 'unspecified fields keep their old value');
  assert.equal(edited.damage, '1d8+1 slashing');
});

test('monsters: ability scores, CR and traits are validated', () => {
  const m = sanitizeMonsterDef(
    {
      name: 'Kobold',
      cr: 'banana',
      hp: 0,
      abilities: { str: 99, dex: 12 } as never,
      actions: [{ name: 'Bite', text: '1d4' }, { name: '' }] as never,
      size: 'Z',
    },
    null,
    rand,
  );
  assert.equal(m.cr, '0', 'bad CR');
  assert.equal(m.hp, 1);
  assert.equal(m.abilities.str, 30);
  assert.equal(m.abilities.dex, 12);
  assert.equal(m.abilities.con, 10);
  assert.equal(m.size, 'M');
  assert.deepEqual(m.actions, [{ name: 'Bite', text: '1d4' }], 'a trait needs a name');
  assert.equal(m.initBonus, 1, 'initiative defaults to the Dex modifier');
  assert.equal(sanitizeMonsterDef({ name: 'Boss', cr: '1/2' }, null, rand).crNum, 0.5);
});

test('world catalog: new entries are added, imported ones can be edited, removed and reset', () => {
  withCatalog((w) => {
    const made = w.saveItem({ name: 'Mézsör', category: 'potion' }, undefined);
    assert.ok(made.id.startsWith('wx-'));
    assert.ok(
      w.apply(BASE).items.some((i) => i.id === made.id),
      'the new item is in the catalog',
    );
    assert.equal(w.apply(BASE).items.length, 2);

    // editing an imported item replaces it (same id)
    w.saveItem({ damage: '1d8+2 slashing', name: 'Longsword of Testing' }, SWORD);
    const merged = w.apply(BASE).items.filter((i) => i.id === SWORD.id);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].name, 'Longsword of Testing');

    // removing an imported entry hides it; reset brings the original back
    w.remove('items', SWORD.id, new Set([SWORD.id]));
    assert.ok(!w.apply(BASE).items.some((i) => i.id === SWORD.id));
    assert.equal(w.reset('items', SWORD.id), true);
    assert.equal(w.apply(BASE).items.find((i) => i.id === SWORD.id)!.name, 'Longsword', 'the imported original');
    assert.equal(w.reset('items', SWORD.id), false, 'nothing left to reset');

    // an editor-made entry is simply deleted
    w.remove('items', made.id, new Set([SWORD.id]));
    assert.equal(w.apply(BASE).items.length, 1);
    assert.deepEqual(w.editedIds().items, []);
  });
});

test('world catalog: monsters work the same way and everything survives a restart', () => {
  withCatalog((w, dir) => {
    const orc = w.saveMonster({ name: 'Orc Warlock', cr: '2', hp: 40 }, undefined);
    w.saveMonster({ hp: 99 }, BASE.monsters[0] as MonsterDef);
    w.flush();
    const again = new WorldCatalog(dir);
    const merged = again.apply(BASE);
    assert.ok(merged.monsters.some((m) => m.id === orc.id));
    assert.equal(merged.monsters.find((m) => m.id === 'goblin|wow')!.hp, 99);
    assert.deepEqual(again.editedIds().monsters.sort(), [orc.id, 'goblin|wow'].sort());
  });
});

test('world catalog: pictures belong to the entry, survive form saves and go away with a reset', () => {
  withCatalog((w) => {
    // an imported item gets a picture: it becomes an edited entry with the same id
    assert.equal(w.setImage('items', SWORD, 'aaaaaaaaaaaaaaaa.png'), null);
    assert.equal(w.apply(BASE).items.find((i) => i.id === SWORD.id)!.image, 'aaaaaaaaaaaaaaaa.png');
    assert.deepEqual(w.editedIds().items, [SWORD.id]);
    assert.deepEqual([...w.usedImages()], ['aaaaaaaaaaaaaaaa.png']);

    // a form save keeps the picture and cannot set one (only the upload can)
    const withPic = w.apply(BASE).items[0];
    const saved = w.saveItem({ name: 'Longsword +1', image: 'bbbbbbbbbbbbbbbb.png' } as never, withPic);
    assert.equal(saved.image, 'aaaaaaaaaaaaaaaa.png');
    assert.equal(sanitizeItemDef({ name: 'Új', image: 'bbbbbbbbbbbbbbbb.png' } as never, null, rand).image, undefined);

    // replacing returns the old file (to delete); clearing removes the field
    assert.equal(w.setImage('items', saved, 'cccccccccccccccc.png'), 'aaaaaaaaaaaaaaaa.png');
    assert.equal(w.setImage('items', w.apply(BASE).items[0], null), 'cccccccccccccccc.png');
    assert.equal('image' in w.apply(BASE).items[0], false);
    assert.equal(w.usedImages().size, 0);

    // monsters too, and a reset brings the picture-less original back
    w.setImage('monsters', BASE.monsters[0], 'dddddddddddddddd.webp');
    assert.equal(w.apply(BASE).monsters[0].image, 'dddddddddddddddd.webp');
    w.reset('monsters', 'goblin|wow');
    assert.equal(w.apply(BASE).monsters[0].image, undefined);
    assert.equal(w.usedImages().size, 0);
  });
});
