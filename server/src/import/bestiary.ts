// Parsers of the two bestiary web sites (the 5e.tools bestiary is structured data and goes through convert.ts):
//   dndroll.wikidot.com/creatures:<slug>   a wikidot page per creature, 2014 rules, the book on a "Source: ..." line
//   dd2024.fr/monsters/<slug>              the SRD 5.2.1 (CC BY 4.0) monsters, 2024 rules; the page's pre-rendered HTML is a field list
// Both give a MonsterDef with the same field meanings as the 5e.tools converter (English text, the 2014 / 2024 wording of the book).
import { ABILITIES, crToNumber, isLairIntroText, modifier, type Ability, type MonsterDef, type Trait } from '@rpg/shared';
import { blocks, decode, pageContent, pageTitle, tableRows, textOf } from './wikidot';

export const SRD52_SOURCE = 'SRD52';

const SIZES: Record<string, string> = { tiny: 'T', small: 'S', medium: 'M', large: 'L', huge: 'H', gargantuan: 'G' };
const ABILITY_NAMES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const CONDITIONS = new Set([
  'blinded',
  'charmed',
  'deafened',
  'exhaustion',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
]);

export const slugOf = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** "a, b (c, d); e" -> ["a", "b (c, d)", "e"]: commas and semicolons outside parentheses. */
export function splitList(s: string): string[] {
  return oneLine(s)
    .split(/[,;]\s*(?![^()]*\))/)
    .map((x) => x.trim().replace(/\.$/, ''))
    .filter((x) => x && x !== '—' && x !== '-' && x !== '–');
}

/** A damage list of the 2014 books: "Poison; Bludgeoning, Piercing, and Slashing from Nonmagical Attacks" -> 2 entries (as 5e.tools has them). */
function damageList(s: string): string[] {
  return oneLine(s)
    .split(/;\s*/)
    .flatMap((part) => (/\b(from|that|while|except)\b/i.test(part) ? [part.replace(/\.$/, '').toLowerCase()] : splitList(part).map((x) => x.toLowerCase())))
    .filter(Boolean);
}

/** "30 ft., climb 30 ft." -> 30; a creature with no walking speed ("fly 30 ft.") -> 0. */
const walkSpeed = (s: string): number => {
  const m = /^\s*(\d+)\s*ft/i.exec(s);
  return m ? Number(m[1]) : 0;
};

/** "1/2 (100 XP)", "21", "1/4" -> "1/2" / "21" / "1/4". */
const crOf = (s: string): string => /^\s*(\d+\s*\/\s*\d+|\d+)/.exec(s)?.[1].replace(/\s+/g, '') ?? '0';

/** "Medium undead, any evil alignment", "Medium swarm of Tiny beasts, unaligned", "Large Dragon" -> size code + type. */
export function sizeAndType(kind: string): { size: string; type: string } {
  const m =
    /^(tiny|small|medium|large|huge|gargantuan)(?:\s+or\s+(?:tiny|small|medium|large|huge|gargantuan))?\s+(?:swarm of (?:tiny|small|medium|large|huge|gargantuan)\s+)?([a-z]+)/i.exec(
      kind.trim(),
    );
  if (!m) return { size: 'M', type: 'humanoid' };
  let type = m[2].toLowerCase();
  if (/swarm of/i.test(kind) && type.endsWith('s')) type = type.slice(0, -1);
  return { size: SIZES[m[1].toLowerCase()], type };
}

/** What both parsers build: the common fields from the scraped strings. */
function assemble(
  id: string,
  name: string,
  source: string,
  f: {
    size: string;
    type: string;
    ac: string;
    hp: string;
    speed: string;
    cr: string;
    abilities: Record<Ability, number>;
    saves?: string;
    skills?: string;
    senses?: string;
    languages?: string;
    resist?: string[];
    immune?: string[];
    vulnerable?: string[];
    conditionImmune?: string[];
    initiative?: number;
  },
  sections: Record<'traits' | 'actions' | 'bonus' | 'reactions' | 'legendary', Trait[]> & { lair?: Trait[] },
): MonsterDef {
  const ac = Number(/\d+/.exec(f.ac)?.[0] ?? 10);
  const acNote = /\(([^)]*)\)/.exec(f.ac)?.[1]?.trim();
  const hp = Number(/\d+/.exec(f.hp)?.[0] ?? 1);
  const hpFormula = /\(([^)]*)\)/.exec(f.hp)?.[1]?.trim();
  const skills = splitList(f.skills ?? '');
  // senses: "Darkvision 120 ft, Blindsight 60 ft; Passive Perception 23" / "Truesight 120 ft., Passive Perception 19"
  const allSenses = splitList(f.senses ?? '');
  const passiveText = allSenses.find((s) => /passive perception/i.test(s));
  const perception = skills.find((s) => /^perception/i.test(s))?.match(/[+-]\d+/)?.[0];
  const passive = passiveText ? Number(/\d+/.exec(passiveText)?.[0]) : 10 + (perception !== undefined ? Number(perception) : modifier(f.abilities.wis));
  const cr = crOf(f.cr);
  // the typographic minus ("1d4 − 1") is a plain one, or the attack parser would not read the damage
  const clean = (list: Trait[]) =>
    list.map((t) =>
      t.text
        ? {
            name: t.name,
            text: t.text
              .replace(/−/g, '-')
              // the wiki's typing slips: "1 d6" -> "1d6", "+ 12 to hit" -> "+12 to hit"
              .replace(/\b(\d+) d(\d+)\b/g, '$1d$2')
              .replace(/([+-]) (\d+) to hit/g, '$1$2 to hit')
              .replace(/\n{2,}/g, '\n')
              .trim(),
          }
        : { name: t.name },
    );
  return {
    id,
    name,
    source,
    size: f.size,
    type: f.type,
    cr,
    crNum: crToNumber(cr),
    ac,
    ...(acNote ? { acNote } : {}),
    hp,
    ...(hpFormula ? { hpFormula } : {}),
    speed: walkSpeed(f.speed),
    speedText: oneLine(f.speed),
    abilities: f.abilities,
    initBonus: f.initiative ?? modifier(f.abilities.dex),
    saves: splitList(f.saves ?? ''),
    skills,
    senses: allSenses.filter((s) => s !== passiveText),
    passive,
    languages: splitList(f.languages ?? '').filter((l) => !/^none$/i.test(l)),
    resist: f.resist ?? [],
    immune: f.immune ?? [],
    vulnerable: f.vulnerable ?? [],
    conditionImmune: f.conditionImmune ?? [],
    traits: clean(sections.traits),
    actions: clean(sections.actions),
    bonus: clean(sections.bonus),
    reactions: clean(sections.reactions),
    legendary: clean(sections.legendary),
    ...(sections.lair?.length ? { lair: clean(sections.lair) } : {}),
  };
}

type SectionKey = 'traits' | 'actions' | 'bonus' | 'reactions' | 'legendary' | 'lair';
const emptySections = (): Record<SectionKey, Trait[]> => ({ traits: [], actions: [], bonus: [], reactions: [], legendary: [], lair: [] });

/** A heading of a stat block -> the section it opens; null for what is not part of the stat block (description, regional effects ...). */
function sectionOf(heading: string): SectionKey | null {
  const h = heading.trim().toLowerCase();
  if (h.startsWith('lair action')) return 'lair';
  if (h.startsWith('trait')) return 'traits';
  if (h.startsWith('bonus')) return 'bonus';
  if (h.startsWith('reaction')) return 'reactions';
  if (h.startsWith('legendary action')) return 'legendary';
  if (h === 'actions' || h === 'action') return 'actions';
  return null;
}

export interface BestiaryParse {
  monster: MonsterDef | null;
  warning?: string;
}

// ---------- dndroll.wikidot.com ----------

const DR_FIELDS = [
  'Armor Class',
  'Hit Points',
  'Speed',
  'Saving Throws',
  'Skills',
  'Damage Resistances',
  'Damage Immunities',
  'Damage Vulnerabilities',
  'Condition Immunities',
  'Senses',
  'Languages',
  'Challenge',
  'Proficiency Bonus',
] as const;

/** The book of a "Source: Monster Manual, page 12" line: its name, without the page. */
export function sourceBookName(line: string): string {
  return decode(line)
    .replace(/^\s*source:\s*/i, '')
    .split(/\s*\/\s*|,\s*(?:page|p\.|pg\.?)\s*\d+|\s+(?:page|p\.|pg\.?)\s*\d+/i)[0]
    .replace(/\.$/, '')
    .trim();
}

/**
 * A creature page of dndroll.wikidot.com -> a bestiary entry. `bookCode` turns the name on the page's "Source:" line into the code of the
 * book (the 5e.tools code where there is one), so the same creature of the 5e.tools import is recognized as a duplicate.
 */
export function parseDndrollCreature(html: string, slug: string, bookCode: (bookName: string) => string): BestiaryParse {
  const content = pageContent(html);
  const name = pageTitle(html) || slug;
  if (!content) return { monster: null, warning: `${name}: nincs tartalom` };

  // the properties: the text lines before the first entry, with the tables left out
  const head = textOf(
    content
      .replace(/<table[\s\S]*?<\/table>/gi, '\n')
      .replace(/<\/(p|h\d|li|div)>/gi, '\n')
      .replace(/<img[^>]*>/gi, ''),
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const field = (label: string): string | undefined => {
    const re = new RegExp(`^${label}\\s*:?\\s+(.*)$`, 'i');
    for (const l of head) {
      const m = re.exec(l);
      if (m) return m[1];
    }
    return undefined;
  };
  const ac = field('Armor Class');
  const hp = field('Hit Points');
  if (!ac || !hp) return { monster: null, warning: `${name}: nincs Armor Class / Hit Points (nem statblock)` };
  const kind = head.find((l) => /^(tiny|small|medium|large|huge|gargantuan)\b/i.test(l)) ?? '';

  // abilities: a "Strength | 16 | +3" table, or a "STR DEX ..." header row with "16 (+3)" cells under it
  const abilities = {} as Record<Ability, number>;
  const table = /<table[\s\S]*?<\/table>/i.exec(content)?.[0] ?? '';
  const rows = tableRows(table);
  for (const r of rows) {
    const i = ABILITY_NAMES.indexOf(r.cells[0]?.toLowerCase().trim());
    if (i >= 0) abilities[ABILITIES[i]] = Number(/\d+/.exec(r.cells[1] ?? '')?.[0]);
  }
  if (ABILITIES.some((a) => !Number.isFinite(abilities[a]))) {
    // a slip of the wiki ("Constitution" twice, no "Charisma"): six score rows are read in their order
    const scores = rows.filter((r) => !r.head && /^\s*\d+\s*$/.test(r.cells[1] ?? '')).map((r) => Number(r.cells[1]));
    if (scores.length === 6) ABILITIES.forEach((a, i) => (abilities[a] = scores[i]));
  }
  if (ABILITIES.some((a) => !Number.isFinite(abilities[a]))) {
    const row = rows.find((r) => r.cells.length >= 6 && r.cells.slice(0, 6).every((c) => /^\s*\d+/.test(c)));
    if (row) ABILITIES.forEach((a, i) => (abilities[a] = Number(/\d+/.exec(row.cells[i])?.[0])));
  }
  if (ABILITIES.some((a) => !Number.isFinite(abilities[a]))) return { monster: null, warning: `${name}: nincs 6 képesség` };

  // the entries: the paragraphs after the Challenge line, "<em><strong>Name.</strong></em> text"; headings switch the section
  const sections = emptySections();
  let current: SectionKey | null = 'traits';
  let last: Trait | null = null;
  let started = false;
  let sourceLine = '';
  for (const b of blocks(content)) {
    if (b.kind === 'p' && /^source:/i.test(b.text)) {
      sourceLine = b.text;
      continue;
    }
    const named = /^\s*(?:<(?:em|strong|b|i)>\s*){1,2}([\s\S]*?)(?:\s*<\/(?:em|strong|b|i)>){1,2}\s*([\s\S]*)$/i.exec(b.html);
    const isEntry = b.kind === 'p' && !!named && !!textOf(named[1]) && !DR_FIELDS.some((f) => textOf(named[1]).startsWith(f));
    if (!started) {
      // the entries begin after the Challenge line (or, on a page without one, at the first named paragraph)
      if (/(^|\n)Challenge\b/i.test(b.text)) started = true;
      if (!isEntry) continue;
      started = true;
    }
    if (b.kind === 'h') {
      current = sectionOf(b.text);
      last = null;
      continue;
    }
    if (!current || b.kind === 'table') continue;
    // the lair actions: an intro paragraph, then the options as a list (or paragraphs), mostly with no names
    if (current === 'lair' && !(isEntry && named)) {
      const items = b.kind === 'list' ? b.text.split('\n').map((x) => x.replace(/^•\s*/, '')) : [b.text];
      for (const text of items)
        sections.lair.push({
          name: isLairIntroText(text) ? 'Lair Actions' : `Lair Action #${sections.lair.filter((t) => t.name !== 'Lair Actions').length + 1}`,
          text,
        });
      last = null;
      continue;
    }
    if (isEntry && named) {
      last = { name: oneLine(textOf(named[1])).replace(/\.$/, ''), text: textOf(named[2]).replace(/^\.\s*/, '') };
      sections[current].push(last);
    } else if (last) last.text = `${last.text ?? ''}\n${b.text}`.trim();
    else if (current === 'legendary') {
      last = { name: 'Legendary Actions', text: b.text };
      sections.legendary.push(last);
    }
  }
  const { size, type } = sizeAndType(kind);
  const book = sourceBookName(sourceLine);
  const source = bookCode(book);
  return {
    monster: assemble(
      `dndroll-${slugOf(slug)}`,
      name,
      source,
      {
        size,
        type,
        ac,
        hp,
        speed: field('Speed') ?? '30 ft.',
        cr: field('Challenge') ?? '0',
        abilities,
        saves: field('Saving Throws'),
        skills: field('Skills'),
        senses: field('Senses'),
        languages: field('Languages'),
        resist: damageList(field('Damage Resistances') ?? ''),
        immune: damageList(field('Damage Immunities') ?? ''),
        vulnerable: damageList(field('Damage Vulnerabilities') ?? ''),
        conditionImmune: splitList(field('Condition Immunities') ?? '').map((x) => x.toLowerCase()),
      },
      sections,
    ),
    ...(book ? {} : { warning: `${name}: nincs "Source:" sor` }),
  };
}

// ---------- dd2024.fr ----------

/** The top level `<li>`s of a `<ul>` body (a Spellcasting entry holds a list of its own). */
function topItems(ul: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (const m of ul.matchAll(/<(\/?)li\b[^>]*>/gi)) {
    if (!m[1]) {
      if (depth === 0) start = m.index + m[0].length;
      depth++;
    } else {
      depth--;
      if (depth === 0 && start >= 0) out.push(ul.slice(start, m.index));
    }
  }
  return out;
}

/** An entry's text: the inner list items each on a line of their own ("At Will: Detect Magic, ..."). */
const entryText = (html: string): string =>
  textOf(html.replace(/<li\b[^>]*>/gi, '\n').replace(/<\/?ul\b[^>]*>/gi, '\n'))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

/** A monster page of dd2024.fr (its pre-rendered `<article>`) -> a bestiary entry of the SRD 5.2.1 book. */
export function parseDd2024Monster(html: string, slug: string): BestiaryParse {
  const article = /<article>([\s\S]*?)<\/article>/i.exec(html)?.[1];
  if (!article) return { monster: null, warning: `${slug}: nincs <article>` };
  const name = oneLine(textOf(/<h1>([\s\S]*?)<\/h1>/i.exec(article)?.[1] ?? slug));
  const props = new Map<string, string>();
  const firstList = /<ul>([\s\S]*?)<\/ul>/i.exec(article.split(/<section>/i)[0])?.[1] ?? '';
  for (const li of topItems(firstList)) {
    const m = /^\s*<strong>([^<]*?):?<\/strong>:?\s*([\s\S]*)$/i.exec(li);
    if (m) props.set(m[1].trim().toLowerCase(), oneLine(textOf(m[2])));
  }
  const ac = props.get('armor class');
  const hp = props.get('hit points');
  if (!ac || !hp) return { monster: null, warning: `${name}: nincs Armor Class / Hit Points` };

  const abilities = {} as Record<Ability, number>;
  for (const m of (props.get('ability scores') ?? '').matchAll(/\b(STR|DEX|CON|INT|WIS|CHA)\s+(\d+)/gi))
    abilities[m[1].toLowerCase() as Ability] = Number(m[2]);
  if (ABILITIES.some((a) => !Number.isFinite(abilities[a]))) return { monster: null, warning: `${name}: nincs 6 képesség` };

  // the 2024 stat block has one "Immunities" line: the damage types, then the conditions
  const immunities = splitList(props.get('immunities') ?? '').map((x) => x.toLowerCase());
  const sections = emptySections();
  for (const s of article.matchAll(/<section>\s*<h2>([\s\S]*?)<\/h2>([\s\S]*?)<\/section>/gi)) {
    const key = sectionOf(textOf(s[1]));
    if (!key) continue;
    const ul = /<ul>([\s\S]*)<\/ul>/i.exec(s[2])?.[1] ?? '';
    for (const li of topItems(ul)) {
      const m = /^\s*<strong>([\s\S]*?)<\/strong>\s*:?\s*([\s\S]*)$/i.exec(li);
      const entryName = m ? oneLine(textOf(m[1])).replace(/\.$/, '') : '';
      const text = entryText(m ? m[2] : li);
      sections[key].push({ name: entryName || (key === 'legendary' ? 'Legendary Actions' : 'Egyéb'), text });
    }
  }
  const init = /^([+-]\d+)/.exec(props.get('initiative') ?? '')?.[1];
  return {
    monster: assemble(
      `srd52-${slugOf(slug)}`,
      name,
      SRD52_SOURCE,
      {
        size: SIZES[(props.get('size') ?? 'medium').split(/\s+or\s+|\s+/)[0].toLowerCase()] ?? 'M',
        // "Swarm of Tiny Beasts" -> beast (as 5e.tools has it)
        type: (/^swarm of (?:\w+\s+)?(\w+?)s?\b/i.exec(props.get('type') ?? '')?.[1] ?? (props.get('type') ?? 'humanoid').split(/[\s(,]/)[0]).toLowerCase(),
        ac,
        hp,
        speed: props.get('speed') ?? '30 ft',
        cr: props.get('challenge rating') ?? '0',
        abilities,
        saves: props.get('saving throws'),
        skills: props.get('skills'),
        senses: props.get('senses'),
        languages: props.get('languages'),
        resist: splitList(props.get('resistances') ?? '').map((x) => x.toLowerCase()),
        immune: immunities.filter((x) => !CONDITIONS.has(x)),
        vulnerable: splitList(props.get('vulnerabilities') ?? '').map((x) => x.toLowerCase()),
        conditionImmune: immunities.filter((x) => CONDITIONS.has(x)),
        ...(init !== undefined ? { initiative: Number(init) } : {}),
      },
      sections,
    ),
  };
}

/** The monster pages a dd2024.fr list page links to (/monsters/<slug>, not the type / CR / difficulty lists). */
export function dd2024Slugs(indexHtml: string): string[] {
  const out = new Set<string>();
  for (const m of indexHtml.matchAll(/href="\/monsters\/([a-z0-9-]+)"/gi)) if (!['type', 'cr', 'by-difficulty'].includes(m[1])) out.add(m[1]);
  return [...out];
}

/** The creature pages a dndroll category page links to (creatures:<slug>, not the other category pages). */
export function dndrollSlugs(categoryHtml: string, categories: string[]): string[] {
  const content = pageContent(categoryHtml) ?? '';
  const out = new Set<string>();
  for (const m of content.matchAll(/href="\/creatures:([a-z0-9-]+)"/gi)) if (!categories.includes(m[1])) out.add(m[1]);
  return [...out];
}
