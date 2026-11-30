import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TERRAINS, fractionToCell, hexKey, inBounds, offsetToAxial, parseTerrainRows, reachable, terrainAt } from '@rpg/shared';
import { DEADMINES_GRID, DEADMINES_TERRAIN } from '../src/seed/deadmines-terrain';
import { DEADMINES_ENTRANCE, MAPS, SCENES } from '../src/seed/content';

const { cols, rows } = DEADMINES_GRID;
const terrain = parseTerrainRows(DEADMINES_TERRAIN, cols, rows);

/** The nearest walkable cell to a point of the picture (pins sit on labels, not always exactly on the floor). */
function nearestWalkable(fx: number, fy: number) {
  const at = fractionToCell(cols, rows, fx, fy);
  let best: { q: number; r: number; d: number } | null = null;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const c = offsetToAxial(col, row);
      if (terrainAt(terrain, c.q, c.r) === 'wall') continue;
      const d = (c.q - at.q) ** 2 + (c.r - at.r) ** 2;
      if (!best || d < best.d) best = { ...c, d };
    }
  return best!;
}

test('Deadmines terrain: right size, sealed edge, mostly wall + floor + water', () => {
  assert.equal(DEADMINES_TERRAIN.length, rows);
  for (const line of DEADMINES_TERRAIN) assert.equal(line.length, cols);
  assert.ok(
    DEADMINES_TERRAIN[0].split('').every((c) => c === '#'),
    'top edge is wall',
  );
  assert.ok(
    DEADMINES_TERRAIN.every((l) => l[0] === '#' && l[cols - 1] === '#'),
    'side edges are wall',
  );
  const all = DEADMINES_TERRAIN.join('');
  for (const ch of ['#', '~', '.']) assert.ok(all.split(ch).length - 1 > 200, `has plenty of ${ch}`);
});

test('Deadmines terrain: the whole dungeon is walkable from the entrance (and nothing important is cut off)', () => {
  const start = nearestWalkable(DEADMINES_ENTRANCE.x, DEADMINES_ENTRANCE.y);
  const reach = reachable(start, Infinity, {
    inBounds: (q, r) => inBounds(cols, rows, q, r),
    cost: (q, r) => TERRAINS[terrainAt(terrain, q, r)].cost,
  });
  // every pin of the Deadmines maps and every scene start can be reached on foot
  const spots = [
    ...MAPS.filter((m) => m.name.startsWith('A Halottbánya')).flatMap((m) => m.pins.map((p) => ({ name: p.title, x: p.x, y: p.y }))),
    ...SCENES.filter((s) => s.at).map((s) => ({ name: s.title, x: s.at!.x, y: s.at!.y })),
  ];
  assert.ok(spots.length >= 10);
  for (const s of spots) {
    const cell = nearestWalkable(s.x, s.y);
    assert.ok(reach.has(hexKey(cell.q, cell.r)), `${s.name} is reachable from the entrance`);
  }
  const walkable = DEADMINES_TERRAIN.join('')
    .split('')
    .filter((c) => c !== '#').length;
  assert.ok(reach.size >= walkable * 0.98, `one connected dungeon: ${reach.size} of ${walkable} walkable cells`);
});
