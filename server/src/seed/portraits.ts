// Generated portraits for the demo heroes: a coat-of-arms badge per character (the class emblem on the class colour, a rim
// in the race's colour). Drawn by code with the tiny painter of the demo maps, so there is no artwork to license; a player
// replaces it with their own picture whenever they like (the portrait editor of the character sheet).
import { Canvas, hash01, type RGB } from './png';

const SIZE = 256;
const C = SIZE / 2;

const GOLD: RGB = [226, 196, 108];
const PALE: RGB = [244, 236, 214];

/** The colour of the badge's field per class (anything unknown gets a slate). */
const CLASS_COLOR: Record<string, RGB> = {
  mage: [44, 84, 150],
  warrior: [128, 38, 34],
  paladin: [176, 138, 52],
  priest: [200, 196, 176],
  rogue: [52, 56, 70],
  shaman: [30, 104, 118],
  druid: [60, 112, 52],
  hunter: [82, 104, 56],
  warlock: [92, 44, 112],
};
/** The rim: the race. */
const RACE_COLOR: Record<string, RGB> = {
  human: [70, 110, 190],
  elf: [128, 88, 176],
  orc: [72, 130, 64],
  dwarf: [176, 108, 52],
  goblin: [150, 176, 48],
  tauren: [150, 104, 70],
  troll: [60, 140, 150],
  undead: [112, 124, 112],
};

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, f: number): RGB => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];

/** The emblem of a class in the middle of the badge. */
function emblem(cv: Canvas, cls: string, c: RGB): void {
  switch (cls) {
    case 'mage': // an eight-rayed star (the arcane spark)
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? 66 : 44;
        cv.line(C - Math.cos(a) * r, C - Math.sin(a) * r, C + Math.cos(a) * r, C + Math.sin(a) * r, i % 2 === 0 ? 9 : 6, c);
      }
      cv.ellipse(C, C, 18, 18, c);
      cv.ellipse(C, C, 8, 8, [44, 84, 150]);
      break;
    case 'warrior': // two crossed swords
      for (const s of [-1, 1]) {
        cv.line(C - 56 * s, C - 60, C + 56 * s, C + 52, 9, c);
        cv.line(C - 22 * s, C + 22 - 6, C - 40 * s, C + 4 + 14, 8, c);
        cv.line(C + 56 * s - 18 * s, C + 52 + 18, C + 56 * s + 18 * s, C + 52 - 18, 8, c);
      }
      break;
    case 'paladin': // a shield with a cross
      cv.polyline(
        [
          [C - 52, C - 56],
          [C + 52, C - 56],
          [C + 52, C + 6],
          [C, C + 64],
          [C - 52, C + 6],
          [C - 52, C - 56],
        ],
        8,
        c,
      );
      cv.line(C, C - 40, C, C + 36, 11, c);
      cv.line(C - 28, C - 12, C + 28, C - 12, 11, c);
      break;
    case 'priest': // a sun with a cross
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        cv.line(C + Math.cos(a) * 40, C + Math.sin(a) * 40, C + Math.cos(a) * 66, C + Math.sin(a) * 66, 6, c);
      }
      cv.ellipse(C, C, 36, 36, shade(c, 0.9));
      cv.line(C, C - 24, C, C + 26, 8, [90, 80, 50]);
      cv.line(C - 18, C - 6, C + 18, C - 6, 8, [90, 80, 50]);
      break;
    case 'rogue': // two daggers, points down, and a half mask
      for (const s of [-1, 1]) {
        cv.line(C + 34 * s, C - 56, C + 8 * s, C + 50, 9, c);
        cv.line(C + 34 * s - 18, C - 40, C + 34 * s + 18, C - 40, 8, c);
      }
      cv.ellipse(C, C + 14, 30, 14, shade(c, 0.45));
      break;
    case 'shaman': // a lightning bolt over a wave
      cv.polyline(
        [
          [C + 14, C - 64],
          [C - 22, C + 2],
          [C + 6, C + 2],
          [C - 14, C + 60],
        ],
        11,
        c,
      );
      for (let i = 0; i < 3; i++)
        cv.polyline(
          Array.from({ length: 9 }, (_, k) => [C - 60 + k * 15, C + 62 + Math.sin(k * 1.1 + i) * 5 - i * 7] as [number, number]),
          4,
          mix(c, [90, 150, 190], 0.5),
        );
      break;
    default: // a diamond
      cv.polyline(
        [
          [C, C - 60],
          [C + 50, C],
          [C, C + 60],
          [C - 50, C],
          [C, C - 60],
        ],
        9,
        c,
      );
  }
}

/** A 256 x 256 PNG badge for a hero. The same name, race and class always make the same picture. */
export function portraitFor(name: string, raceId: string, classId: string): Buffer {
  const base = CLASS_COLOR[classId] ?? [74, 80, 96];
  const rim = RACE_COLOR[raceId] ?? [120, 120, 130];
  const seed = [...name].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) | 0, 7);
  const cv = new Canvas(SIZE, SIZE, shade(base, 0.45));
  // the field: lighter in the middle (a glow), with a soft diagonal sheen
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - C, y - C) / C;
      const sheen = 0.9 + 0.2 * ((x + y) / (2 * SIZE));
      cv.set(x, y, shade(mix(shade(base, 1.25), shade(base, 0.45), Math.min(1, d * 1.05)), sheen));
    }
  // the rim of the race's colour with a gold line inside it
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - C, y - C);
      if (d > C - 16) cv.set(x, y, shade(rim, 0.75 + 0.35 * hash01(x >> 2, y >> 2, seed) * 0.4 + 0.2 * (1 - d / C)));
      else if (d > C - 22 && d <= C - 16) cv.set(x, y, GOLD);
      else if (d > C - 27 && d <= C - 24) cv.set(x, y, shade(GOLD, 0.7));
    }
  // rivets round the rim
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 + Math.PI / 12;
    cv.ellipse(C + Math.cos(a) * (C - 8), C + Math.sin(a) * (C - 8), 3.2, 3.2, shade(GOLD, 0.9));
  }
  emblem(cv, classId, PALE);
  return cv
    .noise(6, seed & 0xff)
    .vignette(0.25)
    .toPng();
}

// ---------- uploading ----------

interface Hero {
  id: string;
  name: string;
  raceId: string;
  classId: string;
  portrait?: string;
}

/** Give every hero of the account that has no picture yet a generated one (through the real upload route). Returns how many. */
export async function seedPortraits(base: string, token: string, log: (s: string) => void = console.log, force = false): Promise<number> {
  const res = await fetch(`${base}/api/characters`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`karakterek: HTTP ${res.status}`);
  let n = 0;
  for (const c of (await res.json()) as Hero[]) {
    if (c.portrait && !force) continue;
    const up = await fetch(`${base}/api/characters/${encodeURIComponent(c.id)}/portrait`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: portraitFor(c.name, c.raceId, c.classId),
    });
    if (!up.ok) throw new Error(`${c.name}: a kép feltöltése nem sikerült (HTTP ${up.status})`);
    n++;
    log(`  karakterkép: ${c.name}`);
  }
  return n;
}
