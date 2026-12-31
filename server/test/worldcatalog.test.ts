import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isMundane, sanitizeItemDef, sanitizeMonsterDef, sanitizeSpellEdit, type Catalog, type ItemDef, type MonsterDef, type SpellDef } from '@rpg/shared';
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

test('monsters: the lair actions survive the cleaning (a bestiary pack brings them)', () => {
  const lair = [
    { name: 'Lair Actions', text: 'On initiative count 20 (losing initiative ties), the dragon takes a lair action ...' },
    { name: 'Lair Action 1', text: 'Magma erupts ... DC 15 Dexterity saving throw, taking 21 (6d6) fire damage on a failed save' },
  ];
  assert.deepEqual(sanitizeMonsterDef({ name: 'Adult Red Dragon', cr: '17', lair }, null, rand).lair, lair);
  assert.equal(sanitizeMonsterDef({ name: 'Goblin', cr: '1/4' }, null, rand).lair, undefined, 'no lair: no empty list');
});

test('world catalog: new entries are added, imported ones can be edited, removed and reset', () => {
  withCatalog((w) => {
    const made = w.saveEntry('items', { name: 'Mézsör', category: 'potion' }, undefined);
    assert.ok(made.id.startsWith('wx-'));
    assert.ok(
      w.apply(BASE).items.some((i) => i.id === made.id),
      'the new item is in the catalog',
    );
    assert.equal(w.apply(BASE).items.length, 2);

    // editing an imported item replaces it (same id)
    w.saveEntry('items', { damage: '1d8+2 slashing', name: 'Longsword of Testing' }, SWORD);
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
    const orc = w.saveEntry('monsters', { name: 'Orc Warlock', cr: '2', hp: 40 }, undefined);
    w.saveEntry('monsters', { hp: 99 }, BASE.monsters[0] as MonsterDef);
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
    const saved = w.saveEntry('items', { name: 'Longsword +1', image: 'bbbbbbbbbbbbbbbb.png' } as never, withPic);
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

test('spells: the editor form is cleaned, an edit keeps the id, the book and the picture', () => {
  const made = sanitizeSpellEdit(
    {
      name: '  Lángnyelv ',
      level: 42,
      school: 'x',
      castingTime: 'nonsense' as never,
      damage: [
        { dice: '2d6', flat: 0, type: 'fire' },
        { dice: 'junk', flat: 0, type: 'x' },
      ],
      source: 'Evil',
    },
    null,
    rand,
  );
  assert.equal(made.name, 'Lángnyelv');
  assert.equal(made.id, 'wx-langnyelv-abc123');
  assert.equal(made.level, 9, 'clamped');
  assert.equal(made.school, 'V', 'unknown school falls back');
  assert.equal(made.castingTime, 'action');
  assert.deepEqual(made.damage, [{ dice: '2d6', flat: 0, type: 'fire' }], 'a damage row needs real dice');
  assert.notEqual(made.source, 'Evil');

  const base: SpellDef = { ...made, id: 'fire-bolt|xphb', source: 'XPHB', image: 'abc.png', text: 'old' };
  const edited = sanitizeSpellEdit({ id: 'hack', name: 'Fire Bolt', text: 'new', image: 'evil.png', source: 'WoW' }, base, rand);
  assert.equal(edited.id, 'fire-bolt|xphb');
  assert.equal(edited.source, 'XPHB');
  assert.equal(edited.image, 'abc.png', 'the picture changes only through the upload');
  assert.equal(edited.text, 'new');
});

test('world catalog: spells are edited, pictured, removed and reset like monsters, and survive a restart', () => {
  const BOLT = sanitizeSpellEdit({ name: 'Fire Bolt', level: 0, text: 'Hurl fire.' }, null, rand);
  const BASE_S: Catalog = { ...BASE, spells: [{ ...BOLT, id: 'fire-bolt|xphb', source: 'XPHB' }] };
  withCatalog((w, dir) => {
    const mine = w.saveEntry('spells', { name: 'Lángnyelv', level: 2 }, undefined);
    w.saveEntry('spells', { text: 'Hurl bright fire.' }, BASE_S.spells[0]);
    const withPicture = w.apply(BASE_S).spells.find((s) => s.id === 'fire-bolt|xphb')!;
    w.setImage('spells', withPicture, 'pic.png');
    assert.ok(w.usedImages().has('pic.png'));
    w.flush();

    const again = new WorldCatalog(dir);
    const merged = again.apply(BASE_S).spells;
    assert.equal(merged.length, 2);
    assert.equal(merged.find((s) => s.id === 'fire-bolt|xphb')!.text, 'Hurl bright fire.');
    assert.equal(merged.find((s) => s.id === 'fire-bolt|xphb')!.image, 'pic.png');
    assert.deepEqual(again.editedIds().spells.sort(), [mine.id, 'fire-bolt|xphb'].sort());

    // removed, then reset to the imported original (no picture, the old text)
    again.remove('spells', 'fire-bolt|xphb', new Set(['fire-bolt|xphb']));
    assert.ok(!again.apply(BASE_S).spells.some((s) => s.id === 'fire-bolt|xphb'));
    assert.equal(again.reset('spells', 'fire-bolt|xphb'), true);
    const back = again.apply(BASE_S).spells.find((s) => s.id === 'fire-bolt|xphb')!;
    assert.equal(back.text, 'Hurl fire.');
    assert.equal(back.image, undefined);
  });
});

test('races, backgrounds and feats: made by an editor, cleaned like a pack’s, kept over a restart; an edit keeps id, book and what the form does not show', () => {
  const ELF = {
    id: 'elf|wow',
    name: 'Elf',
    source: 'WoW',
    speed: 30,
    abilityBonus: { dex: 2 },
    traits: [{ name: 'Trance' }],
    spellChoices: [{ key: 'cantrip', count: 1, level: 0, lists: ['Wizard'] }],
  };
  const base: Catalog = { ...BASE, races: [ELF] }; // an older catalog: no backgrounds, no feats
  withCatalog((w, dir) => {
    const race = w.saveEntry(
      'races',
      { name: ' Ködfi ', speed: 999, abilityBonus: { dex: 2, str: 0 }, traits: [{ name: 'Köd', text: 'x' }, { name: '' }], source: 'Evil' },
      undefined,
    );
    assert.deepEqual([race.name, race.speed, race.abilityBonus, race.traits.length, race.source], ['Ködfi', 120, { dex: 2 }, 1, 'WoW']);
    assert.match(race.id, /^wx-kodfi-/);
    const back = w.saveEntry('backgrounds', { name: 'Révész', skills: ['athletics', 'nonsense'], abilities: ['str', 'dex', 'con'], text: 'Folyó.' }, undefined);
    assert.deepEqual(back.skills, ['athletics']);
    const feat = w.saveEntry('feats', { name: 'Kőbőr', category: 'origin', text: 'Kemény.' }, undefined);
    assert.equal(feat.category, 'origin');

    const elf = w.saveEntry('races', { name: 'Holdelf', id: 'hack', source: 'PHB' }, ELF);
    assert.deepEqual([elf.id, elf.source, elf.name, elf.spellChoices?.length], ['elf|wow', 'WoW', 'Holdelf', 1]);
    w.flush();

    const again = new WorldCatalog(dir);
    const cat = again.apply(base);
    assert.deepEqual(
      cat.races.map((r) => r.name),
      ['Holdelf', 'Ködfi'],
    );
    assert.deepEqual([cat.backgrounds!.map((b) => b.name), cat.feats!.map((f) => f.name)], [['Révész'], ['Kőbőr']]);
    assert.equal(again.reset('races', 'elf|wow'), true);
    again.remove('feats', feat.id, new Set());
    assert.equal(again.apply(base).races[0].name, 'Elf');
    assert.deepEqual(again.apply(base).feats, []);
  });
});

test('an item whose rarity varies stays a magic item: the players do not see it among the mundane gear', () => {
  const rand = () => 'x';
  const item = (extra: object) => sanitizeItemDef({ name: 'Öv', kind: 'item', category: 'wondrous', ...extra } as Partial<ItemDef>, null, rand);
  assert.equal(item({ rarity: 'varies' }).rarity, 'varies');
  assert.equal(item({ rarity: 'unknown (magic)' }).rarity, 'varies');
  assert.equal(item({ rarity: 'none', category: 'gear' }).rarity, '');
  assert.equal(isMundane(item({ rarity: 'varies' })), false);
  // a pack installed before kept no rarity for it
  assert.equal(isMundane({ ...item({}), rarity: '' }), false);
  assert.equal(isMundane({ ...item({ category: 'weapon', attune: '' }), rarity: '' }), false);
  assert.equal(isMundane(item({ category: 'potion', valueCp: 5000 })), true, 'priced by the world editor');
  assert.equal(isMundane(item({ category: 'weapon' })), true);
});

test('where a creature lives: kept, changed and taken away by the editor', () => {
  const lives = sanitizeMonsterDef({ name: 'Boglin', environment: ['swamp'] }, null, rand);
  assert.deepEqual(lives.environment, ['swamp']);
  assert.deepEqual(sanitizeMonsterDef({ name: 'Boglin' }, lives, rand).environment, ['swamp']);
  assert.equal(sanitizeMonsterDef({ name: 'Boglin', environment: [] }, lives, rand).environment, undefined);
});
