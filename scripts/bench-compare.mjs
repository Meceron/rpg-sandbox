// Compares two `bench-hexmap.mjs --json` results (the base branch and the pull request) and fails on a slowdown.
// Prints a Markdown table (CI appends it to the job summary) and exits with 1 when a scenario got slower than the limits.
//   node scripts/bench-compare.mjs base.json head.json [--mean 1.2] [--p95 1.3] [--over50 3]
// A scenario is slower when its mean frame time is above base × mean + 1 ms, its p95 frame time above base × p95 + 5 ms,
// or it has more than `over50` frames over 50 ms beyond the base. The slack in ms keeps the 16.7 ms vsync frames from tripping it.
import { existsSync, readFileSync } from 'node:fs';

const [basePath, headPath] = process.argv.slice(2, 4);
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const limit = { mean: arg('mean', 1.2), p95: arg('p95', 1.3), over50: arg('over50', 3) };

if (!headPath || !existsSync(headPath)) {
  console.error('usage: node scripts/bench-compare.mjs base.json head.json');
  process.exit(2);
}
const head = JSON.parse(readFileSync(headPath, 'utf8'));
const base = existsSync(basePath) ? JSON.parse(readFileSync(basePath, 'utf8')) : null;

const lines = [`### Térkép-benchmark (HexMap, ${head.query}, CPU ×${head.cpu}, ${head.runs} futás)`, ''];
const slower = [];
if (!base) {
  lines.push('A cél-ágon nincs mérés (nincs rajta a benchmark), ezért nincs összevetés.', '');
  lines.push('| eset | átlag (ms) | p95 (ms) | max (ms) | >50 ms |', '|---|---|---|---|---|');
  for (const [k, h] of Object.entries(head.merged)) lines.push(`| ${k} | ${h.meanFrame} | ${h.p95Frame} | ${h.maxFrame} | ${h.framesOver50ms} |`);
} else {
  lines.push('| eset | átlag (ms) cél → PR | p95 (ms) cél → PR | max (ms) cél → PR | >50 ms cél → PR | |', '|---|---|---|---|---|---|');
  for (const [k, h] of Object.entries(head.merged)) {
    const b = base.merged[k];
    if (!b) {
      lines.push(`| ${k} | – → ${h.meanFrame} | – → ${h.p95Frame} | – → ${h.maxFrame} | – → ${h.framesOver50ms} | új |`);
      continue;
    }
    const why = [];
    if (h.meanFrame > b.meanFrame * limit.mean + 1) why.push('átlag');
    if (h.p95Frame > b.p95Frame * limit.p95 + 5) why.push('p95');
    if (h.framesOver50ms > b.framesOver50ms + limit.over50) why.push('>50 ms');
    if (why.length) slower.push(`${k} (${why.join(', ')})`);
    const mark = why.length ? '❌ lassabb' : '✅';
    lines.push(
      `| ${k} | ${b.meanFrame} → ${h.meanFrame} | ${b.p95Frame} → ${h.p95Frame} | ${b.maxFrame} → ${h.maxFrame} | ${b.framesOver50ms} → ${h.framesOver50ms} | ${mark} |`,
    );
  }
  lines.push('');
  lines.push(
    slower.length
      ? `**Lassulás:** ${slower.join('; ')}. Határ: átlag > cél × ${limit.mean} + 1 ms, p95 > cél × ${limit.p95} + 5 ms, vagy ${limit.over50}-nál több új 50 ms feletti képkocka.`
      : 'Nincs lassulás a cél-ághoz képest.',
  );
}
console.log(lines.join('\n'));
process.exit(slower.length ? 1 : 0);
