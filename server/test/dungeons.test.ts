import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_LIMITS, TERRAIN_CHARS, parseTerrainRows } from '@rpg/shared';
import { WOW_MAPS } from '../src/import/maps';
import { DUNGEONS, dungeonImage, dungeonLayout } from '../src/seed/dungeons';
import { ZONES } from '../src/seed/zones';

test('dungeons: every dungeon has a picture to import and a layout of the right size', () => {
  assert.equal(new Set(DUNGEONS.map((d) => d.key)).size, DUNGEONS.length);
  assert.equal(new Set(DUNGEONS.map((d) => d.name)).size, DUNGEONS.length);
  for (const d of DUNGEONS) {
    assert.ok(dungeonImage(d), `${d.name}: the picture is in WOW_MAPS`);
    assert.ok(
      WOW_MAPS.some((m) => m.key === d.image.replace('-player', '-dm')),
      `${d.name}: the DM version is listed too`,
    );
    const l = dungeonLayout(d);
    assert.ok(l, `${d.name}: layout`);
    assert.ok(
      l.cols >= GRID_LIMITS.minCols && l.cols <= GRID_LIMITS.maxCols && l.rows >= GRID_LIMITS.minRows && l.rows <= GRID_LIMITS.maxRows,
      `${d.name}: grid size`,
    );
    assert.equal(l.terrain.length, l.rows, `${d.name}: one terrain row per grid row`);
    for (const row of l.terrain) {
      assert.equal(row.length, l.cols, `${d.name}: row width`);
      assert.match(row, /^[.#]+$/, `${d.name}: only floor and wall`);
    }
    const cells = parseTerrainRows(l.terrain, l.cols, l.rows);
    assert.ok(Object.keys(cells).length > l.cols, `${d.name}: it has walls`);
    assert.ok(l.terrain.join('').includes(TERRAIN_CHARS.floor), `${d.name}: it has floor`);
    assert.ok(l.entrance.x >= 0 && l.entrance.x <= 1 && l.entrance.y >= 0 && l.entrance.y <= 1, `${d.name}: entrance`);
    assert.equal(l.feetPerHex, 10, `${d.name}: the maps print 1 square = 10 feet`);
  }
});

test('dungeons: the pin that leads in sits on a zone the zone importer makes', () => {
  const zoneNames = new Set([...ZONES.map((z) => z.name), 'Azeroth']);
  for (const d of DUNGEONS) {
    assert.ok(zoneNames.has(d.parent), `${d.name}: parent ${d.parent}`);
    const zone = ZONES.find((z) => z.name === d.parent);
    if (d.pin && zone)
      assert.ok(
        zone.pins.some((p) => p.kind === 'dungeon' && d.pin!.test(p.title)),
        `${d.parent} has a pin for ${d.name}`,
      );
  }
});
