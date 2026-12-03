// The two D&D 5e wikis (dnd5e.wikidot.com = the 2014 rules, dnd2024.wikidot.com = the 2024 rules), as downloaded pages -> catalog entries:
// spells (with the numbers the casting needs), magic items, and the mundane weapons, armor and gear of the equipment tables.
// A wiki page is plain HTML with one regular shape per kind of page, so a spell page is turned into the same raw record the 5etools
// importer reads (spells.ts: convertSpell), which finds the attack / save / damage / healing / area from it, so both sources cast alike.
import {
  SKILLS,
  type Ability,
  type BackgroundDef,
  type FeatCategory,
  type FeatDef,
  type ItemCategory,
  type ItemDef,
  type SpellDef,
  BACKGROUND_TEXT_MAX,
} from '@rpg/shared';
import { convertSpell } from './spells';

export type Edition = '2014' | '2024';

// ---------- HTML ----------

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
  hellip: '…',
};

export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** The text of a piece of HTML: tags dropped, entities decoded, `<br>` a line break, runs of blanks one space. */
export function textOf(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

/** The HTML inside the wiki page's content `<div>` (up to its matching end tag). */
export function pageContent(html: string): string | null {
  const start = html.indexOf('id="page-content">');
  if (start < 0) return null;
  const from = start + 'id="page-content">'.length;
  let depth = 1;
  for (const m of html.slice(from).matchAll(/<(\/?)div\b[^>]*>/gi)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, from + m.index);
  }
  return html.slice(from);
}

/** The page's name: the `<title>` without the site's name after the last " - ". */
export function pageTitle(html: string): string {
  const t = decode(/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim();
  const i = t.lastIndexOf(' - ');
  return (i > 0 ? t.slice(0, i) : t).trim();
}

export interface Block {
  kind: 'p' | 'h' | 'list' | 'table';
  text: string;
  html: string;
}

/** The content as a flat list of blocks: paragraphs, headings, lists and tables, in order. */
export function blocks(content: string): Block[] {
  const out: Block[] = [];
  // the hover boxes of the 2014 wiki ("crowbar [Value:2gp Weight:5lbs]") are not part of the sentence
  const plain = content.replace(/<span class="hover">([\s\S]*?)<span>[^<]*<\/span><\/span>/gi, '$1');
  for (const m of plain.matchAll(/<(p|h[1-6]|ul|ol|table)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'table') out.push({ kind: 'table', text: '', html: inner });
    else if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((li) => `• ${textOf(li[1]).replace(/\s*\n\s*/g, ' ')}`);
      if (items.length) out.push({ kind: 'list', text: items.join('\n'), html: inner });
    } else {
      const text = textOf(inner);
      if (text) out.push({ kind: tag === 'p' ? 'p' : 'h', text, html: inner });
    }
  }
  return out;
}

/** The rows of a table, each a list of cell texts; `head` marks a row that holds only header cells. */
export function tableRows(html: string): { cells: string[]; head: boolean }[] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((tr) => {
      const cells = [...tr[1].matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi)];
      return { cells: cells.map((c) => textOf(c[2])), head: cells.length > 0 && cells.every((c) => c[1].toLowerCase() === 'th') };
    })
    .filter((r) => r.cells.length);
}

// ---------- books ----------

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The codes of the books the wikis name; a book that is not here gets the initials of its title (so it still has a source of its own). */
const BOOKS: [RegExp, string, string?][] = [
  [/^player'?s handbook$/i, 'PHB', 'XPHB'],
  [/^dungeon master'?s guide( 2024)?$/i, 'DMG', 'XDMG'],
  [/^xanathar'?s guide to everything$/i, 'XGE'],
  [/^tasha'?s cauldron of everything$/i, 'TCE'],
  [/^explorer'?s guide to wildemount$/i, 'EGW'],
  [/^fizban'?s treasury of dragons$/i, 'FTD'],
  [/^volo'?s guide to monsters$/i, 'VGM'],
  [/^mordenkainen'?s tome of foes$/i, 'MTF'],
  [/^guildmaster'?s guide to ravnica$/i, 'GGR'],
  [/^acquisitions inc(orporated|\.)?$/i, 'AI'],
  [/^strixhaven: a curriculum of chaos$/i, 'SCC'],
  [/^the book of many things$/i, 'BMT'],
  [/^bigby presents:? ?-? ?glory of the giants$/i, 'BGG'],
  [/^world of warcraft$/i, 'WoW'],
];

/** The source code of a "Source: ..." line ("Xanathar's Guide to Everything/Elemental Evil Player's Companion" = the first book). */
export function sourceCode(line: string | null, edition: Edition): string {
  const first = decode(line ?? '')
    .replace(/^source:\s*/i, '')
    .split(/\s*\/\s*|,\s+(?=[A-Z])/)[0]
    .replace(/\.$/, '')
    .trim();
  if (!first) return edition === '2024' ? 'HB24' : 'HB14';
  for (const [re, old, current] of BOOKS) if (re.test(first)) return edition === '2024' ? (current ?? old) : old;
  const words = first
    .replace(/^the\s+/i, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w && !/^(of|and|the|to|in|a)$/i.test(w));
  return (
    words
      .map((w) => (/^\d+$/.test(w) ? w : w[0].toUpperCase()))
      .join('')
      .slice(0, 8) || (edition === '2024' ? 'HB24' : 'HB14')
  );
}

const sourceLine = (bs: Block[]): string | null => bs.find((b) => b.kind === 'p' && /^Source:/i.test(b.text))?.text ?? null;

// ---------- spells ----------

const SCHOOLS: Record<string, string> = {
  abjuration: 'A',
  conjuration: 'C',
  divination: 'D',
  enchantment: 'E',
  evocation: 'V',
  illusion: 'I',
  necromancy: 'N',
  transmutation: 'T',
};
const DAMAGE_TYPES = 'Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder';
const CONDITIONS = 'Blinded|Charmed|Deafened|Frightened|Grappled|Incapacitated|Invisible|Paralyzed|Petrified|Poisoned|Prone|Restrained|Stunned|Unconscious';
const ABILITIES = 'Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma';

type J = Record<string, any>;

function rangeOf(raw: string): J {
  const s = raw.trim().toLowerCase();
  const own = /^self\s*\((\d+)[- ]?(?:foot|feet|ft\.?)[- ]*(?:radius[- ]*)?(radius|cone|line|cube|sphere|hemisphere|emanation|cylinder)?\)/.exec(s);
  if (own) {
    const shape = own[2] ?? 'radius';
    if (shape !== 'cylinder') return { type: shape, distance: { type: 'feet', amount: Number(own[1]) } };
  }
  if (s.startsWith('self')) return { type: 'point', distance: { type: 'self' } };
  if (s.startsWith('touch')) return { type: 'point', distance: { type: 'touch' } };
  if (s.startsWith('sight')) return { type: 'point', distance: { type: 'sight' } };
  const feet = /^(\d[\d,]*)\s*(?:feet|foot|ft)/.exec(s);
  if (feet) return { type: 'point', distance: { type: 'feet', amount: Number(feet[1].replace(/,/g, '')) } };
  const miles = /^(\d+)\s*miles?/.exec(s);
  if (miles) return { type: 'point', distance: { type: 'miles', amount: Number(miles[1]) } };
  return { type: 'special' };
}

function timeOf(raw: string): J[] {
  const m = /^(?:(\d+)\s+)?(bonus action|action|reaction|round|minute|hour|day)s?\b\s*,?\s*(.*)$/i.exec(raw.trim());
  if (!m) return [{ number: 1, unit: 'action' }];
  const unit = m[2].toLowerCase() === 'bonus action' ? 'bonus' : m[2].toLowerCase();
  const condition = unit === 'reaction' ? m[3].replace(/^or ritual\b[,\s]*/i, '').trim() : '';
  return [{ number: m[1] ? Number(m[1]) : 1, unit, ...(condition ? { condition } : {}) }];
}

function durationOf(raw: string): J[] {
  const s = raw.trim();
  const concentration = /concentration/i.test(s);
  if (/^instantaneous/i.test(s)) return [{ type: 'instant' }];
  if (/^until dispelled/i.test(s)) return [{ type: 'permanent' }];
  const m = /(\d+)\s*(round|minute|hour|day)s?/i.exec(s);
  if (m) return [{ type: 'timed', duration: { type: m[2].toLowerCase(), amount: Number(m[1]) }, ...(concentration ? { concentration: true } : {}) }];
  return [{ type: 'special', ...(concentration ? { concentration: true } : {}) }];
}

function componentsOf(raw: string): J {
  const open = raw.indexOf('(');
  const head = open >= 0 ? raw.slice(0, open) : raw;
  const material = open >= 0 ? raw.slice(open + 1, raw.lastIndexOf(')') > open ? raw.lastIndexOf(')') : undefined).trim() : '';
  return { v: /\bV\b/.test(head), s: /\bS\b/.test(head), ...(/\bM\b/.test(head) ? { m: material || '–' } : {}) };
}

/** Dice in the text become the tags the spell importer reads: damage dice with their type, any other dice as plain dice. */
function tagDice(text: string, types?: string[]): string {
  const damage = new RegExp(`\\b(\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?)(\\s+(?:${DAMAGE_TYPES}))(?=\\s+damage)`, 'gi');
  const tagged = text.replace(damage, (_m, dice: string, type: string) => {
    types?.push(type.trim().toLowerCase());
    return `{@damage ${dice}}${type}`;
  });
  return tagged.replace(/\{@damage [^}]*\}|\b\d+d\d+(?:\s*[+-]\s*\d+)?\b/g, (m) => (m.startsWith('{') ? m : `{@dice ${m}}`));
}

const HIGHER = /^(?:using a higher[- ]level spell slot|at higher levels|cantrip upgrade)\.?\s*/i;

export interface WikiResult<T> {
  entry: T | null;
  warning?: string;
}

/** A spell page of either wiki: the spell as a catalog entry (`null` when the page is no spell, e.g. a list or a school page). */
export function parseSpell(html: string, edition: Edition, slugHint = ''): WikiResult<SpellDef> {
  const content = pageContent(html);
  if (!content) return { entry: null };
  const bs = blocks(content);
  const name = pageTitle(html);
  const fieldBlock = bs.find((b) => b.kind === 'p' && /Casting Time:/i.test(b.text));
  // "Level 3 Evocation (Sorcerer, Wizard)" / "3rd-level evocation" / "Evocation cantrip": a paragraph of its own, or the first line of the fields'
  const header = bs.find((b) => b.kind === 'p' && /^(?:(?:level\s+)?\d(?:st|nd|rd|th)?(?:-level)?\s+[a-z]+|[a-z]+\s+cantrip)\b/i.test(b.text));
  if (!fieldBlock || !header) return { entry: null };
  const field = (label: string): string => new RegExp(`${label}:\\s*([^\\n]*)`, 'i').exec(fieldBlock.text)?.[1].trim() ?? '';

  const lead = header.text.split('\n')[0].replace(/\s*\[[^\]]*\]/g, '');
  const cantrip = /^([a-z]+)\s+cantrip/i.exec(lead);
  const leveled = /^(?:level\s+)?(\d)(?:st|nd|rd|th)?(?:-level)?\s+([a-z]+)/i.exec(lead);
  const school = SCHOOLS[(cantrip?.[1] ?? leveled?.[2] ?? '').toLowerCase()];
  if (!school || (!cantrip && !leveled)) return { entry: null, warning: `${name}: nem ismerem a fejlécet: ${lead.slice(0, 60)}` };
  const classes = (/\(([^)]*)\)/.exec(lead)?.[1] ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && !/^ritual$/i.test(c));

  const typesSeen: string[] = [];
  const bodyBlocks = bs.filter((b) => b !== fieldBlock && b !== header && !/^source:/i.test(b.text) && b.kind !== 'h' && !/^spell lists\.?/i.test(b.text));
  const entries: string[] = [];
  const higher: string[] = [];
  for (const b of bodyBlocks) {
    if (b.kind === 'table') continue;
    if (HIGHER.test(b.text)) higher.push(tagDice(b.text.replace(HIGHER, '')));
    else entries.push(tagDice(b.text, typesSeen));
  }
  const rawText = entries.join(' ');
  const plain = rawText.replace(/\{@\w+ ([^}|]*)\}/g, '$1');
  const whole = `${plain} ${higher.join(' ').replace(/\{@\w+ ([^}|]*)\}/g, '$1')}`;
  // the 2014 wiki lists the classes in a paragraph of its own: "Spell Lists. Sorcerer, Wizard"
  const lists = bs.find((b) => /^spell lists\.?/i.test(b.text))?.text.replace(/^spell lists\.?\s*/i, '');
  if (lists)
    classes.push(
      ...lists
        .split(/,\s*/)
        .map((c) => c.replace(/\s*\[[^\]]*\]/g, '').trim())
        .filter((c) => c && !classes.includes(c)),
    );

  const raw: J = {
    name,
    source: sourceCode(sourceLine(bs), edition),
    level: cantrip ? 0 : Number(leveled![1]),
    school,
    time: timeOf(field('Casting Time')),
    range: rangeOf(field('Range')),
    components: componentsOf(field('Components')),
    duration: durationOf(field('Duration')),
    entries,
    ...(higher.length ? { entriesHigherLevel: higher } : {}),
  };
  if (/\britual\b/i.test(lead) || /\britual\b/i.test(field('Casting Time'))) raw.meta = { ritual: true };
  if (typesSeen.length) raw.damageInflict = typesSeen;

  const attack = /\b(melee|ranged) spell attack\b/i.exec(plain);
  if (attack) raw.spellAttack = [attack[1].toLowerCase() === 'melee' ? 'M' : 'R'];
  const save = new RegExp(`\\b(${ABILITIES}) saving throw`, 'i').exec(plain);
  if (save) raw.savingThrow = [save[1].toLowerCase()];

  // the conditions it inflicts: only for a spell with an attack or a save, and only where the text says the target gets / is it
  if (attack || save) {
    const found: string[] = [];
    const inflict = new RegExp(
      `(?<!(?:can't|cannot|can not|isn't|not|immune to|immunity to|ends?|removes?|suppress(?:es)?|from|against|cure[sd]?|and)\\s+(?:be\\s+)?(?:the\\s+)?)\\b(?:(?:has|have|gains?|becomes?|is|are|be|being)\\s+(?:the\\s+)?|(?:fail(?:s|ed)?|failure)[^.]{0,80}?\\s+(?:the\\s+)?)(${CONDITIONS})\\b`,
      'gi',
    );
    // sentence by sentence: only one that is about a failed save, a hit or a save says who gets the condition (not "can't be Charmed by ...")
    for (const sentence of plain.split(/(?<=[.!?])\s+/)) {
      if (
        !/\b(fail|fails|failed|failure|hit|hits|saving throw|succeed|succeeds)\b/i.test(sentence) ||
        /\b(immune|immunity|protect|can't|cannot|can’t|against)\b/i.test(sentence)
      )
        continue;
      for (const m of sentence.matchAll(inflict)) found.push(m[1].toLowerCase());
    }
    if (found.length) raw.conditionInflict = [...new Set(found)];
  }

  // a cantrip grows with the character level: "increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10)"
  if (cantrip) {
    const base = /\{@damage ([^}]+)\}/.exec(rawText)?.[1].replace(/\s+/g, '');
    const steps = [...whole.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+level)?\s*\((\d+d\d+)\)/g)];
    if (base && steps.length >= 2)
      raw.scalingLevelDice = { label: 'damage', scaling: { 1: base, ...Object.fromEntries(steps.map((s) => [Number(s[1]), s[2]])) } };
  }

  const spell = convertSpell(raw, []);
  if (!spell) return { entry: null, warning: `${name}: nem alakítható varázslattá${slugHint ? ` (${slugHint})` : ''}` };
  if (classes.length) spell.classes = classes;
  // the 2014 text often gives an area with no shape word ("each creature in a 20-foot radius"): a sphere around a point (or around the caster)
  if (!spell.area) {
    const r = /\b(?:creatures?|objects?|targets?)\b[^.]{0,60}?\b(\d+)-foot[- ]radius\b(?!\s*(?:sphere|cylinder|hemisphere|emanation))/i.exec(plain);
    if (r && Number(r[1]) > 0)
      spell.area = { shape: 'sphere', size: Number(r[1]), origin: raw.range?.distance?.type === 'self' || raw.range?.type === 'radius' ? 'self' : 'point' };
  }
  return { entry: spell };
}

// ---------- items ----------

const RARITY = /\b(very rare|uncommon|common|rare|legendary|artifact)\b/i;
const ITEM_TYPES = /^(wondrous item|weapon|armor|shield|potion|ring|rod|staff|wand|scroll|ammunition|adventuring gear|tool|vehicle|mount)\b/i;

function categoryOf(type: string): ItemCategory {
  const t = type.toLowerCase();
  if (t.startsWith('weapon')) return /ammunition/.test(t) ? 'ammo' : 'weapon';
  if (t.startsWith('armor')) return /\bshield\b/.test(t) ? 'shield' : 'armor';
  if (t.startsWith('shield')) return 'shield';
  if (t.startsWith('ammunition')) return 'ammo';
  for (const c of ['potion', 'ring', 'rod', 'staff', 'wand', 'scroll'] as const) if (t.startsWith(c)) return c;
  if (t.startsWith('wondrous')) return 'wondrous';
  if (t.startsWith('tool')) return 'tool';
  if (t.startsWith('vehicle')) return 'vehicle';
  if (t.startsWith('mount')) return 'mount';
  return 'other';
}

/** The text of the page after the header, for reading at the table: paragraphs, bullets, and the rows of a table in one line each. */
function bodyText(bs: Block[], skip: Block[], opts: { headings?: boolean; max?: number } = {}): string {
  const max = opts.max ?? 2500;
  const lines: string[] = [];
  for (const b of bs) {
    if (skip.includes(b) || (b.kind === 'h' && !opts.headings)) continue;
    if (b.kind === 'table') for (const r of tableRows(b.html)) lines.push(r.cells.join(' | '));
    else lines.push(b.text);
  }
  const text = lines.join('\n');
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/** A magic item page of either wiki. */
export function parseMagicItem(html: string, edition: Edition): WikiResult<ItemDef> {
  const content = pageContent(html);
  if (!content) return { entry: null };
  const bs = blocks(content);
  const name = pageTitle(html);
  const source = bs.find((b) => b.kind === 'p' && /^source:/i.test(b.text));
  const header = bs.find((b) => b.kind === 'p' && b !== source && b.text.length < 200 && !b.text.includes('\n'));
  if (!name || !header || !ITEM_TYPES.test(header.text)) return { entry: null };

  const outsideParens = header.text.replace(/\([^)]*\)/g, ' ');
  const type = header.text.split(/,\s*(?![^(]*\))/)[0];
  const category = categoryOf(type);
  const attune = /requires attunement(?:\s+by\s+([^)]*))?/i.exec(header.text);
  const rarity = RARITY.exec(outsideParens)?.[1].toLowerCase() ?? 'varies';
  const plus = /\+(\d)\b/.exec(name)?.[1];
  const bonus = plus
    ? category === 'weapon' || category === 'ammo'
      ? `+${plus} fegyver`
      : category === 'armor' || category === 'shield'
        ? `+${plus} AC`
        : undefined
    : undefined;
  const code = sourceCode(source?.text ?? null, edition);
  return {
    entry: {
      id: `${slug(name)}-${code.toLowerCase()}`,
      name,
      source: code,
      category,
      kind: 'item',
      rarity,
      dexCap: null,
      properties: [],
      mastery: [],
      ...(attune ? { attune: attune[1]?.trim() ?? '' } : {}),
      ...(bonus ? { bonus } : {}),
      text: bodyText(bs, [source ?? header, header]),
    },
  };
}

// ---------- equipment tables ----------

const COIN_CP: Record<string, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

export function costCp(s: string): number | undefined {
  const m = /^([\d,]+(?:\.\d+)?)\s*(cp|sp|ep|gp|pp)\b/i.exec(s.trim());
  return m ? Math.round(Number(m[1].replace(/,/g, '')) * COIN_CP[m[2].toLowerCase()]) : undefined;
}

export function weightLb(s: string): number | undefined {
  const m = /^(?:(\d+)\s+)?(\d+)\/(\d+)\s*lb|^(\d+(?:\.\d+)?)\s*lb/i.exec(s.replace(/\u00a0/g, ' ').trim());
  if (!m) return undefined;
  return m[4] ? Number(m[4]) : Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]);
}

/** "Finesse, light, thrown (20/60)" -> ["Finesse", "Light", "Thrown (20/60)"] (commas inside parentheses stay). */
function propertiesOf(s: string): string[] {
  if (!s || /^[-—–]+$/.test(s.trim())) return [];
  return s
    .split(/,\s*(?![^(]*\))/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1));
}

const cap = (s: string): string => s.replace(/\*+$/, '').trim();

/** The weapon, armor and gear tables of an equipment page (Weapons, Armor, Adventuring Gear, Tools). */
export function parseEquipment(html: string, edition: Edition, kind: 'weapons' | 'armor' | 'gear' | 'tools'): { items: ItemDef[]; warnings: string[] } {
  const content = pageContent(html);
  const items: ItemDef[] = [];
  const warnings: string[] = [];
  if (!content) return { items, warnings };
  const source = edition === '2024' ? 'XPHB' : 'PHB';
  let heading = '';
  const seen = new Set<string>();
  for (const b of blocks(content)) {
    if (b.kind === 'h') {
      heading = b.text;
      continue;
    }
    if (b.kind !== 'table') continue;
    const rows = tableRows(b.html);
    const headRow = rows.find((r) => r.head && r.cells.length >= 3);
    if (!headRow) continue;
    const col = (re: RegExp): number => headRow.cells.findIndex((c) => re.test(c.toLowerCase()));
    // a gear table names its first column after what it lists ("Common Item", "Arcane Focus", "Tool Set", "Equipment Pack")
    const iName = kind === 'gear' || kind === 'tools' ? 0 : col(/^(name|armor|weapon|item)$/);
    if (iName < 0) continue;
    const iText = col(/^(function|contents|description)/);
    const [iCost, iDmg, iWt, iProps, iMastery, iAc, iStr, iStealth] = [
      col(/^cost/),
      col(/^damage/),
      col(/^weight/),
      col(/^propert/),
      col(/^mastery/),
      col(/armor class|^ac\b/),
      col(/^strength/),
      col(/^stealth/),
    ];
    const title = rows.find((r) => r.head && r.cells.length === 1)?.cells[0] ?? '';
    const isWeapon = iDmg >= 0 && kind === 'weapons';
    const isArmor = iAc >= 0 && kind === 'armor';
    const isGear = (kind === 'gear' || kind === 'tools') && iCost >= 0;
    if (!isWeapon && !isArmor && !isGear) continue;
    // the weapon tables of the 2014 page also list setting books' weapons (Forgotten Realms ...): only the core tables are PHB
    if (isWeapon && !/^(simple|martial|ammunition)/i.test(heading) && !/^(simple|martial|ammunition)/i.test(title)) continue;
    for (const r of rows) {
      if (r.head || r.cells.length < headRow.cells.length - 1) continue;
      // some gear rows carry their description in the name cell: "Acid (vial)", an empty line, "* As an action ..."
      const [first, ...rest] = (r.cells[iName] ?? '')
        .split('\n')
        .map((l) => l.replace(/^\*\s*/, '').trim())
        .filter(Boolean);
      const name = cap(first ?? '');
      if (!name || seen.has(name.toLowerCase())) continue;
      const at = (i: number): string => (i >= 0 ? (r.cells[i] ?? '').trim() : '');
      const dash = (s: string): string => (/^[-—–]+$/.test(s) ? '' : s);
      const base = {
        id: `${slug(name)}-${source.toLowerCase()}`,
        name,
        source,
        rarity: '',
        dexCap: null as number | null,
        mastery: [] as string[],
        text: (iText >= 0 ? at(iText) : rest.join(' ')).slice(0, 1500),
        weight: weightLb(at(iWt)),
        valueCp: costCp(at(iCost)),
      };
      if (isWeapon) {
        const dmg = /^(\d+d\d+|\d+)\s+(\w+)/.exec(at(iDmg));
        const ammo = /^ammunition/i.test(heading) || /^ammunition/i.test(title);
        items.push({
          ...base,
          category: ammo ? 'ammo' : 'weapon',
          kind: 'item',
          damage: dmg ? `${dmg[1]} ${dmg[2].toLowerCase()}` : undefined,
          properties: propertiesOf(at(iProps)),
          mastery: dash(at(iMastery)) ? [at(iMastery)] : [],
        });
      } else if (isArmor) {
        const acText = at(iAc);
        const shield = /^\+\s*(\d+)/.exec(acText) ?? (/^shield$/i.test(name) ? /(\d+)/.exec(acText) : null);
        const m = /^(\d+)(?:\s*\+\s*dex modifier(?:\s*\(max\s*(\d+)\))?)?/i.exec(acText);
        if (!shield && !m) {
          warnings.push(`${name}: nem értem az AC-t: ${acText}`);
          continue;
        }
        const strength = /(\d+)/.exec(at(iStr))?.[1];
        items.push({
          ...base,
          category: shield ? 'shield' : 'armor',
          kind: shield ? 'shield' : 'armor',
          ac: shield ? Number(shield[1]) : Number(m![1]),
          dexCap: shield ? null : !/dex/i.test(acText) ? 0 : m![2] ? Number(m![2]) : null,
          ...(strength ? { strength: Number(strength) } : {}),
          properties: /disadvantage/i.test(at(iStealth)) ? ['Stealth hátrány'] : [],
        });
      } else {
        items.push({ ...base, category: kind === 'tools' ? 'tool' : 'gear', kind: 'item', properties: [] });
      }
      seen.add(name.toLowerCase());
    }
  }
  return { items, warnings };
}

// ---------- backgrounds and feats ----------

const ABILITY_BY_NAME: Record<string, Ability> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

/** The pieces both kinds of page share: the name, the book, and the text after the source line (without the headings). */
function entryPage(html: string, edition: Edition): { name: string; source: string; bs: Block[]; lines: string[] } | null {
  const content = pageContent(html);
  if (!content) return null;
  const all = blocks(content);
  const src = all.find((b) => /^source:/i.test(b.text));
  const bs = all.filter((b) => b !== src);
  const name = pageTitle(html);
  const lines = bs.flatMap((b) => b.text.split('\n')).filter(Boolean);
  return name && src ? { name, source: sourceCode(src.text, edition), bs, lines } : null;
}

/** A background page of either wiki (no source line: a list or a rules page, not a background). */
export function parseBackground(html: string, edition: Edition): WikiResult<BackgroundDef> {
  const page = entryPage(html, edition);
  if (!page) return { entry: null };
  const field = (label: RegExp): string => {
    const line = page.lines.find((l) => label.test(l));
    return line ? line.replace(label, '').trim() : '';
  };
  const skillText = field(/^skill proficienc(?:y|ies)\s*:/i);
  const abilityText = field(/^ability scores?\s*:/i);
  const feat = field(/^feat\s*:/i);
  const tool = field(/^tool proficienc(?:y|ies)\s*:/i);
  if (!skillText && !feat) return { entry: null };
  // "Insight and Religion" / "Insight, Religion"; a free choice ("plus one of ...") stays in the text only
  const fixed = skillText.split(/\b(?:plus|and (?:one|two)|choose|your choice)\b/i)[0];
  const skills = SKILLS.filter((s) => new RegExp(`\\b${s.id.replace(/-/g, '[ -]')}\\b`, 'i').test(fixed)).map((s) => s.id);
  const abilities = abilityText
    .split(/[,;]|\band\b/i)
    .map((a) => ABILITY_BY_NAME[a.trim().toLowerCase()])
    .filter(Boolean);
  return {
    entry: {
      id: `${slug(page.name)}-${page.source.toLowerCase()}`,
      name: page.name.replace(/^background:\s*/i, ''),
      source: page.source,
      abilities,
      skills,
      ...(tool && !/^none$/i.test(tool) ? { tool: tool.slice(0, 120) } : {}),
      ...(feat ? { feat: feat.slice(0, 80) } : {}),
      text: bodyText(page.bs, [], { headings: true, max: BACKGROUND_TEXT_MAX }),
    },
  };
}

/** A feat page of either wiki. */
export function parseFeat(html: string, edition: Edition): WikiResult<FeatDef> {
  const page = entryPage(html, edition);
  if (!page || !page.lines.length) return { entry: null };
  const prerequisite = page.lines
    .find((l) => /^prerequisite\s*:/i.test(l))
    ?.replace(/^prerequisite\s*:/i, '')
    .trim();
  return {
    entry: {
      id: `${slug(page.name)}-${page.source.toLowerCase()}`,
      name: page.name,
      source: page.source,
      ...(prerequisite ? { prerequisite: prerequisite.slice(0, 200) } : {}),
      text: bodyText(page.bs, []),
    },
  };
}

/** The categories of the 2024 feats, from the wiki's "All Feats" page: each heading is followed by the links of its feats. */
export function parseFeatCategories(html: string): Map<string, FeatCategory> {
  const out = new Map<string, FeatCategory>();
  const content = pageContent(html) ?? '';
  const names: [RegExp, FeatCategory][] = [
    [/^origin/i, 'origin'],
    [/^general/i, 'general'],
    [/^fighting style/i, 'fighting-style'],
    [/^epic boon/i, 'epic'],
  ];
  const parts = content.split(/<h1\b[^>]*>/i).slice(1);
  for (const part of parts) {
    const title = textOf(part.slice(0, part.indexOf('</h1>')));
    const category = names.find(([re]) => re.test(title))?.[1];
    if (!category) continue;
    for (const m of part.matchAll(/href="\/feat:([a-z0-9-]+)"/g)) out.set(m[1], category);
  }
  return out;
}

/** The Warlock's invocations: one page, a heading for each, then its source (and prerequisite) and text. They are feats of their own kind. */
export function parseInvocations(html: string, edition: Edition): FeatDef[] {
  const content = pageContent(html) ?? '';
  const out: FeatDef[] = [];
  const pieces = content.split(/<h[23]\b[^>]*id="toc\d+"[^>]*>/i).slice(1);
  for (const piece of pieces) {
    const end = piece.search(/<\/h[23]>/i);
    const name = textOf(piece.slice(0, end));
    const bs = blocks(piece.slice(end));
    // "Souce:" is a typo the page has
    const src = bs.find((b) => /^sour?ce:|^souce:/i.test(b.text));
    if (!name || !src) continue;
    const lines = src.text.split('\n');
    const source = sourceCode(lines[0].replace(/^souce:/i, 'Source:'), edition);
    const prerequisite = lines
      .find((l) => /^prerequisite/i.test(l))
      ?.replace(/^prerequisite\s*:\s*/i, '')
      .trim();
    out.push({
      id: `invocation-${slug(name)}-${source.toLowerCase()}`,
      name,
      source,
      category: 'invocation',
      ...(prerequisite ? { prerequisite: prerequisite.slice(0, 200) } : {}),
      text: bodyText(bs, [src]),
    });
  }
  return out;
}
