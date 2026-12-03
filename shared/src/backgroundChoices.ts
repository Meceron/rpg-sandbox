// What a background lets the player choose, read from its own text (2024 wording): the kind of a tool, and "Equipment: Choose A or B".
import type { BackgroundDef } from './background';
import { TOOLS } from './featRules';

export interface GearEntry {
  name: string;
  qty: number;
}

export interface GearOption {
  key: string; // "A", "B"
  text: string;
  items: GearEntry[];
  gp: number;
}

const GAMING_SETS = ['Dice Set', 'Dragonchess Set', 'Playing Card Set', 'Three-Dragon Ante Set'];
const INSTRUMENTS = ['Bagpipes', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol'];
const ARTISAN_TOOLS = TOOLS.slice(0, TOOLS.indexOf('Disguise Kit'));

const plain = (s: string) => s.replace(/[’‘]/g, "'");

const TOOL_KINDS: [RegExp, string, readonly string[]][] = [
  [/gaming set/i, 'Gaming Set', GAMING_SETS],
  [/musical instrument/i, 'Musical Instrument', INSTRUMENTS],
  [/artisan's tools/i, "Artisan's Tools", ARTISAN_TOOLS],
];

/** "Choose one kind of Gaming Set": the kinds to choose from; null when the tool is fixed (or there is none). */
export function backgroundToolChoice(background: Pick<BackgroundDef, 'tool'> | undefined): { kind: string; options: readonly string[] } | null {
  const tool = plain(background?.tool ?? '');
  if (!/^(choose )?one (kind|type) of [\w' ]+$/i.test(tool)) return null;
  const found = TOOL_KINDS.find(([pattern]) => pattern.test(tool));
  return found ? { kind: found[1], options: found[2] } : null;
}

function parseOption(key: string, text: string): GearOption {
  const option: GearOption = { key, text: text.trim(), items: [], gp: 0 };
  // commas inside brackets belong to the entry
  for (const part of text.split(/,(?![^(]*\))/)) {
    const entry = part.trim();
    if (!entry) continue;
    const gold = /^(\d+)\s*GP$/i.exec(entry);
    if (gold) {
      option.gp += Number(gold[1]);
      continue;
    }
    const many = /^(\d+)\s+(.+)$/.exec(entry);
    option.items.push({ name: many ? many[2] : entry, qty: many ? Number(many[1]) : 1 });
  }
  return option;
}

/** The starting equipment to choose between; empty when the background's text has no such line. */
export function backgroundGear(background: Pick<BackgroundDef, 'text'> | undefined): GearOption[] {
  const line = /^Equipment:\s*Choose A or B:\s*\(A\)\s*(.+?);\s*or\s*\(B\)\s*(.+)$/im.exec(background?.text ?? '');
  return line ? [parseOption('A', line[1]), parseOption('B', line[2])] : [];
}

/** "Gaming Set (same as above)" and "Gaming Set (any)" become the tool that was chosen. */
export function gearName(entry: string, kind: string | undefined, chosen: string | undefined): string {
  const bare = entry.replace(/\s*\((same as above|any|your choice)\)$/i, '');
  return chosen && kind && bare !== entry && plain(bare).toLowerCase() === kind.toLowerCase() ? chosen : bare;
}

/** The catalog entry a written item means: "Hooded Lantern" is "Lantern, Hooded", "2 Daggers" are Daggers. */
export function findGearItem<T extends { name: string }>(name: string, items: readonly T[]): T | undefined {
  const norm = (s: string) => plain(s).toLowerCase().trim();
  const wanted = norm(name);
  const forms = [wanted, wanted.replace(/s$/, ''), wanted.replace(/es$/, '')];
  for (const form of forms) {
    const words = form.split(' ');
    const turned = words.length > 1 ? `${words.at(-1)}, ${words.slice(0, -1).join(' ')}` : form;
    const hit = items.find((i) => norm(i.name) === form || norm(i.name) === turned);
    if (hit) return hit;
  }
  return undefined;
}
