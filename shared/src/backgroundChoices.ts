// What a background lets the player choose, read from its own text (2024 wording): the kind of a tool, and "Equipment: Choose A or B".
import type { BackgroundDef } from './background';
import { TOOLS } from './featRules';

export interface GearEntry {
  name: string;
  qty: number;
  /** "bone dice or a deck of cards": one of these has to be picked. */
  choices?: string[];
}

export interface GearOption {
  key: string; // "A", "B"
  text: string;
  items: GearEntry[];
  gp: number;
}

const GAMING_SETS = ['Dice Set', 'Dragonchess Set', 'Playing Card Set', 'Three-Dragon Ante Set'];
export const INSTRUMENTS = ['Bagpipes', 'Drum', 'Dulcimer', 'Flute', 'Horn', 'Lute', 'Lyre', 'Pan Flute', 'Shawm', 'Viol'];
export const ARTISAN_TOOLS = TOOLS.slice(0, TOOLS.indexOf('Disguise Kit'));

const plain = (s: string) => s.replace(/[’‘]/g, "'");

const TOOL_KINDS: [RegExp, string, readonly string[]][] = [
  [/gaming set/i, 'Gaming Set', GAMING_SETS],
  [/musical instrument/i, 'Musical Instrument', INSTRUMENTS],
  [/artisan's tools/i, "Artisan's Tools", ARTISAN_TOOLS],
];

export interface ToolChoice {
  kind: string;
  options: readonly string[];
  /** The tools the background gives besides the chosen one ("thieves' tools"). */
  rest: string[];
  /** Only a piece of the equipment is left open ("Gaming Set (any)"), the tool proficiency is fixed. */
  gearOnly?: boolean;
}

/**
 * What kind of thing the player has to pick: "Choose one kind of Gaming Set", "One type of gaming set, thieves' tools" (2014), or a
 * "Gaming Set (any)" among the equipment. Null when nothing is left open.
 */
export function backgroundToolChoice(background: Partial<Pick<BackgroundDef, 'tool' | 'text'>> | undefined): ToolChoice | null {
  const parts = plain(background?.tool ?? '')
    .split(/,\s*/)
    .filter(Boolean);
  for (const [at, part] of parts.entries()) {
    if (!/^(choose )?one (kind|type) of [\w' ]+$/i.test(part)) continue;
    const found = TOOL_KINDS.find(([pattern]) => pattern.test(part));
    if (found) return { kind: found[1], options: found[2], rest: parts.filter((_, i) => i !== at) };
  }
  const open = /([\w' ]+?)\s*\(any\)/i.exec(plain(background?.text ?? '').match(/^Equipment:.*$/im)?.[0] ?? '');
  const found = open && TOOL_KINDS.find(([pattern]) => pattern.test(open[1]));
  return found ? { kind: found[1], options: found[2], rest: [], gearOnly: true } : null;
}

/** The tool proficiency as the sheet writes it, with the chosen kind in its place. */
export function backgroundToolText(background: Partial<Pick<BackgroundDef, 'tool' | 'text'>>, chosen: string | undefined): string | undefined {
  const choice = backgroundToolChoice(background);
  return choice && !choice.gearOnly && chosen ? [chosen, ...choice.rest].join(', ') : background.tool;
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
    const counted = /^(.+?)\s*\((\d+) (?:sheets|flasks)\)$/i.exec(entry);
    if (counted) {
      option.items.push({ name: counted[1], qty: Number(counted[2]) });
      continue;
    }
    const many = /^(\d+)\s+(.+)$/.exec(entry);
    option.items.push({ name: many ? many[2] : entry, qty: many ? Number(many[1]) : 1 });
  }
  return option;
}

const NOISE = /Value:\d+(?:\.\d+)?(?:[cseg]p)?\s*Weight:\d+(?:\.\d+)?(?:\s*lbs?)?(?:\s*\(individually\))?/g;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const bare = (s: string) =>
  capital(
    s
      .trim()
      .replace(/^(and|or) /i, '')
      .replace(/^(an?|the) /i, '')
      .replace(/^set of (?=.*clothes|artisan|.*dice)/i, ''),
  );

/** One piece of a 2014 equipment sentence. */
function parsePiece(piece: string): GearEntry | null {
  let text = piece.trim().replace(/^and /i, '');
  if (!text) return null;
  // a list in brackets ("(love letter, lock of hair, or trinket)") is a choice; other brackets are remarks, a single word names the thing
  const bracket = /\s*\(([^()]*)\)/.exec(text);
  if (bracket) {
    const inside = bracket[1];
    const around = (text.slice(0, bracket.index) + text.slice(bracket.index + bracket[0].length)).trim();
    if (/one of your choice/i.test(inside)) {
      const kind = TOOL_KINDS.find(([pattern]) => pattern.test(plain(around)));
      return { name: kind ? `${kind[1]} (any)` : bare(around), qty: 1 };
    }
    if (/,.*\bor\b/i.test(inside) && !/^or\b/i.test(inside)) {
      const options = inside
        .split(/,\s*(?:or\s+)?|\s+or\s+/)
        .map(bare)
        .filter(Boolean);
      const label = bare(around.replace(/ of your choice$/i, ''));
      const own = /of your choice$/i.test(around);
      return { name: label, qty: 1, choices: own ? options : options.map((o) => `${label}: ${o}`) };
    }
    text = /^[\w-]+$/.test(inside) ? text : around;
  }
  const many = /^(\d+) (?!feet\b)(.+)$/.exec(text);
  if (many) return { name: capital(many[2]), qty: Number(many[1]) };
  const either = text.split(/\s+or\s+/);
  // two things ("bone dice or a deck of cards", "a prayer book or prayer wheel"), not two words of one ("your studies or prayers")
  const twoThings = either.length === 2 && (/^(an?) /i.test(either[1]) || either[0].split(' ').some((w) => w.length > 3 && either[1].split(' ').includes(w)));
  if (twoThings) return { name: bare(either[0]), qty: 1, choices: either.map(bare) };
  return { name: bare(text), qty: 1 };
}

/** "Equipment: A crowbar, ..., and a pouch containing 15gp" (2014). */
function parseSentence(line: string): GearOption {
  const text = line.replace(NOISE, '').trim();
  const option: GearOption = { key: 'A', text, items: [], gp: 0 };
  for (const part of text.split(/,(?![^(]*\))/)) {
    let piece = part.trim();
    const money = /\s*(?:containing\s+)?(\d+)\s*gp\b/i.exec(piece);
    if (money) {
      option.gp += Number(money[1]);
      piece = piece.slice(0, money.index).replace(/^and$/i, '');
    }
    const entry = parsePiece(piece);
    if (entry) option.items.push(entry);
  }
  return option;
}

/** The starting equipment to choose between; empty when the background's text has no such line. */
export function backgroundGear(background: Pick<BackgroundDef, 'text'> | undefined): GearOption[] {
  const line = /^Equipment:\s*Choose A or B:\s*\(A\)\s*(.+?);\s*or\s*\(B\)\s*(.+)$/im.exec(background?.text ?? '');
  if (line) return [parseOption('A', line[1]), parseOption('B', line[2])];
  const sentence = /^Equipment:\s*(?!Choose\b)(.+)$/im.exec(background?.text ?? '');
  return sentence ? [parseSentence(sentence[1])] : [];
}

/** "Gaming Set (same as above)" and "Gaming Set (any)" become the tool that was chosen. */
export function gearName(entry: string, kind: string | undefined, chosen: string | undefined): string {
  const bare = entry.replace(/\s*\((same as above|any|your choice)\)$/i, '');
  return chosen && kind && bare !== entry && plain(bare).toLowerCase() === kind.toLowerCase() ? chosen : bare;
}

/** The catalog names the sets of the choice list differently. */
const CATALOG_NAMES: Record<string, string> = {
  'dice set': 'dice',
  'dragonchess set': 'dragonchess',
  'playing card set': 'playing cards',
  'three-dragon ante set': 'three-dragon ante',
};

/** The catalog entry a written item means: "Hooded Lantern" is "Lantern, Hooded", "2 Daggers" are Daggers, "Book (prayers)" is a Book. */
export function findGearItem<T extends { name: string }>(name: string, items: readonly T[]): T | undefined {
  const norm = (s: string) => plain(s).toLowerCase().trim();
  const alias = /\(([\w-]+)\)$/.exec(norm(name))?.[1];
  const known = alias && items.find((i) => norm(i.name) === alias);
  if (known) return known;
  const written = norm(name).replace(/\s*\([^)]*\)$/, '');
  const wanted = CATALOG_NAMES[written] ?? written;
  const forms = [wanted, wanted.replace(/s$/, ''), wanted.replace(/es$/, '')];
  for (const form of forms) {
    const words = form.split(' ');
    const turned = words.length > 1 ? `${words.at(-1)}, ${words.slice(0, -1).join(' ')}` : form;
    const hit = items.find((i) => norm(i.name) === form || norm(i.name) === turned);
    if (hit) return hit;
  }
  // the 2014 tables call it "Leather", the class lists "Leather armor"
  if (/ armor$/.test(wanted)) return items.find((i) => norm(i.name) === wanted.replace(/ armor$/, ''));
  return undefined;
}
