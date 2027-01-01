// A HexMap on a synthetic, large battle map, for the frame-time benchmark (scripts/bench-hexmap.mjs).
// Query: ?cols=150&rows=150&fog=1&bg=1&dm=0
import { createRoot } from 'react-dom/client';
import { type BattleView, type TokenView, offsetToAxial } from '@rpg/shared';
import { HexMap } from '../src/HexMap';
import '../src/styles.css';

const q = new URLSearchParams(location.search);
const cols = Number(q.get('cols') ?? 150);
const rows = Number(q.get('rows') ?? 150);
const isDm = q.get('dm') === '1';

// deterministic pseudo-random terrain: walls, water and rough ground in patches
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const terrainRows: string[] = [];
const fogRows: string[] = [];
for (let r = 0; r < rows; r++) {
  let line = '';
  let fog = '';
  for (let c = 0; c < cols; c++) {
    const v = rnd();
    line += v < 0.12 ? '#' : v < 0.17 ? '~' : v < 0.24 ? ',' : v < 0.245 ? '+' : '.';
    const d = Math.hypot(c - cols / 2, r - rows / 2);
    fog += d < 20 ? '2' : d < 45 ? '1' : '0';
  }
  terrainRows.push(line);
  fogRows.push(fog);
}

const tokens: TokenView[] = Array.from({ length: 40 }, (_, i) => {
  const { q: tq, r: tr } = offsetToAxial(Math.floor(cols / 2 - 10 + (i % 8) * 3), Math.floor(rows / 2 - 8 + Math.floor(i / 8) * 3));
  return {
    id: `t${i}`,
    name: `Token ${i}`,
    kind: i < 4 ? 'pc' : 'npc',
    ownerId: i < 4 ? 'p1' : null,
    q: tq,
    r: tr,
    color: ['#c33', '#36c', '#3a3', '#cc3'][i % 4],
    hp: 20,
    maxHp: 20,
    ac: 12,
    speed: 30,
    initBonus: 0,
    initiative: null,
    conditions: [],
  } as TokenView;
});

const battle = {
  cols,
  rows,
  terrainRows,
  locks: {},
  tokens,
  chests: [],
  passages: [],
  furniture: [],
  zones: [],
  combat: { active: false, round: 1, turnTokenId: null },
  backgroundImage: q.get('bg') === '0' ? null : 'bench.jpg',
  background: q.get('bg') === '0' ? null : { mapId: 'bench', opacity: 1 },
  fog: q.get('fog') === '0' ? null : { enabled: true, visionFt: 60, arc: 360, rows: fogRows },
} as unknown as BattleView;

// a big generated picture as the background (like an uploaded battle map)
function backgroundUrl(): string | null {
  if (!battle.backgroundImage) return null;
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = 3600;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `hsl(${(i * 37) % 360} 40% ${30 + (i % 30)}%)`;
    g.fillRect(rnd() * c.width, rnd() * c.height, 20 + rnd() * 200, 20 + rnd() * 200);
  }
  return c.toDataURL('image/jpeg', 0.85);
}

const noop = () => undefined;
createRoot(document.getElementById('root')!).render(
  <HexMap
    battle={battle}
    rulesetId="dnd5e"
    isDm={isDm}
    playerId="p1"
    selectedId={q.get('sel') === '1' ? 't0' : null}
    onSelect={noop}
    onMove={noop}
    paintBrush={null}
    onPaint={noop}
    imageUrl={backgroundUrl()}
  />,
);
(window as unknown as { benchReady: boolean }).benchReady = true;
