// Benchmark: the server-side cost of a big battle map (state size per client, time per action).
//   npx tsx src/tools/bench-grid.ts 150 150      (columns rows; from the server folder)
import { TERRAINS, hexKey, inBounds, offsetToAxial, reachable, terrainAt } from '@rpg/shared';
import { addMap, addPlayer, createRoom, handleMessage, type Actor } from '../rooms';
import { buildView } from '../roomView';

const COLS = Number(process.argv[2] ?? 150);
const ROWS = Number(process.argv[3] ?? 150);
const dm: Actor = { role: 'dm', playerId: null };
const room = createRoom('BENCH1', 'Bench', 'dnd5e-wow', 'u-dm');
const players = Array.from({ length: 5 }, (_, i) => addPlayer(room, `P${i}`, `u-p${i}`));
const map = addMap(room, 'Nagy', 'big.webp');
handleMessage(room, dm, { type: 'setBattleBackground', mapId: map.id, cols: COLS, rows: ROWS, feetPerHex: 5 });
const t0 = performance.now();

// terrain: ~45% wall in blobs with winding corridors (a cave-like layout), some water
const rows: string[] = [];
for (let r = 0; r < ROWS; r++) {
  let line = '';
  for (let c = 0; c < COLS; c++) {
    const v = Math.sin(c / 7) * Math.cos(r / 9) + Math.sin((c + r) / 13);
    line += v > 0.25 ? '#' : v < -1.1 ? '~' : '.';
  }
  rows.push(line);
}
const tSet = performance.now();
handleMessage(room, dm, { type: 'setTerrainRows', rows });
console.log(
  `setTerrainRows ${COLS}x${ROWS}: ${(performance.now() - tSet).toFixed(1)} ms; walls=${Object.values(room.battle.terrain).filter((x) => x === 'wall').length}`,
);

// the largest connected open region: heroes and enemies live there, so walks are possible
const open: { q: number; r: number }[] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (rows[r][c] === '.') open.push(offsetToAxial(c, r));
const opts = {
  inBounds: (q: number, r: number) => inBounds(COLS, ROWS, q, r),
  cost: (q: number, r: number) => TERRAINS[terrainAt(room.battle.terrain, q, r)].cost,
};
let region = new Set<string>();
const seen = new Set<string>();
for (const start of open) {
  if (seen.has(hexKey(start.q, start.r))) continue;
  const comp = new Set(reachable(start, Infinity, opts).keys());
  for (const k of comp) seen.add(k);
  if (comp.size > region.size) region = comp;
}
const home = open.filter((c) => region.has(hexKey(c.q, c.r)));
console.log(`largest connected open region: ${home.length} cells`);

for (let i = 0; i < 8; i++) handleMessage(room, dm, { type: 'addToken', token: { name: `H${i}`, kind: 'pc', ownerId: players[i % 5].id, ...home[i * 3] } });
for (let i = 0; i < 40; i++) handleMessage(room, dm, { type: 'addToken', token: { name: `E${i}`, kind: 'npc', ...home[200 + i * 25] } });

const player: Actor = { role: 'player', playerId: players[0].id };
const size = (v: unknown) => JSON.stringify(v).length;
const time = (label: string, n: number, fn: () => unknown) => {
  fn();
  const s = performance.now();
  for (let i = 0; i < n; i++) fn();
  console.log(`${label}: ${((performance.now() - s) / n).toFixed(2)} ms`);
};

const dmView = buildView(room, dm, new Set());
const pView = buildView(room, player, new Set());
console.log(
  `state to the DM: ${(size(dmView) / 1024).toFixed(0)} KB (terrain ${(size(dmView.battle.terrainRows) / 1024).toFixed(0)} KB, fog ${(size(dmView.battle.fog) / 1024).toFixed(0)} KB)`,
);
console.log(`state to a player: ${(size(pView) / 1024).toFixed(0)} KB (terrain ${(size(pView.battle.terrainRows) / 1024).toFixed(0)} KB)`);
console.log(`room saved on disk: ${(size(room) / 1024).toFixed(0)} KB`);
time('buildView (DM)', 20, () => buildView(room, dm, new Set()));
time('buildView (player)', 20, () => buildView(room, player, new Set()));

// a long walk for a player: hero 0 to the farthest cell of the region (outside combat the walk is unlimited)
const hero = room.battle.tokens.find((t) => t.name === 'H0')!;
const far = home[home.length - 1];
const w = performance.now();
try {
  handleMessage(room, player.role === 'player' ? player : dm, { type: 'moveToken', id: hero.id, q: far.q, r: far.r });
  console.log(`player walk across the map (path search + discovery): ${(performance.now() - w).toFixed(1)} ms`);
} catch (e) {
  console.log('walk refused:', (e as Error).message);
}
time('moveToken by the DM (teleport + discovery)', 20, () => handleMessage(room, dm, { type: 'moveToken', id: hero.id, q: home[501].q, r: home[501].r }));
handleMessage(room, dm, { type: 'setFog', visionFt: 300 });
time('moveToken + discovery with 300 ft sight (capped at 40 hexes)', 5, () =>
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, q: home[901].q, r: home[901].r }),
);
console.log(`total ${(performance.now() - t0).toFixed(0)} ms`);
