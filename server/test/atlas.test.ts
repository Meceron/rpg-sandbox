import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ATLAS_LIMITS, atlasBrief, atlasNameFromFile, fractionToCell, generateTerrain, parseTerrainRows, type AtlasMap } from '@rpg/shared';
import { closeDb } from '../src/db';
import { AtlasError, AtlasStore, atlasMapView, normalizeTerrainRows, sanitizeCrop } from '../src/atlas';

function withStore(fn: (a: AtlasStore, dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rpg-atlas-'));
  try {
    fn(new AtlasStore(dir), dir);
  } finally {
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
}

test('atlas: maps form a tree; free and battle maps differ in their battle data', () => {
  withStore((a) => {
    const azeroth = a.create({ name: 'Azeroth' });
    const kalimdor = a.create({ name: 'Kalimdor', parentId: azeroth.id });
    const mines = a.create({ name: 'Halottbánya', parentId: kalimdor.id, kind: 'battle' });
    assert.equal(azeroth.kind, 'free');
    assert.equal(azeroth.battle, null);
    assert.equal(mines.kind, 'battle');
    assert.ok(mines.battle && mines.battle.cols >= 4, 'a battle map starts with a grid');
    assert.throws(() => a.create({ name: 'X', parentId: 'nope' }), AtlasError);
    assert.equal(atlasMapView(azeroth).battle, null);
    assert.equal(a.views().length, 3);
  });
});

test('atlas: a map cannot move under itself; deleting needs an empty branch and unlinks pins', () => {
  withStore((a) => {
    const top = a.create({ name: 'Top' });
    const mid = a.create({ name: 'Mid', parentId: top.id });
    const leaf = a.create({ name: 'Leaf', parentId: mid.id });
    assert.throws(() => a.update(top.id, { parentId: leaf.id }), /saját része/);
    assert.throws(() => a.update(top.id, { parentId: top.id }), /saját része/);
    a.update(leaf.id, { parentId: top.id }); // moving is fine
    const pin = a.addPin(top.id, { x: 0.2, y: 0.3 });
    a.updatePin(top.id, pin.id, { linkMapId: mid.id });
    assert.throws(() => a.remove(top.id), /alá tartozó/);
    a.remove(mid.id);
    assert.equal(a.get(mid.id), undefined);
    assert.equal(a.get(top.id)!.pins[0].linkMapId, null, 'the pin that led to the deleted map is unlinked');
    assert.throws(() => a.remove('nope'), /Nincs ilyen/);
  });
});

test('atlas: battle settings are clamped and the terrain always fits the grid', () => {
  withStore((a) => {
    const m = a.create({ name: 'Dungeon', kind: 'battle' });
    a.update(m.id, { battle: { cols: 9999, rows: 1, feetPerHex: 0, terrain: ['##x##', 'abc'], entrance: { x: 5, y: -1 } } });
    const b = a.get(m.id)!.battle!;
    assert.deepEqual([b.cols, b.rows, b.feetPerHex], [ATLAS_LIMITS.terrainCols, 4, 1]);
    assert.equal(b.terrain.length, 4);
    assert.ok(b.terrain.every((l) => l.length === b.cols));
    assert.equal(b.terrain[0].slice(0, 5), '##.##', 'unknown characters become floor');
    assert.deepEqual(b.entrance, { x: 1, y: 0 });
    // a free map ignores battle data, and switching it to battle gives it a grid
    const f = a.create({ name: 'Zone' });
    a.update(f.id, { battle: { cols: 10 } });
    assert.equal(a.get(f.id)!.battle, null);
    a.update(f.id, { kind: 'battle' });
    assert.ok(a.get(f.id)!.battle);
    assert.deepEqual(normalizeTerrainRows(undefined, 3, 2), ['...', '...']);
  });
});

test('atlas: pins are clamped, can link to other maps but not to their own', () => {
  withStore((a) => {
    const m = a.create({ name: 'Barrens' });
    const target = a.create({ name: 'Deadmines', kind: 'battle', parentId: m.id });
    const pin = a.addPin(m.id, { x: 9, y: -3, kind: 'dungeon' });
    assert.deepEqual([pin.x, pin.y, pin.kind], [1, 0, 'dungeon']);
    assert.equal(a.addPin(m.id, { kind: 'nonsense' }).kind, 'place');
    a.updatePin(m.id, pin.id, { title: '  Halottbánya  ', linkMapId: target.id });
    assert.deepEqual([pin.title, pin.linkMapId], ['Halottbánya', target.id]);
    assert.throws(() => a.updatePin(m.id, pin.id, { linkMapId: m.id }), /saját/);
    assert.throws(() => a.updatePin(m.id, pin.id, { linkMapId: 'nope' }), AtlasError);
    assert.throws(() => a.updatePin(m.id, 'nope', {}), /pin/);
    a.deletePin(m.id, pin.id);
    assert.equal(a.get(m.id)!.pins.length, 1);
    for (let i = 0; i < ATLAS_LIMITS.pins; i++) {
      try {
        a.addPin(m.id, {});
      } catch {
        break;
      }
    }
    assert.throws(() => a.addPin(m.id, {}), /pin-helyek/);
  });
});

test('atlas: images are tracked per map and survive a restart of the store', () => {
  withStore((a, dir) => {
    const m = a.create({ name: 'Azeroth' });
    assert.equal(a.setImage(m.id, 'aaaaaaaaaaaaaaaa.png'), null);
    assert.equal(a.setImage(m.id, 'bbbbbbbbbbbbbbbb.png'), 'aaaaaaaaaaaaaaaa.png', 'returns the replaced file');
    assert.deepEqual([...a.usedFiles()], ['bbbbbbbbbbbbbbbb.png']);
    a.flush();
    const again = new AtlasStore(dir);
    assert.equal(again.get(m.id)!.file, 'bbbbbbbbbbbbbbbb.png');
  });
});

test('atlas: map names from image file names', () => {
  assert.equal(atlasNameFromFile('Eastern_Kingdoms-01.PNG'), 'Eastern Kingdoms 01');
  assert.equal(atlasNameFromFile('C:\\képek\\the barrens.webp'), 'the barrens', 'Windows paths');
  assert.equal(atlasNameFromFile('/tmp/Durotar.final.jpg'), 'Durotar final');
  assert.equal(atlasNameFromFile('___.png'), 'Új térkép');
  assert.equal(atlasNameFromFile('x'.repeat(200) + '.png').length, ATLAS_LIMITS.name);
});

test('atlas: a crop stays inside the picture; nothing usable means no crop', () => {
  assert.deepEqual(sanitizeCrop({ x: 0.1, y: 0.2, w: 0.4, h: 0.5 }), { x: 0.1, y: 0.2, w: 0.4, h: 0.5 });
  assert.deepEqual(sanitizeCrop({ x: 0.9, y: 0.9, w: 0.4, h: 0.4 }), { x: 0.6, y: 0.6, w: 0.4, h: 0.4 }, 'pushed back inside');
  assert.deepEqual(sanitizeCrop({ x: 0, y: 0, w: 0.001, h: 5 }), { x: 0, y: 0, w: 0.05, h: 1 }, 'not absurdly small');
  assert.equal(sanitizeCrop({ x: 0, y: 0, w: 1, h: 1 }), null, 'the whole picture is no crop');
  assert.equal(sanitizeCrop(null), null);
  assert.equal(sanitizeCrop('x'), null);
  withStore((a) => {
    const m = a.create({ name: 'Kalimdor' });
    a.update(m.id, { crop: { x: 0.1, y: 0.1, w: 0.4, h: 0.7 } });
    assert.deepEqual(atlasMapView(a.get(m.id)!).crop, { x: 0.1, y: 0.1, w: 0.4, h: 0.7 });
    a.update(m.id, { crop: null });
    assert.equal(a.get(m.id)!.crop, null);
  });
});

test('atlas: a dungeon may be 150 x 150 (and not more)', () => {
  withStore((a) => {
    const m = a.create({ name: 'Nagy', kind: 'battle' });
    a.update(m.id, { battle: { cols: 150, rows: 150, terrain: Array(150).fill('#'.repeat(150)) } });
    const b = a.get(m.id)!.battle!;
    assert.deepEqual([b.cols, b.rows, b.terrain.length, b.terrain[149].length], [150, 150, 150, 150]);
    a.update(m.id, { battle: { cols: 500, rows: 500 } });
    assert.deepEqual([a.get(m.id)!.battle!.cols, a.get(m.id)!.battle!.rows], [150, 150]);
  });
});

test('atlas: the field of view of a battle map is 360 (not stored), 180 or 120', () => {
  withStore((a) => {
    const m = a.create({ name: 'Dungeon', kind: 'battle' });
    assert.equal(a.get(m.id)!.battle!.arc, undefined, 'by default the heroes see all around');
    a.update(m.id, { battle: { arc: 120 } });
    assert.equal(a.get(m.id)!.battle!.arc, 120);
    a.update(m.id, { battle: { feetPerHex: 10 } });
    assert.equal(a.get(m.id)!.battle!.arc, 120, 'another change keeps it');
    a.update(m.id, { battle: { arc: 90 as never } });
    assert.equal(a.get(m.id)!.battle!.arc, undefined, 'anything that is not one of the three means all around');
    a.update(m.id, { battle: { arc: 180 } });
    a.update(m.id, { battle: { arc: 360 } });
    assert.equal(a.get(m.id)!.battle!.arc, undefined, '360 is the default and is left out');
  });
});

test('atlas: a generated map (terrain + entrance from the map generator) is stored as it is', () => {
  withStore((a) => {
    const m = a.create({ name: 'Elveszett erdő', kind: 'battle' });
    const gen = generateTerrain({ biome: 'forest', cols: 44, rows: 32, seed: 'teszt' });
    const saved = a.update(m.id, { battle: { cols: gen.cols, rows: gen.rows, feetPerHex: 5, terrain: gen.terrain, entrance: gen.entrance } });
    assert.equal(saved.battle!.cols, 44);
    assert.equal(saved.battle!.rows, 32);
    assert.deepEqual(saved.battle!.terrain, gen.terrain);
    // the party arrives on open ground
    const e = fractionToCell(44, 32, saved.battle!.entrance.x, saved.battle!.entrance.y);
    assert.equal(parseTerrainRows(saved.battle!.terrain, 44, 32)[`${e.q},${e.r}`], undefined);
  });
});

test('atlas: the furniture of a generated building is kept with its place in the cell and its building', () => {
  withStore((a) => {
    const m = a.create({ name: 'Fogadó', kind: 'battle' });
    const bed = { kind: 'bed', q: 1, r: 1, dx: 0.25, rot: 180, size: 1, effect: 'difficult', of: 'inn:0:0' };
    const odd = { ...bed, q: 2, dx: 7, of: '<b>' };
    a.update(m.id, { battle: { furniture: [bed, odd, { ...bed, q: 900 }] as never } });
    const saved = a.get(m.id)!.battle!.furniture!;
    assert.deepEqual(
      saved.map((f) => [f.kind, f.q, f.dx, f.rot, f.of]),
      [
        ['bed', 1, 0.25, 180, 'inn:0:0'],
        ['bed', 2, 0.5, 180, undefined],
      ],
    );
  });
});

test('the brief of a generated map tells its landscape and whether a settlement stands on it', () => {
  const brief = (kinds: string[]) => {
    const areas = kinds.map((kind) => ({ kind, col: 0, row: 0, w: 38, h: 26 }));
    const { land, town } = atlasBrief({ id: 'm', name: 'Falu', parentId: null, kind: 'battle', gen: { biome: 'meadow', areas } } as unknown as AtlasMap);
    return { land, town };
  };
  assert.deepEqual(brief(['road', 'village']), { land: 'meadow', town: true });
  assert.deepEqual(brief(['house']), { land: 'meadow', town: undefined }); // a lone house is still in the wild
});
