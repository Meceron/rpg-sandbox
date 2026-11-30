import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PIN_KINDS } from '@rpg/shared';
import { CONTINENTS, WORLD_FILE, ZONES, ZONE_BY_KEY } from '../src/seed/zones';

test('zones: every zone has a unique key and picture, on one of the two continents', () => {
  assert.equal(new Set(ZONES.map((z) => z.key)).size, ZONES.length);
  assert.equal(new Set(ZONES.map((z) => z.file.toLowerCase())).size, ZONES.length, 'one picture per zone');
  assert.ok(!ZONES.some((z) => z.file.toLowerCase() === WORLD_FILE));
  assert.deepEqual([ZONES.filter((z) => z.continent === 'kalimdor').length, ZONES.filter((z) => z.continent === 'eastern').length], [17, 21]);
  for (const z of ZONES) assert.ok(z.continent in CONTINENTS, z.key);
});

test('zones: pins are valid, inside the picture and the links lead somewhere', () => {
  for (const z of ZONES) {
    assert.ok(z.pins.length >= 4, `${z.name} has pins`);
    assert.ok(z.at.x >= 0 && z.at.x <= 1 && z.at.y >= 0 && z.at.y <= 1, `${z.name}: position on the world map`);
    for (const p of z.pins) {
      assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, `${z.name}/${p.title}: coordinates`);
      assert.ok(p.kind in PIN_KINDS, `${z.name}/${p.title}: pin kind`);
      assert.ok(p.title || p.to, `${z.name}: a pin needs a title or a link`);
      if (p.to) assert.ok(p.to === 'deadmines' || ZONE_BY_KEY.has(p.to), `${z.name}: link to ${p.to}`);
      assert.notEqual(p.to, z.key, `${z.name} does not link to itself`);
    }
  }
});

test('zones: the whole world can be walked - every zone is reachable from every other through the neighbour links', () => {
  const next = new Map(ZONES.map((z) => [z.key, new Set(z.pins.flatMap((p) => (p.to && p.to !== 'deadmines' ? [p.to] : [])))]));
  // links count both ways: a border seen from one side is walkable from the other (the DM travels from either map)
  for (const [a, set] of [...next]) for (const b of set) next.get(b)!.add(a);
  for (const start of ['barrens', 'elwynn']) {
    const seen = new Set([start]);
    for (const k of seen) for (const n of next.get(k) ?? []) seen.add(n);
    const lost = ZONES.filter((z) => z.continent === ZONE_BY_KEY.get(start)!.continent && !seen.has(z.key)).map((z) => z.name);
    assert.deepEqual(lost, [], `unreachable from ${start}`);
  }
});

test('zones: the deadmines pin is in Westfall', () => {
  assert.ok(ZONE_BY_KEY.get('westfall')!.pins.some((p) => p.to === 'deadmines' && p.kind === 'dungeon'));
});

test('continents: crops are inside the world map', () => {
  for (const c of Object.values(CONTINENTS)) {
    assert.ok(c.crop.x >= 0 && c.crop.y >= 0 && c.crop.x + c.crop.w <= 1 && c.crop.y + c.crop.h <= 1);
    for (const z of ZONES)
      if (z.continent && CONTINENTS[z.continent] === c) {
        assert.ok(
          z.at.x >= c.crop.x && z.at.x <= c.crop.x + c.crop.w && z.at.y >= c.crop.y && z.at.y <= c.crop.y + c.crop.h,
          `${z.name} lies inside its continent's view`,
        );
      }
  }
});
