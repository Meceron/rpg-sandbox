import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOMES,
  GEN_LIMITS,
  TERRAIN_CHARS,
  generateTerrain,
  offsetNeighbors,
  renderMap,
  hash2,
  PHOTO_TEXTURES,
  type PhotoSet,
  fractionToCell,
  axialToOffset,
  sanitizeGenSettings,
  genOptionsOf,
  renderOptionsOf,
} from '../src/index';

const WALKABLE = new Set(['.', ',', '+', "'", 'L']); // floor, difficult ground and doors

function piecesOf(rows: string[]): number {
  const R = rows.length;
  const C = rows[0].length;
  const seen = new Set<number>();
  let pieces = 0;
  for (let s = 0; s < R * C; s++) {
    if (seen.has(s) || !WALKABLE.has(rows[Math.floor(s / C)][s % C])) continue;
    pieces++;
    const stack = [s];
    seen.add(s);
    while (stack.length) {
      const i = stack.pop()!;
      for (const [c, r] of offsetNeighbors(i % C, Math.floor(i / C), C, R)) {
        const j = r * C + c;
        if (!seen.has(j) && WALKABLE.has(rows[r][c])) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
  }
  return pieces;
}

test('the generator is deterministic: same seed, same map; another seed, another map', () => {
  for (const b of BIOMES) {
    const a = generateTerrain({ biome: b.id, cols: 40, rows: 30, seed: 5 });
    assert.deepEqual(generateTerrain({ biome: b.id, cols: 40, rows: 30, seed: 5 }), a);
    assert.notDeepEqual(generateTerrain({ biome: b.id, cols: 40, rows: 30, seed: 6 }).terrain, a.terrain);
  }
  // text seeds work as well
  assert.deepEqual(
    generateTerrain({ biome: 'forest', cols: 30, rows: 20, seed: 'Elveszett erdő' }),
    generateTerrain({ biome: 'forest', cols: 30, rows: 20, seed: 'Elveszett erdő' }),
  );
});

test('every generated map is one walkable piece, only uses known terrain characters and has the asked size', () => {
  const known = new Set([TERRAIN_CHARS.floor, TERRAIN_CHARS.wall, TERRAIN_CHARS.water, TERRAIN_CHARS.difficult, TERRAIN_CHARS.door]);
  for (const b of BIOMES)
    for (let seed = 1; seed <= 12; seed++) {
      const t = generateTerrain({ biome: b.id, cols: 45, rows: 32, seed });
      assert.equal(t.terrain.length, 32);
      for (const line of t.terrain) {
        assert.equal(line.length, 45);
        for (const ch of line) assert.ok(known.has(ch), `${b.id}/${seed}: unknown '${ch}'`);
      }
      assert.equal(piecesOf(t.terrain), 1, `${b.id}/${seed}: the walkable ground must be one piece`);
      const e = fractionToCell(t.cols, t.rows, t.entrance.x, t.entrance.y);
      const o = axialToOffset(e.q, e.r);
      assert.equal(t.terrain[o.row][o.col], '.', `${b.id}/${seed}: the entrance stands on open ground`);
    }
});

test('the shares the user asks for are kept (about), and the sliders really change the map', () => {
  const share = (rows: string[], ch: string) => rows.join('').split(ch).length - 1;
  const total = 50 * 36;
  const few = generateTerrain({ biome: 'forest', cols: 50, rows: 36, seed: 9, wall: 0.1 });
  const many = generateTerrain({ biome: 'forest', cols: 50, rows: 36, seed: 9, wall: 0.5 });
  assert.ok(share(few.terrain, '#') / total < 0.2);
  assert.ok(share(many.terrain, '#') / total > 0.4);
  const dry = generateTerrain({ biome: 'swamp', cols: 50, rows: 36, seed: 9, water: 0.05 });
  const wet = generateTerrain({ biome: 'swamp', cols: 50, rows: 36, seed: 9, water: 0.5 });
  assert.ok(share(wet.terrain, '~') > share(dry.terrain, '~') * 3);
});

test('sizes are clamped to what the generator and the grid can take', () => {
  const t = generateTerrain({ biome: 'forest', cols: 3, rows: 500, seed: 1 });
  assert.equal(t.cols, GEN_LIMITS.minCols);
  assert.equal(t.rows, GEN_LIMITS.maxRows);
});

test('the renderer makes a picture that matches the grid, is deterministic and differs by biome', () => {
  const t = generateTerrain({ biome: 'forest', cols: 14, rows: 10, seed: 3 });
  const a = renderMap(t.terrain, t.cols, t.rows, { biome: 'forest', seed: 3, hexPx: 10 });
  // the picture is the grid's bounding box: sqrt(3) * (cols + 0.5) wide, 1.5 * rows + 0.5 tall, in hex sizes
  assert.ok(Math.abs(a.width - Math.sqrt(3) * 14.5 * 10) <= 1);
  assert.ok(Math.abs(a.height - 15.5 * 10) <= 1);
  assert.equal(a.data.length, a.width * a.height * 4);
  assert.ok(
    a.data.every((v, i) => i % 4 !== 3 || v === 255),
    'opaque',
  );
  const again = renderMap(t.terrain, t.cols, t.rows, { biome: 'forest', seed: 3, hexPx: 10 });
  assert.deepEqual(again.data, a.data);
  const swamp = renderMap(t.terrain, t.cols, t.rows, { biome: 'swamp', seed: 3, hexPx: 10 });
  assert.notDeepEqual(swamp.data, a.data);
});

test('the picture shows the terrain: water is blue, open ground is green', () => {
  const cols = 12;
  const rows = 9;
  const mid = (ch: string) => Array.from({ length: rows }, (_, r) => (r < 3 ? ch.repeat(cols) : '.'.repeat(cols)));
  const px = (rowsTxt: string[], biome: string) => {
    const img = renderMap(rowsTxt, cols, rows, { biome, seed: 1, hexPx: 12 });
    const avg = (y0: number, y1: number) => {
      let r = 0,
        g = 0,
        b = 0,
        n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = img.width * 0.2; x < img.width * 0.8; x++) {
          const o = (y * img.width + Math.floor(x)) * 4;
          r += img.data[o];
          g += img.data[o + 1];
          b += img.data[o + 2];
          n++;
        }
      return [r / n, g / n, b / n];
    };
    return { top: avg(8, img.height * 0.18), floor: avg(img.height * 0.6, img.height * 0.9) };
  };
  const water = px(mid('~'), 'forest');
  assert.ok(water.top[2] > water.top[0] + 20, 'water is blue');
  assert.ok(water.floor[1] > water.floor[2], 'open ground is green');
});

test('the biomes: forest, swamp, meadow, desert, snow, coast, cave and mine, each with its own id, slider names and look', () => {
  assert.deepEqual(
    BIOMES.map((b) => b.id),
    ['forest', 'swamp', 'meadow', 'desert', 'snow', 'coast', 'cave', 'mine'],
  );
  const looks = new Set<string>();
  for (const b of BIOMES) {
    assert.ok(b.labels.wall && b.labels.difficult && b.labels.water, b.id);
    const t = generateTerrain({ biome: b.id, cols: 20, rows: 14, seed: 2 });
    looks.add(
      Buffer.from(renderMap(t.terrain, t.cols, t.rows, { biome: b.id, seed: 2, hexPx: 6 }).data)
        .toString('base64')
        .slice(0, 4000),
    );
  }
  assert.equal(looks.size, BIOMES.length, 'every biome paints differently');
});

test('tree size and the decoration layer change only the picture, never the terrain', () => {
  const t = generateTerrain({ biome: 'forest', cols: 16, rows: 12, seed: 4 });
  const draw = (o: { treeScale?: number; decor?: number }) => renderMap(t.terrain, t.cols, t.rows, { biome: 'forest', seed: 4, hexPx: 10, ...o }).data;
  const normal = draw({});
  assert.deepEqual(draw({ treeScale: 1, decor: 1 }), normal, 'the defaults are 1 and 1');
  assert.notDeepEqual(draw({ treeScale: 0.6 }), normal, 'smaller trees');
  assert.notDeepEqual(draw({ treeScale: 1.5 }), normal, 'bigger trees');
  assert.notDeepEqual(draw({ decor: 0 }), normal, 'no decorations');
  assert.deepEqual(draw({ decor: 0 }), draw({ decor: 0 }), 'deterministic');
  // an open meadow with the decorations off is only ground: every pixel stays the same when the trees change
  const open = Array.from({ length: 10 }, () => '.'.repeat(14));
  const bare = (treeScale: number) => renderMap(open, 14, 10, { biome: 'forest', seed: 1, hexPx: 8, treeScale, decor: 0 }).data;
  assert.deepEqual(bare(0.6), bare(1.5));
  const decorated = renderMap(open, 14, 10, { biome: 'forest', seed: 1, hexPx: 8, decor: 1 }).data;
  assert.notDeepEqual(decorated, bare(1), 'decorations appear on open ground');
  // more density, more decorations
  const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
  const dense = renderMap(open, 14, 10, { biome: 'forest', seed: 1, hexPx: 8, decor: 2 }).data;
  assert.ok(diff(dense, bare(1)) > diff(decorated, bare(1)), 'decor 2 paints more than decor 1');
  // a decoration set exists for every biome
  for (const b of BIOMES) assert.ok(b.style.floorScatter.length >= 4, b.id);
});

test('the realistic style: same size and terrain, a different picture, deterministic, every biome', () => {
  for (const b of BIOMES) {
    const t = generateTerrain({ biome: b.id, cols: 16, rows: 12, seed: 6 });
    const draw = (style?: 'cartoon' | 'realistic') => renderMap(t.terrain, t.cols, t.rows, { biome: b.id, seed: 6, hexPx: 10, style });
    const cartoon = draw();
    const real = draw('realistic');
    assert.deepEqual(draw('cartoon').data, cartoon.data, 'cartoon is the default');
    assert.equal(real.width, cartoon.width);
    assert.equal(real.height, cartoon.height);
    assert.notDeepEqual(real.data, cartoon.data, b.id);
    assert.deepEqual(draw('realistic').data, real.data, 'deterministic');
    assert.ok(
      real.data.every((v, i) => i % 4 !== 3 || v === 255),
      'opaque',
    );
  }
});

/** Small made-up photographs: a repeating texture of spots, each in its own colour. */
const photos = Object.fromEntries(
  Object.keys(PHOTO_TEXTURES).map((name, k) => {
    const n = 32;
    const data = new Uint8ClampedArray(n * n * 4);
    for (let i = 0; i < data.length; i += 4) {
      const v = hash2(i, k, 9);
      data.set([60 + 90 * v, 90 + 60 * v, 50 + 8 * k, 255 * v], i);
    }
    return [name, { n, data }];
  }),
) as PhotoSet;

test('the photo style: every biome, its own picture, deterministic; without the photographs the map is drawn as realistic', () => {
  for (const b of BIOMES) {
    const t = generateTerrain({ biome: b.id, cols: 16, rows: 12, seed: 6 });
    const draw = (style: 'photo' | 'realistic', textures?: PhotoSet) =>
      renderMap(t.terrain, t.cols, t.rows, { biome: b.id, seed: 6, hexPx: 10, style, textures });
    const real = draw('realistic');
    const photo = draw('photo', photos);
    assert.equal(photo.width, real.width);
    assert.equal(photo.height, real.height);
    assert.notDeepEqual(photo.data, real.data, b.id);
    assert.deepEqual(draw('photo', photos).data, photo.data, 'deterministic');
    assert.ok(
      photo.data.every((v, i) => i % 4 !== 3 || v === 255),
      'opaque',
    );
    assert.deepEqual(draw('photo').data, real.data, 'no photographs');
    assert.deepEqual(draw('realistic', photos).data, real.data, 'the photographs belong to the photo style only');
  }
});

test('the photo style: a tree, a rock and a cave wall cast a shadow away from the sun (to the south-east)', () => {
  for (const [biome, far] of [
    ['forest', 1.5],
    ['meadow', 1.15],
    ['cave', 1.15],
  ] as const) {
    const cols = 15;
    const rows = 11;
    const rowsTxt = Array.from({ length: rows }, (_, r) => (r === 5 ? '.......#.......' : '.'.repeat(cols)));
    const draw = (txt: string[]) => renderMap(txt, cols, rows, { biome, seed: 3, hexPx: 16, style: 'photo', decor: 0, textures: photos });
    const [img, open] = [draw(rowsTxt), draw(rowsTxt.map(() => '.'.repeat(cols)))];
    const x0 = ((7.5 + 0.5) / (cols + 0.5)) * img.width;
    const y0 = ((5 * 1.5 + 1) / (1.5 * rows + 0.5)) * img.height;
    /** How much darker the ground around a point (hex sizes from the wall) is than without the wall. */
    const darker = (dx: number, dy: number) => {
      const sum = (i: typeof img) => {
        let s = 0;
        for (let y = -3; y <= 3; y++)
          for (let x = -3; x <= 3; x++) {
            const o = (Math.round(y0 + dy * 16 + y) * i.width + Math.round(x0 + dx * 16 + x)) * 4;
            s += i.data[o] + i.data[o + 1] + i.data[o + 2];
          }
        return s;
      };
      return sum(open) / sum(img);
    };
    assert.ok(darker(far * 0.7, far * 0.72) > darker(-far * 0.9, -far * 0.9) + 0.1, biome);
  }
});

test('the realistic style has no outlines: along a terrain border the colour changes smoothly', () => {
  // left half water, right half open ground; the biggest step between two neighbouring pixels on a middle row
  const cols = 14;
  const rows = 8;
  const rowsTxt = Array.from({ length: rows }, () => '~'.repeat(cols / 2) + '.'.repeat(cols / 2));
  const step = (style: 'cartoon' | 'realistic') => {
    const img = renderMap(rowsTxt, cols, rows, { biome: 'forest', seed: 2, hexPx: 14, style, decor: 0 });
    const y = Math.floor(img.height / 2);
    let max = 0;
    for (let x = 1; x < img.width; x++) {
      const a = (y * img.width + x) * 4;
      const b = a - 4;
      max = Math.max(max, Math.abs(img.data[a] - img.data[b]) + Math.abs(img.data[a + 1] - img.data[b + 1]) + Math.abs(img.data[a + 2] - img.data[b + 2]));
    }
    return max;
  };
  assert.ok(step('realistic') < step('cartoon'), 'the realistic border is softer than the outlined cartoon one');
});

test('caves and mines are carved out of rock: mostly wall, one piece, closed all around', () => {
  for (const id of ['cave', 'mine']) {
    for (let seed = 1; seed <= 12; seed++) {
      const t = generateTerrain({ biome: id, cols: 50, rows: 34, seed });
      const all = t.terrain.join('');
      const walls = all.split('#').length - 1;
      assert.ok(walls / all.length > 0.4, `${id}/${seed}: mostly rock (${walls / all.length})`);
      assert.ok(all.length - walls > 60, `${id}/${seed}: there is something to walk on`);
      assert.ok(t.terrain[0].split('').every((ch) => ch === '#') && t.terrain[33].split('').every((ch) => ch === '#'), 'closed at the top and bottom');
      assert.ok(
        t.terrain.every((line) => line[0] === '#' && line[49] === '#'),
        'closed at the sides',
      );
    }
  }
});

test('a mine has rooms joined by corridors with doors; the doors are on the walkable ground', () => {
  let doors = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const t = generateTerrain({ biome: 'mine', cols: 50, rows: 34, seed });
    doors += t.terrain.join('').split('+').length - 1;
    assert.equal(piecesOf(t.terrain), 1, `mine/${seed}: one piece (doors count as open)`);
  }
  assert.ok(doors >= 12, `doors appear (${doors})`);
});

test('solid rock is painted into the ground (no sprites): walls are rock coloured and the open ground next to a wall is shaded', () => {
  const cols = 12;
  const rows = 9;
  const txt = Array.from({ length: rows }, (_, r) => (r < 4 ? '#'.repeat(cols) : '.'.repeat(cols)));
  for (const style of ['cartoon', 'realistic'] as const) {
    const img = renderMap(txt, cols, rows, { biome: 'cave', seed: 1, hexPx: 16, style, decor: 0 });
    const lum = (y: number) => {
      let s = 0;
      for (let x = img.width * 0.3; x < img.width * 0.7; x++) {
        const o = (y * img.width + Math.floor(x)) * 4;
        s += img.data[o] + img.data[o + 1] + img.data[o + 2];
      }
      return s / (img.width * 0.4);
    };
    const border = Math.round(((4 * 1.5 + 0.5) / (1.5 * rows + 0.5)) * img.height);
    assert.ok(lum(border + 3) < lum(img.height - 8), `${style}: the floor under a wall to its north is in shadow`);
  }
});

test('generator settings: cleaned from anything, and the options they give match the generator', () => {
  assert.equal(sanitizeGenSettings(null), null);
  assert.equal(sanitizeGenSettings({ biome: 'nincs' }), null, 'an unknown biome');
  const s = sanitizeGenSettings({ biome: 'cave', seed: 42, cols: 1, rows: 1000, treeScale: 0, decorDensity: 99, water: 5, style: 'x' })!;
  assert.equal(s.seed, '42');
  assert.equal(s.cols, GEN_LIMITS.minCols);
  assert.equal(s.rows, GEN_LIMITS.maxRows);
  assert.equal(s.treeScale, 0.5);
  assert.equal(s.decorDensity, 2);
  assert.equal(s.water, 0.8);
  assert.equal(s.style, 'cartoon');
  assert.equal(s.wall, undefined, 'a missing share stays the biome default');
  assert.deepEqual(sanitizeGenSettings(s), s, 'cleaning is idempotent');
  assert.equal(sanitizeGenSettings({ biome: 'cave', style: 'photo' })!.style, 'photo');
  assert.deepEqual(generateTerrain(genOptionsOf(s)), generateTerrain({ biome: 'cave', cols: s.cols, rows: s.rows, seed: '42', water: 0.8 }));
  assert.equal(renderOptionsOf({ ...s, decorOn: false }, 9).decor, 0, 'decor off = no decor');
});

test('a hand-edited layout (doors, locks, a painted wall) is drawn again at its own size', () => {
  const t = generateTerrain({ biome: 'mine', cols: 30, rows: 20, seed: 'kézi' });
  const edited = t.terrain.map((line, r) => (r === 10 ? line.slice(0, 5) + "+L'" + line.slice(8) : line));
  const img = renderMap(edited, 30, 20, { biome: 'mine', seed: 'kézi', hexPx: 8 });
  const plain = renderMap(t.terrain, 30, 20, { biome: 'mine', seed: 'kézi', hexPx: 8 });
  assert.equal(img.width, plain.width);
  assert.equal(img.height, plain.height);
});

/** The connected bodies of water, biggest first; fords count as part of the river they cross when `fords` is set. */
function watersOf(rows: string[], fords = false): number[][] {
  const C = rows[0].length;
  const all = rows.join('');
  const wet = (i: number) => all[i] === '~' || (fords && all[i] === ',');
  const seen = new Set<number>();
  const out: number[][] = [];
  for (let s = 0; s < all.length; s++) {
    if (seen.has(s) || !wet(s)) continue;
    const body = [s];
    seen.add(s);
    for (let k = 0; k < body.length; k++)
      for (const [c, r] of offsetNeighbors(body[k] % C, Math.floor(body[k] / C), C, rows.length)) {
        const j = r * C + c;
        if (!seen.has(j) && wet(j)) {
          seen.add(j);
          body.push(j);
        }
      }
    out.push(body);
  }
  return out.sort((a, b) => b.length - a.length);
}

test('water as a river or as lakes: the asked share, one walkable piece, in every biome and size', () => {
  for (const b of BIOMES)
    for (const waterForm of ['river', 'lake'] as const)
      for (const [cols, rows] of [
        [44, 30],
        [24, 40],
        [12, 10],
      ])
        for (const water of [undefined, 0.2, 0.8])
          for (let seed = 1; seed <= 4; seed++) {
            const name = `${b.id}/${waterForm}/${cols}x${rows}/${water}/${seed}`;
            const t = generateTerrain({ biome: b.id, cols, rows, seed, water, waterForm });
            assert.deepEqual(generateTerrain({ biome: b.id, cols, rows, seed, water, waterForm }), t, name);
            assert.equal(piecesOf(t.terrain), 1, `${name}: one piece`);
            const e = fractionToCell(t.cols, t.rows, t.entrance.x, t.entrance.y);
            const o = axialToOffset(e.q, e.r);
            assert.equal(t.terrain[o.row][o.col], '.', `${name}: the entrance`);
            if (b.id !== 'mine' && water === 0.2 && cols > 12) {
              const got = watersOf(t.terrain).flat().length / (cols * rows);
              assert.ok(got > 0.13 && got < 0.25, `${name}: water share ${got}`);
            }
          }
});

test('a river runs from one side of the map to the other, lakes are a few round bodies', () => {
  const [cols, rows] = [50, 36];
  for (const biome of ['forest', 'swamp', 'meadow', 'desert'])
    for (let seed = 1; seed <= 8; seed++) {
      const make = (waterForm: 'river' | 'lake') => generateTerrain({ biome, cols, rows, seed, water: 0.08, difficult: 0, waterForm }).terrain;
      const river = watersOf(make('river'), true)[0].map((i) => Math.floor(i / cols));
      assert.equal(new Set(river).size, rows, `${biome}/${seed}: the river crosses every row`);
      const lakes = watersOf(make('lake')).filter((l) => l.length > 5);
      assert.ok(lakes.length >= 1 && lakes.length <= 4, `${biome}/${seed}: ${lakes.length} lakes`);
      for (const l of lakes) {
        const h = new Set(l.map((i) => Math.floor(i / cols))).size;
        const w = new Set(l.map((i) => i % cols)).size;
        assert.ok(l.length > 0.4 * w * h, `${biome}/${seed}: a lake is compact`);
      }
    }
});

test('the water form in the settings: kept when known, dropped when not, absent = the map as it always was', () => {
  const base = { biome: 'forest', seed: '4', cols: 30, rows: 20 };
  const river = sanitizeGenSettings({ ...base, waterForm: 'river' })!;
  assert.equal(river.waterForm, 'river');
  assert.deepEqual(sanitizeGenSettings(river), river);
  assert.deepEqual(generateTerrain(genOptionsOf(river)), generateTerrain({ ...base, waterForm: 'river' }));
  const plain = sanitizeGenSettings({ ...base, waterForm: 'óceán' })!;
  assert.ok(!('waterForm' in plain));
  assert.deepEqual(generateTerrain(genOptionsOf(plain)), generateTerrain(base));
  assert.equal(
    generateTerrain({ ...base, water: 0, waterForm: 'lake' })
      .terrain.join('')
      .includes('~'),
    false,
    'no water asked, no lake',
  );
});

test('a coast: the sea lies along one side that is not the south, the seed picks it, and the dunes leave the beach free', () => {
  const [cols, rows] = [44, 32];
  const sides = new Set<string>();
  for (let seed = 1; seed <= 16; seed++) {
    const { terrain } = generateTerrain({ biome: 'coast', cols, rows, seed });
    const wet = (cells: string[]) => cells.filter((ch) => ch === '~').length / cells.length;
    const side = {
      n: wet([...terrain[0]]),
      s: wet([...terrain[rows - 1]]),
      w: wet(terrain.map((l) => l[0])),
      e: wet(terrain.map((l) => l[cols - 1])),
    };
    const sea = (['n', 'e', 'w'] as const).filter((k) => side[k] > 0.95);
    assert.equal(sea.length, 1, `${seed}: one side is all sea ${JSON.stringify(side)}`);
    sides.add(sea[0]);
    const bodies = watersOf(terrain);
    assert.ok(bodies[0].length > 0.95 * bodies.flat().length, `${seed}: one sea, not ponds`);
    let shore = 0;
    let dunes = 0;
    terrain.forEach((line, r) =>
      [...line].forEach((ch, c) => {
        if ((ch !== '.' && ch !== ',') || !offsetNeighbors(c, r, cols, rows).some(([cc, rr]) => terrain[rr][cc] === '~')) return;
        shore++;
        if (ch === ',') dunes++;
      }),
    );
    assert.ok(dunes < 0.2 * shore, `${seed}: ${dunes} dunes on ${shore} shore cells`);
  }
  assert.deepEqual([...sides].sort(), ['e', 'n', 'w']);
});

test('a river on a coast runs into the sea', () => {
  for (const [cols, rows] of [
    [44, 30],
    [30, 44],
  ])
    for (let seed = 1; seed <= 8; seed++) {
      const { terrain } = generateTerrain({ biome: 'coast', cols, rows, seed, waterForm: 'river', difficult: 0 });
      const sea = watersOf(terrain, true)[0];
      const along = new Set(sea.map((i) => (cols >= rows ? Math.floor(i / cols) : i % cols)));
      assert.equal(along.size, Math.min(cols, rows), `${cols}x${rows}/${seed}: from the sea to the far side`);
    }
});

test('the look of snow and coast: white ground with a cold cast, sand at the sea and grass farther inland', () => {
  const [cols, rows] = [24, 20];
  const rowsTxt = Array.from({ length: rows }, (_, r) => (r < 4 ? '~' : '.').repeat(cols));
  for (const style of ['cartoon', 'realistic'] as const) {
    const mean = (biome: string, y0: number, y1: number) => {
      const img = renderMap(rowsTxt, cols, rows, { biome, seed: 1, hexPx: 10, style, decor: 0 });
      const sum = [0, 0, 0];
      let n = 0;
      for (let i = Math.floor(img.height * y0) * img.width; i < Math.floor(img.height * y1) * img.width; i++, n++)
        for (const k of [0, 1, 2]) sum[k] += img.data[i * 4 + k];
      return sum.map((v) => v / n);
    };
    const [sr, , sb] = mean('snow', 0.5, 0.9);
    assert.ok(sr > 180 && sb > sr, `${style}: snow`);
    const [br, bg, bb] = mean('coast', 0.25, 0.33);
    assert.ok(br > bg && bg > bb, `${style}: sand`);
    const [ir, ig] = mean('coast', 0.75, 0.95);
    assert.ok(ig > ir, `${style}: grass`);
  }
});
