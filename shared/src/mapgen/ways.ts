// Winding roads and rivers. Such an area is still a plain rectangle, the box around the whole way; `bend` tells how far the way lies
// from the box's upper (or left) side at every BEND_STEP-th cell of its length. Between those it runs in a smooth curve, and it is as
// wide as the box less its biggest bend.

export const BEND_STEP = 4;

/** How far the way lies from the side of its box at a point of its length (cells, also between two of them). */
export function bendAt(bend: number[], x: number): number {
  const t = Math.max(0, Math.min(bend.length - 1, x / BEND_STEP));
  const i = Math.min(bend.length - 1, Math.floor(t));
  const f = t - i;
  return bend[i] + ((bend[i + 1] ?? bend[i]) - bend[i]) * f * f * (3 - 2 * f);
}

/** The same for a cell: whole cells. */
export const bendCell = (bend: number[] | undefined, x: number): number => (bend ? Math.round(bendAt(bend, x)) : 0);

type Range = [from: number, to: number];

/**
 * The bends of a way of a length. `range`: the least and biggest bend at a point; `flat`: the stretches where it runs straight on.
 * It never turns more than half a cell to a cell on average, so a way two cells wide stays in one piece.
 */
export function wander(length: number, range: (x: number) => Range, flat: Range[], rnd: () => number): number[] {
  const clamp = (v: number, [lo, hi]: Range) => Math.max(lo, Math.min(hi, v));
  const out: number[] = [];
  let dir = rnd() < 0.5 ? 1 : -1;
  for (let i = 0; i < Math.ceil((length - 1) / BEND_STEP) + 1; i++) {
    const x = i * BEND_STEP;
    const [lo, hi] = range(x);
    if (!i) {
      out.push(lo + Math.floor(rnd() * (hi - lo + 1)));
      continue;
    }
    const was = out[i - 1];
    const by = rnd() < 0.7 ? 2 : 1;
    if (rnd() < 0.25) dir = -dir;
    if (flat.some(([a, b]) => x - BEND_STEP <= b && x >= a)) {
      out.push(was);
      continue;
    }
    if (clamp(was + dir, [lo, hi]) === was) dir = -dir;
    out.push(clamp(was + dir * by, [lo, hi]));
  }
  return out;
}

/** Bends counted from their least one, which is where the box begins; without any bend there is nothing to keep. */
export function boxed(bend: number[]): { least: number; most: number; bend?: number[] } {
  const least = Math.min(...bend);
  const most = Math.max(...bend);
  return { least, most, ...(most > least ? { bend: bend.map((b) => b - least) } : {}) };
}

/** Clean bends from an untrusted source, for a box of a length and a depth; none when they mean nothing. */
export function fitBend(bend: unknown, length: number, depth: number): number[] | undefined {
  if (!Array.isArray(bend) || !bend.every((b) => typeof b === 'number' && Number.isFinite(b))) return undefined;
  const list = (bend as number[]).slice(0, Math.ceil((length - 1) / BEND_STEP) + 1).map((b) => Math.max(0, Math.min(depth - 1, Math.round(b))));
  return list.some((b) => b > 0) ? list : undefined;
}
